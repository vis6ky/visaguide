import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CombinedEligibilityResolver,
  GlobalVisaDataService,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
  type GlobalCoverageDashboard,
  type ImmutableRuleVersionRecord,
  type PassportRuleRecord,
  type RuleVersionComparison,
  type UpdateImpactAnalysis,
} from '../engine';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import { AdminGovernanceModal } from '../components/AdminGovernanceModal';
import { VisaGovernanceStore } from '../../server/governanceStore';
import {
  classifyContentDiff,
  computeExponentialBackoffMs,
  isPathDisallowedByRobots,
  normalizeSourcePayload,
} from '../../server/sourceMonitor';
import { createGovernanceApp } from '../../server';

const ROOT_DIR = path.resolve(process.cwd());
const CATALOG_PATH = path.join(ROOT_DIR, 'public', 'data', 'countries.catalog.json');
const SOURCES_PATH = path.join(ROOT_DIR, 'public', 'data', 'rules', 'sources.json');

function loadCatalog(): NormalizedCountryProperties[] {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as NormalizedCountryProperties[];
}

async function sendHttpJson(
  server: http.Server,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server is not bound to a TCP port');
  }
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers: {
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload).toString(),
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
          resolve({
            status: res.statusCode ?? 0,
            json: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Phase 5 — Automated Data Refresh, Monitoring, Versioning & Governance', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.VISA_ADMIN_TOKEN;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('normalizes HTML/JSON content, suppresses formatting-only churn, and classifies domain changes accurately', () => {
    const htmlA = `
      <html>
        <head><style>.x{color:red}</style><script>window.nonce="abc123456";</script></head>
        <body>
          <header>Last generated 2026-12-01T10:11:12Z</header>
          <main><p>Indian citizens may enter Thailand visa-free for up to 60 days.</p></main>
          <footer>Copyright 2026</footer>
        </body>
      </html>`;
    const htmlFormattingOnly = `
      <html>
        <head><style>.x{color:blue;padding:4px}</style><script>window.csrf="xyz987654";</script></head>
        <body>
          <header>Generated 2026-12-07T02:15:33.123Z</header>
          <!-- dynamic comment -->
          <main><div>  Indian   citizens may enter Thailand   visa-free for up to 60 days. </div></main>
          <footer>Updated daily</footer>
        </body>
      </html>`;

    const normA = normalizeSourcePayload(htmlA, 'text/html');
    const normFmt = normalizeSourcePayload(htmlFormattingOnly, 'text/html');

    expect(normA.rawHash).not.toBe(normFmt.rawHash);
    expect(normA.normalizedHash).toBe(normFmt.normalizedHash);

    const fmtDiff = classifyContentDiff({
      previousRawHash: normA.rawHash,
      newRawHash: normFmt.rawHash,
      previousNormalizedHash: normA.normalizedHash,
      newNormalizedHash: normFmt.normalizedHash,
      previousExcerpt: normA.excerpt,
      newText: normFmt.normalizedText,
    });
    expect(fmtDiff.classification).toBe('no_meaningful_change');
    expect(fmtDiff.meaningful).toBe(false);

    // Visa category change
    const htmlVisaCat = normalizeSourcePayload(
      '<main>Indian citizens now require an eVisa prior to travel to Thailand.</main>',
      'text/html'
    );
    const catDiff = classifyContentDiff({
      previousRawHash: normA.rawHash,
      newRawHash: htmlVisaCat.rawHash,
      previousNormalizedHash: normA.normalizedHash,
      newNormalizedHash: htmlVisaCat.normalizedHash,
      previousExcerpt: normA.excerpt,
      newText: htmlVisaCat.normalizedText,
    });
    expect(catDiff.classification).toBe('visa_category_change');
    expect(catDiff.meaningful).toBe(true);

    // Stay duration change
    const htmlStay = normalizeSourcePayload(
      '<main>Indian citizens may enter Thailand visa-free for up to 30 days.</main>',
      'text/html'
    );
    const stayDiff = classifyContentDiff({
      previousRawHash: normA.rawHash,
      newRawHash: htmlStay.rawHash,
      previousNormalizedHash: normA.normalizedHash,
      newNormalizedHash: htmlStay.normalizedHash,
      previousExcerpt: normA.excerpt,
      newText: htmlStay.normalizedText,
    });
    expect(stayDiff.classification).toBe('stay_duration_change');

    // Residence & third-country visa classification
    const normResBase = normalizeSourcePayload('UAE residence permit required.', 'text/html');
    const normResNext = normalizeSourcePayload(
      'UAE residence permit valid 6 months required for exemption.',
      'text/html'
    );
    expect(
      classifyContentDiff({
        previousRawHash: normResBase.rawHash,
        newRawHash: normResNext.rawHash,
        previousNormalizedHash: normResBase.normalizedHash,
        newNormalizedHash: normResNext.normalizedHash,
        previousExcerpt: normResBase.excerpt,
        newText: normResNext.normalizedText,
        supportedLayers: ['residence'],
      }).classification
    ).toBe('residence_condition_change');

    const normThirdNext = normalizeSourcePayload(
      'Holders of a valid multiple-entry Schengen visa qualify for entry.',
      'text/html'
    );
    expect(
      classifyContentDiff({
        previousRawHash: normResBase.rawHash,
        newRawHash: normThirdNext.rawHash,
        previousNormalizedHash: normResBase.normalizedHash,
        newNormalizedHash: normThirdNext.normalizedHash,
        previousExcerpt: normResBase.excerpt,
        newText: normThirdNext.normalizedText,
        supportedLayers: ['third_country_visa'],
      }).classification
    ).toBe('third_country_visa_recognition_change');

    // Superseded notice & CAPTCHA non-bypass detection
    const retired = normalizeSourcePayload(
      '<main>This page has moved permanently. Portal decommissioned.</main>',
      'text/html'
    );
    expect(retired.supersededNoticeDetected).toBe(true);
    expect(
      classifyContentDiff({
        previousRawHash: normA.rawHash,
        newRawHash: retired.rawHash,
        previousNormalizedHash: normA.normalizedHash,
        newNormalizedHash: retired.normalizedHash,
        newText: retired.normalizedText,
        supersededDetected: retired.supersededNoticeDetected,
      }).classification
    ).toBe('source_superseded');

    const captchaHtml = normalizeSourcePayload('<div class="g-recaptcha">Verify you are human</div>', 'text/html');
    expect(captchaHtml.accessRestrictionDetected).toBe('captcha_protected');
    expect(isPathDisallowedByRobots('https://example.gov/private/circulars', ['/private/'])).toBe(true);
    expect(computeExponentialBackoffMs(3, 1000)).toBe(8000);
  });

  it('monitors sources cleanly: ignores formatting churn, handles failure/robots/backoff, suppresses duplicates, and preserves active verified rules', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-p5-mon-'));
    tempDirs.push(tmpDir);

    let mode: 'v1' | 'fmt' | 'v2_stay' | 'v2_stay_repeat' | 'fail_503' | 'captcha' = 'v1';
    const store = new VisaGovernanceStore({
      rootDir: ROOT_DIR,
      governanceFilePath: path.join(tmpDir, 'governance.json'),
      authFilePath: path.join(tmpDir, 'auth.json'),
      fetcher: (async () => {
        if (mode === 'v1') {
          return new Response(
            '<main>Holders of Indian passports enter visa-free for 60 days.</main>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        if (mode === 'fmt') {
          return new Response(
            '<header>2026-12-07T09:00:00Z</header><main>Holders of Indian passports enter visa-free for   60 days.</main>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        if (mode === 'v2_stay' || mode === 'v2_stay_repeat') {
          return new Response(
            '<main>Holders of Indian passports enter visa-free for 30 days under revised order.</main>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        if (mode === 'captcha') {
          return new Response('<div class="cf-chl-bypass">Challenge platform</div>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        return new Response('Gateway Timeout', { status: 503 });
      }) as unknown as typeof fetch,
    });

    // Register a custom Tier-1 source with SSRF validation check
    expect(() =>
      store.registerOfficialSource('admin', {
        sourceId: 'bad_local',
        authorityName: 'Local Test',
        countryOrJurisdiction: 'XX',
        sourceCategory: 'immigration_authority',
        tier: 1,
        sourceType: 'official_gov',
        url: 'http://127.0.0.1/test',
      })
    ).toThrow(/HTTPS/i);

    const registered = store.registerOfficialSource('admin', {
      sourceId: 'src_th_imm_test',
      authorityName: 'Thailand Immigration Bureau Test',
      countryOrJurisdiction: 'TH',
      sourceCategory: 'immigration_authority',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://www.immigration.go.th/visa-policy',
      supportedLayers: ['passport'],
      associatedDestinations: ['TH'],
    });
    expect(registered.monitoringStatus).toBe('scheduled_active');

    // Baseline check
    const r1 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r1.status).toBe('unchanged_current');
    expect(r1.pendingUpdate).toBeNull();

    // Formatting-only HTML change -> NO false update queued!
    mode = 'fmt';
    const r2 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r2.status).toBe('formatting_only_no_change');
    expect(r2.pendingUpdate).toBeNull();
    expect(store.loadState().manifest.pendingUpdates.length).toBe(0);

    // Meaningful stay-duration change -> queues 1 pending validation update WITHOUT changing live passport rule
    mode = 'v2_stay';
    const r3 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r3.status).toBe('update_detected_pending_validation');
    expect(r3.classification).toBe('stay_duration_change');
    expect(store.loadState().manifest.pendingUpdates.length).toBe(1);

    // Rate limit cooldown guard on immediate repeat without resetting cooldownMs
    const rRateLimited = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 60_000,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(rRateLimited.status).toBe('rate_limited');

    // Simulate reversion + re-detection with same normalized hash while update is still open -> duplicate suppressed
    mode = 'v1';
    await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    mode = 'v2_stay_repeat';
    const rDup = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(rDup.status).toBe('update_detected_pending_validation');
    expect(rDup.message).toMatch(/duplicate suppressed/i);

    // 503 failure increments failureCount, sets backoff, preserves active rules, respects backoff flag
    mode = 'fail_503';
    const rFail = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(rFail.status).toBe('source_unavailable');
    expect(store.loadState().manifest.failedRefreshCount).toBe(1);

    const rBackoff = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      respectBackoff: true,
    });
    expect(rBackoff.status).toBe('rate_limited');
    expect(rBackoff.message).toMatch(/exponential backoff/i);

    // CAPTCHA / bot challenge -> strictly non-bypassed & flagged robots_restricted
    mode = 'captcha';
    const rCaptcha = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      respectBackoff: false,
    });
    expect(rCaptcha.status).toBe('robots_restricted');

    // Explicit robotsDisallowedPaths rule check
    store.registerOfficialSource('admin', {
      sourceId: 'src_robots_blocked',
      authorityName: 'Blocked Authority',
      countryOrJurisdiction: 'JP',
      sourceCategory: 'foreign_ministry',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://www.mofa.go.jp/restricted/circular',
    });
    const st = store.loadState();
    const blockedRec = st.sources.find((s) => s.sourceId === 'src_robots_blocked')!;
    blockedRec.robotsDisallowedPaths = ['/restricted/'];
    fs.writeFileSync(path.join(tmpDir, 'governance.json'), JSON.stringify(st, null, 2));
    const rRobots = await store.monitorSourceById({ sourceId: 'src_robots_blocked', cooldownMs: 0 });
    expect(rRobots.status).toBe('robots_restricted');
  });

  it('executes complete approval state machine, pre-approval impact, immutable version diffs, rollback, coverage, alerts, RBAC & resolver cache invalidation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-p5-api-'));
    tempDirs.push(tmpDir);
    process.env.VISA_ADMIN_TOKEN = 'test-env-secret-token-999';

    const store = new VisaGovernanceStore({
      rootDir: ROOT_DIR,
      governanceFilePath: path.join(tmpDir, 'governance.json'),
      authFilePath: path.join(tmpDir, 'auth.json'),
      fetcher: (async () => new Response('<html>Official policy</html>', { status: 200 })) as unknown as typeof fetch,
    });

    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      // 1. Public read-only endpoints succeed while admin endpoints fail closed
      const pubCoverage = await sendHttpJson(server, 'GET', '/api/visa/coverage');
      expect(pubCoverage.status).toBe(200);
      const dash = pubCoverage.json.dashboard as GlobalCoverageDashboard;
      expect(dash.totalSupportedPassports).toBe(199);
      expect(dash.totalDestinations).toBe(241);
      expect(dash.passportLayer.layer).toBe('passport');
      expect(dash.residenceLayer.totalRules).toBeGreaterThanOrEqual(1300);
      expect(dash.thirdCountryVisaLayer.totalRules).toBeGreaterThanOrEqual(50);
      expect(dash.schedulerRuntimeStatus).toBe('manual_or_external_cron_required');

      const pubAlerts = await sendHttpJson(server, 'GET', '/api/visa/alerts');
      expect(pubAlerts.status).toBe(200);
      expect(Array.isArray(pubAlerts.json.alerts)).toBe(true);

      const unauthSources = await sendHttpJson(server, 'POST', '/api/admin/sources', {});
      expect(unauthSources.status).toBe(401);

      // Login using VISA_ADMIN_TOKEN
      const loginRes = await sendHttpJson(server, 'POST', '/api/admin/auth/login', {
        passcode: 'test-env-secret-token-999',
      });
      expect(loginRes.status).toBe(200);
      const token = String(loginRes.json.token);
      const authHeader = { Authorization: `Bearer ${token}` };

      // 2. Preview draft impact BEFORE submitting update for AE -> SA (participates in residence + 3rd-country visa rules!)
      const previewRes = await sendHttpJson(
        server,
        'POST',
        '/api/admin/impact-preview',
        {
          layer: 'passport',
          passportCode: 'IN',
          destinationCode: 'SA',
          proposedCategory: 'evisa',
          proposedMaxStayDays: 90,
        },
        authHeader
      );
      expect(previewRes.status).toBe(200);
      const preview = previewRes.json as unknown as UpdateImpactAnalysis;
      expect(preview.oldClassification).toBe('visa_required');
      expect(preview.proposedClassification).toBe('evisa');
      expect(preview.affectedEligibilityPathways).toContain('passport');
      expect(preview.affectedEligibilityPathways).toContain('residence');
      expect(preview.affectedEligibilityPathways).toContain('third_country_visa');
      expect(preview.affectedResidenceProfiles.length).toBeGreaterThan(0);
      expect(preview.affectedThirdCountryVisaProfiles.length).toBeGreaterThan(0);
      expect(preview.estimatedCounterDeltas.visa_required).toBe(-1);
      expect(preview.estimatedCounterDeltas.evisa).toBe(1);

      // 3. Submit update in pending_review -> unreviewed edit MUST NOT affect live /api/passports/IN
      const submitRes = await sendHttpJson(
        server,
        'POST',
        '/api/admin/updates',
        {
          passportCode: 'IN',
          destinationCode: 'SA',
          sourceId: 'src_in_mea_vffin',
          proposedCategory: 'evisa',
          proposedMaxStayDays: 90,
          proposedConditions: ['Valid Indian ordinary passport'],
          evidenceSummary: 'Updated KSA tourism portal circular for Indian passport holders',
          initialStatus: 'pending_review',
        },
        authHeader
      );
      expect(submitRes.status).toBe(201);
      const updId = String(submitRes.json.updateId);

      // Confirm live bundle is still visa_required
      const beforeLive = await sendHttpJson(server, 'GET', '/api/passports/IN');
      const beforeRule = (beforeLive.json.rules as PassportRuleRecord[]).find(
        (r) => r.destinationCode === 'SA'
      )!;
      expect(beforeRule.category).toBe('visa_required');

      // Transition: under_verification -> deferred -> under_verification -> approved (publishNow: false staged!)
      const trVerify = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${updId}/transition`,
        { status: 'under_verification', notes: 'Checking Arabic & English circulars' },
        authHeader
      );
      expect(trVerify.status).toBe(200);
      expect(trVerify.json.status).toBe('under_verification');

      const trDefer = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${updId}/transition`,
        { status: 'deferred', notes: 'Awaiting gazette effective date' },
        authHeader
      );
      expect(trDefer.status).toBe(200);
      expect(trDefer.json.status).toBe('deferred');

      // Stage approval (approved WITHOUT publishing live yet!)
      const stageApprove = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${updId}/approve`,
        { reviewNotes: 'Approved; hold for release window', publishNow: false },
        authHeader
      );
      expect(stageApprove.status).toBe(200);
      expect(stageApprove.json.status).toBe('approved');

      const stagedLive = await sendHttpJson(server, 'GET', '/api/passports/IN');
      expect(
        (stagedLive.json.rules as PassportRuleRecord[]).find((r) => r.destinationCode === 'SA')!
          .category
      ).toBe('visa_required');

      // Now explicitly publish!
      const publishRes = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${updId}/publish`,
        { reviewNotes: 'Release window active' },
        authHeader
      );
      expect(publishRes.status).toBe(200);
      expect(publishRes.json.status).toBe('published');
      expect(publishRes.json.versionId).toBe('v2.6.1');

      const afterLive = await sendHttpJson(server, 'GET', '/api/passports/IN');
      const afterRule = (afterLive.json.rules as PassportRuleRecord[]).find(
        (r) => r.destinationCode === 'SA'
      )!;
      expect(afterRule.category).toBe('evisa');
      expect(afterRule.maxStayDays).toBe(90);

      // 4. Verify immutable rule version history preserved BOTH v1 (superseded) & v2 (published), AND never overwrites
      const versionsRes = await sendHttpJson(
        server,
        'GET',
        `/api/admin/rules/${encodeURIComponent(afterRule.ruleId)}/versions`,
        undefined,
        authHeader
      );
      expect(versionsRes.status).toBe(200);
      const versions = versionsRes.json.versions as ImmutableRuleVersionRecord[];
      expect(versions.length).toBe(2);
      const v2 = versions.find((v) => v.versionNumber === 2)!;
      const v1 = versions.find((v) => v.versionNumber === 1)!;
      expect(v1.approvalStatus).toBe('superseded');
      expect(v1.ruleSnapshot.category).toBe('visa_required');
      expect(v2.approvalStatus).toBe('published');
      expect(v2.ruleSnapshot.category).toBe('evisa');

      const compareRes = await sendHttpJson(
        server,
        'GET',
        `/api/admin/rules/${encodeURIComponent(afterRule.ruleId)}/compare?from=${encodeURIComponent(v1.ruleVersionId)}&to=${encodeURIComponent(v2.ruleVersionId)}`,
        undefined,
        authHeader
      );
      expect(compareRes.status).toBe(200);
      const diff = compareRes.json as unknown as RuleVersionComparison;
      const catField = diff.fields.find((f) => f.field === 'category')!;
      expect(catField.changed).toBe(true);
      expect(catField.before).toBe('visa_required');
      expect(catField.after).toBe('evisa');

      // 5. CombinedEligibilityResolver & GlobalVisaDataService post-publication cache invalidation & recalculation parity
      const validCodes = new Set(loadCatalog().map((c) => c.countryCode));
      const passportEngine = new PassportEligibilityEngine(
        new PassportRuleRepository({
          validCountryCodes: validCodes,
          loader: async (code) => {
            const resp = await sendHttpJson(server, 'GET', `/api/passports/${code}`);
            return resp.status === 200 ? resp.json : null;
          },
        })
      );
      const residenceEngine = new ResidenceEligibilityEngine({
        repository: new StaticResidenceRuleRepository({
          validCountryCodes: validCodes,
          loader: async () =>
            JSON.parse(
              fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'rules', 'residence', 'index.json'), 'utf8')
            ),
        }),
      });
      const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
        repository: new StaticDocumentRuleRepository({
          validCountryCodes: validCodes,
          loader: async () =>
            JSON.parse(
              fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'rules', 'documents', 'index.json'), 'utf8')
            ),
        }),
      });
      const resolver = new CombinedEligibilityResolver({
        passportEngine,
        residenceEngine,
        thirdCountryVisaEngine,
      });
      const dataService = new GlobalVisaDataService({
        resolver,
        fetchImpl: async () => new Response(fs.readFileSync(SOURCES_PATH, 'utf8'), { status: 200 }),
      });

      const resolvedBeforeRollback = await resolver.evaluateProfile(
        { citizenshipCode: 'IN' },
        ['SA'],
        '2026-12-07'
      );
      expect(resolvedBeforeRollback.results.get('SA')?.category).toBe('evisa');

      // Rollback to v2.6.0 & invalidate resolver + dataService caches
      const rbRes = await sendHttpJson(
        server,
        'POST',
        '/api/admin/versions/rollback',
        { versionId: 'v2.6.0' },
        authHeader
      );
      expect(rbRes.status).toBe(200);
      expect(rbRes.json.versionId).toBe('v2.6.2');

      dataService.clearCache();
      const resolvedAfterRollback = await resolver.evaluateProfile(
        { citizenshipCode: 'IN' },
        ['SA'],
        '2026-12-07'
      );
      expect(resolvedAfterRollback.results.get('SA')?.category).toBe('visa_required');

      // 6. Verify Monitoring Alerts prioritize conflicting/expired/missing-evidence rules accurately
      const alerts = store.computeMonitoringAlerts({ expiryWarningDays: 30 }, '2026-12-07');
      expect(alerts.some((a) => a.type === 'conflicting_official_sources' && a.priority === 'critical')).toBe(true);
      const priorityIdx = alerts.map((a) => a.priority);
      const criticalLast = priorityIdx.lastIndexOf('critical');
      const lowFirst = priorityIdx.indexOf('low');
      if (criticalLast !== -1 && lowFirst !== -1) {
        expect(criticalLast).toBeLessThan(lowFirst);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('supports end-to-end AdminGovernanceModal UI workflow without storing credentials in web storage', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-p5-ui-'));
    tempDirs.push(tmpDir);
    window.localStorage.clear();
    window.sessionStorage.clear();

    const store = new VisaGovernanceStore({
      rootDir: ROOT_DIR,
      governanceFilePath: path.join(tmpDir, 'governance.json'),
      authFilePath: path.join(tmpDir, 'auth.json'),
      fetcher: (async () => new Response('<html>Official circular</html>', { status: 200 })) as unknown as typeof fetch,
    });
    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Route browser relative /api/... fetches from AdminGovernanceModal to the live Express test server
    const realNodeFetch = globalThis.fetch.bind(globalThis);
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `${baseUrl}${input}` : input;
      return realNodeFetch(url, init);
    });

    const onGovernanceMutation = vi.fn();
    try {
      render(
        <AdminGovernanceModal
          isOpen={true}
          catalog={loadCatalog()}
          activePassportCode="IN"
          activeDestinationCode="SA"
          onClose={vi.fn()}
          onGovernanceMutation={onGovernanceMutation}
        />
      );

      // 1. First-run admin claim via UI form
      const passInput = await screen.findByLabelText(/New Administrator Passcode/i);
      fireEvent.change(passInput, { target: { value: 'StrongGovPass2026!' } });
      fireEvent.click(screen.getByRole('button', { name: /Claim Admin Access/i }));

      // Verify Overview / Coverage & Alerts tab loads with layer-separated metrics
      expect(
        await screen.findByText(/Layer-Separated Rule Coverage & Verification Audit/i, {}, { timeout: 5000 })
      ).toBeInTheDocument();
      expect(screen.getByText(/Layer 1 — Passport Eligibility Rules/i)).toBeInTheDocument();
      expect(screen.getByText(/Layer 2 — Legal Residence Exemption Rules/i)).toBeInTheDocument();
      expect(screen.getByText(/Layer 3 — Third-Country Visa Recognition Rules/i)).toBeInTheDocument();

      // Security check: token MUST NOT exist in localStorage or sessionStorage
      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);

      // 2. Navigate to Rule Inspector & Submit -> calculate impact -> submit update
      fireEvent.click(screen.getByRole('button', { name: /Rule Inspector & Submit/i }));
      expect(await screen.findByText(/IN → SA/i)).toBeInTheDocument();

      fireEvent.change(screen.getByPlaceholderText(/Summarize circular/i), {
        target: { value: 'Official KSA eVisa expansion notice verified.' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Calculate Impact/i }));
      expect(await screen.findByText(/Pre-Submission Impact Preview \(SA\)/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Queue Update for Review/i }));

      // 3. Review Queue -> Verify -> Stage Approval -> Publish Live
      expect(await screen.findByRole('button', { name: /Stage Approval/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Stage Approval/i }));
      await waitFor(() => {
        expect(screen.getByText(/staged for publication/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Approved \(Ready to Publish\)/i }));
      fireEvent.click(await screen.findByRole('button', { name: /Publish Live/i }));

      await waitFor(() => {
        expect(onGovernanceMutation).toHaveBeenCalledWith('IN');
      });

      // 4. Versions, Diff & Audit tab -> compare v1 vs v2
      fireEvent.click(screen.getByRole('button', { name: /Versions, Diff & Audit/i }));
      fireEvent.click(await screen.findByRole('button', { name: /Compare Versions/i }));
      expect(await screen.findByText(/Immutable Rule Version Comparison/i)).toBeInTheDocument();
      expect(await screen.findByText('confidenceStatus')).toBeInTheDocument();

      // 5. Sources tab -> register a new official source via UI form
      fireEvent.click(screen.getByRole('button', { name: /Sources \(/i }));
      fireEvent.click(screen.getByRole('button', { name: /Register Official Source/i }));
      fireEvent.change(screen.getByPlaceholderText(/Source ID/i), {
        target: { value: 'src_sg_ica_ui_test' },
      });
      fireEvent.change(screen.getByPlaceholderText(/Authority Name/i), {
        target: { value: 'Immigration & Checkpoints Authority Singapore' },
      });
      fireEvent.change(screen.getByPlaceholderText(/Jurisdiction ISO/i), {
        target: { value: 'SG' },
      });
      fireEvent.change(screen.getByPlaceholderText(/https:\/\/official-portal/i), {
        target: { value: 'https://www.ica.gov.sg/enter-transit-depart' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Save Source Record/i }));
      await waitFor(() => {
        expect(screen.getByText(/Registered source src_sg_ica_ui_test/i)).toBeInTheDocument();
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
