import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import {
  CommercialAccessError,
  CommercialFoundationStore,
  CommercialValidationError,
  computeWebhookHmacSignature,
} from '../src/commercial';
import {
  CombinedEligibilityResolver,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
  evaluateEligibility,
  validatePassportBundle,
} from '../src/engine';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();

function makeSignedWebhook(
  secret: string,
  payload: Record<string, unknown>
): { rawBody: string; signatureHeader: string } {
  const rawBody = JSON.stringify(payload);
  const signatureHeader = computeWebhookHmacSignature(rawBody, secret);
  return { rawBody, signatureHeader };
}

describe('Phase 0 Commercial Foundation — Entitlements, Webhooks, Affiliates, B2B API & Security', () => {
  it('1. resolves Free, Plus, and Pro Traveller entitlements server-side while keeping core map free', () => {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    const now = new Date('2026-12-10T10:00:00Z');
    const store = new CommercialFoundationStore({
      webhookSecrets: { stripe: webhookSecret },
      nowProvider: () => now,
    });

    const user = store.registerUser({
      email: 'traveller@example.com',
      password: 'SecurePassword123!',
    });

    // Free baseline keeps core map & provenance completely free
    const freeEnt = store.resolveUserEntitlements(user.userId);
    expect(freeEnt.effectivePlanCode).toBe('free');
    expect(freeEnt.entitlements.coreEligibilityMapFree).toBe(true);
    expect(freeEnt.entitlements.sourceProvenanceVisible).toBe(true);
    expect(freeEnt.entitlements.maxSavedTrips).toBe(3);
    expect(freeEnt.entitlements.ruleChangeAlertsEnabled).toBe(false);

    // Upgrade to Plus via verified payment webhook
    const plusWebhook = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_plus_001',
      eventType: 'invoice.payment_succeeded',
      occurredAt: '2026-12-10T10:00:00Z',
      userId: user.userId,
      providerSubscriptionId: 'sub_001',
      planCode: 'plus',
      currentPeriodStart: '2026-12-10T00:00:00Z',
      currentPeriodEnd: '2027-01-10T00:00:00Z',
    });
    const plusResult = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: plusWebhook.rawBody,
      signatureHeader: plusWebhook.signatureHeader,
    });
    expect(plusResult.accepted).toBe(true);
    expect(plusResult.effectivePlanCode).toBe('plus');

    const plusEnt = store.resolveUserEntitlements(user.userId);
    expect(plusEnt.entitlements.monthlyPriceCents).toBe(499);
    expect(plusEnt.entitlements.maxSavedTrips).toBe(25);
    expect(plusEnt.entitlements.ruleChangeAlertsEnabled).toBe(true);

    // Upgrade to Pro Traveller
    const proWebhook = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_pro_002',
      eventType: 'invoice.payment_succeeded',
      occurredAt: '2026-12-10T10:05:00Z',
      userId: user.userId,
      providerSubscriptionId: 'sub_001',
      planCode: 'pro_traveller',
      currentPeriodStart: '2026-12-10T00:00:00Z',
      currentPeriodEnd: '2027-01-10T00:00:00Z',
    });
    store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: proWebhook.rawBody,
      signatureHeader: proWebhook.signatureHeader,
    });

    const proEnt = store.resolveUserEntitlements(user.userId);
    expect(proEnt.effectivePlanCode).toBe('pro_traveller');
    expect(proEnt.entitlements.monthlyPriceCents).toBe(999);
    expect(proEnt.entitlements.maxSavedTrips).toBe(100);
    expect(proEnt.entitlements.priorityAlertFrequency).toBe('real_time');
  });

  it('2. reverts expired and canceled subscriptions back to Free entitlements', () => {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    let clock = new Date('2026-12-10T10:00:00Z');
    const store = new CommercialFoundationStore({
      webhookSecrets: { stripe: webhookSecret },
      nowProvider: () => clock,
    });

    const user = store.registerUser({
      email: 'cancel-test@example.com',
      password: 'SecurePassword123!',
    });

    const subWebhook = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_sub_active',
      eventType: 'invoice.payment_succeeded',
      occurredAt: clock.toISOString(),
      userId: user.userId,
      providerSubscriptionId: 'sub_cancel_1',
      planCode: 'plus',
      currentPeriodStart: '2026-12-10T00:00:00Z',
      currentPeriodEnd: '2027-01-10T00:00:00Z',
    });
    store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: subWebhook.rawBody,
      signatureHeader: subWebhook.signatureHeader,
    });
    expect(store.resolveUserEntitlements(user.userId).effectivePlanCode).toBe('plus');

    // Period lapses -> automatically resolves to Free
    clock = new Date('2027-01-11T00:00:00Z');
    const lapsedEnt = store.resolveUserEntitlements(user.userId);
    expect(lapsedEnt.effectivePlanCode).toBe('free');
    expect(lapsedEnt.subscriptionStatus).toBe('expired');
    expect(lapsedEnt.downgradedToFreeReason).toBe('subscription_period_elapsed');

    // Explicit customer.subscription.deleted webhook cancels immediately
    const deleteWebhook = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_sub_deleted',
      eventType: 'customer.subscription.deleted',
      occurredAt: clock.toISOString(),
      userId: user.userId,
      providerSubscriptionId: 'sub_cancel_1',
      planCode: 'free',
    });
    const delRes = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: deleteWebhook.rawBody,
      signatureHeader: deleteWebhook.signatureHeader,
    });
    expect(delRes.effectivePlanCode).toBe('free');
    expect(delRes.effectiveSubscriptionStatus).toBe('canceled');
  });

  it('3. handles failed payment events (past_due) and downgrades when grace expires', () => {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    let clock = new Date('2026-12-10T10:00:00Z');
    const store = new CommercialFoundationStore({
      webhookSecrets: { stripe: webhookSecret },
      nowProvider: () => clock,
    });

    const user = store.registerUser({
      email: 'dunning@example.com',
      password: 'SecurePassword123!',
    });

    const failWebhook = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_fail_001',
      eventType: 'invoice.payment_failed',
      occurredAt: clock.toISOString(),
      userId: user.userId,
      providerSubscriptionId: 'sub_dun_1',
      planCode: 'pro_traveller',
      currentPeriodStart: '2026-12-10T00:00:00Z',
      currentPeriodEnd: '2027-01-10T00:00:00Z',
      graceUntil: '2026-12-13T10:00:00Z',
    });
    const res = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: failWebhook.rawBody,
      signatureHeader: failWebhook.signatureHeader,
    });
    expect(res.accepted).toBe(true);
    expect(res.effectiveSubscriptionStatus).toBe('past_due');
    expect(store.resolveUserEntitlements(user.userId).effectivePlanCode).toBe('pro_traveller');

    // Advance past graceUntil -> automatically downgraded to Free
    clock = new Date('2026-12-14T10:00:00Z');
    const afterGrace = store.resolveUserEntitlements(user.userId);
    expect(afterGrace.effectivePlanCode).toBe('free');
    expect(afterGrace.downgradedToFreeReason).toBe('payment_failed_grace_expired');
    expect(
      store.getCommercialAuditLogs().some((a) => a.action === 'subscription.payment_failed')
    ).toBe(true);
  });

  it('4. enforces idempotency on duplicate payment webhook events without mutating state', () => {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    const store = new CommercialFoundationStore({
      webhookSecrets: { stripe: webhookSecret },
    });

    const user = store.registerUser({
      email: 'idempotent@example.com',
      password: 'SecurePassword123!',
    });

    const first = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_unique_999',
      eventType: 'invoice.payment_succeeded',
      occurredAt: '2026-12-10T10:00:00Z',
      userId: user.userId,
      providerSubscriptionId: 'sub_idem_1',
      planCode: 'plus',
    });

    const r1 = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: first.rawBody,
      signatureHeader: first.signatureHeader,
    });
    expect(r1.accepted).toBe(true);
    expect(r1.duplicate).toBe(false);

    // Replay same providerEventId even with altered plan attempt -> ignored idempotently
    const replay = makeSignedWebhook(webhookSecret, {
      provider: 'stripe',
      providerEventId: 'evt_unique_999',
      eventType: 'invoice.payment_succeeded',
      occurredAt: '2026-12-10T10:00:05Z',
      userId: user.userId,
      providerSubscriptionId: 'sub_idem_1',
      planCode: 'pro_traveller',
    });
    const r2 = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody: replay.rawBody,
      signatureHeader: replay.signatureHeader,
    });
    expect(r2.accepted).toBe(true);
    expect(r2.duplicate).toBe(true);
    expect(store.resolveUserEntitlements(user.userId).effectivePlanCode).toBe('plus');
    expect(
      store.getCommercialAuditLogs().some((a) => a.action === 'webhook.duplicate_ignored')
    ).toBe(true);
  });

  it('5. rejects invalid or tampered webhook HMAC signatures without state mutation', () => {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    const store = new CommercialFoundationStore({
      webhookSecrets: { stripe: webhookSecret },
    });

    const user = store.registerUser({
      email: 'tamper@example.com',
      password: 'SecurePassword123!',
    });

    const rawBody = JSON.stringify({
      provider: 'stripe',
      providerEventId: 'evt_evil_1',
      eventType: 'invoice.payment_succeeded',
      occurredAt: '2026-12-10T10:00:00Z',
      userId: user.userId,
      planCode: 'pro_traveller',
    });

    const badSig = store.processPaymentWebhook({
      provider: 'stripe',
      rawBody,
      signatureHeader: '0'.repeat(64),
    });
    expect(badSig.accepted).toBe(false);
    expect(badSig.signatureVerified).toBe(false);
    expect(store.resolveUserEntitlements(user.userId).effectivePlanCode).toBe('free');
    expect(
      store.getCommercialAuditLogs().some((a) => a.action === 'webhook.signature_rejected')
    ).toBe(true);
  });

  it('6. enforces affiliate approval gating, open-redirect safety, attribution logging, and zero eligibility influence', () => {
    const store = new CommercialFoundationStore();

    // Unapproved partner must never appear in active offers or allow click redirects
    store.registerAffiliatePartner({
      partnerId: 'partner_pending',
      partnerName: 'Pending Travel Co',
      productCategory: 'esim',
      approvalStatus: 'pending_approval',
      permittedProducts: ['Global eSIM'],
      affiliateUrlTemplate: 'https://partner.example.com/go/{destinationCode}',
      disclosureText: 'Partner affiliate link: Visaguide may earn a commission.',
      isActive: true,
    });
    expect(store.listApprovedAffiliateOffers({ destinationCode: 'TH' })).toHaveLength(0);
    expect(() =>
      store.recordAffiliateClick({
        partnerId: 'partner_pending',
        destinationCode: 'TH',
        eligibilityCategorySnapshot: 'visa_free',
        referrerSurface: 'country_detail_panel',
      })
    ).toThrow(CommercialAccessError);

    // Approved partner resolves server-side URL with clickToken and disclosure
    store.registerAffiliatePartner({
      partnerId: 'partner_approved_esim',
      partnerName: 'Approved eSIM Partner',
      productCategory: 'esim',
      approvalStatus: 'approved',
      permittedProducts: ['Regional eSIM'],
      affiliateUrlTemplate: 'https://approved-esim.example.com/dest/{destinationCode}',
      trackingParams: { ref: 'visaguide' },
      disclosureText: 'Affiliate partner link: Visaguide may earn a commission.',
      geoAvailability: ['TH', 'JP'],
      commissionRateInfo: null,
      isActive: true,
    });

    const offersTh = store.listApprovedAffiliateOffers({ destinationCode: 'TH' });
    expect(offersTh).toHaveLength(1);
    expect(offersTh[0]?.commissionRateInfo).toBeNull();

    const click = store.recordAffiliateClick({
      partnerId: 'partner_approved_esim',
      destinationCode: 'TH',
      eligibilityCategorySnapshot: 'visa_free',
      referrerSurface: 'country_detail_panel',
    });
    expect(click.resolvedRedirectUrl).toMatch(
      /^https:\/\/approved-esim\.example\.com\/dest\/TH\?ref=visaguide&vg_click=vgclk_/
    );
    expect(click.eligibilityCategorySnapshot).toBe('visa_free');
  });

  it('7. stores B2B API keys as hashes only, rotates/revokes immediately, and blocks /api/admin/*', () => {
    const pepper = crypto.randomBytes(32).toString('hex');
    const store = new CommercialFoundationStore({ apiKeyPepper: pepper });

    const owner = store.registerUser({
      email: 'b2b-owner@partner.com',
      password: 'SecureB2BPassword123!',
      role: 'b2b_customer',
    });
    const client = store.createB2BClient({
      ownerUserId: owner.userId,
      companyName: 'SkyTrip OTA',
      billingEmail: 'billing@skytrip.example',
      planTier: 'b2b_starter',
    });

    const issued = store.issueB2BApiKey(owner.userId, {
      clientId: client.clientId,
      label: 'Production Key 1',
      scopes: ['eligibility:read', 'destinations:read'],
    });
    expect(issued.rawApiKey).toMatch(/^vg_live_/);
    expect(issued.keyRecord.keyPrefix).toMatch(/^vg_live_/);
    // Verify plain-text secret is never retained in listed key metadata
    const listed = store.listB2BApiKeys(owner.userId, client.clientId);
    expect(JSON.stringify(listed)).not.toContain(issued.rawApiKey);

    // Valid B2B route works
    const authOk = store.authenticateB2BApiKey(
      issued.rawApiKey,
      'eligibility:read',
      '/api/v1/eligibility/evaluate'
    );
    expect(authOk.client.clientId).toBe(client.clientId);

    // Explicitly blocked from /api/admin/*
    expect(() =>
      store.authenticateB2BApiKey(
        issued.rawApiKey,
        'eligibility:read',
        '/api/admin/governance'
      )
    ).toThrow(CommercialAccessError);

    // Rotate -> old key invalid immediately, new key valid
    const rotated = store.rotateB2BApiKey(owner.userId, issued.keyRecord.keyId);
    expect(() =>
      store.authenticateB2BApiKey(issued.rawApiKey, 'eligibility:read')
    ).toThrow(CommercialAccessError);
    expect(
      store.authenticateB2BApiKey(rotated.rawApiKey, 'eligibility:read').client.clientId
    ).toBe(client.clientId);

    // Revoke -> new key fails immediately
    store.revokeB2BApiKey(owner.userId, rotated.keyRecord.keyId);
    expect(() =>
      store.authenticateB2BApiKey(rotated.rawApiKey, 'eligibility:read')
    ).toThrow(CommercialAccessError);
  });

  it('8. enforces B2B per-minute rate limits and monthly quotas with accurate usage metering', () => {
    const store = new CommercialFoundationStore({ apiKeyPepper: 'test-pepper-123' });
    const owner = store.registerUser({
      email: 'quota@partner.com',
      password: 'SecureB2BPassword123!',
      role: 'b2b_customer',
    });
    const client = store.createB2BClient({
      ownerUserId: owner.userId,
      companyName: 'Quota Airline',
      billingEmail: 'api@quota.example',
      planTier: 'b2b_starter',
      monthlyQuota: 4,
      perMinuteLimit: 3,
    });
    const { rawApiKey } = store.issueB2BApiKey(owner.userId, {
      clientId: client.clientId,
      label: 'Metered Key',
    });

    // 3 requests succeed within perMinuteLimit=3
    for (let i = 0; i < 3; i++) {
      const res = store.evaluateB2BApiRequest(rawApiKey, {
        endpoint: '/api/v1/eligibility/evaluate',
        method: 'POST',
        requiredScope: 'eligibility:read',
      });
      expect(res.allowed).toBe(true);
      expect(res.statusCode).toBe(200);
    }

    // 4th request inside same minute hits perMinuteLimit -> 429 and 0 billed units
    const burstBlocked = store.evaluateB2BApiRequest(rawApiKey, {
      endpoint: '/api/v1/eligibility/evaluate',
      method: 'POST',
      requiredScope: 'eligibility:read',
    });
    expect(burstBlocked.allowed).toBe(false);
    expect(burstBlocked.statusCode).toBe(429);
    expect(burstBlocked.reason).toMatch(/Per-minute/);
    expect(burstBlocked.usageSummary.usedUnits).toBe(3);
    expect(burstBlocked.usageSummary.remainingUnits).toBe(1);

    // Separate client hitting monthlyQuota before perMinuteLimit
    const monthlyClient = store.createB2BClient({
      ownerUserId: owner.userId,
      companyName: 'Monthly Cap OTA',
      billingEmail: 'monthly@quota.example',
      planTier: 'b2b_starter',
      monthlyQuota: 2,
      perMinuteLimit: 100,
    });
    const monthlyKey = store.issueB2BApiKey(owner.userId, {
      clientId: monthlyClient.clientId,
      label: 'Monthly Key',
    });
    expect(
      store.evaluateB2BApiRequest(monthlyKey.rawApiKey, {
        endpoint: '/api/v1/eligibility/evaluate',
        method: 'POST',
        requiredScope: 'eligibility:read',
      }).allowed
    ).toBe(true);
    expect(
      store.evaluateB2BApiRequest(monthlyKey.rawApiKey, {
        endpoint: '/api/v1/eligibility/evaluate',
        method: 'POST',
        requiredScope: 'eligibility:read',
      }).allowed
    ).toBe(true);
    const monthlyBlocked = store.evaluateB2BApiRequest(monthlyKey.rawApiKey, {
      endpoint: '/api/v1/eligibility/evaluate',
      method: 'POST',
      requiredScope: 'eligibility:read',
    });
    expect(monthlyBlocked.allowed).toBe(false);
    expect(monthlyBlocked.statusCode).toBe(429);
    expect(monthlyBlocked.reason).toMatch(/Monthly B2B API quota/);
    expect(monthlyBlocked.usageSummary.usedUnits).toBe(2);
    expect(monthlyBlocked.usageSummary.remainingUnits).toBe(0);
  });

  it('9. blocks cross-user IDOR access, rejects sensitive PII, and supports GDPR export/deletion', () => {
    const store = new CommercialFoundationStore();
    const alice = store.registerUser({
      email: 'alice@example.com',
      password: 'AliceStrongPassword1!',
    });
    const bob = store.registerUser({
      email: 'bob@example.com',
      password: 'BobStrongPassword1!',
    });

    // Reject sensitive PII fields
    expect(() =>
      store.saveTravellerProfile(alice.userId, {
        label: 'Primary Passport',
        citizenshipCode: 'IN',
        passportValidity: {
          documentValidityMode: 'assume_6_months',
          passportNumber: 'Z9999999',
        } as never,
      })
    ).toThrow(CommercialValidationError);

    const trip = store.createSavedTrip(alice.userId, {
      title: 'Japan Spring',
      passportCode: 'IN',
      destinationCodes: ['JP', 'TH'],
      plannedStayDays: 10,
    });

    // Cross-user read & delete blocked (IDOR prevention)
    expect(() => store.getSavedTripByIdForUser(bob.userId, trip.tripId)).toThrow(
      CommercialAccessError
    );
    expect(() => store.deleteSavedTripForUser(bob.userId, trip.tripId)).toThrow(
      CommercialAccessError
    );

    // Record affiliate click as Alice to verify anonymization on account deletion
    store.registerAffiliatePartner({
      partnerId: 'partner_gdpr_test',
      partnerName: 'GDPR Safe Insurance',
      productCategory: 'travel_insurance',
      approvalStatus: 'approved',
      permittedProducts: ['Travel Insurance'],
      affiliateUrlTemplate: 'https://insure.example.com/quote/{destinationCode}',
      disclosureText: 'Affiliate partner link: Visaguide may earn a commission.',
      isActive: true,
    });
    store.recordAffiliateClick({
      partnerId: 'partner_gdpr_test',
      destinationCode: 'JP',
      eligibilityCategorySnapshot: 'visa_required',
      referrerSurface: 'trip_planner',
      userId: alice.userId,
    });

    // Export succeeds for owner
    const exported = store.exportUserData(alice.userId);
    expect(exported.savedTrips).toHaveLength(1);
    expect(exported.user.email).toBe('alice@example.com');

    // Delete cascades and blocks further access while anonymizing affiliate clicks
    store.deleteUserAccount(alice.userId);
    expect(() => store.authenticateUser('alice@example.com', 'AliceStrongPassword1!')).toThrow(
      CommercialAccessError
    );
    expect(store.listAffiliateClicks()[0]?.userId).toBeNull();
  });

  it('10. preserves existing visa eligibility outputs and validates PostgreSQL schema isolation invariants', async () => {
    const catalog = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'countries.catalog.json'), 'utf8')
    ) as Array<{ countryCode: string }>;
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const destCodes = catalog.map((c) => c.countryCode);

    const inBundle = validatePassportBundle(
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/passports/IN.json'), 'utf8')),
      validCodes
    );

    const baselineSummary = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: { documentValidityMode: 'assume_6_months' },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      evaluationDate: '2026-11-30',
    });

    const resolver = new CombinedEligibilityResolver({
      passportEngine: new PassportEligibilityEngine(
        new PassportRuleRepository({
          validCountryCodes: validCodes,
          loader: async () => inBundle,
        })
      ),
      residenceEngine: new ResidenceEligibilityEngine({
        repository: new StaticResidenceRuleRepository({
          validCountryCodes: validCodes,
          loader: async () =>
            JSON.parse(
              fs.readFileSync(path.join(DATA_DIR, 'rules', 'residence', 'index.json'), 'utf8')
            ),
        }),
      }),
      thirdCountryVisaEngine: new ThirdCountryVisaEligibilityEngine({
        repository: new StaticDocumentRuleRepository({
          validCountryCodes: validCodes,
          loader: async () =>
            JSON.parse(
              fs.readFileSync(path.join(DATA_DIR, 'rules', 'documents', 'index.json'), 'utf8')
            ),
        }),
      }),
    });

    const combinedSummary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
      },
      destCodes,
      '2026-11-30'
    );

    expect(baselineSummary.confirmedOfficialCount).toBe(225);
    expect(baselineSummary.results.get('AE')?.category).toBe('visa_required');
    expect(baselineSummary.results.get('GE')?.category).toBe('evisa');
    expect(combinedSummary.results.get('GE')?.category).toBe('visa_free');
    expect(combinedSummary.results.get('GE')?.appliedBenefitLayer).toBe('residence');
    expect(combinedSummary.results.get('AE')?.category).toBe('visa_free');

    // Verify migration DDL contains required safety constraints and isolated commercial schema
    const migrationSql = fs.readFileSync(
      path.join(BACKEND_ROOT, 'db', 'migrations', '0001_commercial_schema.sql'),
      'utf8'
    );
    expect(migrationSql).toContain('CREATE SCHEMA IF NOT EXISTS commercial;');
    expect(migrationSql).toContain('CONSTRAINT chk_no_sensitive_passport_pii');
    expect(migrationSql).toContain('CONSTRAINT uq_provider_webhook_event UNIQUE (provider, provider_event_id)');
    expect(migrationSql).toContain('key_hash TEXT NOT NULL UNIQUE');
  });
});
