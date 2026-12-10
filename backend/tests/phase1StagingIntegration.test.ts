import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, hasSqlConnectionConfig, pool } from '../../src/db/index.ts';
import {
  affiliateClicks,
  affiliatePartners,
  b2bApiKeys,
  b2bClients,
  commercialAuditLogs,
  commercialUsers,
  paymentWebhookEvents,
  savedTrips,
  subscriptionPlans,
  travellerProfiles,
  userSubscriptions,
} from '../../src/db/schema.ts';
import { createGovernanceApp } from '../src/app.ts';
import {
  CommercialValidationError,
  PostgresCommercialRepository,
  StagingSessionTokenService,
  StripeLiveModeForbiddenError,
  StripeTestModeBillingService,
  assertStripeTestModeKey,
} from '../src/commercial/index.ts';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths.ts';
import { VisaGovernanceStore } from '../src/governance/governanceStore.ts';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();

async function sendRawHttp(
  server: http.Server,
  method: string,
  reqPath: string,
  rawBody?: string,
  headers: Record<string, string> = {}
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  raw: string;
  json: Record<string, unknown>;
}> {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server is not bound to TCP port');
  }
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers: {
          ...(rawBody !== undefined
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(rawBody).toString(),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
          } catch {
            parsed = {};
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            raw,
            json: parsed,
          });
        });
      }
    );
    req.on('error', reject);
    if (rawBody !== undefined) req.write(rawBody);
    req.end();
  });
}

