import crypto from 'node:crypto';
import type {
  AffiliateCommissionStatus,
  AffiliateConversionEventType,
  AffiliateConversionPostbackPayload,
} from '@visaguide/shared-types';
import { CommercialValidationError } from './commercialStore.ts';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
]);

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    BLOCKED_HOSTNAMES.has(lower) ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // IPv6 loopback / unique local / link-local / IPv4-mapped
  if (lower.includes(':')) {
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }

  // IPv4 address checks (private, loopback, link-local, carrier-grade NAT)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function normalizeApprovedDomainList(domains: readonly string[]): string[] {
  const set = new Set<string>();
  for (const raw of domains) {
    const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
    const hostname = cleaned.split(':')[0] ?? '';
    if (hostname && !isPrivateOrLoopbackHost(hostname) && hostname.includes('.')) {
      set.add(hostname);
    }
  }
  return Array.from(set);
}

export function deriveApprovedDomainsFromPartnerUrls(
  urls: Array<string | null | undefined>,
  explicitDomains: readonly string[] = []
): string[] {
  const hostCandidates: string[] = [...explicitDomains];
  for (const rawUrl of urls) {
    if (!rawUrl || !rawUrl.trim()) continue;
    try {
      const parsed = new URL(rawUrl.replace(/\{destinationCode\}/g, 'US'));
      if (parsed.protocol === 'https:' && parsed.hostname) {
        hostCandidates.push(parsed.hostname);
      }
    } catch {
      // Ignored; strict validation handles invalid URLs separately
    }
  }
  return normalizeApprovedDomainList(hostCandidates);
}

export function matchesApprovedDomain(
  hostname: string,
  approvedDomains: readonly string[]
): boolean {
  if (approvedDomains.length === 0) return true;
  const normalizedHost = hostname.trim().toLowerCase();
  return approvedDomains.some((domain) => {
    const d = domain.trim().toLowerCase();
    return normalizedHost === d || normalizedHost.endsWith(`.${d}`);
  });
}

/**
 * Validates that an affiliate destination URL uses strict HTTPS, contains no embedded
 * credentials or private/loopback/SSRF hosts, and matches the partner's approved domain allowlist.
 */
export function assertSafeHttpsAffiliateUrl(
  rawUrl: string,
  approvedDomains: readonly string[] = []
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CommercialValidationError('Affiliate URL is malformed.');
  }
  if (parsed.protocol !== 'https:') {
    throw new CommercialValidationError('Affiliate URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new CommercialValidationError('Affiliate URL must not contain embedded credentials.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new CommercialValidationError(
      'Affiliate URL hostname cannot target localhost, private, or internal network addresses.'
    );
  }
  if (!parsed.hostname.includes('.')) {
    throw new CommercialValidationError('Affiliate URL must specify a valid public domain.');
  }
  if (approvedDomains.length > 0 && !matchesApprovedDomain(parsed.hostname, approvedDomains)) {
    throw new CommercialValidationError(
      `Redirect domain "${parsed.hostname}" is not in the partner's approved domain allowlist.`
    );
  }
  return parsed;
}

export function resolveAffiliateRedirectUrl(input: {
  urlTemplate: string;
  destinationCode: string;
  clickToken: string;
  trackingParams?: Record<string, string>;
  approvedDomains?: readonly string[];
}): string {
  const safeDest = encodeURIComponent(input.destinationCode.trim().toUpperCase());
  const substituted = input.urlTemplate.replace(/\{destinationCode\}/g, safeDest);
  const parsed = assertSafeHttpsAffiliateUrl(substituted, input.approvedDomains);

  if (input.trackingParams) {
    for (const [key, value] of Object.entries(input.trackingParams)) {
      if (key.trim() && typeof value === 'string') {
        parsed.searchParams.set(key.trim(), value);
      }
    }
  }

  parsed.searchParams.set('vg_click', input.clickToken);
  parsed.searchParams.set('vg_dest', input.destinationCode.trim().toUpperCase());

  // Re-validate final URL after query composition
  assertSafeHttpsAffiliateUrl(parsed.toString(), input.approvedDomains);
  return parsed.toString();
}

// ---------------------------------------------------------------------------
// AES-256-GCM Server-Side Credential Encryption (Never Exposed to Client)
// ---------------------------------------------------------------------------

export interface AffiliateCredentialPlaintext {
  webhookSecret?: string | null;
  apiKey?: string | null;
}

export interface EncryptedAffiliateCredentialBlob {
  encryptedPayload: string;
  encryptionIv: string;
  encryptionTag: string;
  encryptionKeyVersion: string;
  hasWebhookSecret: boolean;
  hasApiKey: boolean;
}

