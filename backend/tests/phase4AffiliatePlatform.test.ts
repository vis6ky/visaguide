import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, hasSqlConnectionConfig } from '../../src/db/index.ts';
import {
  affiliateCampaigns,
  affiliateClicks,
  affiliateConversions,
  affiliateLinks,
  affiliatePartnerCredentials,
  affiliatePartners,
  commercialUsers,
} from '../../src/db/schema.ts';
import { createGovernanceApp } from '../src/app.ts';
import {
  PostgresCommercialRepository,
  StagingSessionTokenService,
  StripeTestModeBillingService,
  computeHmacSha256Hex,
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
  'Commercial Phase 4 — Affiliate Partner Registry, Safe Redirects, HMAC Postbacks & Admin Reporting',
  () => {
    const runTag = crypto.randomBytes(4).toString('hex');
    const webhookSecret = `whsec_stripe_${crypto.randomBytes(12).toString('hex')}`;
    const partnerWebhookSecret = `aff_whsec_${crypto.randomBytes(16).toString('hex')}`;
    const partnerApiKey = `aff_api_${crypto.randomBytes(16).toString('hex')}`;
    const encryptionKey = `p4_cipher_key_${crypto.randomBytes(16).toString('hex')}`;
    const apiKeyPepper = crypto.randomBytes(32).toString('hex');
    const sessionSecret = crypto.randomBytes(32).toString('hex');

    const activePartnerId = `test_p4_insure_${runTag}`;
    const draftPartnerId = `test_p4_draft_${runTag}`;
    const pausedPartnerId = `test_p4_paused_${runTag}`;

    let tmpDir: string;
    let store: VisaGovernanceStore;
    let repo: PostgresCommercialRepository;
    let billingService: StripeTestModeBillingService;
    let sessionAuth: StagingSessionTokenService;
    let server: http.Server;
    let adminToken: string;
    let userToken: string;
    let userId: string;
    let b2bRawApiKey: string;
    let b2bClientId: string;

    beforeAll(async () => {
      process.env['AFFILIATE_CREDENTIAL_ENCRYPTION_KEY'] = encryptionKey;
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-phase4-affiliate-'));
      store = new VisaGovernanceStore({
        rootDir: BACKEND_ROOT,
        dataDir: DATA_DIR,
        governanceFilePath: path.join(tmpDir, 'governance.json'),
        authFilePath: path.join(tmpDir, 'auth.json'),
      });

      const claimed = store.claimFirstAdminPasscode(`AdminPass4!${runTag}`);
      adminToken = claimed.token;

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
        },
      });
      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

      // Create commercial user + B2B key for admin authorization isolation checks
      const reg = await sendRawHttp(
        server,
        'POST',
        '/api/account/register',
        JSON.stringify({
          email: `phase4-user-${runTag}@example.com`,
          password: 'Phase4UserPass!2026',
          displayName: 'Phase 4 Tester',
        })
      );
      userToken = String(reg.json.token);
      userId = String((reg.json.user as Record<string, unknown>).userId);

      const b2bClientRes = await sendRawHttp(
        server,
        'POST',
        '/api/b2b/clients',
        JSON.stringify({
          companyName: `Phase4 B2B ${runTag}`,
          billingEmail: `b2b-${runTag}@example.com`,
          planTier: 'b2b_starter',
        }),
        { Authorization: `Bearer ${userToken}` }
      );
      b2bClientId = String((b2bClientRes.json.client as Record<string, unknown>).clientId);

      const keyRes = await sendRawHttp(
        server,
        'POST',
        `/api/b2b/clients/${b2bClientId}/keys`,
        JSON.stringify({ label: 'isolation-check' }),
        { Authorization: `Bearer ${userToken}` }
      );
      b2bRawApiKey = String(keyRes.json.rawApiKey);
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      const partnerIds = [activePartnerId, draftPartnerId, pausedPartnerId];
      await db.delete(affiliateConversions).where(inArray(affiliateConversions.partnerId, partnerIds));
      await db.delete(affiliateClicks).where(inArray(affiliateClicks.partnerId, partnerIds));
      await db.delete(affiliateLinks).where(inArray(affiliateLinks.partnerId, partnerIds));
      await db.delete(affiliateCampaigns).where(inArray(affiliateCampaigns.partnerId, partnerIds));
      await db
        .delete(affiliatePartnerCredentials)
        .where(inArray(affiliatePartnerCredentials.partnerId, partnerIds));
      await db.delete(affiliatePartners).where(inArray(affiliatePartners.partnerId, partnerIds));
      if (userId) {
        await db.delete(commercialUsers).where(eq(commercialUsers.userId, userId));
      }
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('1. isolates /api/admin/affiliate/* strictly to governance admin tokens', async () => {
      const unauth = await sendRawHttp(server, 'GET', '/api/admin/affiliate/partners');
      expect(unauth.status).toBe(401);

      const userSessionAttempt = await sendRawHttp(
        server,
        'GET',
        '/api/admin/affiliate/partners',
        undefined,
        { Authorization: `Bearer ${userToken}` }
      );
      expect(userSessionAttempt.status).toBe(403);

      const b2bHeaderAttempt = await sendRawHttp(
        server,
        'GET',
        '/api/admin/affiliate/partners',
        undefined,
        { 'X-API-Key': b2bRawApiKey }
      );
      expect(b2bHeaderAttempt.status).toBe(403);

      const b2bBearerAttempt = await sendRawHttp(
        server,
        'GET',
        '/api/admin/affiliate/partners',
        undefined,
        { Authorization: `Bearer ${b2bRawApiKey}` }
      );
      expect(b2bBearerAttempt.status).toBe(403);

      const adminAllowed = await sendRawHttp(
        server,
        'GET',
        '/api/admin/affiliate/partners',
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(adminAllowed.status).toBe(200);
      expect(Array.isArray(adminAllowed.json.partners)).toBe(true);
    });

    it('2. registers partners across lifecycle states, enforces HTTPS + SSRF rules, and encrypts credentials write-only', async () => {
      // Reject non-HTTPS or localhost/metadata URLs
      const httpReject = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/partners',
        JSON.stringify({
          partnerId: `bad_http_${runTag}`,
          partnerName: 'Bad HTTP Partner',
          productCategory: 'flights',
          affiliateUrlTemplate: 'http://partner.example.com/offer',
          disclosureText: 'Optional third-party travel service link with referral disclosure.',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(httpReject.status).toBe(400);

      const ssrfReject = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/partners',
        JSON.stringify({
          partnerId: `bad_ssrf_${runTag}`,
          partnerName: 'Bad SSRF Partner',
          productCategory: 'hotels',
          affiliateUrlTemplate: 'https://169.254.169.254/latest/meta-data',
          disclosureText: 'Optional third-party travel service link with referral disclosure.',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(ssrfReject.status).toBe(400);

      // Create draft partner (must NOT appear publicly)
      const draftRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/partners',
        JSON.stringify({
          partnerId: draftPartnerId,
          partnerName: 'Draft Flights Sandbox Partner',
          productCategory: 'flights',
          approvalStatus: 'draft',
          affiliateUrlTemplate: 'https://flights-sandbox.example.com/search?to={destinationCode}',
          disclosureText:
            'Test / Sandbox Partner: Optional flight booking referral with no influence on visa outcomes.',
          approvedDestinationMarkets: ['JP'],
          isActive: true, // Even if true, 'draft' cannot become publicly active
          isTestPartner: true,
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(draftRes.status).toBe(201);
      expect((draftRes.json.partner as Record<string, unknown>).isActive).toBe(false);

      // Create paused partner
      const pausedRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/partners',
        JSON.stringify({
          partnerId: pausedPartnerId,
          partnerName: 'Paused eSIM Sandbox',
          productCategory: 'esim',
          approvalStatus: 'paused',
          affiliateUrlTemplate: 'https://esim-sandbox.example.com/go?country={destinationCode}',
          disclosureText:
            'Test / Sandbox Partner: Optional eSIM referral link for international travel data.',
          approvedDestinationMarkets: ['JP'],
          isActive: false,
          isTestPartner: true,
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(pausedRes.status).toBe(201);

      // Create approved & active test partner
      const activeRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/partners',
        JSON.stringify({
          partnerId: activePartnerId,
          partnerName: 'Japan Travel Guard Sandbox',
          productCategory: 'travel_insurance',
          approvalStatus: 'active',
          affiliateNetwork: 'test_sandbox',
          permittedProducts: ['Medical Evacuation Cover', 'Trip Delay Protection'],
          affiliateUrlTemplate:
            'https://insure-sandbox.example.com/quote?country={destinationCode}',
          trackingParams: { ref: 'visaguide_test' },
          disclosureText:
            'Test / Sandbox Partner: Optional travel insurance referral. Official entry guidance above is unaffected.',
          approvedDestinationMarkets: ['JP', 'TH'],
          supportedCurrencies: ['USD', 'EUR'],
          commissionModel: 'CPA test fixture (not a live contract)',
          attributionWindowDays: 30,
          isActive: true,
          isTestPartner: true,
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(activeRes.status).toBe(201);
      expect((activeRes.json.partner as Record<string, unknown>).isActive).toBe(true);
      expect((activeRes.json.partner as Record<string, unknown>).approvedDomains).toContain(
        'insure-sandbox.example.com'
      );

      // Store AES-256-GCM encrypted partner credentials
      const credRes = await sendRawHttp(
        server,
        'POST',
        `/api/admin/affiliate/partners/${activePartnerId}/credentials`,
        JSON.stringify({
          keyLabel: 'sandbox-webhook-v1',
          webhookSecret: partnerWebhookSecret,
          apiKey: partnerApiKey,
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(credRes.status).toBe(200);
      const summary = credRes.json.credentialSummary as Record<string, unknown>;
      expect(summary.hasWebhookSecret).toBe(true);
      expect(summary.hasApiKey).toBe(true);

      // Verify raw secrets are NEVER stored in plaintext in PostgreSQL or returned via API
      const [dbCred] = await db
        .select()
        .from(affiliatePartnerCredentials)
        .where(eq(affiliatePartnerCredentials.partnerId, activePartnerId));
      expect(dbCred).toBeDefined();
      expect(dbCred.encryptedPayload).not.toContain(partnerWebhookSecret);
      expect(dbCred.encryptedPayload).not.toContain(partnerApiKey);

      const listAdmin = await sendRawHttp(
        server,
        'GET',
        '/api/admin/affiliate/partners',
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(listAdmin.raw).not.toContain(partnerWebhookSecret);
      expect(listAdmin.raw).not.toContain(partnerApiKey);
    });

    it('3. enforces allowlisted HTTPS links, open-redirect defenses, privacy-minimized tracking & zero eligibility impact', async () => {
      // Baseline official eligibility evaluation BEFORE affiliate campaign/links/clicks
      const evalBody = JSON.stringify({
        citizenshipCode: 'IN',
        destinationCodes: ['JP', 'TH'],
        phaseMode: 'combined',
      });
      const baselineEval = await sendRawHttp(
        server,
        'POST',
        '/api/eligibility/evaluate',
        evalBody
      );
      expect(baselineEval.status).toBe(200);

      // Create active campaign for activePartnerId
      const campRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/campaigns',
        JSON.stringify({
          partnerId: activePartnerId,
          campaignName: 'Japan Winter Test Campaign',
          productCategory: 'travel_insurance',
          destinationMarkets: ['JP'],
          status: 'active',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(campRes.status).toBe(201);
      const campaignId = String((campRes.json.campaign as Record<string, unknown>).campaignId);

      // Link pointing to an unapproved domain must be rejected
      const badDomainLink = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/links',
        JSON.stringify({
          partnerId: activePartnerId,
          campaignId,
          linkLabel: 'Rogue Redirect Link',
          targetUrlTemplate: 'https://evil-unapproved.example.net/steal',
          destinationCodes: ['JP'],
          status: 'active',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(badDomainLink.status).toBe(400);

      // Create valid HTTPS link on approved domain + an expired link
      const goodLinkRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/links',
        JSON.stringify({
          partnerId: activePartnerId,
          campaignId,
          linkLabel: 'Japan Cover Test Link',
          targetUrlTemplate:
            'https://insure-sandbox.example.com/jp-plan?dest={destinationCode}',
          destinationCodes: ['JP'],
          status: 'active',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(goodLinkRes.status).toBe(201);
      const goodLinkId = String((goodLinkRes.json.link as Record<string, unknown>).linkId);

      const expiredLinkRes = await sendRawHttp(
        server,
        'POST',
        '/api/admin/affiliate/links',
        JSON.stringify({
          partnerId: activePartnerId,
          linkLabel: 'Expired Link',
          targetUrlTemplate: 'https://insure-sandbox.example.com/old?dest={destinationCode}',
          destinationCodes: ['JP'],
          status: 'expired',
        }),
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(expiredLinkRes.status).toBe(201);
      const expiredLinkId = String((expiredLinkRes.json.link as Record<string, unknown>).linkId);

      // Public recommendations for JP: includes ONLY active approved partner, excludes draft & paused
      const recsRes = await sendRawHttp(
        server,
        'GET',
        '/api/affiliate/recommendations?destinationCode=JP'
      );
      expect(recsRes.status).toBe(200);
      const offers = recsRes.json.offers as Array<Record<string, unknown>>;
      const returnedPartnerIds = offers.map((o) => o.partnerId);
      expect(returnedPartnerIds).toContain(activePartnerId);
      expect(returnedPartnerIds).not.toContain(draftPartnerId);
      expect(returnedPartnerIds).not.toContain(pausedPartnerId);

      // Reject open-redirect parameter injection on GET /api/affiliate/redirect/:id
      const openRedirectInject = await sendRawHttp(
        server,
        'GET',
        `/api/affiliate/redirect/${goodLinkId}?destinationCode=JP&targetUrl=https://evil.example.com`
      );
      expect(openRedirectInject.status).toBe(400);

      // Reject arbitrary targetUrl on POST /api/affiliate/click (.strict())
      const strictClickReject = await sendRawHttp(
        server,
        'POST',
        '/api/affiliate/click',
        JSON.stringify({
          partnerId: activePartnerId,
          destinationCode: 'JP',
          eligibilityCategorySnapshot: 'visa_required',
          referrerSurface: 'country_detail_panel',
          targetUrl: 'https://evil.example.com',
        })
      );
      expect(strictClickReject.status).toBe(400);

      // Reject redirect for draft, paused, and expired link
      const draftRedirect = await sendRawHttp(
        server,
        'GET',
        `/api/affiliate/redirect/${draftPartnerId}?destinationCode=JP`
      );
      expect(draftRedirect.status).toBe(403);

      const pausedRedirect = await sendRawHttp(
        server,
        'GET',
        `/api/affiliate/redirect/${pausedPartnerId}?destinationCode=JP`
      );
      expect(pausedRedirect.status).toBe(403);

      const expiredRedirect = await sendRawHttp(
        server,
        'GET',
        `/api/affiliate/redirect/${expiredLinkId}?destinationCode=JP`
      );
      expect(expiredRedirect.status).toBe(403);

      // Valid redirect records privacy-minimized click (consentGranted: false strips sessionAnonHash)
      const noConsentRedirect = await sendRawHttp(
        server,
        'GET',
        `/api/affiliate/redirect/${goodLinkId}?destinationCode=JP&eligibilityCategorySnapshot=visa_required&referrerSurface=country_detail_panel&consentGranted=false&sessionAnonHash=should_be_stripped`
      );
      expect(noConsentRedirect.status).toBe(302);
      const locationHeader = String(noConsentRedirect.headers.location ?? '');
      expect(locationHeader.startsWith('https://insure-sandbox.example.com/jp-plan')).toBe(true);
      expect(locationHeader).toContain('vg_click=vgclk_');
      expect(locationHeader).toContain('vg_dest=JP');

      const [clickRow] = await db
        .select()
        .from(affiliateClicks)
        .where(eq(affiliateClicks.linkId, goodLinkId));
      expect(clickRow).toBeDefined();
      expect(clickRow.consentGranted).toBe(false);
      expect(clickRow.sessionAnonHash).toBeNull();

      // Official eligibility evaluation AFTER affiliate setup & clicks must remain identical
      const postAffiliateEval = await sendRawHttp(
        server,
        'POST',
        '/api/eligibility/evaluate',
        evalBody
      );
      expect(postAffiliateEval.status).toBe(200);

      const stripEvalTiming = (summary: unknown): unknown =>
        JSON.parse(
          JSON.stringify(summary, (key, val) =>
            key === 'evaluatedAt' || key === 'evaluationDurationMs' ? '[normalized]' : val
          )
        );
      expect(stripEvalTiming(postAffiliateEval.json.summary)).toEqual(
        stripEvalTiming(baselineEval.json.summary)
      );
    });

    it('4. verifies HMAC conversion webhooks, deduplicates idempotently, and separates commission states in reports', async () => {
      // Create a consented click first to retrieve its clickToken
      const clickRes = await sendRawHttp(
        server,
        'POST',
        '/api/affiliate/click',
        JSON.stringify({
          partnerId: activePartnerId,
          destinationCode: 'JP',
          eligibilityCategorySnapshot: 'visa_required',
          referrerSurface: 'saved_trips',
          consentGranted: true,
          sessionAnonHash: `anon_${runTag}`,
        }),
        { Authorization: `Bearer ${userToken}` }
      );
      expect(clickRes.status).toBe(201);
      const clickToken = String(clickRes.json.clickToken);

      const conversionPayload = JSON.stringify({
        externalEventId: `evt_conf_${runTag}`,
        eventType: 'conversion',
        clickToken,
        commissionStatus: 'confirmed',
        grossAmountCents: 12000,
        commissionAmountCents: 1440,
        currency: 'USD',
        destinationCode: 'JP',
      });

      // Missing or invalid HMAC must be rejected 401
      const missingSigRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        conversionPayload
      );
      expect(missingSigRes.status).toBe(401);

      const badSigRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        conversionPayload,
        { 'X-Affiliate-Signature': 'sha256=' + '0'.repeat(64) }
      );
      expect(badSigRes.status).toBe(401);

      // Valid HMAC records conversion linked to clickId
      const validSig = `sha256=${computeHmacSha256Hex(conversionPayload, partnerWebhookSecret)}`;
      const convRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        conversionPayload,
        { 'X-Affiliate-Signature': validSig }
      );
      expect(convRes.status).toBe(200);
      expect(convRes.json.accepted).toBe(true);
      expect(convRes.json.duplicate).toBe(false);
      expect(convRes.json.signatureVerified).toBe(true);
      const recordedConv = convRes.json.conversion as Record<string, unknown>;
      expect(recordedConv.clickToken).toBe(clickToken);
      expect(recordedConv.commissionAmountCents).toBe(1440);
      expect(recordedConv.commissionStatus).toBe('confirmed');

      // Duplicate postback must be ignored idempotently without double counting
      const dupRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        conversionPayload,
        { 'X-Affiliate-Signature': validSig }
      );
      expect(dupRes.status).toBe(200);
      expect(dupRes.json.accepted).toBe(true);
      expect(dupRes.json.duplicate).toBe(true);

      // Reversal postback must record under reversedCommissionCents separately
      const reversalPayload = JSON.stringify({
        externalEventId: `evt_rev_${runTag}`,
        eventType: 'reversal',
        clickToken,
        commissionAmountCents: 500,
        currency: 'USD',
        destinationCode: 'JP',
      });
      const revSig = computeHmacSha256Hex(reversalPayload, partnerWebhookSecret);
      const revRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        reversalPayload,
        { 'X-Affiliate-Signature': revSig }
      );
      expect(revRes.status).toBe(200);
      expect((revRes.json.conversion as Record<string, unknown>).commissionStatus).toBe('reversed');

      // Paid postback must record under paidCommissionCents separately
      const paidPayload = JSON.stringify({
        externalEventId: `evt_paid_${runTag}`,
        eventType: 'conversion',
        clickToken,
        commissionStatus: 'paid',
        commissionAmountCents: 800,
        currency: 'USD',
        destinationCode: 'JP',
      });
      const paidSig = computeHmacSha256Hex(paidPayload, partnerWebhookSecret);
      const paidRes = await sendRawHttp(
        server,
        'POST',
        `/api/affiliate/conversions/webhook/${activePartnerId}`,
        paidPayload,
        { 'X-Affiliate-Signature': paidSig }
      );
      expect(paidRes.status).toBe(200);

      // Admin revenue report breaks down by partner, category, destination and separates statuses
      const today = new Date().toISOString().slice(0, 10);
      const reportRes = await sendRawHttp(
        server,
        'GET',
        `/api/admin/affiliate/reports?dateFrom=${today}&dateTo=${today}`,
        undefined,
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(reportRes.status).toBe(200);
      const byPartner = reportRes.json.byPartner as Array<Record<string, unknown>>;
      const partnerRow = byPartner.find((r) => r.key === activePartnerId);
      expect(partnerRow).toBeDefined();
      expect(partnerRow!.clickCount).toBe(2); // 1 redirect + 1 click API call
      expect(partnerRow!.conversionCount).toBe(2); // confirmed + paid (duplicate ignored!)
      expect(partnerRow!.reversalCount).toBe(1);
      expect(partnerRow!.confirmedCommissionCents).toBe(1440);
      expect(partnerRow!.paidCommissionCents).toBe(800);
      expect(partnerRow!.reversedCommissionCents).toBe(500);
      expect(partnerRow!.estimatedCommissionCents).toBe(0);
      expect(partnerRow!.pendingCommissionCents).toBe(0);
    });
  }
);
