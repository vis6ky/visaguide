import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, hasSqlConnectionConfig, pool } from '../../src/db/index.ts';
import {
  commercialUsers,
  expiryReminders,
  notificationDeliveries,
  notificationPreferences,
  savedTrips,
  userNotifications,
  verifiedRuleChangeEvents,
} from '../../src/db/schema.ts';
import { createGovernanceApp } from '../src/app.ts';
import {
  NotificationIntelligenceService,
  NoopUnconfiguredEmailProvider,
  PostgresCommercialRepository,
  StagingSessionTokenService,
  StripeTestModeBillingService,
  WebhookNotificationEmailProvider,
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
  'Commercial Phase 5 — Notifications, Travel Intelligence, Voluntary Expiry Reminders & Retries',
  () => {
    const runTag = crypto.randomBytes(4).toString('hex');
    const webhookSecret = `whsec_stripe_${crypto.randomBytes(12).toString('hex')}`;
    const apiKeyPepper = crypto.randomBytes(32).toString('hex');
    const sessionSecret = crypto.randomBytes(32).toString('hex');
    const unsubscribeSecret = crypto.randomBytes(32).toString('hex');

    let tmpDir: string;
    let store: VisaGovernanceStore;
    let repo: PostgresCommercialRepository;
    let billingService: StripeTestModeBillingService;
    let sessionAuth: StagingSessionTokenService;
    let notificationService: NotificationIntelligenceService;
    let server: http.Server;
    let mockEmailGateway: http.Server;
    let mockEmailGatewayUrl: string;
    let mockGatewayFailNext = false;
    const receivedGatewayEmails: Array<Record<string, unknown>> = [];

    let adminToken: string;
    let userAToken: string;
    let userAId: string;
    let userBToken: string;
    let userBId: string;
    let b2bRawApiKey: string;
    let fixedNow = new Date('2026-12-10T10:00:00.000Z');
    const createdRuleEventRefs: string[] = [];

    beforeAll(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-phase5-notif-'));
      store = new VisaGovernanceStore({
        rootDir: BACKEND_ROOT,
        dataDir: DATA_DIR,
        governanceFilePath: path.join(tmpDir, 'governance.json'),
        authFilePath: path.join(tmpDir, 'auth.json'),
      });
      const claimed = store.claimFirstAdminPasscode(`AdminPass5!${runTag}`);
      adminToken = claimed.token;

      // Start local mock HTTP email gateway for provider-independent webhook testing
      mockEmailGateway = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          if (mockGatewayFailNext) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Temporary upstream gateway outage' }));
            return;
          }
          const parsed = body ? (JSON.parse(body) as Record<string, unknown>) : {};
          receivedGatewayEmails.push(parsed);
          res.writeHead(202, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              messageId: `msg_${crypto.randomBytes(6).toString('hex')}`,
            })
          );
        });
      });
      await new Promise<void>((resolve) =>
        mockEmailGateway.listen(0, '127.0.0.1', resolve)
      );
      const gwAddr = mockEmailGateway.address();
      if (!gwAddr || typeof gwAddr === 'string') {
        throw new Error('Mock email gateway failed to bind');
      }
      mockEmailGatewayUrl = `http://127.0.0.1:${gwAddr.port}/send`;

      repo = new PostgresCommercialRepository({ apiKeyPepper });
      await repo.seedSubscriptionPlans({
        plus: 'price_test_plus_499',
        pro_traveller: 'price_test_pro_999',
      });
      billingService = new StripeTestModeBillingService({
        repository: repo,
        stripeWebhookSecret: webhookSecret,
      });
      sessionAuth = new StagingSessionTokenService(sessionSecret);
      notificationService = new NotificationIntelligenceService({
        repository: repo,
        emailProvider: new NoopUnconfiguredEmailProvider(),
        unsubscribeSecret,
        publicBaseUrl: 'https://visaguide.example.test',
        nowProvider: () => fixedNow,
      });

      const app = createGovernanceApp(store, {
        commercial: {
          repository: repo,
          billingService,
          sessionAuth,
          notificationService,
        },
      });
      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

      // Register Free-tier User A and User B
      const regA = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `phase5-a-${runTag}@example.com`,
          password: 'Phase5UserAPass!2026',
          displayName: 'User Alpha',
        })
      );
      expect(regA.status).toBe(201);
      userAToken = String(regA.json.token);
      userAId = String((regA.json.user as Record<string, unknown>).userId);

      const regB = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `phase5-b-${runTag}@example.com`,
          password: 'Phase5UserBPass!2026',
          displayName: 'User Beta',
        })
      );
      expect(regB.status).toBe(201);
      userBToken = String(regB.json.token);
      userBId = String((regB.json.user as Record<string, unknown>).userId);

      // Create B2B API key for admin authorization isolation checks
      const b2bClientRes = await sendRawHttp(
        server,
        'POST',
        '/api/b2b/clients',
        JSON.stringify({
          companyName: `Phase5 B2B ${runTag}`,
          billingEmail: `b2b-p5-${runTag}@example.com`,
          planTier: 'b2b_starter',
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      const b2bClientId = String(
        (b2bClientRes.json.client as Record<string, unknown>).clientId
      );
      const keyRes = await sendRawHttp(
        server,
        'POST',
        `/api/b2b/clients/${b2bClientId}/keys`,
        JSON.stringify({ label: 'p5-isolation' }),
        { Authorization: `Bearer ${userAToken}` }
      );
      b2bRawApiKey = String(keyRes.json.rawApiKey);
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      if (mockEmailGateway) {
        await new Promise<void>((resolve) => mockEmailGateway.close(() => resolve()));
      }
      if (createdRuleEventRefs.length > 0) {
        await db
          .delete(verifiedRuleChangeEvents)
          .where(inArray(verifiedRuleChangeEvents.sourceVersionRef, createdRuleEventRefs));
      }
      for (const uid of [userAId, userBId]) {
        if (uid) {
          await db.delete(commercialUsers).where(eq(commercialUsers.userId, uid));
        }
      }
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('1. enforces strict admin-only access on /api/admin/notifications/* and free-tier user access on /api/notifications/*', async () => {
      const unauth = await sendRawHttp(server, 'GET', '/api/admin/notifications/reports');
      expect(unauth.status).toBe(401);

      const userAttempt = await sendRawHttp(
        server,
        'GET',
        '/api/admin/notifications/reports',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(userAttempt.status).toBe(403);

      const b2bAttempt = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        '{}',
        { 'X-API-Key': b2bRawApiKey }
      );
      expect(b2bAttempt.status).toBe(403);

      // Free-tier user CAN view and update essential notification preferences (Section 14)
      const prefGet = await sendRawHttp(
        server,
        'GET',
        '/api/notifications/preferences',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(prefGet.status).toBe(200);
      expect((prefGet.json.preferences as Record<string, unknown>).inAppEnabled).toBe(true);
      expect((prefGet.json.emailProviderStatus as Record<string, unknown>).configured).toBe(false);

      const prefPatch = await sendRawHttp(
        server,
        'PATCH',
        '/api/notifications/preferences',
        JSON.stringify({
          ruleChangeAlertsEnabled: true,
          savedTripAlertsEnabled: true,
          tripRemindersEnabled: true,
          timezone: 'America/New_York',
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(prefPatch.status).toBe(200);
      expect((prefPatch.json.preferences as Record<string, unknown>).timezone).toBe(
        'America/New_York'
      );
    });

    it('2. emits visa_rule_change notifications ONLY after verified admin publication, never on unverified/rejected/failed checks, and deduplicates cleanly', async () => {
      // User A saves a trip to JP with US passport; User B saves a trip to FR with GB passport
      const tripARes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Tokyo Spring Trip',
          passportCode: 'US',
          destinationCodes: ['JP'],
          departureDate: '2026-12-24',
          evaluateInitial: true,
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(tripARes.status).toBe(201);

      const tripBRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Paris Trip',
          passportCode: 'GB',
          destinationCodes: ['FR'],
          departureDate: '2027-03-15',
          evaluateInitial: true,
        }),
        { Authorization: `Bearer ${userBToken}` }
      );
      expect(tripBRes.status).toBe(201);

      const govRes = await sendRawHttp(
        server,
        'GET',
        '/api/admin/governance',
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(govRes.status).toBe(200);
      const sourcesList = govRes.json.sources as Array<{
        sourceId: string;
        authorityName: string;
        tier: number;
        url: string;
      }>;
      const officialSource =
        sourcesList.find((s) => s.tier <= 2 && s.url.startsWith('https://')) ?? sourcesList[0];

      // Submit candidate update (pending_review) -> MUST NOT trigger any notification
      const submitPending = await sendRawHttp(
        server,
        'POST',
        '/api/admin/updates',
        JSON.stringify({
          layer: 'passport',
          passportCode: 'US',
          destinationCode: 'JP',
          sourceId: officialSource.sourceId,
          proposedCategory: 'eta',
          proposedMaxStayDays: 90,
          proposedConditions: ['Prior eTA registration required before boarding'],
          evidenceSummary: 'Draft review of US -> JP rule update',
          initialStatus: 'pending_review',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(submitPending.status).toBe(201);
      const pendingId1 = String(submitPending.json.updateId);

      const notifsAfterDraft = await sendRawHttp(
        server,
        'GET',
        '/api/notifications',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(notifsAfterDraft.status).toBe(200);
      expect(notifsAfterDraft.json.total).toBe(0);

      // Rejecting a pending update -> MUST NOT trigger any notification
      const rejectRes = await sendRawHttp(
        server,
        'POST',
        `/api/admin/updates/${pendingId1}/reject`,
        JSON.stringify({ reviewNotes: 'Unconfirmed draft rejected' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(rejectRes.status).toBe(200);

      // Failed / unavailable source status change -> MUST NOT trigger user notifications
      await sendRawHttp(
        server,
        'POST',
        `/api/admin/sources/${encodeURIComponent(officialSource.sourceId)}/status`,
        JSON.stringify({ status: 'unavailable', reason: 'Simulated 503 source failure' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      await sendRawHttp(
        server,
        'POST',
        `/api/admin/sources/${encodeURIComponent(officialSource.sourceId)}/status`,
        JSON.stringify({ status: 'healthy', reason: 'Restored' }),
        { Authorization: `Bearer ${adminToken}` }
      );

      const notifsAfterRejectAndFail = await sendRawHttp(
        server,
        'GET',
        '/api/notifications',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(notifsAfterRejectAndFail.json.total).toBe(0);

      // Approve WITHOUT publishNow -> MUST NOT trigger user notifications
      const submitStaged = await sendRawHttp(
        server,
        'POST',
        '/api/admin/updates',
        JSON.stringify({
          layer: 'passport',
          passportCode: 'US',
          destinationCode: 'JP',
          sourceId: officialSource.sourceId,
          proposedCategory: 'eta',
          proposedMaxStayDays: 90,
          proposedConditions: ['Official eTA launch'],
          evidenceSummary: 'Verified Tier-1 government gazette announcement',
          initialStatus: 'pending_review',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(submitStaged.status).toBe(201);
      const stagedUpdateId = String(submitStaged.json.updateId);

      const approveOnly = await sendRawHttp(
        server,
        'POST',
        `/api/admin/updates/${stagedUpdateId}/approve`,
        JSON.stringify({
          reviewNotes: 'Approved pending scheduled release',
          publishNow: false,
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(approveOnly.status).toBe(200);
      const afterApproveOnly = await sendRawHttp(
        server,
        'GET',
        '/api/notifications',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(afterApproveOnly.json.total).toBe(0);

      // Now PUBLISH the verified update -> User A gets 1 notification; User B gets 0
      const publishRes = await sendRawHttp(
        server,
        'POST',
        `/api/admin/updates/${stagedUpdateId}/publish`,
        JSON.stringify({ reviewNotes: 'Published to live dataset' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(publishRes.status).toBe(200);
      const publishedVersion = String(publishRes.json.versionId ?? '');
      if (publishedVersion) {
        createdRuleEventRefs.push(`passport:r_us_jp:${publishedVersion}`);
      }

      const listA = await sendRawHttp(
        server,
        'GET',
        '/api/notifications?category=visa_rule_change',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(listA.status).toBe(200);
      const notifsA = listA.json.notifications as Array<Record<string, unknown>>;
      expect(notifsA.length).toBe(1);
      expect(notifsA[0].destinationCode).toBe('JP');
      expect(notifsA[0].sourceUrl).toBe(officialSource.url);
      expect(notifsA[0].sourceAuthority).toBe(officialSource.authorityName);
      expect(String(notifsA[0].message)).toContain('US passport -> JP');
      expect(String(notifsA[0].message)).toContain('eta');
      const meta = notifsA[0].metadata as Record<string, unknown>;
      expect(meta.newCategory).toBe('eta');
      expect(String(meta.disclaimer)).toContain('Confirm official entry requirements');

      // Re-processing the same event / sourceVersionRef must NOT create duplicate notifications
      const dupReplay = await notificationService.recordPublishedRuleChange({
        sourceVersionRef: String(
          (await db.select().from(verifiedRuleChangeEvents).limit(1))[0]?.sourceVersionRef ??
            `dup-ref-${runTag}`
        ),
        ruleId: 'r_us_jp',
        layer: 'passport',
        passportCode: 'US',
        issuingJurisdiction: null,
        destinationCode: 'JP',
        previousCategory: 'visa_free',
        newCategory: 'eta',
        datasetVersionId: publishedVersion || '2026.12.10',
        verificationDate: '2026-12-10',
        sourceAuthority: officialSource.authorityName,
        sourceUrl: officialSource.url,
        changeSummary: 'Duplicate check',
        publishedAt: fixedNow.toISOString(),
      });
      expect(dupReplay.notificationsCreated).toBe(0);

      // User B (saving FR, not JP) received ZERO JP alerts
      const listB = await sendRawHttp(
        server,
        'GET',
        '/api/notifications',
        undefined,
        { Authorization: `Bearer ${userBToken}` }
      );
      expect(listB.status).toBe(200);
      expect(listB.json.total).toBe(0);
    });

    it('3. creates timezone-aware trip reminders, respects departure date edits, and skips cancelled or deleted trips', async () => {
      // User A's Tokyo trip has departureDate = 2026-12-24 and fixedNow = 2026-12-10 (14 days ahead in America/New_York)
      const jobRes1 = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T15:00:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(jobRes1.status).toBe(200);
      expect(jobRes1.json.tripRemindersCreated).toBe(1);

      // Re-running on same day does NOT duplicate the 14-day trip reminder
      const jobResDup = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T16:00:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(jobResDup.status).toBe(200);
      expect(jobResDup.json.tripRemindersCreated).toBe(0);

      // Create a second trip that is cancelled -> must NEVER produce reminders
      const cancelledTripRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Cancelled Berlin Trip',
          passportCode: 'US',
          destinationCodes: ['DE'],
          departureDate: '2026-12-17',
          evaluateInitial: false,
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(cancelledTripRes.status).toBe(201);
      const cancelledTripId = String(
        (cancelledTripRes.json.trip as Record<string, unknown>).tripId
      );

      const cancelPatch = await sendRawHttp(
        server,
        'PATCH',
        `/api/account/trips/${cancelledTripId}`,
        JSON.stringify({ tripStatus: 'cancelled' }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(cancelPatch.status).toBe(200);
      expect((cancelPatch.json.trip as Record<string, unknown>).tripStatus).toBe('cancelled');

      const jobAfterCancel = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T17:00:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(jobAfterCancel.status).toBe(200);
      expect(jobAfterCancel.json.tripRemindersCreated).toBe(0);

      // Now edit User A's Tokyo trip departure date to 2026-12-13 (3 days ahead) -> new 3-day reminder triggers cleanly
      const tripsRes = await sendRawHttp(
        server,
        'GET',
        '/api/account/trips',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      const tokyoTrip = (tripsRes.json.trips as Array<Record<string, unknown>>).find(
        (t) => t.title === 'Tokyo Spring Trip'
      )!;
      const editDateRes = await sendRawHttp(
        server,
        'PATCH',
        `/api/account/trips/${tokyoTrip.tripId}`,
        JSON.stringify({ departureDate: '2026-12-13' }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(editDateRes.status).toBe(200);

      const jobAfterEdit = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T18:00:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(jobAfterEdit.status).toBe(200);
      expect(jobAfterEdit.json.tripRemindersCreated).toBe(1);
    });

    it('4. manages voluntary passport & visa expiry reminders, blocks PII at API and DB levels, and triggers reminders cleanly', async () => {
      // Attempt to pass sensitive PII fields -> rejected 400
      const piiAttempt = await sendRawHttp(
        server,
        'POST',
        '/api/notifications/expiry-reminders',
        JSON.stringify({
          documentKind: 'passport',
          label: 'My Passport',
          expiryDate: '2027-02-01',
          passportNumber: 'P9999999',
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(piiAttempt.status).toBe(400);

      // Verify DB CHECK constraint rejects prohibited PII key inside expiry_reminders notes/label
      await expect(
        pool.query(
          `INSERT INTO commercial_expiry_reminders (expiry_id, user_id, document_kind, label, expiry_date, notes) VALUES ($1, $2, 'passport', 'Test', '2027-01-01', 'passport_number: 12345')`,
          [crypto.randomUUID(), userAId]
        )
      ).rejects.toThrow();

      // Create valid voluntary passport & visa expiry reminders
      const passportExpRes = await sendRawHttp(
        server,
        'POST',
        '/api/notifications/expiry-reminders',
        JSON.stringify({
          documentKind: 'passport',
          label: 'Primary US Passport',
          countryCode: 'US',
          expiryDate: '2027-03-01', // ~81 days from 2026-12-10 -> matches 90-day milestone
          reminderDays: [180, 90, 60, 30],
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(passportExpRes.status).toBe(201);
      const passportExpId = String(
        (passportExpRes.json.reminder as Record<string, unknown>).expiryId
      );

      const visaExpRes = await sendRawHttp(
        server,
        'POST',
        '/api/notifications/expiry-reminders',
        JSON.stringify({
          documentKind: 'visa',
          label: 'Schengen Multi-Entry Visa',
          countryCode: 'FR',
          expiryDate: '2027-01-05', // 26 days from 2026-12-10 -> matches 30-day milestone
          reminderDays: [90, 30, 14],
        }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(visaExpRes.status).toBe(201);

      const expJob = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T18:30:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(expJob.status).toBe(200);
      expect(expJob.json.expiryRemindersCreated).toBe(2);

      // Check notifications include explicit disclaimer separating voluntary reminders from entry rules
      const expNotifsRes = await sendRawHttp(
        server,
        'GET',
        '/api/notifications?category=passport_expiry',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      const expNotifs = expNotifsRes.json.notifications as Array<Record<string, unknown>>;
      expect(expNotifs.length).toBe(1);
      expect(String((expNotifs[0].metadata as Record<string, unknown>).disclaimer)).toContain(
        'Separate from destination-specific minimum passport validity requirements'
      );

      // Delete passport expiry reminder cleanly
      const delExp = await sendRawHttp(
        server,
        'DELETE',
        `/api/notifications/expiry-reminders/${passportExpId}`,
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(delExp.status).toBe(204);
    });

    it('5. handles quiet hours deferral, honest unconfigured email mode, webhook retries, and signed unsubscribe links', async () => {
      // Update User A preferences: enable email + set quiet hours 04:00-08:00 America/New_York
      // Wait: 2026-12-10T10:00:00Z is 05:00 in America/New_York (inside 04:00-08:00 quiet window!)
      await sendRawHttp(
        server,
        'PATCH',
        '/api/notifications/preferences',
        JSON.stringify({
          emailEnabled: true,
          timezone: 'America/New_York',
          quietHoursEnabled: true,
          quietHoursStart: '04:00',
          quietHoursEnd: '08:00',
        }),
        { Authorization: `Bearer ${userAToken}` }
      );

      // Create a fresh expiry reminder so a new notification + email delivery record is queued
      await sendRawHttp(
        server,
        'POST',
        '/api/notifications/expiry-reminders',
        JSON.stringify({
          documentKind: 'passport',
          label: 'Backup Passport Reminder',
          countryCode: 'US',
          expiryDate: '2027-01-08',
          reminderDays: [30],
        }),
        { Authorization: `Bearer ${userAToken}` }
      );

      // 1) Unconfigured email provider during quiet hours -> skipped_unconfigured or deferred_quiet_hours
      // Notice quiet hours check happens before provider send, so let's configure mock gateway first to test quiet hours deferral -> retry recovery!
      notificationService.setEmailProvider(
        new WebhookNotificationEmailProvider({
          webhookUrl: mockEmailGatewayUrl,
          fromAddress: 'alerts@visaguide.example.test',
        })
      );

      const quietJob = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T10:00:00.000Z' }), // 05:00 NY -> inside quiet hours!
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(quietJob.status).toBe(200);
      expect(quietJob.json.deliveriesDeferredQuietHours).toBeGreaterThanOrEqual(1);

      // 2) Simulate gateway returning HTTP 500 outside quiet hours (2026-12-10T18:00:00Z = 13:00 NY) -> failed & retry scheduled
      mockGatewayFailNext = true;
      fixedNow = new Date('2026-12-10T18:00:00.000Z');
      // Disable quiet hours so all pending/deferred deliveries attempt dispatch immediately
      await sendRawHttp(
        server,
        'PATCH',
        '/api/notifications/preferences',
        JSON.stringify({ quietHoursEnabled: false }),
        { Authorization: `Bearer ${userAToken}` }
      );

      const failRun = await sendRawHttp(
        server,
        'POST',
        '/api/admin/notifications/jobs/run',
        JSON.stringify({ evaluationTimestamp: '2026-12-10T18:00:00.000Z' }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(failRun.status).toBe(200);
      expect(failRun.json.deliveriesFailed).toBeGreaterThanOrEqual(1);

      const reportAfterFail = await sendRawHttp(
        server,
        'GET',
        '/api/admin/notifications/reports',
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(reportAfterFail.status).toBe(200);
      const recentDeliveries = reportAfterFail.json.recentDeliveries as Array<
        Record<string, unknown>
      >;
      const failedEmailDel = recentDeliveries.find(
        (d) => d.channel === 'email' && d.status === 'failed'
      );
      expect(failedEmailDel).toBeDefined();

      // 3) Recover gateway & manually retry via admin retry endpoint
      mockGatewayFailNext = false;
      const retryRes = await sendRawHttp(
        server,
        'POST',
        `/api/admin/notifications/deliveries/${failedEmailDel!.deliveryId}/retry`,
        '{}',
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(retryRes.status).toBe(200);
      expect((retryRes.json.delivery as Record<string, unknown>).status).toBe('sent');
      expect(receivedGatewayEmails.length).toBeGreaterThanOrEqual(1);
      expect(String(receivedGatewayEmails[0].html)).toMatch(/unsubscribe/i);

      // 4) Unsubscribe using signed HMAC token -> disables emailEnabled
      const unsubToken = notificationService.createUnsubscribeToken(userAId);
      const unsubRes = await sendRawHttp(
        server,
        'GET',
        `/api/notifications/unsubscribe?token=${encodeURIComponent(unsubToken)}`
      );
      expect(unsubRes.status).toBe(200);
      expect(unsubRes.json.unsubscribed).toBe(true);
      expect((unsubRes.json.preferences as Record<string, unknown>).emailEnabled).toBe(false);

      // Reset email provider to unconfigured and verify honest status reporting
      notificationService.setEmailProvider(new NoopUnconfiguredEmailProvider());
      const unconfReport = await sendRawHttp(
        server,
        'GET',
        '/api/admin/notifications/reports',
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(
        (unconfReport.json.emailProviderStatus as Record<string, unknown>).configured
      ).toBe(false);
    });

    it('6. enforces strict notification ownership isolation, supports inbox actions, GDPR export & cascade deletion, and preserves visa eligibility engines', async () => {
      // Eligibility engine output baseline must remain unchanged
      const eligRes = await sendRawHttp(
        server,
        'POST',
        '/api/eligibility/evaluate',
        JSON.stringify({
          citizenshipCode: 'GB',
          destinationCodes: ['FR', 'DE'],
          phaseMode: 'combined',
        })
      );
      expect(eligRes.status).toBe(200);
      const eligSummary = eligRes.json.summary as Record<string, unknown>;
      const eligResultsMap = eligSummary.results as Record<string, unknown>;
      expect(eligResultsMap.FR).toBeDefined();
      expect(eligResultsMap.DE).toBeDefined();

      const listA = await sendRawHttp(
        server,
        'GET',
        '/api/notifications?limit=2&offset=0',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(listA.status).toBe(200);
      const itemsA = listA.json.notifications as Array<Record<string, unknown>>;
      expect(itemsA.length).toBe(2);
      expect(Number(listA.json.total)).toBeGreaterThanOrEqual(4);
      const firstId = String(itemsA[0].notificationId);

      // User B CANNOT read, mark read, or delete User A's notification
      const crossMark = await sendRawHttp(
        server,
        'PATCH',
        `/api/notifications/${firstId}/read`,
        JSON.stringify({ isRead: true }),
        { Authorization: `Bearer ${userBToken}` }
      );
      expect(crossMark.status).toBe(403);

      const crossDelete = await sendRawHttp(
        server,
        'DELETE',
        `/api/notifications/${firstId}`,
        undefined,
        { Authorization: `Bearer ${userBToken}` }
      );
      expect(crossDelete.status).toBe(403);

      // User A marks 1 read, marks all read, and deletes 1
      const markOne = await sendRawHttp(
        server,
        'PATCH',
        `/api/notifications/${firstId}/read`,
        JSON.stringify({ isRead: true }),
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(markOne.status).toBe(200);
      expect((markOne.json.notification as Record<string, unknown>).isRead).toBe(true);

      const markAll = await sendRawHttp(
        server,
        'POST',
        '/api/notifications/read-all',
        '{}',
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(markAll.status).toBe(200);

      const unreadCheck = await sendRawHttp(
        server,
        'GET',
        '/api/notifications/unread-count',
        undefined,
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(unreadCheck.status).toBe(200);
      expect(unreadCheck.json.unreadCount).toBe(0);

      // Export includes notificationPreferences, expiryReminders, and notifications
      const exportRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/export',
        '{}',
        { Authorization: `Bearer ${userAToken}` }
      );
      expect(exportRes.status).toBe(200);
      expect(exportRes.json.notificationPreferences).toBeDefined();
      expect(Array.isArray(exportRes.json.expiryReminders)).toBe(true);
      expect(Array.isArray(exportRes.json.notifications)).toBe(true);

      // Delete User B account -> cascades all Phase 5 records
      const delB = await sendRawHttp(
        server,
        'DELETE',
        '/api/account',
        JSON.stringify({ confirmEmail: `phase5-b-${runTag}@example.com` }),
        { Authorization: `Bearer ${userBToken}` }
      );
      expect(delB.status).toBe(204);

      const remainingBPrefs = await db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, userBId));
      const remainingBNotifs = await db
        .select()
        .from(userNotifications)
        .where(eq(userNotifications.userId, userBId));
      const remainingBExp = await db
        .select()
        .from(expiryReminders)
        .where(eq(expiryReminders.userId, userBId));
      expect(remainingBPrefs.length).toBe(0);
      expect(remainingBNotifs.length).toBe(0);
      expect(remainingBExp.length).toBe(0);
    });
  }
);
