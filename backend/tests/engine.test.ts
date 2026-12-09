import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import {
  EligibilityEngine,
  PassportRuleRepository,
  RuleValidationError,
  evaluateDestination,
  evaluateEligibility,
  validatePassportBundle,
  validatePassportRuleRecord,
  type PassportRuleBundle,
  type PassportRuleRecord,
} from '../src/engine';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();

const BASE_UPSTREAM = {
  name: 'ilyankou/passport-index-dataset',
  repositoryUrl: 'https://github.com/ilyankou/passport-index-dataset',
  commitSha: 'e111423a6e7d39823dccfabf0c1801a725b82f6b',
  commitDate: '2026-02-18T12:25:25Z',
  license: 'MIT',
};

const OFFICIAL_SOURCE = {
  sourceId: 'src_test_gov',
  authorityName: 'Official Immigration Authority',
  sourceType: 'official_gov' as const,
  url: 'https://immigration.example.gov/rules',
  retrievedAt: '2026-11-27',
};

const MIT_SOURCE = {
  sourceId: 'src_mit',
  authorityName: 'MIT Passport Index Baseline',
  sourceType: 'mit_open_dataset' as const,
  url: 'https://github.com/ilyankou/passport-index-dataset',
  retrievedAt: '2026-11-27',
};

function makeRule(overrides: Partial<PassportRuleRecord> = {}): PassportRuleRecord {
  return {
    ruleId: 'rule_test_1',
    passportCode: 'US',
    destinationCode: 'JP',
    rawRequirement: '90',
    proposedCategory: 'visa_free',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: '90 days',
    confidenceStatus: 'verified_official',
    conditions: ['Valid passport'],
    sources: [OFFICIAL_SOURCE],
    effectiveFrom: '2024-01-01',
    effectiveUntil: null,
    lastVerifiedAt: '2026-11-27',
    notes: null,
    ...overrides,
  };
}

function makeBundle(rules: PassportRuleRecord[], passportCode = 'US'): PassportRuleBundle {
  return {
    schemaVersion: '1.0',
    passportCode,
    generatedAt: '2026-11-27T00:00:00Z',
    upstreamDataset: BASE_UPSTREAM,
    rules,
  };
}

