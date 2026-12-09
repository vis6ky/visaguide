import crypto from 'node:crypto';
import type {
  ChangeClassification,
  GovernanceLayer,
  OfficialSourceCategory,
  RuleSourceType,
  SourceMonitoringStatus,
  SourceRegistryRecord,
  SourceReliabilityClassification,
  SourceRetrievalMethod,
  SourceTier,
} from '@visaguide/shared-types';

export interface NormalizedSourceContent {
  rawHash: string;
  normalizedText: string;
  normalizedHash: string;
  excerpt: string;
  accessRestrictionDetected: string | null;
  supersededNoticeDetected: boolean;
}

const CAPTCHA_OR_BOT_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /cf-chl-bypass|challenge-platform|cloudflare ray id/i, label: 'cloudflare_bot_check' },
  { pattern: /g-recaptcha|hcaptcha|turnstile|verify you are human/i, label: 'captcha_protected' },
  { pattern: /please sign in to continue|login required|subscription required|paywall/i, label: 'auth_or_paywall_required' },
];

const SUPERSEDED_PATTERNS = [
  /this page has (been )?(moved permanently|retired|superseded|archived)/i,
  /no longer (maintained|updated|valid).*please visit/i,
  /portal decommissioned/i,
];

/**
 * Strips scripts, styles, HTML chrome, timestamps, CSRF nonces, and layout formatting
 * so minor cosmetic/markup shifts produce identical normalized content hashes.
 */
export function normalizeSourcePayload(rawBody: string, contentType?: string | null): NormalizedSourceContent {
  const rawHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  let accessRestrictionDetected: string | null = null;
  for (const check of CAPTCHA_OR_BOT_PATTERNS) {
    if (check.pattern.test(rawBody)) {
      accessRestrictionDetected = check.label;
      break;
    }
  }

  let text = rawBody;
  if (!contentType || !contentType.includes('application/json')) {
    text = text
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;/gi, ' ');
  } else {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      text = stableJsonStringify(parsed);
    } catch {
      // Keep raw string fallback
    }
  }

  // Strip dynamic server timestamps, CSRF/nonce IDs, and cache busters
  text = text
    .replace(/\b20\d{2}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g, ' ')
    .replace(/\b(?:csrf|nonce|session|buildId|requestId)[=:]\s*[a-zA-Z0-9_-]{6,}\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const supersededNoticeDetected = SUPERSEDED_PATTERNS.some((p) => p.test(text));
  const normalizedHash = crypto.createHash('sha256').update(text).digest('hex');
  const excerpt = text.slice(0, 600);

  return {
    rawHash,
    normalizedText: text,
    normalizedHash,
    excerpt,
    accessRestrictionDetected,
    supersededNoticeDetected,
  };
}

