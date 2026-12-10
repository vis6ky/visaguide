import crypto from 'node:crypto';
import Stripe from 'stripe';
import { z } from 'zod';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  type CommercialAuditAction,
  type PaymentWebhookProcessResult,
  type SubscriptionPlanCode,
  type SubscriptionStatus,
} from '@visaguide/shared-types';
import { CommercialAccessError, CommercialValidationError } from './commercialStore.ts';
import type { PostgresCommercialRepository } from './postgresCommercialRepository.ts';

export class StripeLiveModeForbiddenError extends Error {
  readonly statusCode = 500;
  constructor(message: string) {
    super(message);
    this.name = 'StripeLiveModeForbiddenError';
  }
}

export function assertStripeTestModeKey(secretKey: string | undefined): void {
  if (!secretKey) return;
  const trimmed = secretKey.trim();
  if (/^(sk|rk)_live_/i.test(trimmed)) {
    throw new StripeLiveModeForbiddenError(
      'Live Stripe keys (sk_live_/rk_live_) are strictly forbidden in Phase 1 staging.'
    );
  }
  if (!/^(sk|rk)_test_/i.test(trimmed)) {
    throw new StripeLiveModeForbiddenError(
      'STRIPE_SECRET_KEY must be a Stripe test-mode key (sk_test_*).'
    );
  }
}

function validateAllowedRedirectUrl(candidateUrl: string, allowedOrigins: readonly string[]): string {
  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    throw new CommercialValidationError('Invalid redirect URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new CommercialValidationError('Unsupported redirect URL protocol.');
  }
  if (allowedOrigins.length > 0 && !allowedOrigins.includes(parsed.origin)) {
    throw new CommercialAccessError('Redirect URL origin is not allowlisted.', 403);
  }
  return parsed.toString();
}

const CheckoutRequestSchema = z.object({
  userId: z.string().uuid(),
  userEmail: z.string().email(),
  planCode: z.enum(['plus', 'pro_traveller']),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});

const PortalRequestSchema = z.object({
  userId: z.string().uuid(),
  returnUrl: z.string().url(),
});

export interface StripeBillingServiceOptions {
  repository: PostgresCommercialRepository;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  allowedRedirectOrigins?: readonly string[];
  plusTestPriceId?: string;
  proTestPriceId?: string;
  stripeClient?: Stripe;
}

export class StripeTestModeBillingService {
  private readonly repo: PostgresCommercialRepository;
  private readonly stripe: Stripe;
  private readonly hasRealTestApiKey: boolean;
  private readonly webhookSecret: string | undefined;
  private readonly allowedRedirectOrigins: readonly string[];
  private readonly testPriceIds: Record<'plus' | 'pro_traveller', string | undefined>;

  constructor(options: StripeBillingServiceOptions) {
    this.repo = options.repository;
    const rawKey = options.stripeSecretKey ?? process.env['STRIPE_SECRET_KEY'];
    assertStripeTestModeKey(rawKey);
    this.hasRealTestApiKey = Boolean(rawKey && /^(sk|rk)_test_/i.test(rawKey.trim()));
    // Note: Stripe SDK instance is used both for official webhook signature construction/verification
    // and live Stripe test-mode API calls when STRIPE_SECRET_KEY (sk_test_*) is configured.
    this.stripe =
      options.stripeClient ??
      new Stripe(rawKey?.trim() || 'sk_test_placeholder_for_offline_webhook_verification', {
        maxNetworkRetries: 1,
        timeout: 10_000,
      });
    this.webhookSecret = options.stripeWebhookSecret ?? process.env['STRIPE_WEBHOOK_SECRET'];
    this.allowedRedirectOrigins =
      options.allowedRedirectOrigins ??
      (process.env['CORS_ALLOWED_ORIGINS'] ?? 'https://visaguide.vis6ky.com,http://localhost:3000')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    this.testPriceIds = {
      plus: options.plusTestPriceId ?? process.env['STRIPE_TEST_PRICE_PLUS'],
      pro_traveller: options.proTestPriceId ?? process.env['STRIPE_TEST_PRICE_PRO'],
    };
  }

  getStripeSdk(): Stripe {
    return this.stripe;
  }

