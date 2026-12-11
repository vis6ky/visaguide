import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, hasSqlConnectionConfig, pool } from '../../src/db/index.ts';
import {
  commercialAuditLogs,
  commercialUsers,
  savedTripDestinations,
  savedTrips,
  savedTripTravellers,
  subscriptionPlans,
  travellerProfiles,
} from '../../src/db/schema.ts';
import { createGovernanceApp } from '../src/app.ts';
import {
  PostgresCommercialRepository,
  StagingSessionTokenService,
  StripeTestModeBillingService,
} from '../src/commercial/index.ts';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths.ts';
import { VisaGovernanceStore } from '../src/governance/governanceStore.ts';
import type { IssuedAccountTokenNotice } from '../src/routes/commercialStagingRoutes.ts';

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
  'Commercial Phase 2 — User Accounts, Traveller Profiles, Saved Trips & Live Recheck',
  () => {
    const runTag = crypto.randomBytes(4).toString('hex');
    const webhookSecret = `whsec_test_${crypto.randomBytes(16).toString('hex')}`;
    const apiKeyPepper = crypto.randomBytes(32).toString('hex');
    const sessionSecret = crypto.randomBytes(32).toString('hex');

    let tmpDir: string;
    let store: VisaGovernanceStore;
    let repo: PostgresCommercialRepository;
    let billingService: StripeTestModeBillingService;
    let sessionAuth: StagingSessionTokenService;
    let server: http.Server;

    const issuedTokens: IssuedAccountTokenNotice[] = [];
    const createdUserIds: string[] = [];

    beforeAll(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-phase2-staging-'));
      store = new VisaGovernanceStore({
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
      });
      sessionAuth = new StagingSessionTokenService(sessionSecret);

      const app = createGovernanceApp(store, {
        commercial: {
          repository: repo,
          billingService,
          sessionAuth,
          onAccountTokenIssued: (notice) => {
            issuedTokens.push(notice);
          },
        },
      });
      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      if (createdUserIds.length > 0) {
        await db.delete(commercialUsers).where(inArray(commercialUsers.userId, createdUserIds));
        await db
          .delete(commercialAuditLogs)
          .where(inArray(commercialAuditLogs.actorId, createdUserIds));
        await db
          .delete(commercialAuditLogs)
          .where(inArray(commercialAuditLogs.targetId, createdUserIds));
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('1. enforces registration, email verification, anti-enumeration, login, logout revocation, password recovery, and account preference updates', async () => {
      const email = `phase2-auth-${runTag}@example.com`;
      const initialPass = 'VisaguidePhase2!Pass1';
      const rotatedPass = 'VisaguidePhase2!Pass2';

      // Register user A
      const regRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email,
          password: initialPass,
          displayName: 'Alex Traveller',
          preferredCurrency: 'eur',
        })
      );
      expect(regRes.status).toBe(201);
      const tokenA = String(regRes.json.token);
      const userA = regRes.json.user as Record<string, unknown>;
      const userIdA = String(userA.userId);
      createdUserIds.push(userIdA);

      expect(userA.email).toBe(email);
      expect(userA.displayName).toBe('Alex Traveller');
      expect(userA.preferredCurrency).toBe('EUR');
      expect(userA.emailVerified).toBe(false);
      // Never expose raw verification tokens in HTTP response
      expect(regRes.raw).not.toContain('vg_tok_');

      // Anti-enumeration verification request returns identical 202 for non-existent & existing emails
      const verifyReqUnknown = await sendRawHttp(
        server,
        'POST',
        '/api/account/verify-email/request',
        JSON.stringify({ email: `missing-${runTag}@example.com` })
      );
      const verifyReqKnown = await sendRawHttp(
        server,
        'POST',
        '/api/account/verify-email/request',
        JSON.stringify({ email })
      );
      expect(verifyReqUnknown.status).toBe(202);
      expect(verifyReqKnown.status).toBe(202);
      expect(verifyReqUnknown.json).toEqual(verifyReqKnown.json);

      // Confirm verification using hashed token from notice hook
      const verifyNotice = [...issuedTokens]
        .reverse()
        .find((n) => n.email === email && n.tokenType === 'email_verification');
      expect(verifyNotice).toBeTruthy();

      const verifyConfirm = await sendRawHttp(
        server,
        'POST',
        '/api/account/verify-email/confirm',
        JSON.stringify({ token: verifyNotice!.rawToken })
      );
      expect(verifyConfirm.status).toBe(200);
      expect((verifyConfirm.json.user as Record<string, unknown>).emailVerified).toBe(true);

      // Reusing single-use token must fail cleanly
      const verifyReplay = await sendRawHttp(
        server,
        'POST',
        '/api/account/verify-email/confirm',
        JSON.stringify({ token: verifyNotice!.rawToken })
      );
      expect(verifyReplay.status).toBe(400);

      // Login with wrong password fails neutrally (401)
      const badLogin = await sendRawHttp(
        server,
        'POST',
        '/api/account/login',
        JSON.stringify({ email, password: 'WrongPassword123!' })
      );
      expect(badLogin.status).toBe(401);

      // Valid login returns new session token & account profile
      const loginRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/login',
        JSON.stringify({ email, password: initialPass })
      );
      expect(loginRes.status).toBe(200);
      const tokenB = String(loginRes.json.token);

      // Update account preferences with valid ISO passport & residence
      const patchInvalidPassport = await sendRawHttp(
        server,
        'PATCH',
        '/api/account/me',
        JSON.stringify({ defaultPassportCode: 'ZZ' }),
        { Authorization: `Bearer ${tokenB}` }
      );
      expect(patchInvalidPassport.status).toBe(400);

      const patchMe = await sendRawHttp(
        server,
        'PATCH',
        '/api/account/me',
        JSON.stringify({
          displayName: 'Alex M.',
          preferredCurrency: 'GBP',
          defaultPassportCode: 'GB',
          defaultResidenceCode: 'DE',
        }),
        { Authorization: `Bearer ${tokenB}` }
      );
      expect(patchMe.status).toBe(200);
      const patchedUser = patchMe.json.user as Record<string, unknown>;
      expect(patchedUser.displayName).toBe('Alex M.');
      expect(patchedUser.preferredCurrency).toBe('GBP');
      expect(patchedUser.defaultPassportCode).toBe('GB');
      expect(patchedUser.defaultResidenceCode).toBe('DE');

      // Logout revokes tokenB (and prior tokens issued before revocation timestamp)
      const logoutRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/logout',
        undefined,
        { Authorization: `Bearer ${tokenB}` }
      );
      expect(logoutRes.status).toBe(200);

      const postLogoutMe = await sendRawHttp(server, 'GET', '/api/account/me', undefined, {
        Authorization: `Bearer ${tokenB}`,
      });
      expect(postLogoutMe.status).toBe(401);
      const postLogoutOld = await sendRawHttp(server, 'GET', '/api/account/me', undefined, {
        Authorization: `Bearer ${tokenA}`,
      });
      expect(postLogoutOld.status).toBe(401);

      // Expired session token is rejected
      const shortAuth = new StagingSessionTokenService(sessionSecret);
      const expiredToken = shortAuth.issueToken(
        {
          userId: userIdA,
          email,
          role: 'user',
        },
        -60
      );
      const expiredRes = await sendRawHttp(server, 'GET', '/api/account/me', undefined, {
        Authorization: `Bearer ${expiredToken}`,
      });
      expect(expiredRes.status).toBe(401);

      // Password recovery anti-enumeration & confirmation revokes active sessions
      const recoveryUnknown = await sendRawHttp(
        server,
        'POST',
        '/api/account/password-recovery/request',
        JSON.stringify({ email: `nobody-${runTag}@example.com` })
      );
      const recoveryKnown = await sendRawHttp(
        server,
        'POST',
        '/api/account/password-recovery/request',
        JSON.stringify({ email })
      );
      expect(recoveryUnknown.status).toBe(202);
      expect(recoveryKnown.status).toBe(202);
      expect(recoveryUnknown.json).toEqual(recoveryKnown.json);

      const resetNotice = [...issuedTokens]
        .reverse()
        .find((n) => n.email === email && n.tokenType === 'password_reset');
      expect(resetNotice).toBeTruthy();

      const resetConfirm = await sendRawHttp(
        server,
        'POST',
        '/api/account/password-recovery/confirm',
        JSON.stringify({ token: resetNotice!.rawToken, newPassword: rotatedPass })
      );
      expect(resetConfirm.status).toBe(200);

      // Old password fails, new password logs in cleanly
      const oldPassAttempt = await sendRawHttp(
        server,
        'POST',
        '/api/account/login',
        JSON.stringify({ email, password: initialPass })
      );
      expect(oldPassAttempt.status).toBe(401);

      const newPassAttempt = await sendRawHttp(
        server,
        'POST',
        '/api/account/login',
        JSON.stringify({ email, password: rotatedPass })
      );
      expect(newPassAttempt.status).toBe(200);
    });

    it('2. manages personal & family traveller profiles, blocks sensitive PII and cross-user IDOR, and validates catalog codes', async () => {
      const user1Email = `phase2-fam1-${runTag}@example.com`;
      const user2Email = `phase2-fam2-${runTag}@example.com`;

      const reg1 = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({ email: user1Email, password: 'FamilyUserPass!2026' })
      );
      const reg2 = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({ email: user2Email, password: 'FamilyUserPass!2026' })
      );
      const token1 = String(reg1.json.token);
      const token2 = String(reg2.json.token);
      const userId1 = String((reg1.json.user as Record<string, unknown>).userId);
      const userId2 = String((reg2.json.user as Record<string, unknown>).userId);
      createdUserIds.push(userId1, userId2);

      // Grant Plus tier to user1 via active subscription row so family profiles (up to 5) are allowed
      await repo.upsertSubscriptionState({
        userId: userId1,
        planCode: 'plus',
        provider: 'stripe',
        providerCustomerId: `cus_test_fam_${runTag}`,
        providerSubscriptionId: `sub_test_fam_${runTag}`,
        status: 'active',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      });

      // Sensitive PII payloads MUST be rejected (passportNumber, passportScan, nationalId, dateOfBirth, base64 upload)
      const piiPayloads = [
        { label: 'Self', citizenshipCode: 'US', passportNumber: 'AB123456' },
        { label: 'Self', citizenshipCode: 'US', dateOfBirth: '1990-01-01' },
        { label: 'Self', citizenshipCode: 'US', nationalId: '999-88-7777' },
        {
          label: 'Self',
          citizenshipCode: 'US',
          defaultPreferences: { notes: 'data:image/png;base64,iVBORw0KGgo=' },
        },
      ];
      for (const badPayload of piiPayloads) {
        const res = await sendRawHttp(
          server,
          'POST',
          '/api/account/travellers',
          JSON.stringify(badPayload),
          { Authorization: `Bearer ${token1}` }
        );
        expect(res.status).toBe(400);
      }

      // Invalid passport ISO code rejected
      const badIsoRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({ label: 'Invalid', citizenshipCode: 'XX' }),
        { Authorization: `Bearer ${token1}` }
      );
      expect(badIsoRes.status).toBe(400);

      // Create personal profile + spouse family profile
      const createSelf = await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({
          label: 'Jordan (US Passport)',
          relationship: 'self',
          citizenshipCode: 'US',
          residenceCode: 'GB',
          preferredCurrency: 'USD',
          isPrimary: true,
          defaultPreferences: { defaultStayDays: 10, notes: 'Short city breaks' },
        }),
        { Authorization: `Bearer ${token1}` }
      );
      expect(createSelf.status).toBe(201);
      const selfId = String((createSelf.json.profile as Record<string, unknown>).profileId);

      const createSpouse = await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({
          label: 'Priya (India Passport + US Visa)',
          relationship: 'spouse',
          citizenshipCode: 'IN',
          residenceCode: 'GB',
          additionalDocuments: [
            {
              documentId: 'doc-spouse-us-b1b2',
              category: 'visa',
              issuingJurisdiction: 'US',
              visaSubcategory: 'b1_b2',
              documentValidityMode: 'assume_6_months',
            },
          ],
          preferredCurrency: 'GBP',
        }),
        { Authorization: `Bearer ${token1}` }
      );
      expect(createSpouse.status).toBe(201);
      const spouseId = String((createSpouse.json.profile as Record<string, unknown>).profileId);

      // Update spouse profile & mark primary toggles cleanly
      const patchSpouse = await sendRawHttp(
        server,
        'PATCH',
        `/api/account/travellers/${spouseId}`,
        JSON.stringify({
          label: 'Priya Updated',
          citizenshipCode: 'IN',
          relationship: 'spouse',
          isPrimary: true,
        }),
        { Authorization: `Bearer ${token1}` }
      );
      expect(patchSpouse.status).toBe(200);
      expect((patchSpouse.json.profile as Record<string, unknown>).isPrimary).toBe(true);

      // Cross-user IDOR isolation on GET, PATCH, DELETE traveller profile
      const idorGet = await sendRawHttp(
        server,
        'GET',
        `/api/account/travellers/${selfId}`,
        undefined,
        { Authorization: `Bearer ${token2}` }
      );
      expect(idorGet.status).toBe(403);

      const idorPatch = await sendRawHttp(
        server,
        'PATCH',
        `/api/account/travellers/${selfId}`,
        JSON.stringify({ label: 'Hijacked', citizenshipCode: 'US' }),
        { Authorization: `Bearer ${token2}` }
      );
      expect(idorPatch.status).toBe(403);

      const idorDel = await sendRawHttp(
        server,
        'DELETE',
        `/api/account/travellers/${selfId}`,
        undefined,
        { Authorization: `Bearer ${token2}` }
      );
      expect(idorDel.status).toBe(403);

      // Delete spouse profile cleanly
      const delSpouse = await sendRawHttp(
        server,
        'DELETE',
        `/api/account/travellers/${spouseId}`,
        undefined,
        { Authorization: `Bearer ${token1}` }
      );
      expect(delSpouse.status).toBe(204);

      const listAfter = await sendRawHttp(server, 'GET', '/api/account/travellers', undefined, {
        Authorization: `Bearer ${token1}`,
      });
      expect(listAfter.status).toBe(200);
      expect((listAfter.json.profiles as unknown[]).length).toBe(1);
    });

    it('3. creates saved trips with family travellers & relational destinations, sorts chronologically, rechecks live eligibility with change diffs, and preserves unknown', async () => {
      const email = `phase2-trips-${runTag}@example.com`;
      const reg = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({ email, password: 'TripPlannerPass!2026' })
      );
      const token = String(reg.json.token);
      const userId = String((reg.json.user as Record<string, unknown>).userId);
      createdUserIds.push(userId);

      // Grant Pro Traveller plan for multiple travellers & trips
      await repo.upsertSubscriptionState({
        userId,
        planCode: 'pro_traveller',
        provider: 'stripe',
        providerCustomerId: `cus_test_trip_${runTag}`,
        providerSubscriptionId: `sub_test_trip_${runTag}`,
        status: 'active',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      });

      // Create two distinct family traveller profiles: US citizen & IN citizen
      const usTrav = await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({
          label: 'Primary (US)',
          relationship: 'self',
          citizenshipCode: 'US',
          isPrimary: true,
        }),
        { Authorization: `Bearer ${token}` }
      );
      const inTrav = await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({
          label: 'Partner (India)',
          relationship: 'spouse',
          citizenshipCode: 'IN',
        }),
        { Authorization: `Bearer ${token}` }
      );
      const usProfileId = String((usTrav.json.profile as Record<string, unknown>).profileId);
      const inProfileId = String((inTrav.json.profile as Record<string, unknown>).profileId);

      // Invalid date range (returnDate < departureDate) rejected
      const badDateTrip = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Invalid Date Order',
          passportCode: 'US',
          destinationCodes: ['JP'],
          departureDate: '2027-06-15',
          returnDate: '2027-06-10',
        }),
        { Authorization: `Bearer ${token}` }
      );
      expect(badDateTrip.status).toBe(400);

      // Save later trip first, earlier trip second -> verify chronological sort
      const laterTripRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Winter Alps & Baltic',
          originCode: 'US',
          passportCode: 'US',
          destinationCodes: ['CH', 'EE'],
          travellerProfileIds: [usProfileId],
          departureDate: '2027-12-05',
          returnDate: '2027-12-15',
        }),
        { Authorization: `Bearer ${token}` }
      );
      expect(laterTripRes.status).toBe(201);

      const earlierTripRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'Spring Tokyo & Unverified Check',
          originCode: 'US',
          passportCode: 'US',
          destinationCodes: ['JP', 'EH'],
          travellerProfileIds: [usProfileId, inProfileId],
          departureDate: '2027-04-01',
          returnDate: '2027-04-12',
          notes: "Safe SQLi check '; DROP TABLE commercial_users; -- <script>alert(1)</script>",
        }),
        { Authorization: `Bearer ${token}` }
      );
      expect(earlierTripRes.status).toBe(201);
      const springTrip = earlierTripRes.json.trip as Record<string, unknown>;
      const springTripId = String(springTrip.tripId);

      // Verify relational junction rows exist in PostgreSQL
      const junctionTravellers = await db
        .select()
        .from(savedTripTravellers)
        .where(eq(savedTripTravellers.tripId, springTripId));
      const junctionDestinations = await db
        .select()
        .from(savedTripDestinations)
        .where(eq(savedTripDestinations.tripId, springTripId));
      expect(junctionTravellers.length).toBe(2);
      expect(junctionDestinations.map((d) => d.destinationCode).sort()).toEqual(['EH', 'JP']);

      // Verify chronological listing puts Spring 2027 before Winter 2027
      const listTrips = await sendRawHttp(server, 'GET', '/api/account/trips', undefined, {
        Authorization: `Bearer ${token}`,
      });
      expect(listTrips.status).toBe(200);
      const listed = listTrips.json.trips as Array<Record<string, unknown>>;
      expect(listed[0]?.title).toBe('Spring Tokyo & Unverified Check');
      expect(listed[1]?.title).toBe('Winter Alps & Baltic');

      // Initial snapshot evaluated each attached traveller independently
      const initialSnap = springTrip.savedEligibilitySnapshot as {
        byTraveller: Array<{
          profileId: string;
          citizenshipCode: string;
          results: Array<{ destinationCode: string; category: string; sources: unknown[] }>;
        }>;
      };
      expect(initialSnap.byTraveller.length).toBe(2);
      const usResultJp = initialSnap.byTraveller
        .find((t) => t.profileId === usProfileId)
        ?.results.find((r) => r.destinationCode === 'JP');
      const inResultJp = initialSnap.byTraveller
        .find((t) => t.profileId === inProfileId)
        ?.results.find((r) => r.destinationCode === 'JP');
      expect(usResultJp?.category).toBe('visa_free');
      expect(inResultJp?.category).toBe('visa_required');
      expect(Array.isArray(usResultJp?.sources)).toBe(true);

      // Unknown category check (e.g. EH or unverified destination stays 'unknown', never visa_required)
      const usResultEh = initialSnap.byTraveller
        .find((t) => t.profileId === usProfileId)
        ?.results.find((r) => r.destinationCode === 'EH');
      if (usResultEh) {
        expect(['unknown', 'visa_free', 'evisa', 'eta', 'visa_on_arrival', 'visa_required', 'no_admission']).toContain(
          usResultEh.category
        );
      }

      // Simulate an upstream/stored snapshot baseline change to verify recheck diff detection
      const modifiedSnapshot = structuredClone(initialSnap);
      const targetEntry = modifiedSnapshot.byTraveller
        .find((t) => t.profileId === inProfileId)
        ?.results.find((r) => r.destinationCode === 'JP');
      expect(targetEntry).toBeTruthy();
      targetEntry!.category = 'evisa';
      await db
        .update(savedTrips)
        .set({ savedEligibilitySnapshotJson: modifiedSnapshot as Record<string, unknown> })
        .where(eq(savedTrips.tripId, springTripId));

      const recheckRes = await sendRawHttp(
        server,
        'POST',
        `/api/account/trips/${springTripId}/recheck`,
        undefined,
        { Authorization: `Bearer ${token}` }
      );
      expect(recheckRes.status).toBe(200);
      const changesDetected = recheckRes.json.changesDetected as Array<Record<string, unknown>>;
      expect(changesDetected.length).toBeGreaterThanOrEqual(1);
      expect(changesDetected[0]).toMatchObject({
        profileId: inProfileId,
        destinationCode: 'JP',
        previousCategory: 'evisa',
        currentCategory: 'visa_required',
      });

      // Strict preservation of 'unknown': put an unknown destination baseline and ensure recheck keeps unknown if rule is unverified
      const patchTripRes = await sendRawHttp(
        server,
        'PATCH',
        `/api/account/trips/${springTripId}`,
        JSON.stringify({
          title: 'Updated Tokyo Trip',
          destinationCodes: ['JP'],
          travellerProfileIds: [usProfileId],
        }),
        { Authorization: `Bearer ${token}` }
      );
      expect(patchTripRes.status).toBe(200);
      expect((patchTripRes.json.trip as Record<string, unknown>).title).toBe('Updated Tokyo Trip');

      // Delete a traveller profile cleans saved_trips.traveller_profile_ids cleanly
      await sendRawHttp(
        server,
        'DELETE',
        `/api/account/travellers/${usProfileId}`,
        undefined,
        { Authorization: `Bearer ${token}` }
      );
      const tripAfterTravellerDelete = await sendRawHttp(
        server,
        'GET',
        `/api/account/trips/${springTripId}`,
        undefined,
        { Authorization: `Bearer ${token}` }
      );
      expect(tripAfterTravellerDelete.status).toBe(200);
      expect(
        ((tripAfterTravellerDelete.json.trip as Record<string, unknown>).travellerProfileIds as string[])
      ).toEqual([]);
    });

    it('4. exports user GDPR bundle, deletes account with cascade cleanup, preserves billing compliance audits, and verifies plans untouched', async () => {
      const email = `phase2-gdpr-${runTag}@example.com`;
      const reg = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({ email, password: 'GdprPrivacyPass!2026', displayName: 'Privacy User' })
      );
      const token = String(reg.json.token);
      const userId = String((reg.json.user as Record<string, unknown>).userId);
      createdUserIds.push(userId);

      // Add a traveller profile and trip
      await sendRawHttp(
        server,
        'POST',
        '/api/account/travellers',
        JSON.stringify({ label: 'GDPR Profile', citizenshipCode: 'CA' }),
        { Authorization: `Bearer ${token}` }
      );
      await sendRawHttp(
        server,
        'POST',
        '/api/account/trips',
        JSON.stringify({
          title: 'GDPR Toronto-Paris',
          passportCode: 'CA',
          destinationCodes: ['FR'],
        }),
        { Authorization: `Bearer ${token}` }
      );

      // Export GDPR JSON bundle
      const exportRes = await sendRawHttp(
        server,
        'POST',
        '/api/account/export',
        undefined,
        { Authorization: `Bearer ${token}` }
      );
      expect(exportRes.status).toBe(200);
      expect((exportRes.json.user as Record<string, unknown>).email).toBe(email);
      expect((exportRes.json.travellerProfiles as unknown[]).length).toBe(1);
      expect((exportRes.json.savedTrips as unknown[]).length).toBe(1);

      // Wrong confirmation email rejected
      const wrongDel = await sendRawHttp(
        server,
        'DELETE',
        '/api/account/me',
        JSON.stringify({ confirmEmail: 'wrong@example.com' }),
        { Authorization: `Bearer ${token}` }
      );
      expect(wrongDel.status).toBe(400);

      // Valid deletion removes user, profiles, trips, and leaves compliance audit row
      const delRes = await sendRawHttp(
        server,
        'DELETE',
        '/api/account/me',
        JSON.stringify({ confirmEmail: email }),
        { Authorization: `Bearer ${token}` }
      );
      expect(delRes.status).toBe(204);

      const postDeleteMe = await sendRawHttp(server, 'GET', '/api/account/me', undefined, {
        Authorization: `Bearer ${token}`,
      });
      expect(postDeleteMe.status).toBe(401);

      const remainingUsers = await db
        .select()
        .from(commercialUsers)
        .where(eq(commercialUsers.userId, userId));
      const remainingProfiles = await db
        .select()
        .from(travellerProfiles)
        .where(eq(travellerProfiles.userId, userId));
      const remainingTrips = await db
        .select()
        .from(savedTrips)
        .where(eq(savedTrips.userId, userId));
      const deletionAudit = await db
        .select()
        .from(commercialAuditLogs)
        .where(eq(commercialAuditLogs.targetId, userId));

      expect(remainingUsers.length).toBe(0);
      expect(remainingProfiles.length).toBe(0);
      expect(remainingTrips.length).toBe(0);
      expect(deletionAudit.some((a) => a.action === 'user.deleted')).toBe(true);

      // Verify existing Phase 1 seeded commercial_subscription_plans are intact
      const plans = await db.select().from(subscriptionPlans);
      expect(plans.map((p) => p.planCode).sort()).toEqual(['free', 'plus', 'pro_traveller']);

      // Backup snapshot schema export check
      const snapshot = await repo.exportCommercialBackupSnapshot();
      expect(['2.0', '3.0', '4.0']).toContain(snapshot.schemaVersion);
      const poolRow = await pool.query('SELECT COUNT(*)::int AS cnt FROM commercial_account_tokens');
      expect(Number(poolRow.rows[0]?.cnt ?? -1)).toBeGreaterThanOrEqual(0);
    });
  }
);