describe.skipIf(!hasSqlConnectionConfig())(
  'Commercial Phase 1 — Live Staging Cloud SQL PostgreSQL, Stripe Test Mode & Security',
  () => {
    const webhookSecret = `whsec_test_${crypto.randomBytes(16).toString('hex')}`;
    const apiKeyPepper = crypto.randomBytes(32).toString('hex');
    const sessionSecret = crypto.randomBytes(32).toString('hex');
    const runTag = crypto.randomBytes(4).toString('hex');

    let repo: PostgresCommercialRepository;
    let billingService: StripeTestModeBillingService;
    let sessionAuth: StagingSessionTokenService;
    let tmpDir: string;
    let server: http.Server;

    const createdUserIds: string[] = [];
    const createdEventIds: string[] = [];
    const createdPartnerIds: string[] = [];

    beforeAll(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-phase1-staging-'));
      const store = new VisaGovernanceStore({
        rootDir: BACKEND_ROOT,
        dataDir: DATA_DIR,
        governanceFilePath: path.join(tmpDir, 'governance.json'),
        authFilePath: path.join(tmpDir, 'auth.json'),
      });

      repo = new PostgresCommercialRepository({ apiKeyPepper });
      await repo.seedSubscriptionPlans({
        plus: 'price_test_plus_499',
        pro_traveller: 'price_test_pro_999',
      });

      billingService = new StripeTestModeBillingService({
        repository: repo,
        stripeWebhookSecret: webhookSecret,
        allowedRedirectOrigins: ['https://visaguide.vis6ky.com'],
        plusTestPriceId: 'price_test_plus_499',
        proTestPriceId: 'price_test_pro_999',
      });
      sessionAuth = new StagingSessionTokenService(sessionSecret);

      const app = createGovernanceApp(store, {
        commercial: {
          repository: repo,
          billingService,
          sessionAuth,
        },
      });
      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      if (createdEventIds.length > 0) {
        await db
          .delete(paymentWebhookEvents)
          .where(inArray(paymentWebhookEvents.providerEventId, createdEventIds));
      }
      if (createdPartnerIds.length > 0) {
        await db
          .delete(affiliatePartners)
          .where(inArray(affiliatePartners.partnerId, createdPartnerIds));
      }
      if (createdUserIds.length > 0) {
        await db
          .delete(commercialUsers)
          .where(inArray(commercialUsers.userId, createdUserIds));
        await db
          .delete(commercialAuditLogs)
          .where(inArray(commercialAuditLogs.actorId, createdUserIds));
      }
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    function signStripeEvent(eventPayload: Record<string, unknown>): {
      rawBody: string;
      signature: string;
    } {
      const eventId = String(eventPayload['id']);
      createdEventIds.push(eventId);
      const rawBody = JSON.stringify(eventPayload);
      const signature = billingService.getStripeSdk().webhooks.generateTestHeaderString({
        payload: rawBody,
        secret: webhookSecret,
      });
      return { rawBody, signature };
    }

    it('1. validates staging PostgreSQL tables, indexes, seeded plans, and strict PII DB CHECK constraints', async () => {
      const plans = await db.select().from(subscriptionPlans);
      expect(plans.map((p) => p.planCode).sort()).toEqual(['free', 'plus', 'pro_traveller']);
      const plusPlan = plans.find((p) => p.planCode === 'plus');
      expect(plusPlan?.monthlyPriceCents).toBe(499);
      const proPlan = plans.find((p) => p.planCode === 'pro_traveller');
      expect(proPlan?.monthlyPriceCents).toBe(999);

      const indexRows = await pool.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%commercial%'`
      );
      expect(indexRows.rows.length).toBeGreaterThanOrEqual(10);

      // Verify DB-level CHECK constraint blocks sensitive PII even if app layer were bypassed
      const testUser = await repo.registerUser({
        email: `pii-check-${runTag}@example.com`,
        password: 'StagingPassword123!',
      });
      createdUserIds.push(testUser.userId);

      await expect(
        db.insert(travellerProfiles).values({
          profileId: crypto.randomUUID(),
          userId: testUser.userId,
          label: 'Direct SQL Attempt',
          citizenshipCode: 'IN',
          passportValidityJson: { passportNumber: 'X1234567' },
        })
      ).rejects.toThrow();

      // Verify application layer PII guard also throws CommercialValidationError
      await expect(
        repo.saveTravellerProfile(testUser.userId, {
          label: 'App Guard Attempt',
          citizenshipCode: 'IN',
          passportValidity: { passportScan: 'base64...' } as never,
        })
      ).rejects.toThrow(CommercialValidationError);
    });

    it('2. executes full Stripe test-mode lifecycle (checkout, portal, activation, renewal, failure, cancellation, refund, replay, invalid sig)', async () => {
      // Live Stripe keys MUST be rejected
      expect(() => assertStripeTestModeKey('sk_live_51FakeLiveKey')).toThrow(
        StripeLiveModeForbiddenError
      );

      const regRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `billing-${runTag}@example.com`,
          password: 'BillingUserPass123!',
        })
      );
      expect(regRes.status).toBe(201);
      const token = String(regRes.json.token);
      const userId = String((regRes.json.user as { userId: string }).userId);
      createdUserIds.push(userId);
      const authHeaders = { Authorization: `Bearer ${token}` };

      // Open redirect URL outside allowlist MUST be rejected
      const evilCheckout = await sendRawHttp(
        server,
        'POST',
        '/api/billing/checkout-session',
        JSON.stringify({
          planCode: 'plus',
          successUrl: 'https://evil.example.com/steal',
          cancelUrl: 'https://visaguide.vis6ky.com/cancel',
        }),
        authHeaders
      );
      expect(evilCheckout.status).toBe(403);

      // Valid test checkout session
      const checkoutRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/checkout-session',
        JSON.stringify({
          planCode: 'plus',
          successUrl: 'https://visaguide.vis6ky.com/billing/success',
          cancelUrl: 'https://visaguide.vis6ky.com/billing/cancel',
        }),
        authHeaders
      );
      expect(checkoutRes.status).toBe(201);
      expect(String(checkoutRes.json.sessionId)).toMatch(/^cs_test_/);

      // Invalid Stripe webhook signature -> HTTP 401 and user remains free
      const badWebhook = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        JSON.stringify({
          id: `evt_bad_${runTag}`,
          object: 'event',
          type: 'checkout.session.completed',
          livemode: false,
          data: { object: { metadata: { userId, planCode: 'pro_traveller' } } },
        }),
        { 'Stripe-Signature': 't=12345,v1=deadbeef' }
      );
      expect(badWebhook.status).toBe(401);

      const subFree = await sendRawHttp(
        server,
        'GET',
        '/api/billing/subscription',
        undefined,
        authHeaders
      );
      expect(
        (subFree.json.entitlements as { effectivePlanCode: string }).effectivePlanCode
      ).toBe('free');

      // 1) Activation via signed checkout.session.completed
      const nowSec = Math.floor(Date.now() / 1000);
      const activateEvt = signStripeEvent({
        id: `evt_act_${runTag}`,
        object: 'event',
        type: 'checkout.session.completed',
        livemode: false,
        data: {
          object: {
            id: `cs_test_${runTag}`,
            customer: `cus_test_${runTag}`,
            subscription: `sub_test_${runTag}`,
            client_reference_id: userId,
            current_period_start: nowSec,
            current_period_end: nowSec + 30 * 86400,
            metadata: { userId, planCode: 'plus' },
          },
        },
      });
      const actRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        activateEvt.rawBody,
        { 'Stripe-Signature': activateEvt.signature }
      );
      expect(actRes.status).toBe(200);
      expect(actRes.json.effectivePlanCode).toBe('plus');
      expect(actRes.json.duplicate).toBe(false);

      // Replay exact duplicate webhook -> ignored idempotently without mutation
      const replayRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        activateEvt.rawBody,
        { 'Stripe-Signature': activateEvt.signature }
      );
      expect(replayRes.status).toBe(200);
      expect(replayRes.json.duplicate).toBe(true);

      // Test customer portal session works once customer ID exists
      const portalRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/portal-session',
        JSON.stringify({ returnUrl: 'https://visaguide.vis6ky.com/account' }),
        authHeaders
      );
      expect(portalRes.status).toBe(201);
      expect(String(portalRes.json.portalSessionId)).toMatch(/^bps_test_/);

      // 2) Renewal & upgrade to Pro Traveller via invoice.paid
      const renewEvt = signStripeEvent({
        id: `evt_renew_${runTag}`,
        object: 'event',
        type: 'invoice.paid',
        livemode: false,
        data: {
          object: {
            id: `in_test_${runTag}`,
            customer: `cus_test_${runTag}`,
            subscription: `sub_test_${runTag}`,
            current_period_start: nowSec,
            current_period_end: nowSec + 60 * 86400,
            metadata: { userId, planCode: 'pro_traveller' },
          },
        },
      });
      const renewRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        renewEvt.rawBody,
        { 'Stripe-Signature': renewEvt.signature }
      );
      expect(renewRes.status).toBe(200);
      expect(renewRes.json.effectivePlanCode).toBe('pro_traveller');

      // 3) Payment failure -> past_due with graceUntil in past -> immediate downgrade to free
      const failEvt = signStripeEvent({
        id: `evt_fail_${runTag}`,
        object: 'event',
        type: 'invoice.payment_failed',
        livemode: false,
        data: {
          object: {
            id: `in_fail_${runTag}`,
            customer: `cus_test_${runTag}`,
            subscription: `sub_test_${runTag}`,
            metadata: {
              userId,
              planCode: 'pro_traveller',
              graceUntil: new Date(Date.now() - 3600_000).toISOString(),
            },
          },
        },
      });
      const failRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        failEvt.rawBody,
        { 'Stripe-Signature': failEvt.signature }
      );
      expect(failRes.status).toBe(200);
      expect(failRes.json.effectiveSubscriptionStatus).toBe('past_due');
      expect(failRes.json.effectivePlanCode).toBe('free');

      // 4) Refund event -> marks refundedAt & keeps entitlements revoked at free
      const reactivateEvt = signStripeEvent({
        id: `evt_react_${runTag}`,
        object: 'event',
        type: 'invoice.payment_succeeded',
        livemode: false,
        data: {
          object: {
            id: `in_react_${runTag}`,
            customer: `cus_test_${runTag}`,
            subscription: `sub_test_${runTag}`,
            metadata: { userId, planCode: 'plus' },
          },
        },
      });
      await sendRawHttp(server, 'POST', '/api/billing/webhooks/stripe', reactivateEvt.rawBody, {
        'Stripe-Signature': reactivateEvt.signature,
      });

      const refundEvt = signStripeEvent({
        id: `evt_refund_${runTag}`,
        object: 'event',
        type: 'charge.refunded',
        livemode: false,
        data: {
          object: {
            id: `ch_refund_${runTag}`,
            customer: `cus_test_${runTag}`,
            metadata: { userId, planCode: 'plus' },
          },
        },
      });
      const refundRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        refundEvt.rawBody,
        { 'Stripe-Signature': refundEvt.signature }
      );
      expect(refundRes.status).toBe(200);
      expect(refundRes.json.effectivePlanCode).toBe('free');

      // 5) Explicit customer.subscription.deleted -> canceled & free
      const cancelEvt = signStripeEvent({
        id: `evt_del_${runTag}`,
        object: 'event',
        type: 'customer.subscription.deleted',
        livemode: false,
        data: {
          object: {
            id: `sub_test_${runTag}`,
            customer: `cus_test_${runTag}`,
            metadata: { userId, planCode: 'free' },
          },
        },
      });
      const cancelRes = await sendRawHttp(
        server,
        'POST',
        '/api/billing/webhooks/stripe',
        cancelEvt.rawBody,
        { 'Stripe-Signature': cancelEvt.signature }
      );
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.json.effectivePlanCode).toBe('free');
    });

    it('3. verifies IDOR isolation, GDPR export & cascading deletion, B2B key lifecycle + /api/v1 metering, and /api/admin isolation', async () => {
      // Register Alice & Bob over HTTP
      const aliceReg = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `alice-p1-${runTag}@example.com`,
          password: 'AliceStrongPassword1!',
          role: 'b2b_customer',
        })
      );
      const bobReg = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `bob-p1-${runTag}@example.com`,
          password: 'BobStrongPassword1!',
        })
      );
      const aliceId = String((aliceReg.json.user as { userId: string }).userId);
      const bobId = String((bobReg.json.user as { userId: string }).userId);
      createdUserIds.push(aliceId, bobId);

      const aliceHeaders = { Authorization: `Bearer ${String(aliceReg.json.token)}` };
      const bobHeaders = { Authorization: `Bearer ${String(bobReg.json.token)}` };

      // Alice creates profile & saved trip
      const profRes = await sendRawHttp(
        server,
        'PUT',
        '/api/account/profiles',
        JSON.stringify({ label: 'IN Passport', citizenshipCode: 'IN' }),
        aliceHeaders
      );
      expect(profRes.status).toBe(200);

      const tripRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Tokyo Research',
          passportCode: 'IN',
          destinationCodes: ['JP', 'TH'],
          plannedStayDays: 12,
        }),
        aliceHeaders
      );
      expect(tripRes.status).toBe(201);
      const tripId = String((tripRes.json.trip as { tripId: string }).tripId);

      // Cross-user IDOR denied (403)
      const bobTripRead = await sendRawHttp(
        server,
        'GET',
        `/api/account/trips/${tripId}`,
        undefined,
        bobHeaders
      );
      expect(bobTripRead.status).toBe(403);

      // Insert affiliate click linked to Alice to verify ON DELETE SET NULL anonymization
      const partnerId = `partner_p1_${runTag}`;
      createdPartnerIds.push(partnerId);
      await db.insert(affiliatePartners).values({
        partnerId,
        partnerName: 'Staging Partner',
        productCategory: 'esim',
        approvalStatus: 'approved',
        permittedProducts: ['eSIM'],
        affiliateUrlTemplate: 'https://partner.example.com/go/{destinationCode}',
        disclosureText: 'Affiliate partner disclosure text.',
        isActive: true,
      });
      const clickId = crypto.randomUUID();
      await db.insert(affiliateClicks).values({
        clickId,
        partnerId,
        userId: aliceId,
        destinationCode: 'JP',
        eligibilityCategorySnapshot: 'visa_required',
        clickToken: `vgclk_${runTag}`,
        resolvedRedirectUrl: 'https://partner.example.com/go/JP',
        referrerSurface: 'trip_planner',
      });

      // B2B client + key issuance + rotation + /api/v1/eligibility/evaluate metering
      const clientRes = await sendRawHttp(
        server,
        'POST',
        '/api/b2b/clients',
        JSON.stringify({
          companyName: 'Staging Travel API',
          billingEmail: `api-${runTag}@example.com`,
          planTier: 'b2b_starter',
          monthlyQuota: 2,
          perMinuteLimit: 5,
        }),
        aliceHeaders
      );
      expect(clientRes.status).toBe(201);
      const clientId = String((clientRes.json.client as { clientId: string }).clientId);

      const keyIssueRes = await sendRawHttp(
        server,
        'POST',
        `/api/b2b/clients/${clientId}/keys`,
        JSON.stringify({ label: 'Staging Key 1' }),
        aliceHeaders
      );
      expect(keyIssueRes.status).toBe(201);
      const rawKey1 = String(keyIssueRes.json.rawApiKey);
      const key1Id = String((keyIssueRes.json.keyRecord as { keyId: string }).keyId);

      // Verify raw key is never persisted in DB
      const dbKeys = await db
        .select()
        .from(b2bApiKeys)
        .where(eq(b2bApiKeys.keyId, key1Id));
      expect(dbKeys[0]?.keyHash).not.toBe(rawKey1);

      // Admin endpoint MUST reject B2B X-API-Key AND commercial Bearer tokens with 403
      const adminByApiKey = await sendRawHttp(server, 'GET', '/api/admin/governance', undefined, {
        'X-API-Key': rawKey1,
      });
      expect(adminByApiKey.status).toBe(403);
      const adminByUserToken = await sendRawHttp(
        server,
        'GET',
        '/api/admin/governance',
        undefined,
        aliceHeaders
      );
      expect(adminByUserToken.status).toBe(403);

      // Valid B2B /api/v1/eligibility/evaluate executes unchanged eligibility engine (IN)
      const v1Eval1 = await sendRawHttp(
        server,
        'POST',
        '/api/v1/eligibility/evaluate',
        JSON.stringify({ citizenshipCode: 'IN', destinationCodes: ['AE', 'GE'] }),
        { 'X-API-Key': rawKey1 }
      );
      expect(v1Eval1.status).toBe(200);
      expect(v1Eval1.headers['x-quota-remaining']).toBe('1');
      const v1Summary = (v1Eval1.json.summary as { results: Record<string, { category: string }> })
        .results;
      expect(v1Summary['AE']?.category).toBe('visa_required');
      expect(v1Summary['GE']?.category).toBe('evisa');

      // Rotate key -> old key fails immediately (401), new key succeeds
      const rotateRes = await sendRawHttp(
        server,
        'POST',
        `/api/b2b/keys/${key1Id}/rotate`,
        undefined,
        aliceHeaders
      );
      expect(rotateRes.status).toBe(201);
      const rawKey2 = String(rotateRes.json.rawApiKey);
      const key2Id = String((rotateRes.json.keyRecord as { keyId: string }).keyId);

      const oldKeyDenied = await sendRawHttp(
        server,
        'GET',
        '/api/v1/destinations',
        undefined,
        { 'X-API-Key': rawKey1 }
      );
      expect(oldKeyDenied.status).toBe(401);

      const newKeyAllowed = await sendRawHttp(
        server,
        'GET',
        '/api/v1/destinations',
        undefined,
        { 'X-API-Key': rawKey2 }
      );
      expect(newKeyAllowed.status).toBe(200);
      expect(newKeyAllowed.headers['x-quota-remaining']).toBe('0');

      // Monthly quota reached (2/2) -> 3rd call returns 429
      const quotaBlocked = await sendRawHttp(
        server,
        'GET',
        '/api/v1/destinations',
        undefined,
        { 'X-API-Key': rawKey2 }
      );
      expect(quotaBlocked.status).toBe(429);

      // Revoke key2 -> 401
      const revokeRes = await sendRawHttp(
        server,
        'DELETE',
        `/api/b2b/keys/${key2Id}`,
        undefined,
        aliceHeaders
      );
      expect(revokeRes.status).toBe(200);
      const revokedDenied = await sendRawHttp(
        server,
        'GET',
        '/api/v1/destinations',
        undefined,
        { 'X-API-Key': rawKey2 }
      );
      expect(revokedDenied.status).toBe(401);

      // GDPR export -> verifies profile, trip, and user exported
      const exportRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/export',
        undefined,
        aliceHeaders
      );
      expect(exportRes.status).toBe(200);
      expect((exportRes.json.savedTrips as unknown[]).length).toBe(1);
      expect((exportRes.json.travellerProfiles as unknown[]).length).toBe(1);

      // Account deletion -> cascades profiles, trips, clients, keys, while preserving anonymized click
      const delRes = await sendRawHttp(
        server,
        'DELETE',
        '/api/account',
        JSON.stringify({ confirmEmail: `alice-p1-${runTag}@example.com` }),
        aliceHeaders
      );
      expect(delRes.status).toBe(204);

      expect(
        await db.select().from(savedTrips).where(eq(savedTrips.userId, aliceId))
      ).toHaveLength(0);
      expect(
        await db.select().from(b2bClients).where(eq(b2bClients.ownerUserId, aliceId))
      ).toHaveLength(0);
      const clickAfter = await db
        .select()
        .from(affiliateClicks)
        .where(eq(affiliateClicks.clickId, clickId));
      expect(clickAfter[0]?.userId).toBeNull();
    });

    it('4. demonstrates staging PostgreSQL backup snapshot export, deletion wipe, checksum validation, and clean restoration', async () => {
      const backupUser = await repo.registerUser({
        email: `backup-restore-${runTag}@example.com`,
        password: 'BackupRestorePass123!',
      });
      createdUserIds.push(backupUser.userId);

      const saved = await repo.createSavedTrip(backupUser.userId, {
        title: 'Restore Verification Trip',
        passportCode: 'IN',
        destinationCodes: ['SG', 'MY'],
        plannedStayDays: 7,
      });

      const snapshot = await repo.exportCommercialBackupSnapshot();
      expect(snapshot.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(snapshot.tables.users.some((u) => u.userId === backupUser.userId)).toBe(true);

      // Wipe the backupUser (cascades trip too)
      await db.delete(commercialUsers).where(eq(commercialUsers.userId, backupUser.userId));
      expect(
        await db.select().from(savedTrips).where(eq(savedTrips.tripId, saved.tripId))
      ).toHaveLength(0);

      // Tampered snapshot checksum MUST fail restoration
      await expect(
        repo.restoreCommercialBackupSnapshot({
          ...snapshot,
          checksumSha256: '0'.repeat(64),
        })
      ).rejects.toThrow(CommercialValidationError);

      // Valid snapshot restores user and cascaded trip intact
      const restored = await repo.restoreCommercialBackupSnapshot(snapshot);
      expect(restored.verifiedChecksum).toBe(true);

      const tripsAfter = await repo.listSavedTripsForUser(backupUser.userId);
      expect(tripsAfter).toHaveLength(1);
      expect(tripsAfter[0]?.title).toBe('Restore Verification Trip');
    });
  }
);
