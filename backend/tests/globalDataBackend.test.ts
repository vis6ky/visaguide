import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DestinationCatalogItem } from '@visaguide/shared-types';
import { createGovernanceApp } from '../src/app';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import {
  classifyRecordFreshness,
  EligibilityEngine,
  evaluateEligibility,
  GlobalVisaDataService,
  PassportRuleRepository,
  searchGlobalVisaRecords,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  validateDocumentBundle,
  validatePassportBundle,
  validateResidenceBundle,
  type PassportRuleBundle,
  type PassportRuleRecord,
  type PendingRuleUpdate,
  type SourceRegistryBundle,
  type SourceRegistryRecord,
} from '../src/engine';
import { VisaGovernanceStore } from '../src/governance/governanceStore';
import { isSafeOfficialHttpsUrl } from '../src/monitoring/ssrfGuard';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();
const CATALOG_PATH = path.join(DATA_DIR, 'countries.catalog.json');
const PASSPORTS_DIR = path.join(DATA_DIR, 'rules', 'passports');
const SOURCES_PATH = path.join(DATA_DIR, 'rules', 'sources.json');
const VERSIONS_PATH = path.join(DATA_DIR, 'rules', 'versions.json');

function loadCatalog(): DestinationCatalogItem[] {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as DestinationCatalogItem[];
}

function loadSourceRegistry(): SourceRegistryBundle {
  return JSON.parse(fs.readFileSync(SOURCES_PATH, 'utf8')) as SourceRegistryBundle;
}

function createDiskEngine(validCodes: Set<string>): EligibilityEngine {
  const passportRepo = new PassportRuleRepository({
    validCountryCodes: validCodes,
    loader: async (code) => {
      const p = path.join(PASSPORTS_DIR, `${code}.json`);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  const residenceRepo = new StaticResidenceRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(
        fs.readFileSync(path.join(DATA_DIR, 'rules', 'residence', 'index.json'), 'utf8')
      ),
  });
  const docRepo = new StaticDocumentRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(
        fs.readFileSync(path.join(DATA_DIR, 'rules', 'documents', 'index.json'), 'utf8')
      ),
  });
  return new EligibilityEngine(passportRepo, residenceRepo, docRepo);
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