describe('Pure Eligibility Engine — Architecture Independence', () => {
  it('has zero dependencies on React, MapLibre, or DOM APIs', () => {
    const engineDir = path.join(BACKEND_ROOT, 'src', 'engine');
    const files = fs.readdirSync(engineDir);
    for (const file of files) {
      const content = fs.readFileSync(path.join(engineDir, file), 'utf8');
      expect(content).not.toMatch(/from\s+['"]react['"]/);
      expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
      expect(content).not.toMatch(/\bwindow\.|\bdocument\.|\bHTMLElement\b|\blocalStorage\b/);
    }
  });
});

describe('Deterministic Visa Categories & Confidence Policy', () => {
  const evalDate = '2026-11-27';

  it('evaluates verified_official rules across all 5 colored visa categories', () => {
    const categories = [
      'visa_free',
      'visa_on_arrival',
      'evisa',
      'eta',
      'visa_required',
    ] as const;

    for (const category of categories) {
      const rule = makeRule({
        ruleId: `rule_${category}`,
        category,
        proposedCategory: category,
        confidenceStatus: 'verified_official',
      });
      const res = evaluateDestination(rule, 'JP', 'US', evalDate);
      expect(res.category).toBe(category);
      expect(res.confidenceStatus).toBe('verified_official');
      expect(res.eligibilityBasis).toBe('passport_only');
      expect(res.sources).toHaveLength(1);
      expect(res.lastVerifiedAt).toBe('2026-11-27');
      expect(res.warnings).toHaveLength(0);
    }
  });

  it('returns Unknown for missing destination records and never infers visa-free', () => {
    const res = evaluateDestination(undefined, 'ZZ', 'US', evalDate);
    expect(res.category).toBe('unknown');
    expect(res.confidenceStatus).toBe('unverified');
    expect(res.eligibilityBasis).toBe('unknown');
    expect(res.warnings[0]).toMatch(/No visa rule record found/);
  });

  it('forces partially_verified baseline records to Unknown publicly while preserving researchRecord', () => {
    const rule = makeRule({
      ruleId: 'rule_partial_1',
      destinationCode: 'BR',
      rawRequirement: 'e-visa',
      proposedCategory: 'evisa',
      category: 'unknown',
      confidenceStatus: 'partially_verified',
      sources: [MIT_SOURCE],
      lastVerifiedAt: null,
    });

    const res = evaluateDestination(rule, 'BR', 'US', evalDate);
    expect(res.category).toBe('unknown');
    expect(res.confidenceStatus).toBe('partially_verified');
    expect(res.eligibilityBasis).toBe('unknown');
    expect(res.researchRecord).toEqual({
      rawRequirement: 'e-visa',
      proposedCategory: 'evisa',
      confidenceStatus: 'partially_verified',
      sourceName: MIT_SOURCE.authorityName,
      sourceUrl: MIT_SOURCE.url,
    });
  });

  it('forces unverified, expired, not-yet-effective, and conflicting records to Unknown', () => {
    const unverified = evaluateDestination(
      makeRule({ confidenceStatus: 'unverified' }),
      'JP',
      'US',
      evalDate
    );
    expect(unverified.category).toBe('unknown');
    expect(unverified.confidenceStatus).toBe('unverified');

    const expiredByDate = evaluateDestination(
      makeRule({ effectiveUntil: '2026-01-01' }),
      'JP',
      'US',
      evalDate
    );
    expect(expiredByDate.category).toBe('unknown');
    expect(expiredByDate.confidenceStatus).toBe('expired');

    const expiredByStatus = evaluateDestination(
      makeRule({ confidenceStatus: 'expired' }),
      'JP',
      'US',
      evalDate
    );
    expect(expiredByStatus.category).toBe('unknown');
    expect(expiredByStatus.confidenceStatus).toBe('expired');

    const futureRule = evaluateDestination(
      makeRule({ effectiveFrom: '2027-01-01' }),
      'JP',
      'US',
      evalDate
    );
    expect(futureRule.category).toBe('unknown');

    const conflicting = evaluateDestination(
      makeRule({ confidenceStatus: 'conflicting' }),
      'JP',
      'US',
      evalDate
    );
    expect(conflicting.category).toBe('unknown');
    expect(conflicting.confidenceStatus).toBe('conflicting');
  });
});

describe('Zod Schema & Rule Validation', () => {
  const validCodes = new Set(['US', 'JP', 'GB', 'IN']);

  it('rejects invalid ISO codes, unsupported destinations, and -99', () => {
    expect(() =>
      validatePassportRuleRecord(makeRule({ passportCode: '-99' }), validCodes)
    ).toThrow(RuleValidationError);

    expect(() =>
      validatePassportRuleRecord(makeRule({ destinationCode: 'XX' }), validCodes)
    ).toThrow(RuleValidationError);

    expect(() =>
      validatePassportRuleRecord(makeRule({ destinationCode: 'invalid' }), validCodes)
    ).toThrow(RuleValidationError);
  });

  it('rejects duplicate passport/destination pairs inside a bundle', () => {
    const bundle = makeBundle([
      makeRule({ ruleId: 'r1', destinationCode: 'JP' }),
      makeRule({ ruleId: 'r2', destinationCode: 'JP' }),
    ]);
    expect(() => validatePassportBundle(bundle, validCodes)).toThrow(/Duplicate rule pair/);
  });

  it('rejects invalid JSON schema, invalid calendar dates, and inverted effective date ranges', () => {
    expect(() => validatePassportBundle({ wrong: true })).toThrow(RuleValidationError);

    expect(() =>
      validatePassportRuleRecord(makeRule({ effectiveFrom: '2026-02-30' }))
    ).toThrow(RuleValidationError);

    expect(() =>
      validatePassportRuleRecord(
        makeRule({ effectiveFrom: '2026-05-01', effectiveUntil: '2026-01-01' })
      )
    ).toThrow(/cannot precede effectiveFrom/);

    expect(() =>
      validatePassportRuleRecord(makeRule({ sources: [] }))
    ).toThrow(RuleValidationError);
  });
});

describe('PassportRuleRepository & EligibilityEngine Caching', () => {
  it('caches bundles and evaluated results without recalculating unnecessarily', async () => {
    const loader = vi.fn(async (code: string) =>
      makeBundle(
        [
          makeRule({
            passportCode: code,
            destinationCode: 'JP',
            category: 'visa_free',
          }),
        ],
        code
      )
    );

    const repo = new PassportRuleRepository({ loader });
    const engine = new EligibilityEngine(repo);

    const first = await engine.evaluateProfile(
      { citizenshipCode: 'US' },
      ['JP', 'GB'],
      '2026-11-27'
    );
    expect(first.fromCache).toBe(false);
    expect(first.counts.visa_free).toBe(1);
    expect(first.counts.unknown).toBe(1);

    const second = await engine.evaluateProfile(
      { citizenshipCode: 'US' },
      ['JP', 'GB'],
      '2026-11-27'
    );
    expect(second.fromCache).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);

    // Switching passport triggers fresh load & calculation
    const third = await engine.evaluateProfile(
      { citizenshipCode: 'GB' },
      ['JP', 'GB'],
      '2026-11-27'
    );
    expect(third.fromCache).toBe(false);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe('Ingested Production Passport Bundles Integrity', () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'countries.catalog.json'), 'utf8')
  ) as Array<{ countryCode: string }>;
  const validCodes = new Set(catalog.map((c) => c.countryCode));
  const destCodes = catalog.map((c) => c.countryCode);

  it('validates real ingested sharded bundles and enforces Grey for partially_verified entries', () => {
    for (const code of ['US', 'IN', 'GB', 'JP', 'SG']) {
      const raw = JSON.parse(
        fs.readFileSync(path.join(DATA_DIR, `rules/passports/${code}.json`), 'utf8')
      );
      const bundle = validatePassportBundle(raw, validCodes);
      expect(bundle.upstreamDataset.license).toContain('MIT');
      expect(bundle.upstreamDataset.license).toContain('CC-BY-4.0');

      const summary = evaluateEligibility({
        profile: { citizenshipCode: code },
        destinationCodes: destCodes,
        bundle,
        evaluationDate: '2026-11-27',
      });

      // Every non-verified_official rule MUST map to unknown on public map
      for (const res of summary.results.values()) {
        if (res.confidenceStatus !== 'verified_official') {
          expect(res.category).toBe('unknown');
        }
      }
      if (code === 'IN') {
        expect(summary.confidenceDistribution.verified_official).toBe(225);
        expect(summary.confidenceDistribution.partially_verified).toBe(0);
      } else {
        expect(summary.confidenceDistribution.verified_official).toBeGreaterThanOrEqual(190);
        expect(summary.confidenceDistribution.secondary_source_only).toBeGreaterThan(0);
      }
    }

    // Verify India bundle includes all 5 colored categories and Malaysia temporal expiry
    const inBundle = validatePassportBundle(
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/passports/IN.json'), 'utf8')),
      validCodes
    );
    const inNov2026 = evaluateEligibility({
      profile: { citizenshipCode: 'IN' },
      destinationCodes: destCodes,
      bundle: inBundle,
      evaluationDate: '2026-11-27',
    });
    expect(inNov2026.results.get('VN')?.category).toBe('evisa');
    expect(inNov2026.results.get('LK')?.category).toBe('eta');
    expect(inNov2026.results.get('MY')?.category).toBe('visa_free');

    const inJan2027 = evaluateEligibility({
      profile: { citizenshipCode: 'IN' },
      destinationCodes: destCodes,
      bundle: inBundle,
      evaluationDate: '2027-01-01',
    });
    expect(inJan2027.results.get('MY')?.category).toBe('unknown');
    expect(inJan2027.results.get('MY')?.confidenceStatus).toBe('expired');
  });

  it('audits exact India passport counts, MIT corrections, missing territories, conflicting rows, separate territories, and conditional rules', async () => {
    const inRaw = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'rules/passports/IN.json'), 'utf8')
    );
    const inBundle = validatePassportBundle(inRaw, validCodes);
    expect(inBundle.rules).toHaveLength(232);
    expect(new Set(inBundle.rules.map((r) => r.destinationCode)).size).toBe(232);

    const summary = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      evaluationDate: '2026-11-30',
    });

    // Exact public category counts across 241 renderable jurisdictions (excluding AQ)
    expect(summary.counts).toEqual({
      visa_free: 28,
      visa_held: 0,
      visa_on_arrival: 19,
      evisa: 53,
      eta: 5,
      more_information_required: 0,
      visa_required: 120,
      no_admission: 0,
      unknown: 16,
    });
    expect(summary.confirmedOfficialCount).toBe(225);
    expect(summary.confidenceDistribution).toEqual({
      verified_official: 225,
      partially_verified: 0,
      secondary_source_only: 0,
      unverified: 3,
      expired: 0,
      conflicting: 4,
      missing: 9,
    });

    // All 5 colored visa categories map cleanly for India
    expect(summary.results.get('TH')?.category).toBe('visa_free');
    expect(summary.results.get('PH')?.category).toBe('visa_free');
    expect(summary.results.get('TT')?.category).toBe('visa_free');
    expect(summary.results.get('ID')?.category).toBe('visa_on_arrival');
    expect(summary.results.get('JO')?.category).toBe('visa_on_arrival');
    expect(summary.results.get('KM')?.category).toBe('visa_on_arrival');
    expect(summary.results.get('VN')?.category).toBe('evisa');
    expect(summary.results.get('AZ')?.category).toBe('evisa');
    expect(summary.results.get('AL')?.category).toBe('evisa');
    expect(summary.results.get('SH')?.category).toBe('evisa');
    expect(summary.results.get('LK')?.category).toBe('eta');
    expect(summary.results.get('HK')?.category).toBe('eta');
    expect(summary.results.get('ZA')?.category).toBe('eta');
    expect(summary.results.get('AE')?.category).toBe('visa_required');
    expect(summary.results.get('IR')?.category).toBe('visa_required');
    expect(summary.results.get('MX')?.category).toBe('visa_required');
    expect(summary.results.get('BM')?.category).toBe('visa_required');

    // Outdated or misclassified MIT baseline entries corrected from official portals
    expect(
      summary.results.get('PH')?.researchRecord?.rawRequirement ??
        inBundle.rules.find((r) => r.destinationCode === 'PH')?.rawRequirement
    ).toBe('visa required');
    expect(inBundle.rules.find((r) => r.destinationCode === 'IR')?.rawRequirement).toBe('15');
    expect(summary.results.get('IR')?.category).toBe('visa_required');
    expect(inBundle.rules.find((r) => r.destinationCode === 'KR')?.rawRequirement).toBe('e-visa');
    expect(summary.results.get('KR')?.category).toBe('visa_required');
    expect(inBundle.rules.find((r) => r.destinationCode === 'HK')?.rawRequirement).toBe('e-visa');
    expect(summary.results.get('HK')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'WS')?.rawRequirement).toBe(
      'visa on arrival'
    );
    expect(summary.results.get('WS')?.category).toBe('visa_free');
    expect(inBundle.rules.find((r) => r.destinationCode === 'RW')?.rawRequirement).toBe('30');
    expect(summary.results.get('RW')?.category).toBe('visa_on_arrival');
    expect(summary.results.get('BY')?.category).toBe('evisa');
    expect(summary.results.get('CU')?.category).toBe('evisa');
    expect(summary.results.get('NA')?.category).toBe('visa_on_arrival');
    expect(summary.results.get('SV')?.category).toBe('visa_required');

    // Separately governed immigration territories evaluated independently from parent states
    expect(summary.results.get('HK')?.category).toBe('eta');
    expect(summary.results.get('MO')?.category).toBe('visa_free');
    expect(summary.results.get('CN')?.category).toBe('visa_required');
    expect(summary.results.get('CK')?.category).toBe('visa_free');
    expect(summary.results.get('NU')?.category).toBe('visa_free');
    expect(summary.results.get('PN')?.category).toBe('visa_free');
    expect(summary.results.get('NZ')?.category).toBe('visa_required');
    expect(summary.results.get('MS')?.category).toBe('visa_free');
    expect(summary.results.get('AI')?.category).toBe('evisa');
    expect(summary.results.get('GB')?.category).toBe('visa_required');
    expect(summary.results.get('GL')?.category).toBe('visa_required');
    expect(summary.results.get('PR')?.category).toBe('visa_required');
    expect(summary.results.get('CW')?.category).toBe('visa_required');

    // Remaining 9 unmapped restricted/disputed territories -> unknown + no_rule_available
    for (const missingCode of [
      'EH',
      'IO',
      'HM',
      'TF',
      'GS',
      'AU-ATC',
      'XC-NCY',
      'XI-KAS',
      'XS-SOL',
    ]) {
      const missingRes = summary.results.get(missingCode);
      expect(missingRes?.category).toBe('unknown');
      expect(missingRes?.confidenceStatus).toBe('unverified');
      expect(missingRes?.unknownReason).toBe('no_rule_available');
      expect(missingRes?.ruleId).toBeNull();
      expect(missingRes?.warnings[0]).toMatch(/No visa rule record found/);
    }

    // Remaining conflicting or source-unavailable entries MUST stay Grey (unknown)
    for (const code of ['BO', 'BI', 'GM', 'PS'] as const) {
      const res = summary.results.get(code);
      expect(res?.category).toBe('unknown');
      expect(res?.confidenceStatus).toBe('conflicting');
    }
    expect(summary.results.get('PS')?.unknownReason).toBe('jurisdiction_mismatch');
    for (const code of ['LS', 'LY', 'SY'] as const) {
      const res = summary.results.get(code);
      expect(res?.category).toBe('unknown');
      expect(res?.confidenceStatus).toBe('unverified');
      expect(res?.unknownReason).toBe('source_unavailable');
    }

    // Conditional vs unconditional separation: AE/SA/TR require advance visa and OM/GE/AM require e-Visa
    // on baseline ordinary Indian passports; QA requires Discover Qatar hotel booking condition
    const uaeRes = summary.results.get('AE');
    expect(uaeRes?.category).toBe('visa_required');
    expect(uaeRes?.stayPeriodNotes).toMatch(/US\/UK\/EU/i);
    expect(summary.results.get('SA')?.category).toBe('visa_required');
    expect(summary.results.get('TR')?.category).toBe('visa_required');
    expect(summary.results.get('OM')?.category).toBe('evisa');
    expect(summary.results.get('GE')?.category).toBe('evisa');
    const qaRes = summary.results.get('QA');
    expect(qaRes?.category).toBe('visa_on_arrival');
    expect(qaRes?.conditions.some((c) => /Discover Qatar/i.test(c))).toBe(true);

    // Phase 3: EligibilityEngine caches per citizenship + residence + permit key
    const repo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => inBundle,
    });
    const engine = new EligibilityEngine(repo);
    const citizenshipOnly = await engine.evaluateProfile(
      { citizenshipCode: 'IN', residenceCode: null },
      destCodes,
      '2026-11-27'
    );
    const citizenshipOnlyCached = await engine.evaluateProfile(
      { citizenshipCode: 'IN', residenceCode: null },
      destCodes,
      '2026-11-27'
    );
    expect(citizenshipOnlyCached.fromCache).toBe(true);

    const withUaeResidenceNoRepo = await engine.evaluateProfile(
      { citizenshipCode: 'IN', residenceCode: 'AE' },
      destCodes,
      '2026-11-27'
    );
    expect(withUaeResidenceNoRepo.fromCache).toBe(false);
    expect(withUaeResidenceNoRepo.residenceCode).toBe('AE');
    expect(withUaeResidenceNoRepo.counts).toEqual(citizenshipOnly.counts);
  });
});
