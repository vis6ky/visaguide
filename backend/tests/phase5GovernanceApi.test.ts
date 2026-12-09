import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DestinationCatalogItem,
  GlobalCoverageDashboard,
  ImmutableRuleVersionRecord,
  PassportRuleRecord,
  RuleVersionComparison,
  UpdateImpactAnalysis,
} from '@visaguide/shared-types';
import { createGovernanceApp } from '../src/app';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import {
  CombinedEligibilityResolver,
  GlobalVisaDataService,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
} from '../src/engine';
import { VisaGovernanceStore } from '../src/governance/governanceStore';
import {
  classifyContentDiff,
  computeExponentialBackoffMs,
  isPathDisallowedByRobots,
  normalizeSourcePayload,
} from '../src/monitoring/sourceMonitor';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();
const CATALOG_PATH = path.join(DATA_DIR, 'countries.catalog.json');
const SOURCES_PATH = path.join(DATA_DIR, 'rules', 'sources.json');

function loadCatalog(): DestinationCatalogItem[] {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as DestinationCatalogItem[];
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

describe('Phase 5 — Automated Data Refresh, Monitoring, Versioning & Governance API', () => {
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

    const captchaHtml = normalizeSourcePayload(
      '<div class="g-recaptcha">Verify you are human</div>',
      'text/html'
    );
    expect(captchaHtml.accessRestrictionDetected).toBe('captcha_protected');
    expect(isPathDisallowedByRobots('https://example.gov/private/circulars', ['/private/'])).toBe(
      true
    );
    expect(computeExponentialBackoffMs(3, 1000)).toBe(8000);
  });

  it('monitors sources cleanly: ignores formatting churn, handles failure/robots/backoff, suppresses duplicates, and preserves active verified rules', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-p5-mon-'));
    tempDirs.push(tmpDir);

    let mode: 'v1' | 'fmt' | 'v2_stay' | 'v2_stay_repeat' | 'fail_503' | 'captcha' = 'v1';
    const store = new VisaGovernanceStore({
      rootDir: BACKEND_ROOT,
      dataDir: DATA_DIR,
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

    const r1 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r1.status).toBe('unchanged_current');
    expect(r1.pendingUpdate).toBeNull();

    mode = 'fmt';
    const r2 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r2.status).toBe('formatting_only_no_change');
    expect(r2.pendingUpdate).toBeNull();
    expect(store.loadState().manifest.pendingUpdates.length).toBe(0);

    mode = 'v2_stay';
    const r3 = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(r3.status).toBe('update_detected_pending_validation');
    expect(r3.classification).toBe('stay_duration_change');
    expect(store.loadState().manifest.pendingUpdates.length).toBe(1);

    const rRateLimited = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 60_000,
      affectedContext: { passportCode: 'IN', destinationCode: 'TH' },
    });
    expect(rRateLimited.status).toBe('rate_limited');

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

    mode = 'captcha';
    const rCaptcha = await store.monitorSourceById({
      sourceId: 'src_th_imm_test',
      cooldownMs: 0,
      respectBackoff: false,
    });
    expect(rCaptcha.status).toBe('robots_restricted');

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
    const rRobots = await store.monitorSourceById({
      sourceId: 'src_robots_blocked',
      cooldownMs: 0,
    });
    expect(rRobots.status).toBe('robots_restricted');
  });

  it('executes complete approval state machine, pre-approval impact, immutable version diffs, rollback, coverage, alerts, RBAC & resolver cache invalidation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-p5-api-'));
    tempDirs.push(tmpDir);
    process.env.VISA_ADMIN_TOKEN = 'test-env-secret-token-999';

    const store = new VisaGovernanceStore({
      rootDir: BACKEND_ROOT,
      dataDir: DATA_DIR,
      governanceFilePath: path.join(tmpDir, 'governance.json'),
      authFilePath: path.join(tmpDir, 'auth.json'),
      fetcher: (async () =>
        new Response('<html>Official policy</html>', { status: 200 })) as unknown as typeof fetch,
    });

    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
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

      const loginRes = await sendHttpJson(server, 'POST', '/api/admin/auth/login', {
        passcode: 'test-env-secret-token-999',
      });
      expect(loginRes.status).toBe(200);
      const token = String(loginRes.json.token);
      const authHeader = { Authorization: `Bearer ${token}` };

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

      const beforeLive = await sendHttpJson(server, 'GET', '/api/passports/IN');
      const beforeRule = (beforeLive.json.rules as PassportRuleRecord[]).find(
        (r) => r.destinationCode === 'SA'
      )!;
      expect(beforeRule.category).toBe('visa_required');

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
              fs.readFileSync(path.join(DATA_DIR, 'rules', 'residence', 'index.json'), 'utf8')
            ),
        }),
      });
      const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
        repository: new StaticDocumentRuleRepository({
          validCountryCodes: validCodes,
          loader: async () =>
            JSON.parse(
              fs.readFileSync(path.join(DATA_DIR, 'rules', 'documents', 'index.json'), 'utf8')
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

      const evalDate = new Date().toISOString().slice(0, 10);
      const resolvedBeforeRollback = await resolver.evaluateProfile(
        { citizenshipCode: 'IN' },
        ['SA'],
        evalDate
      );
      expect(resolvedBeforeRollback.results.get('SA')?.category).toBe('evisa');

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
        evalDate
      );
      expect(resolvedAfterRollback.results.get('SA')?.category).toBe('visa_required');

      const alerts = store.computeMonitoringAlerts({ expiryWarningDays: 30 }, '2026-12-07');
      expect(
        alerts.some((a) => a.type === 'conflicting_official_sources' && a.priority === 'critical')
      ).toBe(true);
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
});