  async createTestCheckoutSession(input: {
    userId: string;
    userEmail: string;
    planCode: 'plus' | 'pro_traveller';
    successUrl: string;
    cancelUrl: string;
  }): Promise<{
    mode: 'stripe_test_api' | 'stripe_test_simulated';
    sessionId: string;
    checkoutUrl: string;
    planCode: 'plus' | 'pro_traveller';
    monthlyPriceCents: number;
    currency: 'USD';
  }> {
    const parsed = CheckoutRequestSchema.parse(input);
    const safeSuccess = validateAllowedRedirectUrl(parsed.successUrl, this.allowedRedirectOrigins);
    const safeCancel = validateAllowedRedirectUrl(parsed.cancelUrl, this.allowedRedirectOrigins);
    const plan = SUBSCRIPTION_PLAN_CATALOG[parsed.planCode];
    const configuredPriceId = this.testPriceIds[parsed.planCode];

    if (this.hasRealTestApiKey) {
      const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = configuredPriceId
        ? { price: configuredPriceId, quantity: 1 }
        : {
            price_data: {
              currency: 'usd',
              product_data: {
                name: `Visaguide ${plan.displayName} (Test Mode)`,
              },
              unit_amount: plan.monthlyPriceCents,
              recurring: { interval: 'month' },
            },
            quantity: 1,
          };

      const session = await this.stripe.checkout.sessions.create({
        mode: 'subscription',
        customer_email: parsed.userEmail,
        client_reference_id: parsed.userId,
        line_items: [lineItem],
        success_url: safeSuccess,
        cancel_url: safeCancel,
        metadata: {
          userId: parsed.userId,
          planCode: parsed.planCode,
          environment: 'staging',
        },
        subscription_data: {
          metadata: {
            userId: parsed.userId,
            planCode: parsed.planCode,
          },
        },
      });

      return {
        mode: 'stripe_test_api',
        sessionId: session.id,
        checkoutUrl: session.url ?? safeSuccess,
        planCode: parsed.planCode,
        monthlyPriceCents: plan.monthlyPriceCents,
        currency: 'USD',
      };
    }

    const simulatedId = `cs_test_${crypto.randomBytes(12).toString('hex')}`;
    return {
      mode: 'stripe_test_simulated',
      sessionId: simulatedId,
      checkoutUrl: `https://checkout.stripe.com/c/pay/${simulatedId}#staging_test_mode`,
      planCode: parsed.planCode,
      monthlyPriceCents: plan.monthlyPriceCents,
      currency: 'USD',
    };
  }

  async createTestCustomerPortalSession(input: {
    userId: string;
    returnUrl: string;
  }): Promise<{
    mode: 'stripe_test_api' | 'stripe_test_simulated';
    portalSessionId: string;
    portalUrl: string;
  }> {
    const parsed = PortalRequestSchema.parse(input);
    const safeReturn = validateAllowedRedirectUrl(parsed.returnUrl, this.allowedRedirectOrigins);
    const existingSub = await this.repo.getLatestSubscriptionForUser(parsed.userId);
    if (!existingSub?.providerCustomerId) {
      throw new CommercialValidationError(
        'No Stripe customer record is associated with this account yet.'
      );
    }

    if (this.hasRealTestApiKey) {
      const portal = await this.stripe.billingPortal.sessions.create({
        customer: existingSub.providerCustomerId,
        return_url: safeReturn,
      });
      return {
        mode: 'stripe_test_api',
        portalSessionId: portal.id,
        portalUrl: portal.url,
      };
    }

    const portalId = `bps_test_${crypto.randomBytes(10).toString('hex')}`;
    return {
      mode: 'stripe_test_simulated',
      portalSessionId: portalId,
      portalUrl: `https://billing.stripe.com/p/session/${portalId}`,
    };
  }

