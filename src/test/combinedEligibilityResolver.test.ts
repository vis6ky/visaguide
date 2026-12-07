import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMBINED_RESOLVER_VERSION,
  CombinedEligibilityResolver,
  GlobalVisaDataService,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
  type AdditionalTravelDocument,
  type DocumentRuleBundle,
  type PassportRuleBundle,
  type ResidenceRuleBundle,
  type RuleSourceRef,
} from '../engine';
import { parseGeospatialData } from '../lib/geo/loadBoundaries';

const ROOT_DIR = process.cwd();
const EVAL_DATE = '2026-12-07';

const countriesGeo = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/microstates.geo.json'), 'utf8')
);
const catalogJson = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/countries.catalog.json'), 'utf8')
);
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);
const validCodes = new Set(geoData.catalog.map((c) => c.countryCode));
const destCodes = geoData.catalog.map((c) => c.countryCode);

function createProductionResolver(): {
  resolver: CombinedEligibilityResolver;
  passportEngine: PassportEligibilityEngine;
  residenceEngine: ResidenceEligibilityEngine;
  thirdCountryVisaEngine: ThirdCountryVisaEligibilityEngine;
} {
  const passportEngine = new PassportEligibilityEngine(
    new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (passportCode) => {
        const p = path.resolve(
          ROOT_DIR,
          `public/data/rules/passports/${passportCode}.json`
        );
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    })
  );
  const residenceEngine = new ResidenceEligibilityEngine({
    repository: new StaticResidenceRuleRepository({
      validCountryCodes: validCodes,
      loader: async () =>
        JSON.parse(
          fs.readFileSync(
            path.resolve(ROOT_DIR, 'public/data/rules/residence/index.json'),
            'utf8'
          )
        ),
    }),
  });
  const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
    repository: new StaticDocumentRuleRepository({
      validCountryCodes: validCodes,
      loader: async () =>
        JSON.parse(
          fs.readFileSync(
            path.resolve(ROOT_DIR, 'public/data/rules/documents/index.json'),
            'utf8'
          )
        ),
    }),
  });

  const resolver = new CombinedEligibilityResolver({
    passportEngine,
    residenceEngine,
    thirdCountryVisaEngine,
  });

  return { resolver, passportEngine, residenceEngine, thirdCountryVisaEngine };
}

const GOV_SOURCE: RuleSourceRef = {
  sourceId: 'src_test_gov',
  authorityName: 'Official Immigration Directorate',
  sourceType: 'official_gov',
  url: 'https://immigration.example.gov/rules',
  retrievedAt: '2026-12-01',
};

const SECONDARY_SOURCE: RuleSourceRef = {
  sourceId: 'src_test_secondary',
  authorityName: 'Travel Wiki Reference',
  sourceType: 'secondary_source',
  url: 'https://wiki.example.org/visa',
  retrievedAt: '2026-12-01',
};

function makeSyntheticResolver(params: {
  passportBundle: PassportRuleBundle;
  residenceBundle?: ResidenceRuleBundle | null;
  documentBundle?: DocumentRuleBundle | null;
}): CombinedEligibilityResolver {
  const passportEngine = new PassportEligibilityEngine(
    new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (code) =>
        code === params.passportBundle.passportCode ? params.passportBundle : null,
    })
  );
  const residenceEngine = new ResidenceEligibilityEngine({
    bundle: params.residenceBundle ?? {
      schemaVersion: '1.0',
      generatedAt: '2026-12-06T00:00:00Z',
      datasetVersion: 'res-synth-1.0',
      rules: [],
    },
  });
  const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
    bundle: params.documentBundle ?? {
      schemaVersion: '1.0',
      generatedAt: '2026-12-06T00:00:00Z',
      datasetVersion: 'doc-synth-1.0',
      rules: [],
    },
  });
  return new CombinedEligibilityResolver({
    passportEngine,
    residenceEngine,
    thirdCountryVisaEngine,
  });
}

function makeUsVisa(
  overrides: Partial<AdditionalTravelDocument> = {}
): AdditionalTravelDocument {
  return {
    documentId: 'us_visa',
    category: 'us_visa',
    visaSubcategory: 'tourist_visa',
    issuingJurisdiction: 'US',
    documentType: 'United States visa',
    validityStatus: 'valid',
    expiryDate: null,
    documentValidityMode: 'assume_6_months',
    entryAllowance: 'multiple',
    previouslyUsed: true,
    restrictions: ['unrestricted'],
    progressiveMode: false,
    ...overrides,
  };
}