export class AffiliateCredentialCipher {
  private readonly keyBuffer: Buffer;
  readonly keyVersion = 'v1';

  constructor(rawKey?: string) {
    const configured =
      rawKey ??
      process.env['AFFILIATE_CREDENTIAL_ENCRYPTION_KEY'] ??
      process.env['B2B_API_KEY_PEPPER'];

    if (configured && configured.trim().length >= 16) {
      this.keyBuffer = crypto
        .createHash('sha256')
        .update(configured.trim(), 'utf8')
        .digest();
    } else {
      // Ephemeral per-process 256-bit key fallback for local/test runs when env var is unset
      this.keyBuffer = crypto.randomBytes(32);
    }
  }

  encrypt(credentials: AffiliateCredentialPlaintext): EncryptedAffiliateCredentialBlob {
    const payloadJson = JSON.stringify({
      webhookSecret: credentials.webhookSecret?.trim() || null,
      apiKey: credentials.apiKey?.trim() || null,
    });
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.keyBuffer, iv);
    const encrypted = Buffer.concat([cipher.update(payloadJson, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      encryptedPayload: encrypted.toString('base64'),
      encryptionIv: iv.toString('base64'),
      encryptionTag: authTag.toString('base64'),
      encryptionKeyVersion: this.keyVersion,
      hasWebhookSecret: Boolean(credentials.webhookSecret && credentials.webhookSecret.trim()),
      hasApiKey: Boolean(credentials.apiKey && credentials.apiKey.trim()),
    };
  }

  decrypt(blob: {
    encryptedPayload: string;
    encryptionIv: string;
    encryptionTag: string;
  }): AffiliateCredentialPlaintext {
    const iv = Buffer.from(blob.encryptionIv, 'base64');
    const tag = Buffer.from(blob.encryptionTag, 'base64');
    const ciphertext = Buffer.from(blob.encryptedPayload, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.keyBuffer, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      'utf8'
    );
    return JSON.parse(plaintext) as AffiliateCredentialPlaintext;
  }
}

// ---------------------------------------------------------------------------
// HMAC Webhook Signature Verification & Provider-Independent Adapters
// ---------------------------------------------------------------------------

export function computeHmacSha256Hex(rawBody: Buffer | string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
    .digest('hex');
}

export function verifyAffiliatePostbackHmac(input: {
  rawBody: Buffer | string;
  signatureHeader: string | undefined;
  secret: string;
}): boolean {
  if (!input.signatureHeader || !input.secret) return false;
  const trimmed = input.signatureHeader.trim();
  const normalizedHex = trimmed.startsWith('sha256=') ? trimmed.slice('sha256='.length) : trimmed;
  if (!/^[a-fA-F0-9]{64}$/.test(normalizedHex)) {
    return false;
  }
  const expectedHex = computeHmacSha256Hex(input.rawBody, input.secret);
  const actualBuf = Buffer.from(normalizedHex.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export interface AffiliateProviderAdapter {
  readonly networkId: string;
  readonly displayName: string;
  readonly isTestAdapter: boolean;
  buildOutboundUrl(params: {
    urlTemplate: string;
    destinationCode: string;
    clickToken: string;
    trackingParams?: Record<string, string>;
    approvedDomains?: readonly string[];
  }): string;
  verifyPostbackSignature(input: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    secret: string | null;
  }): boolean;
  normalizeCommissionLifecycle(input: {
    eventType: AffiliateConversionEventType;
    requestedStatus?: AffiliateCommissionStatus;
    commissionAmountCents: number;
  }): {
    eventType: AffiliateConversionEventType;
    commissionStatus: AffiliateCommissionStatus;
    commissionAmountCents: number;
  };
}

export class GenericWebhookAffiliateAdapter implements AffiliateProviderAdapter {
  readonly networkId: string;
  readonly displayName: string;
  readonly isTestAdapter: boolean;

  constructor(options?: { networkId?: string; displayName?: string; isTestAdapter?: boolean }) {
    this.networkId = options?.networkId ?? 'direct';
    this.displayName = options?.displayName ?? 'Generic Manual / Webhook Affiliate Adapter';
    this.isTestAdapter = options?.isTestAdapter ?? false;
  }

  buildOutboundUrl(params: {
    urlTemplate: string;
    destinationCode: string;
    clickToken: string;
    trackingParams?: Record<string, string>;
    approvedDomains?: readonly string[];
  }): string {
    return resolveAffiliateRedirectUrl(params);
  }

  verifyPostbackSignature(input: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    secret: string | null;
  }): boolean {
    if (!input.secret) {
      return false;
    }
    return verifyAffiliatePostbackHmac({
      rawBody: input.rawBody,
      signatureHeader: input.signatureHeader,
      secret: input.secret,
    });
  }

  normalizeCommissionLifecycle(input: {
    eventType: AffiliateConversionEventType;
    requestedStatus?: AffiliateCommissionStatus;
    commissionAmountCents: number;
  }): {
    eventType: AffiliateConversionEventType;
    commissionStatus: AffiliateCommissionStatus;
    commissionAmountCents: number;
  } {
    if (input.eventType === 'reversal') {
      return {
        eventType: 'reversal',
        commissionStatus: 'reversed',
        commissionAmountCents: Math.abs(Math.trunc(input.commissionAmountCents)),
      };
    }

    if (input.eventType === 'click' || input.eventType === 'referral') {
      return {
        eventType: input.eventType,
        commissionStatus: input.requestedStatus ?? 'estimated',
        commissionAmountCents: Math.max(0, Math.trunc(input.commissionAmountCents)),
      };
    }

    const status: AffiliateCommissionStatus = input.requestedStatus ?? 'pending';
    return {
      eventType: input.eventType,
      commissionStatus: status,
      commissionAmountCents:
        input.eventType === 'commission_adjustment'
          ? Math.trunc(input.commissionAmountCents)
          : Math.max(0, Math.trunc(input.commissionAmountCents)),
    };
  }
}

export class AffiliateAdapterRegistry {
  private readonly defaultAdapter = new GenericWebhookAffiliateAdapter();
  private readonly testAdapter = new GenericWebhookAffiliateAdapter({
    networkId: 'test_sandbox',
    displayName: 'Test / Sandbox Webhook Adapter (Non-Production)',
    isTestAdapter: true,
  });

