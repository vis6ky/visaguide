import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  EligibilityEngine,
  PassportRuleRepository,
  RuleValidationError,
  StaticResidenceRuleRepository,
  combineCitizenshipAndResidence,
  evaluateDestination,
  evaluateEligibility,
  evaluateResidenceEligibility,
  validatePassportBundle,
  validateResidenceBundle,
  validateResidenceRuleRecord,
  type ResidenceRuleBundle,
  type ResidenceRuleRecord,
} from '../engine';

const EVAL_DATE = '2026-11-27';

const OFFICIAL_RES_SOURCE = {
  sourceId: 'src_res_test_gov',
  authorityName: 'Test Immigration Authority',
  sourceType: 'official_gov' as const,
  url: 'https://immigration.example.gov/residence',
  retrievedAt: EVAL_DATE,
};

function makeResidenceRule(
  overrides: Partial<ResidenceRuleRecord> = {}
): ResidenceRuleRecord {
  return {
    ruleId: 'res_test_AE_GE',
    issuingJurisdiction: 'AE',
    destinationCode: 'GE',
    acceptedPermitTypes: ['gcc_residence', 'ordinary_residence', 'permanent_residence'],
    requiredStatusCategories: null,
    recognizedResidenceCategory: 'Valid UAE Residence Permit',
    citizenshipScope: 'all_except_excluded',
    applicableCitizenships: null,
    excludedCitizenships: null,
    minPermitValidityDays: 90,
    minPermitValidityNotes: 'At least 90 days validity',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 90 days visa-free',
    confidenceStatus: 'verified_official',
    conditions: ['Valid passport and residence ID'],
    sources: [OFFICIAL_RES_SOURCE],
    effectiveFrom: '2020-01-01',
    effectiveUntil: null,
    lastVerifiedAt: EVAL_DATE,
    notes: null,
    ...overrides,
  };
}

