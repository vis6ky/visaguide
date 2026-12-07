import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  EligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  combineCitizenshipAndResidence,
  evaluateDestination,
  evaluateEligibility,
  evaluateResidenceDestination,
  validatePassportBundle,
  validateResidenceBundle,
  type AdditionalTravelDocument,
  type ResidenceRuleBundle,
  type ResidenceRuleRecord,
} from '../engine';

const EVAL_DATE = '2026-12-06';

const OFFICIAL_RES_SOURCE = {
  sourceId: 'src_res_test_gov',
  authorityName: 'Test Immigration Authority',
  sourceType: 'official_gov' as const,
  url: 'https://immigration.example.gov/residence',
  retrievedAt: EVAL_DATE,
};

function makeRule(overrides: Partial<ResidenceRuleRecord> = {}): ResidenceRuleRecord {
  return {
    ruleId: 'res_test_rule',
    issuingJurisdiction: 'AE',
    destinationCode: 'GE',
    acceptedPermitTypes: ['gcc_residence', 'ordinary_residence', 'permanent_residence'],
    requiredStatusCategories: null,
    recognizedResidenceCategory: 'Valid UAE Residence Permit',
    citizenshipScope: 'all_except_excluded',
    applicableCitizenships: null,
    excludedCitizenships: null,
    minPermitValidityDays: 90,
    minPermitValidityNotes: 'At least 90 days validity remaining',
    purposeOfTravel: 'short_term_tourism_visitor',
    category: 'visa_free',
    maxStayDays: 90,
    stayUnit: 'days',
    stayPeriodNotes: 'Up to 90 days',
    confidenceStatus: 'verified_official',
    conditions: ['Valid passport and residence ID'],
    sources: [OFFICIAL_RES_SOURCE],
    effectiveFrom: '2020-01-01',
    effectiveUntil: null,
    lastVerifiedAt: EVAL_DATE,
    lastChangedAt: '2020-01-01',
    datasetVersion: 'res-v2.0.0',
    provenance: {
      tier: 1,
      provider: 'Official Destination Immigration Authorities',
      methodology: 'Primary government portal audit',
      license: 'Public government immigration regulations',
    },
    notes: null,
    ...overrides,
  };
}