  resolveAdapter(affiliateNetwork?: string | null, isTestPartner = false): AffiliateProviderAdapter {
    if (isTestPartner || affiliateNetwork === 'test_sandbox') {
      return this.testAdapter;
    }
    return this.defaultAdapter;
  }
}

export function normalizePostbackPayload(
  raw: Record<string, unknown>
): AffiliateConversionPostbackPayload {
  const externalEventId = String(raw.externalEventId ?? raw.event_id ?? '').trim();
  const eventTypeRaw = String(raw.eventType ?? raw.event_type ?? 'conversion').trim();
  const allowedEventTypes = new Set<AffiliateConversionEventType>([
    'click',
    'referral',
    'conversion',
    'reversal',
    'commission_adjustment',
  ]);
  const eventType = allowedEventTypes.has(eventTypeRaw as AffiliateConversionEventType)
    ? (eventTypeRaw as AffiliateConversionEventType)
    : 'conversion';

  const statusRaw = raw.commissionStatus ?? raw.commission_status;
  const allowedStatuses = new Set<AffiliateCommissionStatus>([
    'estimated',
    'pending',
    'confirmed',
    'reversed',
    'paid',
  ]);
  const commissionStatus =
    typeof statusRaw === 'string' && allowedStatuses.has(statusRaw as AffiliateCommissionStatus)
      ? (statusRaw as AffiliateCommissionStatus)
      : undefined;

  const grossRaw = raw.grossAmountCents ?? raw.gross_amount_cents;
  const commRaw = raw.commissionAmountCents ?? raw.commission_amount_cents ?? 0;

  return {
    externalEventId,
    eventType,
    clickToken:
      typeof raw.clickToken === 'string'
        ? raw.clickToken
        : typeof raw.click_token === 'string'
          ? raw.click_token
          : null,
    commissionStatus,
    grossAmountCents:
      typeof grossRaw === 'number' && Number.isFinite(grossRaw) ? Math.trunc(grossRaw) : null,
    commissionAmountCents:
      typeof commRaw === 'number' && Number.isFinite(commRaw) ? Math.trunc(commRaw) : 0,
    currency:
      typeof raw.currency === 'string' && raw.currency.trim()
        ? raw.currency.trim().toUpperCase()
        : 'USD',
    destinationCode:
      typeof raw.destinationCode === 'string'
        ? raw.destinationCode.trim().toUpperCase()
        : typeof raw.destination_code === 'string'
          ? raw.destination_code.trim().toUpperCase()
          : null,
    occurredAt:
      typeof raw.occurredAt === 'string'
        ? raw.occurredAt
        : typeof raw.occurred_at === 'string'
          ? raw.occurred_at
          : undefined,
  };
}