describe('Phase 2.3 & 199-Passport Dataset Parity — Global Data Architecture & Governance Backend', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.VISA_ADMIN_TOKEN;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('guarantees exact 1:1 parity across all 199 selectable passports and validates source/version manifests', () => {
    const catalog = loadCatalog();
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const selectablePassports = catalog
      .filter((c) => c.isSelectablePassport)
      .map((c) => c.countryCode);
    const bundleFiles = fs
      .readdirSync(PASSPORTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''));

    expect(selectablePassports.length).toBe(199);
    expect(bundleFiles.length).toBe(199);
    expect(new Set(bundleFiles)).toEqual(new Set(selectablePassports));

    for (const passportCode of selectablePassports) {
      const raw = JSON.parse(
        fs.readFileSync(path.join(PASSPORTS_DIR, `${passportCode}.json`), 'utf8')
      );
      const bundle = validatePassportBundle(raw, validCodes);
      const verifiedRules = bundle.rules.filter(
        (r) => r.confidenceStatus === 'verified_official'
      );
      expect(verifiedRules.length).toBeGreaterThanOrEqual(32);

      const selfRule = bundle.rules.find((r) => r.destinationCode === passportCode);
      expect(selfRule).toBeDefined();
      expect(selfRule?.confidenceStatus).toBe('verified_official');
      expect(selfRule?.category).toBe('visa_free');
    }

    const sourceRegistry = loadSourceRegistry();
    expect(sourceRegistry.sources.length).toBeGreaterThan(200);
    for (const src of sourceRegistry.sources) {
      expect([1, 2, 3]).toContain(src.tier);
      expect(src.url.startsWith('https://')).toBe(true);
    }

    const versions = JSON.parse(fs.readFileSync(VERSIONS_PATH, 'utf8')) as {
      currentVersion: string;
      snapshots: Array<{ versionId: string }>;
      auditHistory: Array<{ auditId: string }>;
    };
    expect(versions.currentVersion).toBe('v2.6.0');
    expect(versions.snapshots.map((s) => s.versionId)).toContain('v2.6.0');
    expect(versions.auditHistory.length).toBeGreaterThanOrEqual(1);
  });

  it('produces nationality-accurate official rules across all major test passports and sample global peers', () => {
    const catalog = loadCatalog();
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const destCodes = catalog.filter((c) => c.countryCode !== 'AQ').map((c) => c.countryCode);
    const resBundle = validateResidenceBundle(
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules', 'residence', 'index.json'), 'utf8')),
      validCodes
    );
    const docBundle = validateDocumentBundle(
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules', 'documents', 'index.json'), 'utf8')),
      validCodes
    );
    const EVAL_DATE = '2026-12-01';

    const cases: Array<{
      passport: string;
      checks: Array<[string, string]>;
    }> = [
      {
        passport: 'IN',
        checks: [
          ['IN', 'visa_free'],
          ['NP', 'visa_free'],
          ['TH', 'visa_free'],
          ['ID', 'visa_on_arrival'],
          ['MV', 'visa_on_arrival'],
          ['VN', 'evisa'],
          ['LK', 'eta'],
          ['US', 'visa_required'],
          ['GB', 'visa_required'],
          ['FR', 'visa_required'],
          ['PH', 'visa_free'],
        ],
      },
      {
        passport: 'AE',
        checks: [
          ['AE', 'visa_free'],
          ['SA', 'visa_free'],
          ['QA', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_free'],
          ['HK', 'visa_free'],
          ['GB', 'eta'],
          ['KR', 'eta'],
          ['IN', 'evisa'],
          ['US', 'visa_required'],
          ['TW', 'visa_required'],
          ['MX', 'visa_required'],
          ['ZA', 'visa_required'],
          ['TD', 'visa_free'],
          ['SS', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'US',
        checks: [
          ['US', 'visa_free'],
          ['CA', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_required'],
          ['RU', 'visa_required'],
          ['GB', 'eta'],
          ['BR', 'evisa'],
          ['IN', 'evisa'],
          ['ID', 'visa_on_arrival'],
          ['FR', 'visa_free'],
          ['TD', 'no_admission'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'GB',
        checks: [
          ['GB', 'visa_free'],
          ['IE', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['CA', 'eta'],
          ['RU', 'visa_required'],
          ['IN', 'evisa'],
          ['FR', 'visa_free'],
        ],
      },
      {
        passport: 'DE',
        checks: [
          ['DE', 'visa_free'],
          ['FR', 'visa_free'],
          ['ES', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['RU', 'evisa'],
          ['IN', 'evisa'],
          ['PH', 'visa_free'],
          ['MO', 'visa_free'],
        ],
      },
      {
        passport: 'FR',
        checks: [
          ['FR', 'visa_free'],
          ['DE', 'visa_free'],
          ['IT', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['RU', 'evisa'],
          ['IN', 'evisa'],
        ],
      },
      {
        passport: 'JP',
        checks: [
          ['JP', 'visa_free'],
          ['SG', 'visa_free'],
          ['CN', 'visa_free'],
          ['KR', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['AU', 'eta'],
          ['IN', 'evisa'],
          ['RU', 'evisa'],
        ],
      },
      {
        passport: 'SG',
        checks: [
          ['SG', 'visa_free'],
          ['CN', 'visa_free'],
          ['JP', 'visa_free'],
          ['KH', 'visa_free'],
          ['KE', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['IN', 'evisa'],
          ['RU', 'evisa'],
        ],
      },
      {
        passport: 'CA',
        checks: [
          ['CA', 'visa_free'],
          ['US', 'visa_free'],
          ['CN', 'visa_free'],
          ['GB', 'eta'],
          ['AU', 'eta'],
          ['BR', 'evisa'],
          ['RU', 'visa_required'],
        ],
      },
      {
        passport: 'AU',
        checks: [
          ['AU', 'visa_free'],
          ['NZ', 'visa_free'],
          ['CN', 'visa_free'],
          ['GB', 'eta'],
          ['US', 'eta'],
          ['BR', 'evisa'],
          ['RU', 'visa_required'],
        ],
      },
      {
        passport: 'BR',
        checks: [
          ['BR', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['GB', 'eta'],
          ['IL', 'eta'],
          ['US', 'visa_required'],
          ['FR', 'visa_free'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'CN',
        checks: [
          ['CN', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['DE', 'visa_required'],
          ['US', 'visa_required'],
          ['GB', 'visa_required'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'CU',
        checks: [
          ['CU', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['DE', 'visa_required'],
          ['FR', 'visa_required'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
    ];

    for (const c of cases) {
      const bundle = validatePassportBundle(
        JSON.parse(fs.readFileSync(path.join(PASSPORTS_DIR, `${c.passport}.json`), 'utf8')),
        validCodes
      );
      const summary = evaluateEligibility({
        profile: { citizenshipCode: c.passport },
        destinationCodes: destCodes,
        bundle,
        residenceBundle: resBundle,
        documentBundle: docBundle,
        evaluationDate: EVAL_DATE,
      });

      const total = Object.values(summary.counts).reduce((a, b) => a + b, 0);
      expect(total).toBe(241);
      for (const [dest, expectedCategory] of c.checks) {
        expect(summary.results.get(dest)?.category, `${c.passport} -> ${dest}`).toBe(
          expectedCategory
        );
      }
    }
  });

  it('rejects unsupported passport identifiers gracefully without falling back to India', async () => {
    const validCodes = new Set(loadCatalog().map((c) => c.countryCode));
    const repo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (passportCode) => {
        const p = path.join(PASSPORTS_DIR, `${passportCode}.json`);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    });
    await expect(repo.getPassportBundle('INVALID')).rejects.toThrow(/Invalid passport code/i);
    expect(await repo.getPassportBundle('ZZ')).toBeNull();
  });

  it('dynamically retrieves any selected passport through the common service without hardcoding country logic or duplicating counts', async () => {
    const catalog = loadCatalog();
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const destinationCodes = catalog
      .filter((c) => c.countryCode !== 'AQ')
      .map((c) => c.countryCode);
    const duplicatedDestinations = [...destinationCodes, 'US', 'SG', 'AE', 'FR'];
    const engine = createDiskEngine(validCodes);
    const sourceRegistry = loadSourceRegistry();

    const service = new GlobalVisaDataService({
      engine,
      fetchImpl: async () =>
        new Response(JSON.stringify(sourceRegistry), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const testPassports = ['IN', 'AE', 'US', 'GB', 'DE', 'JP', 'BR', 'CU', 'IL', 'KZ'];
    for (const passportCode of testPassports) {
      const bundle = await engine.getPassportBundle(passportCode);
      expect(bundle).not.toBeNull();
      const snapshot = await service.loadCitizenshipDataset(
        { citizenshipCode: passportCode },
        duplicatedDestinations,
        bundle,
        '2026-12-01'
      );

      const sumCounts = Object.values(snapshot.summary.counts).reduce((a, b) => a + b, 0);
      expect(sumCounts).toBe(241);
      expect(
        (snapshot.summary.confirmedOfficialCount ?? 0) +
          (snapshot.summary.moreInfoRequiredCount ?? 0) +
          snapshot.summary.counts.unknown
      ).toBe(241);

      if (['AE', 'BR', 'CU'].includes(passportCode)) {
        expect(snapshot.summary.confidenceDistribution.verified_official).toBeGreaterThanOrEqual(
          190
        );
        expect(snapshot.summary.confirmedOfficialCount).toBeGreaterThanOrEqual(150);
        expect(snapshot.summary.counts.unknown).toBeLessThanOrEqual(50);
        expect(snapshot.summary.counts.unknown).toBeGreaterThanOrEqual(35);
        expect(snapshot.summary.results.get(passportCode)?.category).toBe('visa_free');
        expect(snapshot.summary.results.get('MV')?.category).toBe('visa_on_arrival');
        expect(snapshot.summary.results.get('KP')?.category).toBe('unknown');
        expect(snapshot.freshnessCounts.unverified).toBeGreaterThan(0);
        expect(snapshot.freshnessCounts.no_data_available).toBeGreaterThan(0);
      }
    }
  });

  it('classifies all 7 DataFreshnessStatus states strictly separate from verified confidence', () => {
    const baseVerifiedRule: PassportRuleRecord = {
      ruleId: 'r1',
      passportCode: 'IN',
      destinationCode: 'TH',
      rawRequirement: 'visa free',
      proposedCategory: 'visa_free',
      category: 'visa_free',
      maxStayDays: 60,
      stayPeriodNotes: '60 days',
      confidenceStatus: 'verified_official',
      conditions: [],
      sources: [
        {
          sourceId: 'src_th',
          authorityName: 'Thai MFA',
          sourceType: 'official_gov',
          url: 'https://www.thaievisa.go.th',
          retrievedAt: '2026-11-25',
        },
      ],
      effectiveFrom: '2026-01-01',
      effectiveUntil: null,
      lastVerifiedAt: '2026-11-25',
      verificationCycleDays: 30,
      notes: null,
    };

    expect(
      classifyRecordFreshness({ rule: null, evaluationDate: '2026-12-01' })
    ).toBe('no_data_available');

    expect(
      classifyRecordFreshness({ rule: baseVerifiedRule, evaluationDate: '2026-12-01' })
    ).toBe('recently_verified');

    expect(
      classifyRecordFreshness({
        rule: { ...baseVerifiedRule, lastVerifiedAt: '2026-11-05' },
        evaluationDate: '2026-12-01',
      })
    ).toBe('verification_due');

    expect(
      classifyRecordFreshness({
        rule: { ...baseVerifiedRule, lastVerifiedAt: '2026-09-01' },
        evaluationDate: '2026-12-01',
      })
    ).toBe('stale');

    const pendingUpdate: PendingRuleUpdate = {
      updateId: 'u1',
      passportCode: 'IN',
      destinationCode: 'TH',
      detectedAt: '2026-12-01T00:00:00Z',
      sourceId: 'src_th',
      sourceUrl: 'https://www.thaievisa.go.th',
      previousCategory: 'visa_free',
      proposedCategory: 'eta',
      proposedMaxStayDays: 60,
      proposedConditions: [],
      proposedNotes: null,
      evidenceSummary: 'Upstream circular changed',
      contentHash: 'abc',
      status: 'pending_validation',
    };
    expect(
      classifyRecordFreshness({
        rule: baseVerifiedRule,
        evaluationDate: '2026-12-01',
        pendingUpdate,
      })
    ).toBe('update_detected_pending_validation');

    const unavailableSource: SourceRegistryRecord = {
      sourceId: 'src_th',
      authorityName: 'Thai MFA',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://www.thaievisa.go.th',
      license: 'Government Public Notice',
      updateFrequency: 'weekly',
      status: 'unavailable',
      lastCheckedAt: '2026-12-01',
      etag: null,
      httpStatus: 503,
      contentHash: null,
      failureCount: 1,
      lastError: 'HTTP 503',
    };
    expect(
      classifyRecordFreshness({
        rule: baseVerifiedRule,
        evaluationDate: '2026-12-01',
        sourceRecord: unavailableSource,
      })
    ).toBe('source_unavailable');

    expect(
      classifyRecordFreshness({
        rule: {
          ...baseVerifiedRule,
          confidenceStatus: 'partially_verified',
          lastVerifiedAt: '2026-12-01',
          provenance: {
            tier: 3,
            provider: 'Open dataset',
            methodology: 'Research',
            license: 'MIT',
          },
        },
        evaluationDate: '2026-12-01',
      })
    ).toBe('unverified');
  });

  it('implements caching, cooldown rate limiting, retry backoff, and safe pending queueing in GlobalVisaDataService', async () => {
    const catalog = loadCatalog();
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const engine = createDiskEngine(validCodes);
    const sourceRegistry = loadSourceRegistry();
    const inBundle = (await engine.getPassportBundle('IN')) as PassportRuleBundle;
    const thRule = inBundle.rules.find((r) => r.destinationCode === 'TH')!;

    let sourceFetchCount = 0;
    let refreshAttempt = 0;
    let currentTimeMs = 1_000_000;

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('sources')) {
        sourceFetchCount += 1;
        return new Response(JSON.stringify(sourceRegistry), { status: 200 });
      }
      refreshAttempt += 1;
      if (refreshAttempt <= 3) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          status: 'update_detected_pending_validation',
          checkedAt: '2026-12-01',
          freshnessStatus: 'update_detected_pending_validation',
          httpStatus: 200,
          message: 'Upstream change detected; queued pending validation.',
          pendingUpdate: {
            updateId: 'upd_test_1',
            passportCode: 'IN',
            destinationCode: 'TH',
            detectedAt: '2026-12-01T08:00:00Z',
            sourceId: thRule.sources[0].sourceId,
            sourceUrl: thRule.sources[0].url,
            previousCategory: thRule.category,
            proposedCategory: 'eta',
            proposedMaxStayDays: 60,
            proposedConditions: [],
            proposedNotes: 'Pending validation',
            evidenceSummary: 'Hash changed',
            contentHash: 'deadbeef',
            status: 'pending_validation',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const service = new GlobalVisaDataService({
      engine,
      fetchImpl: mockFetch as unknown as typeof fetch,
      minRefreshCooldownMs: 30_000,
      maxRetries: 2,
      retryDelayMs: 0,
      nowMs: () => currentTimeMs,
    });

    await service.getSourceRegistry();
    await service.getSourceRegistry();
    expect(sourceFetchCount).toBe(1);

    const failedOutcome = await service.refreshDestinationRule({
      passportCode: 'IN',
      destinationCode: 'TH',
      rule: thRule,
    });
    expect(failedOutcome.status).toBe('source_unavailable');
    expect(failedOutcome.freshnessStatus).toBe('source_unavailable');
    expect(refreshAttempt).toBe(3);

    const rateLimited = await service.refreshDestinationRule({
      passportCode: 'IN',
      destinationCode: 'TH',
      rule: thRule,
    });
    expect(rateLimited.status).toBe('rate_limited');
    expect(refreshAttempt).toBe(3);

    currentTimeMs += 31_000;
    const changeOutcome = await service.refreshDestinationRule({
      passportCode: 'IN',
      destinationCode: 'TH',
      rule: thRule,
    });
    expect(changeOutcome.status).toBe('update_detected_pending_validation');

    const snapshot = await service.loadCitizenshipDataset(
      { citizenshipCode: 'IN' },
      ['TH'],
      inBundle,
      '2026-12-01'
    );
    const thResult = snapshot.summary.results.get('TH')!;
    expect(thResult.category).toBe(thRule.category);
    expect(thResult.hasPendingUpdate).toBe(true);
    expect(thResult.freshnessStatus).toBe('update_detected_pending_validation');
  });

  it('supports global search across destinations, passports, visa eligibility categories, and registered sources', async () => {
    const catalog = loadCatalog();
    const validCodes = new Set(catalog.map((c) => c.countryCode));
    const engine = createDiskEngine(validCodes);
    const sourceRegistry = loadSourceRegistry();
    const summary = await engine.evaluateProfile(
      { citizenshipCode: 'IN' },
      catalog.filter((c) => c.countryCode !== 'AQ').map((c) => c.countryCode),
      '2026-12-01'
    );

    const destAndPassportMatches = searchGlobalVisaRecords({
      query: 'India',
      catalog,
      resultsByDestination: summary.results,
      sources: sourceRegistry.sources,
    });
    expect(
      destAndPassportMatches.some((m) => m.kind === 'destination' && m.countryCode === 'IN')
    ).toBe(true);
    expect(
      destAndPassportMatches.some((m) => m.kind === 'passport' && m.passportCode === 'IN')
    ).toBe(true);

    const categoryMatches = searchGlobalVisaRecords({
      query: 'evisa',
      catalog,
      resultsByDestination: summary.results,
      sources: sourceRegistry.sources,
    });
    expect(
      categoryMatches.some((m) => m.kind === 'eligibility' && m.category === 'evisa')
    ).toBe(true);

    const sourceMatches = searchGlobalVisaRecords({
      query: 'Ministry of External Affairs',
      catalog,
      resultsByDestination: summary.results,
      sources: sourceRegistry.sources,
    });
    expect(
      sourceMatches.some((m) => m.kind === 'source' && m.sourceUrl?.includes('mea.gov.in'))
    ).toBe(true);
  });

  it('enforces admin authentication, SSRF safety, Tier 1/2 approval gating, scheduled verification, and rollback in VisaGovernanceStore & Express server', async () => {
    expect(isSafeOfficialHttpsUrl('https://www.mea.gov.in/VFFIN.htm')).toBe(true);
    expect(isSafeOfficialHttpsUrl('http://www.mea.gov.in/VFFIN.htm')).toBe(false);
    expect(isSafeOfficialHttpsUrl('https://127.0.0.1/admin')).toBe(false);
    expect(isSafeOfficialHttpsUrl('https://169.254.169.254/latest')).toBe(false);
    expect(isSafeOfficialHttpsUrl('https://localhost:3000')).toBe(false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-gov-'));
    tempDirs.push(tmpDir);

    let remoteCall = 0;
    const mockUpstreamFetch = vi.fn(async () => {
      remoteCall += 1;
      if (remoteCall === 1) {
        return new Response('<html>Official circular v1</html>', { status: 200 });
      }
      if (remoteCall === 2) {
        return new Response('<html>Official circular v2 UPDATED</html>', { status: 200 });
      }
      return new Response('Down', { status: 503 });
    });

    const store = new VisaGovernanceStore({
      rootDir: BACKEND_ROOT,
      dataDir: DATA_DIR,
      governanceFilePath: path.join(tmpDir, 'governance.json'),
      authFilePath: path.join(tmpDir, 'admin-auth.json'),
      fetcher: mockUpstreamFetch as unknown as typeof fetch,
    });

    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const unauth = await sendHttpJson(server, 'GET', '/api/admin/governance');
      expect(unauth.status).toBe(401);

      const claim = await sendHttpJson(server, 'POST', '/api/admin/auth/claim', {
        passcode: 'AdminStrongPass123!',
      });
      expect(claim.status).toBe(200);
      const token = String(claim.json.token);

      const secondClaim = await sendHttpJson(server, 'POST', '/api/admin/auth/claim', {
        passcode: 'AnotherPass999!',
      });
      expect(secondClaim.status).toBe(403);

      const initialRefresh = await store.checkAndQueueSourceRefresh({
        passportCode: 'IN',
        destinationCode: 'TH',
        cooldownMs: 0,
      });
      expect(initialRefresh.status).toBe('unchanged_current');

      const changedRefresh = await store.checkAndQueueSourceRefresh({
        passportCode: 'IN',
        destinationCode: 'TH',
        cooldownMs: 0,
      });
      expect(changedRefresh.status).toBe('update_detected_pending_validation');

      const batchFail = await store.runScheduledBatch('daily', 1);
      expect(batchFail.checkedCount).toBe(1);
      expect(batchFail.unavailableCount).toBe(1);

      const sourceRegistry = loadSourceRegistry();
      const tier3SourceId = sourceRegistry.sources.find((s) => s.tier === 3)!.sourceId;
      const tier3Submit = await sendHttpJson(
        server,
        'POST',
        '/api/admin/updates',
        {
          passportCode: 'AE',
          destinationCode: 'SS',
          sourceId: tier3SourceId,
          proposedCategory: 'visa_free',
          proposedMaxStayDays: 30,
          proposedConditions: [],
          evidenceSummary: 'Tier 3 aggregator entry only',
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(tier3Submit.status).toBe(201);
      const tier3Id = String(tier3Submit.json.updateId);

      const tier3Approve = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${tier3Id}/approve`,
        {},
        { Authorization: `Bearer ${token}` }
      );
      expect(tier3Approve.status).toBe(400);

      const rejectRes = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${tier3Id}/reject`,
        { reviewNotes: 'Needs Tier 1 embassy citation' },
        { Authorization: `Bearer ${token}` }
      );
      expect(rejectRes.status).toBe(200);

      const tier1Submit = await sendHttpJson(
        server,
        'POST',
        '/api/admin/updates',
        {
          passportCode: 'AE',
          destinationCode: 'SS',
          sourceId: 'src_in_mea_vffin',
          proposedCategory: 'visa_required',
          proposedMaxStayDays: null,
          proposedConditions: ['Prior visa required from embassy'],
          evidenceSummary: 'Verified official ministry notice',
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(tier1Submit.status).toBe(201);
      const tier1Id = String(tier1Submit.json.updateId);

      const approveRes = await sendHttpJson(
        server,
        'POST',
        `/api/admin/updates/${tier1Id}/approve`,
        {},
        { Authorization: `Bearer ${token}` }
      );
      expect(approveRes.status).toBe(200);
      expect(approveRes.json.versionId).toBe('v2.6.1');

      const aeLive = await sendHttpJson(server, 'GET', '/api/passports/AE');
      expect(aeLive.status).toBe(200);
      const aeRules = aeLive.json.rules as PassportRuleRecord[];
      const ssOverride = aeRules.find((r) => r.destinationCode === 'SS')!;
      expect(ssOverride.confidenceStatus).toBe('verified_official');
      expect(ssOverride.category).toBe('visa_required');

      const toggleSrc = await sendHttpJson(
        server,
        'POST',
        '/api/admin/sources/src_in_mea_vffin/status',
        { status: 'unavailable', reason: 'Scheduled maintenance window' },
        { Authorization: `Bearer ${token}` }
      );
      expect(toggleSrc.status).toBe(200);

      const rollbackRes = await sendHttpJson(
        server,
        'POST',
        '/api/admin/versions/rollback',
        { versionId: 'v2.6.0' },
        { Authorization: `Bearer ${token}` }
      );
      expect(rollbackRes.status).toBe(200);
      expect(rollbackRes.json.versionId).toBe('v2.6.2');

      const aeRolledBack = await sendHttpJson(server, 'GET', '/api/passports/AE');
      const rolledRules = aeRolledBack.json.rules as PassportRuleRecord[];
      expect(rolledRules.find((r) => r.destinationCode === 'SS')!.confidenceStatus).toBe(
        'partially_verified'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