describe('Phase 2 ResidenceEligibilityEngine & Phase 2 Isolation', () => {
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
  const docBundle = JSON.parse(
    fs.readFileSync(path.resolve('public/data/rules/documents/index.json'), 'utf8')
  );

  it('keeps residenceEngine.ts pure without React, MapLibre, or DOM imports', () => {
    const content = fs.readFileSync(path.resolve('src/engine/residenceEngine.ts'), 'utf8');
    expect(content).not.toMatch(/from\s+['"]react['"]/);
    expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
    expect(content).not.toMatch(/\bwindow\b|\bdocument\b/);
  });

  it('validates canonical res-v2.0.0 metadata across all 1,357 production residence rules', () => {
    expect(resBundle.datasetVersion).toBe('res-v2.0.0');
    expect(resBundle.rules.length).toBe(1357);
    expect(
      resBundle.rules.every(
        (r) =>
          r.purposeOfTravel === 'short_term_tourism_visitor' &&
          r.datasetVersion === 'res-v2.0.0' &&
          r.provenance?.tier === 1 &&
          r.confidenceStatus === 'verified_official'
      )
    ).toBe(true);
  });

  it('evaluates Indian passport + UAE residence independently via ResidenceEligibilityEngine with caching', async () => {
    const loader = vi.fn(async () => resBundle);
    const repo = new StaticResidenceRuleRepository({ loader, validCountryCodes: validCodes });
    const engine = new ResidenceEligibilityEngine({ repository: repo });

    const first = await engine.evaluateDestinations({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(first.fromCache).toBe(false);
    expect(first.qualifiedCount).toBe(10); // AE, GE, AM, OM, SA, KW, BH, QA, UZ, AZ
    expect(first.results.get('GE')?.category).toBe('visa_free');
    expect(first.results.get('UZ')?.category).toBe('visa_free');
    expect(first.results.get('AZ')?.category).toBe('visa_on_arrival');
    expect(first.results.get('SA')?.category).toBe('evisa');
    expect(first.results.get('AL')?.status).toBe('not_qualified'); // requires UAE Golden Visa
    expect(first.results.get('JP')?.status).toBe('missing');

    const second = await engine.evaluateDestinations({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(second.fromCache).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('checks plannedStayDays against rule maxStayDays and distinguishes user-provided expiry vs 6-month assumption', () => {
    // 1. Planned stay within limit passes under global 6-month assumption
    const withinStay = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCode: 'OM', // maxStayDays = 14, minPermitValidityDays = 90
      bundle: resBundle,
      plannedStayDays: 10,
      evaluationDate: EVAL_DATE,
    });
    expect(withinStay?.status).toBe('qualified');
    expect(withinStay?.usedGlobalSixMonthAssumption).toBe(true);
    expect(withinStay?.usedUserProvidedValidity).toBe(false);
    expect(withinStay?.applicableValidityRequirements?.[0]?.isSatisfiedByAssumption).toBe(true);

    // 2. Planned stay exceeding 14 days disqualifies cleanly
    const overStay = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCode: 'OM',
      bundle: resBundle,
      plannedStayDays: 21,
      evaluationDate: EVAL_DATE,
    });
    expect(overStay?.status).toBe('not_qualified');
    expect(overStay?.exceedsPlannedStay).toBe(true);
    expect(overStay?.reason).toMatch(/exceeds the 14-day maximum stay/i);

    // 3. Explicit user expiryDate takes strict precedence over 6-month assumption
    const shortExpiry = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
        documentValidityMode: 'assume_6_months',
        expiryDate: '2027-01-15', // 40 days from 2026-12-06 < 90 days required
      },
      destinationCode: 'OM',
      bundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(shortExpiry?.status).toBe('not_qualified');
    expect(shortExpiry?.usedUserProvidedValidity).toBe(true);
    expect(shortExpiry?.applicableValidityRequirements?.[0]?.isDisqualified).toBe(true);

    // 4. Valid explicit expiryDate marks confirmed by user (not assumed)
    const validExpiry = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
        expiryDate: '2028-12-06',
      },
      destinationCode: 'OM',
      bundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(validExpiry?.status).toBe('qualified');
    expect(validExpiry?.usedUserProvidedValidity).toBe(true);
    expect(validExpiry?.usedGlobalSixMonthAssumption).toBe(false);
    expect(validExpiry?.applicableValidityRequirements?.[0]?.isConfirmedByUser).toBe(true);

    // 5. custom_expiry mode without entered expiry date prompts instead of assuming
    const customNoDate = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
        documentValidityMode: 'custom_expiry',
        expiryDate: null,
      },
      destinationCode: 'GE', // minPermitValidityDays = 1
      bundle: resBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(customNoDate?.status).toBe('needs_more_info');
    expect(customNoDate?.pendingQuestions?.[0]?.field).toBe('res_min_validity');
  });

  it('never promotes secondary_source_only residence rules and never converts Unknown passport baselines to visa_required', () => {
    const unknownBaseline = evaluateDestination(
      undefined,
      'KP',
      'IN',
      EVAL_DATE
    );
    expect(unknownBaseline.category).toBe('unknown');

    const secondaryBundle: ResidenceRuleBundle = {
      schemaVersion: '1.0',
      generatedAt: EVAL_DATE,
      datasetVersion: 'res-test',
      rules: [
        makeRule({
          ruleId: 'res_AE_KP_secondary',
          destinationCode: 'KP',
          confidenceStatus: 'secondary_source_only',
          sources: [
            {
              sourceId: 'src_secondary_ref',
              authorityName: 'Secondary Travel Encyclopedia',
              sourceType: 'secondary_source',
              url: 'https://example.org/secondary',
              retrievedAt: EVAL_DATE,
            },
          ],
        }),
      ],
    };

    const resOutcome = evaluateResidenceDestination({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCode: 'KP',
      bundle: secondaryBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(resOutcome?.status).toBe('secondary_source_only');
    expect(resOutcome?.category).toBeNull();

    const combined = combineCitizenshipAndResidence(unknownBaseline, resOutcome);
    expect(combined.category).toBe('unknown');
    expect(combined.eligibilityBasis).toBe('unknown');
    expect(combined.warnings.some((w) => /secondary reference only/i.test(w))).toBe(true);
  });

  it('runs Passport + Residence while strictly isolating Layer 3 visas in phase2_passport_and_residence mode', async () => {
    const usVisa: AdditionalTravelDocument = {
      documentId: 'us_visa',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US B1/B2 Visa',
      validityStatus: 'valid',
      entryAllowance: 'multiple',
      previouslyUsed: true,
    };

    const summary = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          confirmedValidityDays: 180,
        },
        additionalDocuments: [usVisa],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
      phaseMode: 'phase2_passport_and_residence',
    });

    expect(summary.activePhase).toBe('phase2_passport_and_residence');
    expect(summary.residenceModifiedCount).toBe(8); // AE, GE, AM, OM, SA, KW, UZ, AZ (with 180d confirmed validity in non-progressive mode)
    expect(summary.documentModifiedCount).toBe(0);
    expect(summary.visaHeldCount).toBe(0);

    // Layer 2 residence upgrades apply
    expect(summary.results.get('AE')?.category).toBe('visa_free');
    expect(summary.results.get('GE')?.category).toBe('visa_free');
    expect(summary.results.get('SA')?.category).toBe('evisa');
    expect(summary.results.get('KW')?.category).toBe('visa_on_arrival');

    // Layer 3 third-country US visa benefits stay strictly inactive in Phase 2
    expect(summary.results.get('US')?.category).toBe('visa_required');
    expect(summary.results.get('MX')?.category).toBe('visa_required');
    expect(summary.results.get('CR')?.category).toBe('visa_required');
    expect(summary.results.get('CA')?.category).toBe('visa_required');

    // Also verify EligibilityEngine class in phase2_passport_and_residence mode
    const engine = new EligibilityEngine(
      new PassportRuleRepository({ validCountryCodes: validCodes, loader: async () => inBundle }),
      new StaticResidenceRuleRepository({ validCountryCodes: validCodes, loader: async () => resBundle }),
      new StaticDocumentRuleRepository({ validCountryCodes: validCodes, loader: async () => docBundle }),
      { phaseMode: 'phase2_passport_and_residence' }
    );
    const engineSummary = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        additionalDocuments: [usVisa],
      },
      destCodes,
      EVAL_DATE
    );
    expect(engineSummary.activePhase).toBe('phase2_passport_and_residence');
    expect(engineSummary.results.get('GE')?.category).toBe('visa_free');
    expect(engineSummary.results.get('US')?.category).toBe('visa_required');
    expect(engineSummary.results.get('MX')?.category).toBe('visa_required');
  });
});