describe('Phase 3 Residence Eligibility Engine — Pure Architecture & Validation', () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.resolve('public/data/countries.catalog.json'), 'utf8')
  ) as Array<{ countryCode: string }>;
  const validCodes = new Set(catalog.map((c) => c.countryCode));
  const destCodes = catalog.map((c) => c.countryCode);

  const inBundle = validatePassportBundle(
    JSON.parse(fs.readFileSync(path.resolve('public/data/rules/passports/IN.json'), 'utf8')),
    validCodes
  );
  const resBundle = validateResidenceBundle(
    JSON.parse(fs.readFileSync(path.resolve('public/data/rules/residence/index.json'), 'utf8')),
    validCodes
  );

  it('keeps pure residence modules free of React, MapLibre, and DOM imports', () => {
    for (const file of ['residence.ts', 'residenceValidation.ts', 'residenceRepository.ts']) {
      const content = fs.readFileSync(path.resolve('src/engine', file), 'utf8');
      expect(content).not.toMatch(/from\s+['"]react['"]/);
      expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
      expect(content).not.toMatch(/\bwindow\b|\bdocument\b/);
    }
  });

  it('validates ingested production residence bundle schema, official sources, and unique rule IDs', () => {
    expect(resBundle.schemaVersion).toBe('1.0');
    expect(resBundle.rules.length).toBe(1357);
    const jurisdictions = new Set(resBundle.rules.map((r) => r.issuingJurisdiction));
    const coveredDests = new Set(resBundle.rules.map((r) => r.destinationCode));
    expect(jurisdictions.size).toBe(41);
    expect(coveredDests.size).toBe(54);
    expect(resBundle.rules.every((r) => r.confidenceStatus === 'verified_official')).toBe(true);

    expect(() =>
      validateResidenceRuleRecord(
        makeResidenceRule({
          sources: [
            {
              sourceId: 'src_mit',
              authorityName: 'MIT',
              sourceType: 'mit_open_dataset',
              url: 'https://github.com/ilyankou/passport-index-dataset',
              retrievedAt: EVAL_DATE,
            },
          ],
        }),
        validCodes
      )
    ).toThrow(RuleValidationError);

    expect(() =>
      validateResidenceRuleRecord(
        makeResidenceRule({ effectiveFrom: '2026-06-01', effectiveUntil: '2026-01-01' }),
        validCodes
      )
    ).toThrow(/cannot precede effectiveFrom/);

    expect(() =>
      validateResidenceBundle(
        {
          schemaVersion: '1.0',
          generatedAt: '2026-11-27T00:00:00Z',
          rules: [makeResidenceRule({ ruleId: 'dup_1' }), makeResidenceRule({ ruleId: 'dup_1' })],
        } satisfies ResidenceRuleBundle,
        validCodes
      )
    ).toThrow(/Duplicate residence ruleId/);
  });

  it('preserves exact Indian passport baseline without residence (28/19/53/5/120/16)', () => {
    const baseline = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: null,
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(baseline.counts).toEqual({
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
    expect(baseline.residenceModifiedCount).toBe(0);
    expect(baseline.results.get('AE')?.category).toBe('visa_required');
    expect(baseline.results.get('GE')?.category).toBe('evisa');
    expect(baseline.results.get('KW')?.category).toBe('visa_required');
  });

  it('upgrades Indian passport with UAE (AE) standard GCC residence accurately and obeys precedence', () => {
    const inWithUae = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: null,
        },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(inWithUae.residenceModifiedCount).toBe(8);
    expect(inWithUae.counts).toEqual({
      visa_free: 33,
      visa_held: 0,
      visa_on_arrival: 21,
      evisa: 49,
      eta: 5,
      more_information_required: 0,
      visa_required: 117,
      no_admission: 0,
      unknown: 16,
    });

    // Upgraded corridors
    expect(inWithUae.results.get('AE')?.category).toBe('visa_free');
    expect(inWithUae.results.get('AE')?.eligibilityBasis).toBe('residence_only');

    expect(inWithUae.results.get('GE')?.category).toBe('visa_free');
    expect(inWithUae.results.get('GE')?.eligibilityBasis).toBe('residence_only');
    expect(inWithUae.results.get('GE')?.citizenshipResult?.category).toBe('evisa');
    expect(inWithUae.results.get('GE')?.residenceResult?.category).toBe('visa_free');
    expect(
      inWithUae.results.get('GE')?.conditions.some((c) => /insurance/i.test(c))
    ).toBe(true);

    expect(inWithUae.results.get('AM')?.category).toBe('visa_free');
    expect(inWithUae.results.get('UZ')?.category).toBe('visa_free');
    expect(inWithUae.results.get('OM')?.category).toBe('visa_free');
    expect(
      inWithUae.results.get('OM')?.conditions.some((c) => /hotel booking/i.test(c))
    ).toBe(true);

    expect(inWithUae.results.get('AZ')?.category).toBe('visa_on_arrival');
    expect(inWithUae.results.get('KW')?.category).toBe('visa_on_arrival');
    expect(inWithUae.results.get('SA')?.category).toBe('evisa');

    // Equal rank: Bahrain eVisa via both passport and standard GCC residence -> 'both'
    expect(inWithUae.results.get('BH')?.category).toBe('evisa');
    expect(inWithUae.results.get('BH')?.eligibilityBasis).toBe('both');

    // Precedence check: Qatar VoA (rank 4) outranks Hayya A2 eVisa (rank 2) -> passport_only stands
    const qa = inWithUae.results.get('QA');
    expect(qa?.category).toBe('visa_on_arrival');
    expect(qa?.eligibilityBasis).toBe('passport_only');
    expect(qa?.residenceResult?.category).toBe('evisa');
    expect(qa?.basisExplanation).toMatch(/more permissive/i);

    // Non-qualifying on standard UAE permit: Albania requires 10-year Golden Visa (falls back to eVisa)
    const al = inWithUae.results.get('AL');
    expect(al?.category).toBe('evisa');
    expect(al?.residenceResult?.status).toBe('not_qualified');
    expect(al?.residenceResult?.reason).toMatch(/Golden Visa/i);

    // Missing residence rule keeps citizenship rule intact
    expect(inWithUae.results.get('JP')?.category).toBe('visa_required');
    expect(inWithUae.results.get('JP')?.eligibilityBasis).toBe('passport_only');
  });

  it('distinguishes permit types & status categories (Bahrain skilled VoA, Albania Golden Visa, US Green Card vs H-1B)', () => {
    // 1. UAE skilled_professional upgrades Bahrain to visa_on_arrival
    const uaeSkilled = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'skilled_professional',
        },
      },
      destinationCodes: ['BH', 'AL'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(uaeSkilled.results.get('BH')?.category).toBe('visa_on_arrival');
    expect(uaeSkilled.results.get('BH')?.eligibilityBasis).toBe('residence_only');
    expect(uaeSkilled.results.get('AL')?.category).toBe('evisa');

    // 2. UAE Golden Visa (specific_qualifying + golden_long_term) unlocks Albania
    const uaeGolden = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'specific_qualifying',
          statusCategory: 'golden_long_term',
          expiryDate: '2029-11-27',
        },
      },
      destinationCodes: ['AL', 'BH'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(uaeGolden.results.get('AL')?.category).toBe('visa_free');
    expect(uaeGolden.results.get('AL')?.eligibilityBasis).toBe('residence_only');
    expect(uaeGolden.results.get('BH')?.category).toBe('visa_on_arrival');

    // 3. US ordinary residence (e.g. H-1B) vs US Green Card (permanent_residence)
    const usOrdinary = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'US',
        residencePermit: {
          issuingJurisdiction: 'US',
          permitType: 'ordinary_residence',
          statusCategory: 'standard',
          expiryDate: '2028-06-01',
        },
      },
      destinationCodes: ['CA', 'MX', 'PA', 'CR', 'AE', 'GE', 'TR', 'TW'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(usOrdinary.results.get('CA')?.category).toBe('visa_required');
    expect(usOrdinary.results.get('CA')?.residenceResult?.status).toBe('not_qualified');
    expect(usOrdinary.results.get('MX')?.category).toBe('visa_required');
    expect(usOrdinary.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(usOrdinary.results.get('GE')?.category).toBe('visa_free');
    expect(usOrdinary.results.get('TR')?.category).toBe('evisa');
    expect(usOrdinary.results.get('TW')?.category).toBe('eta');

    const usGreenCard = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'US',
        residencePermit: {
          issuingJurisdiction: 'US',
          permitType: 'permanent_residence',
          statusCategory: 'standard',
          expiryDate: '2030-01-01',
        },
      },
      destinationCodes: ['CA', 'MX', 'PA', 'CR', 'SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(usGreenCard.results.get('CA')?.category).toBe('visa_free');
    expect(usGreenCard.results.get('MX')?.category).toBe('visa_free');
    expect(usGreenCard.results.get('PA')?.category).toBe('visa_free');
    expect(usGreenCard.results.get('CR')?.category).toBe('visa_free');
    expect(usGreenCard.results.get('SA')?.category).toBe('evisa');
  });

  it('handles switching residence jurisdictions cleanly (SA, DE EU, GB) without stale state', async () => {
    const passRepo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => inBundle,
    });
    const resRepo = new StaticResidenceRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => resBundle,
    });
    const engine = new EligibilityEngine(passRepo, resRepo);

    const withSa = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'SA',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destCodes,
      EVAL_DATE
    );
    expect(withSa.fromCache).toBe(false);
    // Saudi residents get UAE eVisa (not visa_free) and do not get Uzbekistan AE-resident exemption
    expect(withSa.results.get('AE')?.category).toBe('evisa');
    expect(withSa.results.get('UZ')?.category).toBe('evisa'); // passport eVisa remains
    expect(withSa.results.get('SA')?.category).toBe('visa_free');

    const withDe = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'DE',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destCodes,
      EVAL_DATE
    );
    expect(withDe.fromCache).toBe(false);
    expect(withDe.results.get('FR')?.category).toBe('visa_free');
    expect(withDe.results.get('IT')?.category).toBe('visa_free');
    expect(withDe.results.get('RS')?.category).toBe('visa_free');
    expect(withDe.results.get('XK')?.category).toBe('visa_free');
    expect(withDe.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withDe.results.get('TR')?.category).toBe('evisa');
    expect(withDe.results.get('TW')?.category).toBe('eta');
    // Ordinary EU permit does NOT unlock Mexico; permanent_residence does
    expect(withDe.results.get('MX')?.category).toBe('visa_required');

    const withDePerm = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'DE',
        residencePermit: {
          issuingJurisdiction: 'DE',
          permitType: 'permanent_residence',
          statusCategory: 'standard',
          expiryDate: '2030-01-01',
        },
      },
      destCodes,
      EVAL_DATE
    );
    expect(withDePerm.fromCache).toBe(false);
    expect(withDePerm.results.get('MX')?.category).toBe('visa_free');
    expect(withDePerm.results.get('SA')?.category).toBe('evisa');

    // Back to null residence resets completely without stale upgrades
    const resetNull = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: null,
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destCodes,
      EVAL_DATE
    );
    expect(resetNull.counts.visa_free).toBe(28);
    expect(resetNull.results.get('FR')?.category).toBe('visa_required');
  });

  it('rejects expired permits and short remaining validity below destination minimums', () => {
    // Expired UAE permit (2026-01-01 < 2026-11-27) -> all exemptions fail with status 'expired'
    const expired = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2026-01-01',
        },
      },
      destinationCodes: ['AE', 'GE', 'UZ', 'AZ', 'SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(expired.residenceModifiedCount).toBe(0);
    expect(expired.results.get('AE')?.category).toBe('visa_required');
    expect(expired.results.get('AE')?.residenceResult?.status).toBe('expired');
    expect(expired.results.get('GE')?.category).toBe('evisa'); // citizenship baseline
    expect(expired.results.get('SA')?.category).toBe('visa_required');

    // Permit expiring in 120 days (2027-03-27 from 2026-11-27):
    // Passes UZ (>=90d) & GE (>=1d), fails AZ (>180d) & AM (>=180d) & KW (>=180d)
    const shortValidity = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2027-03-27',
        },
      },
      destinationCodes: ['GE', 'UZ', 'AZ', 'AM', 'KW'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(shortValidity.results.get('GE')?.category).toBe('visa_free');
    expect(shortValidity.results.get('UZ')?.category).toBe('visa_free');
    expect(shortValidity.results.get('AZ')?.category).toBe('evisa'); // falls back to passport eVisa
    expect(shortValidity.results.get('AZ')?.residenceResult?.status).toBe('not_qualified');
    expect(shortValidity.results.get('AM')?.category).toBe('evisa'); // falls back to passport eVisa
    expect(shortValidity.results.get('KW')?.category).toBe('visa_required'); // does not qualify for VoA
  });

  it('enforces strict confidence policy for conflicting, partially_verified, and unverified residence rules', () => {
    const baseCitizenship = evaluateDestination(
      inBundle.rules.find((r) => r.destinationCode === 'JP'),
      'JP',
      'IN',
      EVAL_DATE
    );
    expect(baseCitizenship.category).toBe('visa_required');

    const permit = {
      issuingJurisdiction: 'AE',
      permitType: 'gcc_residence' as const,
      statusCategory: 'standard' as const,
      expiryDate: null,
    };

    // 1. Conflicting residence rule -> strictly Unknown (Grey)
    const conflictRes = evaluateResidenceEligibility(
      [makeResidenceRule({ destinationCode: 'JP', confidenceStatus: 'conflicting' })],
      'JP',
      'IN',
      permit,
      EVAL_DATE
    );
    const conflictCombined = combineCitizenshipAndResidence(baseCitizenship, conflictRes);
    expect(conflictCombined.category).toBe('unknown');
    expect(conflictCombined.confidenceStatus).toBe('conflicting');

    // 2. Partially verified residence rule -> NEVER upgrades eligibility, preserves citizenship + warning
    const partialRes = evaluateResidenceEligibility(
      [makeResidenceRule({ destinationCode: 'JP', confidenceStatus: 'partially_verified' })],
      'JP',
      'IN',
      permit,
      EVAL_DATE
    );
    const partialCombined = combineCitizenshipAndResidence(baseCitizenship, partialRes);
    expect(partialCombined.category).toBe('visa_required');
    expect(partialCombined.eligibilityBasis).toBe('passport_only');
    expect(partialCombined.warnings[0]).toMatch(/partially verified/i);

    // 3. Unverified residence rule -> NEVER upgrades eligibility
    const unverifiedRes = evaluateResidenceEligibility(
      [makeResidenceRule({ destinationCode: 'JP', confidenceStatus: 'unverified' })],
      'JP',
      'IN',
      permit,
      EVAL_DATE
    );
    const unverifiedCombined = combineCitizenshipAndResidence(baseCitizenship, unverifiedRes);
    expect(unverifiedCombined.category).toBe('visa_required');
    expect(unverifiedCombined.warnings[0]).toMatch(/unverified/i);
  });

  it('caches residence bundle inside StaticResidenceRuleRepository', async () => {
    const loader = vi.fn(async () => resBundle);
    const repo = new StaticResidenceRuleRepository({ loader, validCountryCodes: validCodes });
    const a = await repo.getResidenceBundle();
    const b = await repo.getResidenceBundle();
    expect(a?.rules.length).toBe(1357);
    expect(b).toBe(a);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('supports progressive residence disclosure without inventing defaults or falsely promoting unknown conditions', () => {
    // 1. India + US residence in progressiveMode (permitType: null, statusCategory: null, expiryDate: null)
    const usProgressive = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'US',
        residencePermit: {
          issuingJurisdiction: 'US',
          permitType: null,
          statusCategory: null,
          expiryDate: null,
          progressiveMode: true,
        },
      },
      destinationCodes: ['GE', 'RS', 'TR', 'MX', 'CA', 'CR', 'JP'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });

    // GE & RS accept all supported US permit types with minValidity <= 1 -> qualify immediately
    expect(usProgressive.results.get('GE')?.category).toBe('visa_free');
    expect(usProgressive.results.get('GE')?.eligibilityState).toBe('conditional_eligibility');
    expect(usProgressive.results.get('RS')?.category).toBe('visa_free');

    // MX & CA require permanent_residence (Green Card) -> NEVER falsely promoted; flagged more_information_required
    expect(usProgressive.results.get('MX')?.category).toBe('more_information_required');
    expect(usProgressive.results.get('MX')?.eligibilityState).toBe('more_information_required');
    expect(usProgressive.results.get('MX')?.pendingQuestions?.map((q) => q.field)).toContain(
      'res_permit_type'
    );
    expect(usProgressive.results.get('CA')?.category).toBe('more_information_required');
    expect(usProgressive.results.get('CA')?.eligibilityState).toBe('more_information_required');

    // JP has no US residence exemption -> stays visa_required cleanly without questions
    expect(usProgressive.results.get('JP')?.category).toBe('visa_required');
    expect(usProgressive.results.get('JP')?.eligibilityState).toBe('visa_required');
    expect(usProgressive.results.get('JP')?.pendingQuestions).toBeUndefined();

    // 2. Answering permitType = 'permanent_residence' unlocks MX, CA, CR together
    const usGreenCardAnswered = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'US',
        residencePermit: {
          issuingJurisdiction: 'US',
          permitType: 'permanent_residence',
          statusCategory: null,
          expiryDate: null,
          confirmedValidityDays: 180,
          progressiveMode: true,
        },
      },
      destinationCodes: ['MX', 'CA', 'CR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(usGreenCardAnswered.results.get('MX')?.category).toBe('visa_free');
    expect(usGreenCardAnswered.results.get('MX')?.eligibilityState).toBe('conditional_eligibility');
    expect(usGreenCardAnswered.results.get('CA')?.category).toBe('visa_free');
    expect(usGreenCardAnswered.results.get('CR')?.category).toBe('visa_free');

    // 3. UAE progressive mode: BH asks statusCategory; answering skilled_professional unlocks BH
    const uaeProgressive = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: null,
          statusCategory: null,
          expiryDate: null,
          progressiveMode: true,
        },
      },
      destinationCodes: ['AE', 'GE', 'BH', 'QA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(uaeProgressive.results.get('AE')?.category).toBe('visa_free');
    expect(uaeProgressive.results.get('GE')?.category).toBe('visa_free');
    // BH passport is eVisa (rank 2), UAE skilled VoA is rank 4 -> asks statusCategory + validity
    expect(uaeProgressive.results.get('BH')?.category).toBe('more_information_required');
    expect(uaeProgressive.results.get('BH')?.eligibilityState).toBe('more_information_required');
    // QA passport is already VoA (rank 4), UAE eVisa is rank 2 -> lower-rank residence question suppressed!
    expect(uaeProgressive.results.get('QA')?.category).toBe('visa_on_arrival');
    expect(uaeProgressive.results.get('QA')?.pendingQuestions).toBeUndefined();
  });
});