function makeSchengenVisa(
  overrides: Partial<AdditionalTravelDocument> = {}
): AdditionalTravelDocument {
  return {
    documentId: 'eu_schengen_visa',
    category: 'schengen_visa',
    visaSubcategory: 'tourist_visa',
    issuingJurisdiction: 'EU',
    documentType: 'Schengen visa',
    validityStatus: 'valid',
    expiryDate: null,
    documentValidityMode: 'assume_6_months',
    entryAllowance: 'multiple',
    previouslyUsed: true,
    restrictions: ['unrestricted'],
    progressiveMode: false,
    ...overrides,
  };
}

describe('Phase 4 — CombinedEligibilityResolver Precedence, Isolation & Edge Cases', () => {
  it('Rule A: preserves verified passport visa_free baseline without optional inputs and ignores invalid/expired/unverified optional documents', async () => {
    const { resolver } = createProductionResolver();

    // US passport -> Canada (CA) is verified visa_free
    const baseline = await resolver.evaluateProfile(
      { citizenshipCode: 'US' },
      destCodes,
      EVAL_DATE
    );
    const caBaseline = baseline.results.get('CA')!;
    expect(caBaseline.category).toBe('visa_free');
    expect(caBaseline.appliedBenefitLayer).toBe('passport');
    expect(caBaseline.differenceFromPassportExplanation).toBeNull();
    expect(caBaseline.ruleVersions?.resolverVersion).toBe(COMBINED_RESOLVER_VERSION);
    expect(caBaseline.combinedResult?.finalStatus).toBe('visa_free');

    // Attach expired AE residence permit and expired Schengen visa -> CA remains visa_free (Rule A)
    const withInvalidExtras = await resolver.evaluateProfile(
      {
        citizenshipCode: 'US',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2025-01-01',
        },
        additionalDocuments: [
          makeSchengenVisa({
            validityStatus: 'expired',
            expiryDate: '2025-02-01',
          }),
        ],
      },
      destCodes,
      EVAL_DATE
    );
    const caWithInvalid = withInvalidExtras.results.get('CA')!;
    expect(caWithInvalid.category).toBe('visa_free');
    expect(caWithInvalid.appliedBenefitLayer).toBe('passport');
    expect(caWithInvalid.pendingQuestions).toBeUndefined();
  });

  it('Rules B & C: evaluates passport visa_required baseline and applies verified residence & third-country visa upgrades cleanly', async () => {
    const { resolver } = createProductionResolver();

    // India passport alone
    const inBaseline = await resolver.evaluateProfile(
      { citizenshipCode: 'IN' },
      destCodes,
      EVAL_DATE
    );
    expect(inBaseline.results.get('GE')?.category).toBe('evisa');
    expect(inBaseline.results.get('AE')?.category).toBe('visa_required');
    expect(inBaseline.results.get('TW')?.category).toBe('visa_required');
    expect(inBaseline.results.get('US')?.category).toBe('visa_required');

    // India + UAE Residence -> AE & GE become visa_free
    const inRes = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
      },
      destCodes,
      EVAL_DATE
    );
    const geRes = inRes.results.get('GE')!;
    expect(geRes.category).toBe('visa_free');
    expect(geRes.appliedBenefitLayer).toBe('residence');
    expect(geRes.differenceFromPassportExplanation).toMatch(/upgraded/i);
    expect(geRes.reasonCodes).toContain('RESIDENCE_UPGRADE_APPLIED');
    expect(geRes.alternativeQualifyingPathways?.length).toBeGreaterThanOrEqual(2);

    // India + valid multiple-entry previously-used US Visa -> TW becomes eta, US becomes visa_held (distinct from visa_free)
    const inDoc = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [makeUsVisa()],
      },
      destCodes,
      EVAL_DATE
    );
    const twDoc = inDoc.results.get('TW')!;
    expect(twDoc.category).toBe('eta');
    expect(twDoc.appliedBenefitLayer).toBe('third_country_visa');
    expect(twDoc.reasonCodes).toContain('THIRD_COUNTRY_VISA_UPGRADE_APPLIED');
    expect(twDoc.citizenshipResult?.category).toBe('visa_required');

    const usDoc = inDoc.results.get('US')!;
    expect(usDoc.category).toBe('visa_held');
    expect(usDoc.eligibilityState).toBe('destination_visa_held');
    expect(usDoc.category).not.toBe('visa_free');
    expect(usDoc.reasonCodes).toContain('THIRD_COUNTRY_VISA_HELD_DIRECT');
  });

  it('Rule D: selects best verified pathway across multiple third-country docs & layers while keeping conditions separated (no unrelated merging)', async () => {
    const resolver = makeSyntheticResolver({
      passportBundle: {
        schemaVersion: '1.0',
        passportCode: 'IN',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'pass-synth-1.0',
        upstreamDataset: {
          name: 'test',
          repositoryUrl: 'https://example.org',
          commitSha: 'abcdef1',
          commitDate: '2026-12-01',
          license: 'CC-BY-4.0',
        },
        rules: [
          {
            ruleId: 'pass_in_zz',
            passportCode: 'IN',
            destinationCode: 'TR',
            rawRequirement: 'visa required',
            proposedCategory: 'visa_required',
            category: 'visa_required',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: ['Passport rule condition only'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      residenceBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'res-synth-1.0',
        rules: [
          {
            ruleId: 'res_ae_tr',
            issuingJurisdiction: 'AE',
            destinationCode: 'TR',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence Permit',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 90,
            minPermitValidityNotes: '90 days permit validity',
            category: 'evisa',
            maxStayDays: 30,
            stayPeriodNotes: '30 days via residence eVisa',
            confidenceStatus: 'verified_official',
            conditions: ['RES_ONLY_CONDITION_A'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      documentBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'doc-synth-1.0',
        rules: [
          {
            ruleId: 'doc_us_tr',
            destinationCode: 'TR',
            acceptedDocumentCategories: ['us_visa'],
            acceptedIssuingJurisdictions: ['US'],
            recognizedDocumentCategory: 'US B1/B2 Visa',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            requiredEntryAllowances: ['multiple'],
            requiresPreviouslyUsed: false,
            disallowsTransitOnly: true,
            requiresPhysicalDocument: false,
            minDocumentValidityDays: 30,
            minDocumentValidityNotes: 'Valid at arrival',
            requiredResidenceJurisdictions: null,
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: '90 days visa-free via US Visa',
            confidenceStatus: 'verified_official',
            conditions: ['DOC_US_ONLY_CONDITION'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
          {
            ruleId: 'doc_eu_tr',
            destinationCode: 'TR',
            acceptedDocumentCategories: ['schengen_visa'],
            acceptedIssuingJurisdictions: ['EU'],
            recognizedDocumentCategory: 'Schengen Visa',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            requiredEntryAllowances: ['multiple'],
            requiresPreviouslyUsed: false,
            disallowsTransitOnly: true,
            requiresPhysicalDocument: false,
            minDocumentValidityDays: 30,
            minDocumentValidityNotes: 'Valid at arrival',
            requiredResidenceJurisdictions: null,
            category: 'visa_on_arrival',
            maxStayDays: 15,
            stayPeriodNotes: '15 days VoA via Schengen Visa',
            confidenceStatus: 'verified_official',
            conditions: ['DOC_SCHENGEN_ONLY_CONDITION'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
    });

    const summary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [makeSchengenVisa(), makeUsVisa()],
      },
      ['TR'],
      EVAL_DATE
    );

    const tr = summary.results.get('TR')!;
    expect(tr.category).toBe('visa_free');
    expect(tr.maxStayDays).toBe(90);
    expect(tr.appliedBenefitLayer).toBe('third_country_visa');
    // Winning rule's conditions only — unrelated residence/Schengen conditions MUST NOT be merged!
    expect(tr.conditions).toEqual(['DOC_US_ONLY_CONDITION']);
    expect(tr.conditions).not.toContain('RES_ONLY_CONDITION_A');
    expect(tr.conditions).not.toContain('DOC_SCHENGEN_ONLY_CONDITION');
    // All 3 independent pathways retained cleanly in alternativeQualifyingPathways
    expect(tr.alternativeQualifyingPathways).toHaveLength(3);
    expect(tr.alternativeQualifyingPathways?.map((p) => p.category)).toEqual([
      'visa_free',
      'visa_on_arrival',
      'evisa',
    ]);
  });

  it('Rule D: marks appliedBenefitLayer as multiple when independent layers tie at the top winning rank', async () => {
    const resolver = makeSyntheticResolver({
      passportBundle: {
        schemaVersion: '1.0',
        passportCode: 'IN',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'pass-synth-1.0',
        upstreamDataset: {
          name: 'test',
          repositoryUrl: 'https://example.org',
          commitSha: 'abcdef1',
          commitDate: '2026-12-01',
          license: 'CC-BY-4.0',
        },
        rules: [
          {
            ruleId: 'pass_in_ge',
            passportCode: 'IN',
            destinationCode: 'GE',
            rawRequirement: 'visa required',
            proposedCategory: 'visa_required',
            category: 'visa_required',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      residenceBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'res-synth-1.0',
        rules: [
          {
            ruleId: 'res_ae_ge',
            issuingJurisdiction: 'AE',
            destinationCode: 'GE',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence Permit',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 90,
            minPermitValidityNotes: 'Valid 90 days',
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: '90 days',
            confidenceStatus: 'verified_official',
            conditions: ['RES_CONDITION'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      documentBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'doc-synth-1.0',
        rules: [
          {
            ruleId: 'doc_us_ge',
            destinationCode: 'GE',
            acceptedDocumentCategories: ['us_visa'],
            acceptedIssuingJurisdictions: ['US'],
            recognizedDocumentCategory: 'US Visa',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            requiredEntryAllowances: ['multiple'],
            requiresPreviouslyUsed: false,
            disallowsTransitOnly: true,
            requiresPhysicalDocument: false,
            minDocumentValidityDays: 30,
            minDocumentValidityNotes: 'Valid on arrival',
            requiredResidenceJurisdictions: null,
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: '90 days in 180',
            confidenceStatus: 'verified_official',
            conditions: ['DOC_CONDITION'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
    });

    const summary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [makeUsVisa()],
      },
      ['GE'],
      EVAL_DATE
    );

    const ge = summary.results.get('GE')!;
    expect(ge.category).toBe('visa_free');
    expect(ge.appliedBenefitLayer).toBe('multiple');
    expect(ge.reasonCodes).toContain('MULTIPLE_INDEPENDENT_PATHWAYS');
    expect(ge.alternativeQualifyingPathways).toHaveLength(2);
    // Still does NOT mix unrelated rule conditions into winning rule's conditions
    expect(ge.conditions).toEqual(['RES_CONDITION']);
  });

  it('Rule E & Adversarial Security: never promotes secondary_source_only, partially_verified, unverified, expired, or future rules; never converts unknown to visa_required', async () => {
    const resolver = makeSyntheticResolver({
      passportBundle: {
        schemaVersion: '1.0',
        passportCode: 'IN',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'pass-synth-1.0',
        upstreamDataset: {
          name: 'test',
          repositoryUrl: 'https://example.org',
          commitSha: 'abcdef1',
          commitDate: '2026-12-01',
          license: 'CC-BY-4.0',
        },
        rules: [
          {
            ruleId: 'pass_in_mx_req',
            passportCode: 'IN',
            destinationCode: 'MX',
            rawRequirement: 'visa required',
            proposedCategory: 'visa_required',
            category: 'visa_required',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
          {
            ruleId: 'pass_in_kp_unk',
            passportCode: 'IN',
            destinationCode: 'KP',
            rawRequirement: 'visa required',
            proposedCategory: 'visa_required',
            category: 'unknown',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'secondary_source_only',
            conditions: [],
            sources: [SECONDARY_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: null,
            notes: null,
          },
          {
            ruleId: 'pass_in_al_superseded',
            passportCode: 'IN',
            destinationCode: 'AL',
            rawRequirement: 'visa free',
            proposedCategory: 'visa_free',
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: '2026-06-01', // expired before EVAL_DATE
            lastVerifiedAt: '2026-01-01',
            notes: null,
          },
          {
            ruleId: 'pass_in_rs_future',
            passportCode: 'IN',
            destinationCode: 'RS',
            rawRequirement: 'visa free',
            proposedCategory: 'visa_free',
            category: 'visa_free',
            maxStayDays: 30,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2027-01-01', // future effective date
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      residenceBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'res-synth-1.0',
        rules: [
          {
            ruleId: 'res_ae_mx_secondary',
            issuingJurisdiction: 'AE',
            destinationCode: 'MX',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence (Unverified)',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 0,
            minPermitValidityNotes: null,
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: null,
            confidenceStatus: 'secondary_source_only',
            conditions: [],
            sources: [SECONDARY_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: null,
            notes: null,
          },
          {
            ruleId: 'res_ae_kp_unverified',
            issuingJurisdiction: 'AE',
            destinationCode: 'KP',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 0,
            minPermitValidityNotes: null,
            category: 'evisa',
            maxStayDays: 30,
            stayPeriodNotes: null,
            confidenceStatus: 'partially_verified',
            conditions: [],
            sources: [SECONDARY_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: null,
            notes: null,
          },
        ],
      },
      documentBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'doc-synth-1.0',
        rules: [
          {
            ruleId: 'doc_us_mx_unverified',
            destinationCode: 'MX',
            acceptedDocumentCategories: ['us_visa'],
            acceptedIssuingJurisdictions: ['US'],
            recognizedDocumentCategory: 'US Visa (Unverified)',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            requiredEntryAllowances: null,
            requiresPreviouslyUsed: false,
            disallowsTransitOnly: true,
            requiresPhysicalDocument: false,
            minDocumentValidityDays: 0,
            minDocumentValidityNotes: null,
            requiredResidenceJurisdictions: null,
            category: 'visa_free',
            maxStayDays: 180,
            stayPeriodNotes: null,
            confidenceStatus: 'unverified',
            conditions: [],
            sources: [SECONDARY_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: null,
            notes: null,
          },
          {
            ruleId: 'doc_us_kp_expired',
            destinationCode: 'KP',
            acceptedDocumentCategories: ['us_visa'],
            acceptedIssuingJurisdictions: ['US'],
            recognizedDocumentCategory: 'US Visa (Expired Rule)',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            requiredEntryAllowances: null,
            requiresPreviouslyUsed: false,
            disallowsTransitOnly: true,
            requiresPhysicalDocument: false,
            minDocumentValidityDays: 0,
            minDocumentValidityNotes: null,
            requiredResidenceJurisdictions: null,
            category: 'visa_free',
            maxStayDays: 30,
            stayPeriodNotes: null,
            confidenceStatus: 'expired',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: '2026-01-01',
            lastVerifiedAt: '2025-01-01',
            notes: null,
          },
        ],
      },
    });

    const summary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [makeUsVisa()],
      },
      ['MX', 'KP', 'AL', 'RS'],
      EVAL_DATE
    );

    // MX must remain visa_required despite secondary/unverified Layer 2/3 rules
    const mx = summary.results.get('MX')!;
    expect(mx.category).toBe('visa_required');
    expect(mx.reasonCodes).toContain('RESIDENCE_REJECTED_UNVERIFIED_OR_SECONDARY');
    expect(mx.reasonCodes).toContain('THIRD_COUNTRY_VISA_REJECTED_UNVERIFIED_OR_SECONDARY');

    // KP must stay unknown (NEVER converted to visa_required!)
    const kp = summary.results.get('KP')!;
    expect(kp.category).toBe('unknown');
    expect(kp.reasonCodes).toContain('PASSPORT_UNKNOWN_PRESERVED');

    // Superseded AL & Future RS stay unknown
    expect(summary.results.get('AL')?.category).toBe('unknown');
    expect(summary.results.get('AL')?.confidenceStatus).toBe('expired');
    expect(summary.results.get('RS')?.category).toBe('unknown');
  });

  it('Rule E: handles conflicting rules cleanly — conflicting non-visa-free resolves to unknown, while verified visa_free passport is preserved', async () => {
    const resolver = makeSyntheticResolver({
      passportBundle: {
        schemaVersion: '1.0',
        passportCode: 'IN',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'pass-synth-1.0',
        upstreamDataset: {
          name: 'test',
          repositoryUrl: 'https://example.org',
          commitSha: 'abcdef1',
          commitDate: '2026-12-01',
          license: 'CC-BY-4.0',
        },
        rules: [
          {
            ruleId: 'pass_in_fr',
            passportCode: 'IN',
            destinationCode: 'FR',
            rawRequirement: 'visa required',
            proposedCategory: 'visa_required',
            category: 'visa_required',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
          {
            ruleId: 'pass_in_np',
            passportCode: 'IN',
            destinationCode: 'NP',
            rawRequirement: 'visa free',
            proposedCategory: 'visa_free',
            category: 'visa_free',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
          {
            ruleId: 'pass_in_br',
            passportCode: 'IN',
            destinationCode: 'BR',
            rawRequirement: 'unknown',
            proposedCategory: 'unknown',
            category: 'unknown',
            maxStayDays: null,
            stayPeriodNotes: null,
            confidenceStatus: 'conflicting',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: 'Conflicting official advisories.',
          },
        ],
      },
      residenceBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'res-synth-1.0',
        rules: [
          {
            ruleId: 'res_ae_fr_conflict',
            issuingJurisdiction: 'AE',
            destinationCode: 'FR',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 0,
            minPermitValidityNotes: null,
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: null,
            confidenceStatus: 'conflicting',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
          {
            ruleId: 'res_ae_np_conflict',
            issuingJurisdiction: 'AE',
            destinationCode: 'NP',
            acceptedPermitTypes: ['gcc_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'UAE Residence',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 0,
            minPermitValidityNotes: null,
            category: 'visa_free',
            maxStayDays: 90,
            stayPeriodNotes: null,
            confidenceStatus: 'conflicting',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
    });

    const summary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
      },
      ['FR', 'NP', 'BR'],
      EVAL_DATE
    );

    // FR: non-visa-free + conflicting Layer-2 rule -> unknown
    const fr = summary.results.get('FR')!;
    expect(fr.category).toBe('unknown');
    expect(fr.confidenceStatus).toBe('conflicting');
    expect(fr.reasonCodes).toContain('CONFLICTING_RULE_UNKNOWN');

    // BR: conflicting Layer-1 rule -> unknown
    const br = summary.results.get('BR')!;
    expect(br.category).toBe('unknown');
    expect(br.confidenceStatus).toBe('conflicting');

    // NP: verified visa_free passport baseline is preserved despite conflicting secondary residence rule!
    const np = summary.results.get('NP')!;
    expect(np.category).toBe('visa_free');
    expect(np.appliedBenefitLayer).toBe('passport');
    expect(np.reasonCodes).toContain('CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED');
  });

  it('Rule E & Section 6: preserves more_information_required distinct from unknown, resolves progressive questions, and uses 6-month assumption cleanly with explicit expiry override', async () => {
    const { resolver } = createProductionResolver();

    // Progressive mode on IN + US Visa without answering entryAllowance / previouslyUsed -> MX asks more_information_required
    const pendingRes = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeUsVisa({
            entryAllowance: null,
            previouslyUsed: null,
            progressiveMode: true,
          }),
        ],
      },
      ['MX', 'PH'],
      EVAL_DATE
    );
    const mxPending = pendingRes.results.get('MX')!;
    expect(mxPending.category).toBe('more_information_required');
    expect(mxPending.eligibilityState).toBe('more_information_required');
    expect(mxPending.fallbackCategory).toBe('visa_required');
    expect(mxPending.potentialCategory).toBe('visa_free');
    expect(mxPending.pendingQuestions?.length).toBeGreaterThan(0);

    // Confirm multiple-entry and previouslyUsed -> MX resolves to visa_free
    const confirmedRes = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeUsVisa({
            entryAllowance: 'multiple',
            previouslyUsed: true,
            progressiveMode: true,
          }),
        ],
      },
      ['MX', 'PH'],
      EVAL_DATE
    );
    expect(confirmedRes.results.get('MX')?.category).toBe('visa_free');
    expect(confirmedRes.results.get('MX')?.appliedBenefitLayer).toBe('third_country_visa');

    // 6-month assumption on IN + AE residence for OM (requires >=90 days) vs explicit short expiry override (2026-12-20 = 13 days remaining < 90 required)
    const assumedSummary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          documentValidityMode: 'assume_6_months',
        },
      },
      ['OM'],
      EVAL_DATE
    );
    expect(assumedSummary.results.get('OM')?.category).toBe('visa_free');

    const shortExpirySummary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        passportValidity: {
          documentValidityMode: 'custom_expiry',
          expiryDate: '2028-01-01',
        },
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2026-12-20',
          documentValidityMode: 'custom_expiry',
        },
      },
      ['OM'],
      EVAL_DATE
    );
    // Permit only has 13 days left -> fails UAE-OM 90-day residence validity -> falls back cleanly to India passport baseline (evisa)
    const omShort = shortExpirySummary.results.get('OM')!;
    expect(omShort.category).toBe('evisa');
    expect(omShort.appliedBenefitLayer).toBe('passport');
    expect(omShort.reasonCodes).toContain('RESIDENCE_REJECTED_EXPIRED_OR_INVALID');
    expect(omShort.reasonCodes).toContain('USER_PROVIDED_EXPIRY');
  });

  it('Evaluates plannedStayDays vs maxStayDays cleanly across all 3 layers (downgrades exceeded passport stay unless covered by Layer 2/3)', async () => {
    const resolver = makeSyntheticResolver({
      passportBundle: {
        schemaVersion: '1.0',
        passportCode: 'US',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'pass-synth-1.0',
        upstreamDataset: {
          name: 'test',
          repositoryUrl: 'https://example.org',
          commitSha: 'abcdef1',
          commitDate: '2026-12-01',
          license: 'CC-BY-4.0',
        },
        rules: [
          {
            ruleId: 'pass_us_th',
            passportCode: 'US',
            destinationCode: 'TH',
            rawRequirement: 'visa free 30 days',
            proposedCategory: 'visa_free',
            category: 'visa_free',
            maxStayDays: 30,
            stayPeriodNotes: '30 days visa-free',
            confidenceStatus: 'verified_official',
            conditions: [],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
      residenceBundle: {
        schemaVersion: '1.0',
        generatedAt: '2026-12-06T00:00:00Z',
        datasetVersion: 'res-synth-1.0',
        rules: [
          {
            ruleId: 'res_sg_th',
            issuingJurisdiction: 'SG',
            destinationCode: 'TH',
            acceptedPermitTypes: ['ordinary_residence', 'permanent_residence'],
            requiredStatusCategories: null,
            recognizedResidenceCategory: 'SG Long-Term Permit',
            citizenshipScope: 'all_except_excluded',
            applicableCitizenships: null,
            excludedCitizenships: null,
            minPermitValidityDays: 90,
            minPermitValidityNotes: null,
            category: 'evisa',
            maxStayDays: 60,
            stayPeriodNotes: '60 days via residence eVisa',
            confidenceStatus: 'verified_official',
            conditions: ['Hold valid SG residence permit'],
            sources: [GOV_SOURCE],
            effectiveFrom: '2025-01-01',
            effectiveUntil: null,
            lastVerifiedAt: '2026-12-01',
            notes: null,
          },
        ],
      },
    });

    // 14-day stay -> US passport visa_free (30d) covers it
    const shortStay = await resolver.evaluateProfile(
      {
        citizenshipCode: 'US',
        purposeOfTravel: 'short_term_tourism_visitor',
        plannedStayDays: 14,
      },
      ['TH'],
      EVAL_DATE
    );
    expect(shortStay.results.get('TH')?.category).toBe('visa_free');
    expect(shortStay.results.get('TH')?.appliedBenefitLayer).toBe('passport');

    // 45-day stay without residence -> exceeds 30d passport stay -> requires appropriate visa
    const longStayNoRes = await resolver.evaluateProfile(
      {
        citizenshipCode: 'US',
        purposeOfTravel: 'short_term_tourism_visitor',
        plannedStayDays: 45,
      },
      ['TH'],
      EVAL_DATE
    );
    const thExceeded = longStayNoRes.results.get('TH')!;
    expect(thExceeded.category).toBe('visa_required');
    expect(thExceeded.reasonCodes).toContain('PASSPORT_PLANNED_STAY_EXCEEDED');
    expect(thExceeded.citizenshipResult?.category).toBe('visa_free');
    expect(thExceeded.differenceFromPassportExplanation).toMatch(/45/);

    // 45-day stay WITH SG residence (grants 60d eVisa) -> Layer 2 covers 45 days cleanly!
    const longStayWithRes = await resolver.evaluateProfile(
      {
        citizenshipCode: 'US',
        residenceCode: 'SG',
        residencePermit: {
          issuingJurisdiction: 'SG',
          permitType: 'permanent_residence',
          statusCategory: 'standard',
        },
        purposeOfTravel: 'short_term_tourism_visitor',
        plannedStayDays: 45,
      },
      ['TH'],
      EVAL_DATE
    );
    const thCoveredByRes = longStayWithRes.results.get('TH')!;
    expect(thCoveredByRes.category).toBe('evisa');
    expect(thCoveredByRes.appliedBenefitLayer).toBe('residence');
    expect(thCoveredByRes.maxStayDays).toBe(60);
  });

  it('Switching passports, residences, and documents leaves zero stale results, respects cache keys, and supports GlobalVisaDataService', async () => {
    const { resolver } = createProductionResolver();
    const service = new GlobalVisaDataService({ resolver });

    // Step 1: India + AE residence + US visa
    const inBundle = await resolver.getPassportBundle('IN');
    const snap1 = await service.loadCitizenshipDataset(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [makeUsVisa()],
      },
      destCodes,
      inBundle,
      EVAL_DATE
    );
    expect(snap1.summary.fromCache).toBe(false);
    expect(snap1.summary.results.get('AE')?.category).toBe('visa_free');
    expect(snap1.summary.results.get('TW')?.category).toBe('eta');
    expect(snap1.summary.results.get('US')?.category).toBe('visa_held');

    // Repeat exact call -> hits cache
    const snap1Cached = await service.loadCitizenshipDataset(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [makeUsVisa()],
      },
      destCodes,
      inBundle,
      EVAL_DATE
    );
    expect(snap1Cached.summary.fromCache).toBe(true);

    // Step 2: Remove third-country visa + residence -> returns purely to India passport baseline
    const snap2 = await service.loadCitizenshipDataset(
      { citizenshipCode: 'IN' },
      destCodes,
      inBundle,
      EVAL_DATE
    );
    expect(snap2.summary.fromCache).toBe(false);
    expect(snap2.summary.results.get('AE')?.category).toBe('visa_required');
    expect(snap2.summary.results.get('TW')?.category).toBe('visa_required');
    expect(snap2.summary.results.get('US')?.category).toBe('visa_required');

    // Step 3: Switch passport to Germany (DE) -> zero stale India results
    const deBundle = await resolver.getPassportBundle('DE');
    const snap3 = await service.loadCitizenshipDataset(
      { citizenshipCode: 'DE' },
      destCodes,
      deBundle,
      EVAL_DATE
    );
    expect(snap3.summary.results.get('FR')?.category).toBe('visa_free');
    expect(snap3.summary.results.get('TW')?.category).toBe('visa_free');
    expect(snap3.summary.results.get('US')?.category).toBe('eta');

    // Governance invalidation clears cache cleanly
    resolver.invalidatePassport('DE');
    const snap3AfterInvalidate = await service.loadCitizenshipDataset(
      { citizenshipCode: 'DE' },
      destCodes,
      deBundle,
      EVAL_DATE
    );
    expect(snap3AfterInvalidate.summary.fromCache).toBe(false);
  });

  it('Matrix verification: evaluates all 241 destinations across diverse passports and stays strictly consistent with isolated Layer 1/2/3 engines', async () => {
    const {
      resolver,
      passportEngine,
      residenceEngine,
      thirdCountryVisaEngine,
    } = createProductionResolver();

    const passports = ['US', 'IN', 'DE', 'AE', 'SG', 'NG', 'JP', 'BR', 'PK'];
    for (const passportCode of passports) {
      const [combined, layer1] = await Promise.all([
        resolver.evaluateProfile(
          { citizenshipCode: passportCode },
          destCodes,
          EVAL_DATE
        ),
        passportEngine.evaluatePassport(passportCode, destCodes, {
          evaluationDate: EVAL_DATE,
        }),
      ]);

      // 241 canonical non-AQ destinations evaluated
      expect(combined.results.size).toBe(241);
      const countTotal = Object.values(combined.counts).reduce((a, b) => a + b, 0);
      expect(countTotal).toBe(241);

      // Without Layer 2 or Layer 3 inputs, CombinedEligibilityResolver agrees 100% with isolated Layer 1 PassportEligibilityEngine!
      for (const [dest, res] of combined.results.entries()) {
        expect(res.category, `${passportCode} -> ${dest}`).toBe(
          layer1.results.get(dest)?.category
        );
      }
    }

    // Verify Layer 2 and Layer 3 engines remain completely unaffected by passport/combined runs
    const resCheck = await residenceEngine.evaluateDestinations({
      passportCode: 'IN',
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence',
        statusCategory: 'standard',
      },
      destinationCodes: ['GE', 'AE'],
      evaluationDate: EVAL_DATE,
    });
    expect(resCheck.results.get('GE')?.status).toBe('qualified');
    expect(resCheck.results.get('AE')?.status).toBe('qualified');

    const docCheck = await thirdCountryVisaEngine.evaluateDestinations({
      passportCode: 'IN',
      documents: [makeUsVisa()],
      destinationCodes: ['TW', 'US'],
      evaluationDate: EVAL_DATE,
    });
    expect(docCheck.results.get('TW')?.benefitType).toBe('eta');
    expect(docCheck.results.get('US')?.benefitType).toBe('visa_held');
  });
});