function stableJsonStringify(val: unknown): string {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableJsonStringify).join(',')}]`;
  const entries = Object.entries(val as Record<string, unknown>)
    .filter(([k]) => !/^(generatedAt|timestamp|requestId|etag)$/i.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJsonStringify(v)}`).join(',')}}`;
}

/**
 * Classifies an official source update from normalized content comparison without
 * falsely treating pure HTML formatting changes as eligibility updates.
 */
export function classifyContentDiff(params: {
  previousRawHash: string | null;
  newRawHash: string;
  previousNormalizedHash: string | null;
  newNormalizedHash: string;
  previousExcerpt?: string | null;
  newText: string;
  supersededDetected?: boolean;
  httpStatus?: number | null;
  supportedLayers?: GovernanceLayer[];
}): {
  classification: ChangeClassification;
  meaningful: boolean;
  summary: string;
} {
  if (params.httpStatus === 410 || params.supersededDetected) {
    return {
      classification: 'source_superseded',
      meaningful: true,
      summary: 'Source endpoint returned HTTP 410 or retirement notice; marked superseded for URL verification.',
    };
  }

  if (
    !params.previousNormalizedHash ||
    params.previousNormalizedHash === params.newNormalizedHash
  ) {
    const rawChanged = Boolean(
      params.previousNormalizedHash &&
        params.previousRawHash &&
        params.previousRawHash !== params.newRawHash
    );
    return {
      classification: 'no_meaningful_change',
      meaningful: false,
      summary: !params.previousNormalizedHash
        ? 'Initial normalized baseline snapshot recorded from official source.'
        : rawChanged
          ? 'Markup/timestamp formatting changed, but normalized policy text remained identical (no rule change queued).'
          : 'Source normalized content hash confirmed unchanged.',
    };
  }

  // Meaningful change on normalized text: classify specific immigration domain signals
  const prevLower = (params.previousExcerpt ?? '').toLowerCase();
  const nextLower = params.newText.toLowerCase();

  const hasStaySignal = (s: string) =>
    /\b\d+\s*(day|days|month|months|week|weeks)\b|maximum stay|duration of stay|within 180 days/i.test(s);
  const hasVisaCatSignal = (s: string) =>
    /visa[- ]free|visa[- ]exempt|visa on arrival|e-?visa|electronic travel authori[sz]ation|\be-?ta\b|visa required|suspension of visa/i.test(s);
  const hasValiditySignal = (s: string) =>
    /passport validity|valid for at least \d+|months beyond|blank pages|machine[- ]readable/i.test(s);
  const hasResidenceSignal = (s: string) =>
    /residence permit|resident visa|emirates id|gcc resident|schengen residence|permanent resident|brp|evisa status/i.test(s);
  const hasThirdCountrySignal = (s: string) =>
    /schengen visa|u\.?s\.?\s*(b1\/b2|tourist|valid)\s*visa|green card|uk visa|canadian visa|australian visa|japanese visa|third[- ]country/i.test(s);

  const countTokenShifts = (re: RegExp) => {
    const prevMatches = prevLower.match(re) ?? [];
    const nextMatches = nextLower.match(re) ?? [];
    return prevMatches.join('|') !== nextMatches.join('|');
  };

  if (
    hasVisaCatSignal(nextLower) &&
    countTokenShifts(/visa[- ]free|visa[- ]exempt|visa on arrival|e-?visa|\be-?ta\b|visa required/gi)
  ) {
    return {
      classification: 'visa_category_change',
      meaningful: true,
      summary: 'Detected visa category terminology shift in normalized official text.',
    };
  }

  if (
    hasThirdCountrySignal(nextLower) ||
    (params.supportedLayers?.includes('third_country_visa') &&
      !params.supportedLayers.includes('passport'))
  ) {
    return {
      classification: 'third_country_visa_recognition_change',
      meaningful: true,
      summary: 'Detected change mentioning recognized third-country visas or permits.',
    };
  }

  if (
    hasResidenceSignal(nextLower) ||
    (params.supportedLayers?.includes('residence') &&
      !params.supportedLayers.includes('passport'))
  ) {
    return {
      classification: 'residence_condition_change',
      meaningful: true,
      summary: 'Detected change mentioning residence permit eligibility or conditions.',
    };
  }

  if (
    hasStaySignal(nextLower) &&
    countTokenShifts(/\b\d+\s*(?:day|days|month|months)\b/gi)
  ) {
    return {
      classification: 'stay_duration_change',
      meaningful: true,
      summary: 'Detected permitted stay duration change in normalized official text.',
    };
  }

  if (hasValiditySignal(nextLower)) {
    return {
      classification: 'document_validity_change',
      meaningful: true,
      summary: 'Detected document/passport validity period requirement update.',
    };
  }

  if (/contradict|conflict|suspended pending/i.test(nextLower)) {
    return {
      classification: 'potential_contradiction',
      meaningful: true,
      summary: 'Detected potentially conflicting official guidance requiring verification.',
    };
  }

  return {
    classification: 'possible_eligibility_change',
    meaningful: true,
    summary: 'Normalized content changed on official source; queued for human verification.',
  };
}

export function inferSourceMetadata(
  source: SourceRegistryRecord,
  context?: {
    destinations?: string[];
    layers?: GovernanceLayer[];
  }
): SourceRegistryRecord {
  const sourceCategory: OfficialSourceCategory =
    source.sourceCategory ?? inferCategory(source.sourceType, source.authorityName);

  const reliabilityClassification: SourceReliabilityClassification =
    source.reliabilityClassification ??
    (source.tier === 1
      ? 'tier1_authoritative_gov'
      : source.tier === 2
        ? 'tier2_official_advisory_or_designated'
        : 'tier3_secondary_or_seed');

  const monitoringStatus: SourceMonitoringStatus =
    source.monitoringStatus ??
    (source.knownAccessRestrictions
      ? 'robots_restricted'
      : source.status === 'unavailable'
        ? 'unavailable_backoff'
        : source.status === 'rate_limited'
          ? 'rate_limited_backoff'
          : 'scheduled_active');

  const retrievalMethod: SourceRetrievalMethod =
    source.retrievalMethod ??
    (source.url.includes('github.com') || source.url.includes('raw.githubusercontent.com')
      ? 'git_release_sync'
      : source.url.endsWith('.json')
        ? 'http_get_json'
        : 'http_get_normalized_html');

  const inferredCountry =
    source.countryOrJurisdiction ?? inferCountryCodeFromSource(source.sourceId, source.authorityName);

  return {
    ...source,
    countryOrJurisdiction: inferredCountry,
    sourceCategory,
    sourceLanguage: source.sourceLanguage ?? 'en',
    supportedLayers:
      source.supportedLayers && source.supportedLayers.length > 0
        ? source.supportedLayers
        : context?.layers && context.layers.length > 0
          ? context.layers
          : ['passport'],
    associatedDestinations:
      source.associatedDestinations && source.associatedDestinations.length > 0
        ? source.associatedDestinations
        : context?.destinations ?? [],
    lastSuccessfulRetrieval:
      source.lastSuccessfulRetrieval ??
      (source.status === 'active' && source.httpStatus && source.httpStatus < 400
        ? source.lastCheckedAt
        : null),
    retrievalMethod,
    reliabilityClassification,
    monitoringStatus,
    knownAccessRestrictions: source.knownAccessRestrictions ?? null,
    verificationNotes: source.verificationNotes ?? source.notes ?? null,
  };
}

function inferCategory(sourceType: RuleSourceType, authorityName: string): OfficialSourceCategory {
  const lower = authorityName.toLowerCase();
  if (sourceType === 'intergovernmental') return 'intergovernmental';
  if (sourceType === 'official_embassy' || /embassy|consulate|high commission/i.test(lower)) {
    return 'embassy_consulate';
  }
  if (sourceType === 'designated_provider') return 'designated_portal';
  if (sourceType === 'secondary_source' || sourceType === 'mit_open_dataset') {
    return 'reference_dataset';
  }
  if (/border|customs|airport|cbp|frontex|guard/i.test(lower)) return 'border_authority';
  if (/foreign affairs|external affairs|foreign ministry|ministry of foreign|\bmfa\b|state\.gov/i.test(lower)) {
    return 'foreign_ministry';
  }
  return 'immigration_authority';
}

function inferCountryCodeFromSource(sourceId: string, authorityName: string): string {
  const m = /^src_([a-z]{2})_/i.exec(sourceId);
  if (m) return m[1].toUpperCase();
  if (/schengen|european union|eur-lex|eu/i.test(authorityName)) return 'EU';
  if (/united states|cbp|travel\.state\.gov/i.test(authorityName)) return 'US';
  if (/united kingdom|ukvi|gov\.uk/i.test(authorityName)) return 'GB';
  if (/united arab emirates|icp|gdrfa/i.test(authorityName)) return 'AE';
  return 'GLOBAL';
}

/**
 * Checks whether a URL's path matches any recorded robots.txt disallow prefix.
 */
export function isPathDisallowedByRobots(urlStr: string, disallowedPaths?: string[]): boolean {
  if (!disallowedPaths || disallowedPaths.length === 0) return false;
  try {
    const parsed = new URL(urlStr);
    const reqPath = parsed.pathname || '/';
    return disallowedPaths.some((prefix) => prefix && reqPath.startsWith(prefix));
  } catch {
    return false;
  }
}

export function computeExponentialBackoffMs(failureCount: number, baseMs = 60_000): number {
  const clamped = Math.max(0, Math.min(failureCount, 8));
  return baseMs * Math.pow(2, clamped);
}