  /**
   * Verifies Stripe raw-body HMAC signature (`Stripe-Signature`) strictly before parsing JSON
   * or applying idempotent subscription state updates in PostgreSQL.
   */
  async processStripeWebhook(input: {
    rawBody: Buffer;
    signatureHeader: string | undefined;
  }): Promise<PaymentWebhookProcessResult> {
    if (!this.webhookSecret) {
      throw new CommercialAccessError('Stripe webhook secret is not configured.', 503);
    }
    if (!Buffer.isBuffer(input.rawBody)) {
      throw new CommercialValidationError('Webhook handler requires unparsed raw body Buffer.');
    }

    const payloadSha256 = crypto.createHash('sha256').update(input.rawBody).digest('hex');

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        input.rawBody,
        input.signatureHeader ?? '',
        this.webhookSecret,
        300
      );
    } catch {
      await this.repo.recordAudit({
        actorType: 'webhook',
        actorId: 'stripe',
        action: 'webhook.signature_rejected',
        targetType: 'payment_webhook',
        targetId: payloadSha256,
        metadata: { reason: 'stripe_construct_event_failed' },
      });
      return {
        accepted: false,
        duplicate: false,
        signatureVerified: false,
        providerEventId: 'untrusted',
        effectiveSubscriptionStatus: null,
        effectivePlanCode: null,
        reason: 'Invalid Stripe webhook signature.',
      };
    }

    // Reject accidental live-mode webhook payloads on staging
    if (event.livemode === true) {
      await this.repo.recordAudit({
        actorType: 'webhook',
        actorId: 'stripe',
        action: 'webhook.signature_rejected',
        targetType: 'payment_webhook',
        targetId: event.id,
        metadata: { reason: 'livemode_event_rejected_in_staging' },
      });
      return {
        accepted: false,
        duplicate: false,
        signatureVerified: true,
        providerEventId: event.id,
        effectiveSubscriptionStatus: null,
        effectivePlanCode: null,
        reason: 'Live Stripe events (livemode=true) are rejected in staging.',
      };
    }

    const obj = event.data.object as unknown as Record<string, unknown>;
    const metadata = (obj['metadata'] as Record<string, string> | undefined) ?? {};
    const userId =
      metadata['userId'] ??
      (typeof obj['client_reference_id'] === 'string' ? obj['client_reference_id'] : undefined);

    if (!userId) {
      throw new CommercialValidationError(
        `Stripe event ${event.id} (${event.type}) missing required userId metadata.`
      );
    }

    const planCandidate = metadata['planCode'] as SubscriptionPlanCode | undefined;
    const planCode: SubscriptionPlanCode =
      planCandidate === 'plus' || planCandidate === 'pro_traveller' || planCandidate === 'free'
        ? planCandidate
        : 'plus';

    const providerCustomerId =
      typeof obj['customer'] === 'string' ? obj['customer'] : null;
    const providerSubscriptionId =
      typeof obj['subscription'] === 'string'
        ? obj['subscription']
        : event.type.startsWith('customer.subscription.') && typeof obj['id'] === 'string'
          ? obj['id']
          : null;

    const nowMs = Date.now();
    const periodStartUnix =
      typeof obj['current_period_start'] === 'number'
        ? obj['current_period_start'] * 1000
        : nowMs;
    const periodEndUnix =
      typeof obj['current_period_end'] === 'number'
        ? obj['current_period_end'] * 1000
        : nowMs + 30 * 24 * 60 * 60 * 1000;

    let status: SubscriptionStatus = 'active';
    let resolvedPlan: SubscriptionPlanCode = planCode;
    let cancelAtPeriodEnd = Boolean(obj['cancel_at_period_end']);
    let graceUntil: Date | null = null;
    let refundedAt: Date | null = null;
    let auditAction: CommercialAuditAction = 'subscription.updated';

    switch (event.type) {
      case 'checkout.session.completed':
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
        status = 'active';
        cancelAtPeriodEnd = false;
        graceUntil = null;
        auditAction = 'subscription.updated';
        break;
      case 'invoice.payment_failed':
        status = 'past_due';
        graceUntil =
          typeof metadata['graceUntil'] === 'string'
            ? new Date(metadata['graceUntil'])
            : new Date(nowMs + 3 * 24 * 60 * 60 * 1000);
        auditAction = 'subscription.payment_failed';
        break;
      case 'customer.subscription.updated': {
        const rawStatus = typeof obj['status'] === 'string' ? obj['status'] : 'active';
        if (
          rawStatus === 'active' ||
          rawStatus === 'past_due' ||
          rawStatus === 'canceled' ||
          rawStatus === 'incomplete'
        ) {
          status = rawStatus;
        } else if (rawStatus === 'unpaid') {
          status = 'past_due';
        } else {
          status = 'expired';
        }
        auditAction = 'subscription.updated';
        break;
      }
      case 'customer.subscription.deleted':
        status = 'canceled';
        resolvedPlan = 'free';
        cancelAtPeriodEnd = false;
        auditAction = 'subscription.canceled';
        break;
      case 'charge.refunded':
        status = 'canceled';
        resolvedPlan = 'free';
        cancelAtPeriodEnd = false;
        refundedAt = new Date();
        auditAction = 'subscription.canceled';
        break;
      default:
        return {
          accepted: true,
          duplicate: false,
          signatureVerified: true,
          providerEventId: event.id,
          effectiveSubscriptionStatus: null,
          effectivePlanCode: null,
          reason: `Unhandled Stripe event type "${event.type}" ignored safely.`,
        };
    }

    const persisted = await this.repo.upsertSubscriptionFromWebhook({
      provider: 'stripe',
      providerEventId: event.id,
      eventType: event.type,
      payloadSha256,
      userId,
      planCode: resolvedPlan,
      status,
      providerCustomerId,
      providerSubscriptionId,
      currentPeriodStart: new Date(periodStartUnix),
      currentPeriodEnd: new Date(periodEndUnix),
      cancelAtPeriodEnd,
      graceUntil,
      lastInvoiceId: typeof obj['invoice'] === 'string' ? obj['invoice'] : null,
      refundedAt,
      auditAction,
    });

    const entitlements = await this.repo.resolveUserEntitlements(userId);
    return {
      accepted: true,
      duplicate: persisted.duplicate,
      signatureVerified: true,
      providerEventId: event.id,
      effectiveSubscriptionStatus:
        entitlements.subscriptionStatus === 'none' ? null : entitlements.subscriptionStatus,
      effectivePlanCode: entitlements.effectivePlanCode,
      reason: persisted.duplicate
        ? 'Duplicate Stripe webhook event ignored idempotently.'
        : `Stripe event ${event.type} processed.`,
    };
  }
}
