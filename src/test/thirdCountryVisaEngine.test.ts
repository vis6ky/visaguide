import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EligibilityEngine,
  PassportRuleRepository,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
  evaluateThirdCountryVisaBatch,
  evaluateThirdCountryVisaDestination,
  validateDocumentBundle,
  validateDocumentRuleRecord,
  validatePassportBundle,
  validateResidenceBundle,
  type AdditionalTravelDocument,
  type DocumentRuleBundle,
  type DocumentRuleRecord,
} from '../engine';

const EVAL_DATE = '2026-11-29';

const OFFICIAL_GOV_SOURCE = {
  sourceId: 'src_phase3_test_gov',
  authorityName: 'Official Immigration Directorate',
  sourceType: 'official_gov' as const,
  url: 'https://immigration.example.gov/third-country-rules',
  retrievedAt: EVAL_DATE,
};

function makeRule(overrides: Partial<DocumentRuleRecord> = {}): DocumentRuleRecord {
  return {
    ruleId: 'doc_test_rule',
    destinationCode: 'MX',
    acceptedDocumentCategories: ['us_visa'],
    recognizedVisaSubcategories: [
      'tourist_visa',
      'business_visa',
      'multiple_entry_visa',
      'residence_permit',
    ],
    acceptedIssuingJurisdictions: ['US'],
    recognizedDocumentCategory: 'Valid Multiple-Entry US Visa',
    citizenshipScope: 'all_except_excluded',
    applicableCitizenships: null,
    excludedCitizenships: null,
    requiredEntryAllowances: ['multiple'],
    requiresPreviouslyUsed: false,
    disallowsTransitOnly: true,
    requiresPhysicalDocument: false,
    requiresValidAtArrival: true,
    minDocumentValidityDays: 1,
    minDocumentValidityNotes: 'Valid at arrival and throughout stay',
    requiredResidenceJurisdictions: null,
    purposeOfTravel: 'short_term_tourism_visitor',
    category: 'visa_free',
    maxStayDays: 180,
    stayUnit: 'days',
    stayPeriodNotes: 'Up to 180 days visa-free',
    confidenceStatus: 'verified_official',
    conditions: ['Valid multiple-entry US visa required.'],
    sources: [OFFICIAL_GOV_SOURCE],
    effectiveFrom: '2020-01-01',
    effectiveUntil: null,
    lastVerifiedAt: EVAL_DATE,
    lastChangedAt: EVAL_DATE,
    datasetVersion: 'doc-v2.0.0',
    provenance: {
      tier: 1,
      provider: 'Test Immigration Authority',
      methodology: 'Official government immigration portal verification.',
    },
    notes: null,
    ...overrides,
  };
}

function makeDoc(
  overrides: Partial<AdditionalTravelDocument> = {}
): AdditionalTravelDocument {
  return {
    documentId: 'doc_us',
    category: 'us_visa',
    visaSubcategory: 'multiple_entry_visa',
    issuingJurisdiction: 'US',
    documentType: 'US B1/B2 Visitor Visa',
    validityStatus: 'valid',
    expiryDate: '2029-11-29',
    documentValidityMode: 'assume_6_months',
    entryAllowance: 'multiple',
    previouslyUsed: true,
    restrictions: ['unrestricted'],
    ...overrides,
  };
}

describe('Phase 3 Third-Country Visa Eligibility Engine (Isolated Layer 3)', () => {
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
  const docBundle = validateDocumentBundle(
    JSON.parse(fs.readFileSync(path.resolve('public/data/rules/documents/index.json'), 'utf8')),
    validCodes
  );

  const layer3Engine = new ThirdCountryVisaEligibilityEngine({
    bundle: docBundle,
  });

  it('keeps thirdCountryVisaEngine.ts strictly pure with zero UI, map, or DOM globals', () => {
    const content = fs.readFileSync(
      path.resolve('src/engine/thirdCountryVisaEngine.ts'),
      'utf8'
    );
    expect(content).not.toMatch(/from\s+['"]react['"]/);
    expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
    expect(content).not.toMatch(/\bwindow\b|\bdocument\b|\bHTMLElement\b|\blocalStorage\b/);
  });

  it('1. evaluates India passport + valid US visa across verified global third-country exemptions', () => {
    const summary = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [makeDoc()],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(summary.results.get('MX')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'visa_free',
      maxStayDays: 180,
      provenanceTier: 1,
    });
    expect(summary.results.get('TW')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'eta',
      maxStayDays: 14,
    });
    expect(summary.results.get('CL')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'visa_free',
      maxStayDays: 90,
    });
    expect(summary.results.get('AE')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'visa_on_arrival',
      maxStayDays: 14,
    });
    expect(summary.results.get('SA')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'visa_on_arrival',
      maxStayDays: 90,
    });
    expect(summary.results.get('US')).toMatchObject({
      hasRecognizedBenefit: true,
      benefitType: 'visa_held',
    });
    // France does not grant a third-country visa exemption to US visa holders
    expect(summary.results.get('FR')).toMatchObject({
      hasRecognizedBenefit: false,
      benefitType: null,
      status: 'missing',
    });
  });

  it('2. evaluates India passport + valid UK visa (Georgia, Serbia, Albania, Montenegro, Ireland SSVWP)', () => {
    const ukDoc = makeDoc({
      documentId: 'doc_uk',
      category: 'uk_visa',
      issuingJurisdiction: 'GB',
      documentType: 'UK Standard Visitor Visa',
    });
    const summary = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [ukDoc],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(summary.results.get('GE')?.benefitType).toBe('visa_free');
    expect(summary.results.get('RS')?.benefitType).toBe('visa_free');
    expect(summary.results.get('ME')?.benefitType).toBe('visa_free');
    expect(summary.results.get('AL')?.benefitType).toBe('visa_free');
    expect(summary.results.get('IE')?.benefitType).toBe('visa_free');
    expect(summary.results.get('GB')?.benefitType).toBe('visa_held');
    expect(summary.results.get('FR')?.hasRecognizedBenefit).toBe(false);
  });

  it('3. evaluates India passport + valid Schengen visa (Georgia, Kosovo, Cyprus, Turkiye eVisa)', () => {
    const schengenDoc = makeDoc({
      documentId: 'doc_eu',
      category: 'schengen_visa',
      issuingJurisdiction: 'EU',
      documentType: 'Schengen Short-Stay Visa',
    });
    const summary = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [schengenDoc],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(summary.results.get('GE')?.benefitType).toBe('visa_free');
    expect(summary.results.get('XK')?.benefitType).toBe('visa_free');
    expect(summary.results.get('CY')?.benefitType).toBe('visa_free');
    expect(summary.results.get('TR')?.benefitType).toBe('evisa');
    expect(summary.results.get('FR')?.benefitType).toBe('visa_held');
    expect(summary.results.get('DE')?.benefitType).toBe('visa_held');
    expect(summary.directHeldCount).toBe(29);
  });

  it('4. applies passport-specific eligibility differences for identical US visa holders (IN vs BR vs CN vs NG)', () => {
    const usDoc = makeDoc();
    const inSummary = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [usDoc],
      destinationCodes: ['AE', 'CA', 'CL', 'MX', 'TW'],
      evaluationDate: EVAL_DATE,
    });
    const brSummary = layer3Engine.evaluateSync({
      passportCode: 'BR',
      documents: [usDoc],
      destinationCodes: ['AE', 'CA', 'CL', 'MX', 'TW'],
      evaluationDate: EVAL_DATE,
    });
    const cnSummary = layer3Engine.evaluateSync({
      passportCode: 'CN',
      documents: [usDoc],
      destinationCodes: ['AE', 'CA', 'CL', 'MX', 'TW'],
      evaluationDate: EVAL_DATE,
    });
    const ngSummary = layer3Engine.evaluateSync({
      passportCode: 'NG',
      documents: [usDoc],
      destinationCodes: ['AE', 'CA', 'CL', 'MX', 'TW'],
      evaluationDate: EVAL_DATE,
    });

    // India & China qualify for AE/CL/TW listed rules; Brazil qualifies for CA eTA (not CL/AE); Nigeria qualifies for CL/MX (not CA/TW/AE)
    expect(inSummary.results.get('AE')?.hasRecognizedBenefit).toBe(true);
    expect(brSummary.results.get('AE')?.hasRecognizedBenefit).toBe(false);
    expect(brSummary.results.get('CL')?.hasRecognizedBenefit).toBe(false);
    expect(brSummary.results.get('CA')?.benefitType).toBe('eta');
    expect(inSummary.results.get('CA')?.hasRecognizedBenefit).toBe(false);
    expect(cnSummary.results.get('CL')?.benefitType).toBe('visa_free');
    expect(ngSummary.results.get('TW')?.hasRecognizedBenefit).toBe(false);
    expect(ngSummary.results.get('CA')?.hasRecognizedBenefit).toBe(false);
    // Universal-nationality US visa rule (MX) applies equally across all 4 passports
    expect(ngSummary.results.get('MX')?.benefitType).toBe('visa_free');
  });

  it('5. evaluates US, UK, Schengen, Canada, Australia, Japan, and Singapore issuers cleanly without cross-bleeding', () => {
    const issuers: Array<{
      doc: AdditionalTravelDocument;
      expectedQualifiedDest: string;
      expectedNotQualifiedDest: string;
    }> = [
      {
        doc: makeDoc({ documentId: 'us', category: 'us_visa', issuingJurisdiction: 'US' }),
        expectedQualifiedDest: 'CL',
        expectedNotQualifiedDest: 'CY',
      },
      {
        doc: makeDoc({ documentId: 'uk', category: 'uk_visa', issuingJurisdiction: 'GB' }),
        expectedQualifiedDest: 'IE',
        expectedNotQualifiedDest: 'CY',
      },
      {
        doc: makeDoc({ documentId: 'eu', category: 'schengen_visa', issuingJurisdiction: 'EU' }),
        expectedQualifiedDest: 'XK',
        expectedNotQualifiedDest: 'CL',
      },
      {
        doc: makeDoc({ documentId: 'ca', category: 'canadian_visa', issuingJurisdiction: 'CA' }),
        expectedQualifiedDest: 'CR',
        expectedNotQualifiedDest: 'TR',
      },
      {
        doc: makeDoc({ documentId: 'au', category: 'australian_visa', issuingJurisdiction: 'AU' }),
        expectedQualifiedDest: 'PH',
        expectedNotQualifiedDest: 'MX',
      },
      {
        doc: makeDoc({ documentId: 'jp', category: 'national_visa', issuingJurisdiction: 'JP' }),
        expectedQualifiedDest: 'PA',
        expectedNotQualifiedDest: 'TR',
      },
      {
        doc: makeDoc({ documentId: 'sg', category: 'national_visa', issuingJurisdiction: 'SG' }),
        expectedQualifiedDest: 'PH',
        expectedNotQualifiedDest: 'RS',
      },
    ];

    for (const item of issuers) {
      const qualified = evaluateThirdCountryVisaDestination({
        passportCode: 'IN',
        destinationCode: item.expectedQualifiedDest,
        documents: [item.doc],
        bundle: docBundle,
        evaluationDate: EVAL_DATE,
      });
      const excluded = evaluateThirdCountryVisaDestination({
        passportCode: 'IN',
        destinationCode: item.expectedNotQualifiedDest,
        documents: [item.doc],
        bundle: docBundle,
        evaluationDate: EVAL_DATE,
      });
      expect(qualified?.hasRecognizedBenefit).toBe(true);
      expect(excluded?.hasRecognizedBenefit).toBe(false);
    }
  });

  it('6. rejects expired third-country visas and past expiry dates across all corridors including issuing state', () => {
    const expiredFlag = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [makeDoc({ validityStatus: 'expired' })],
      destinationCodes: ['MX', 'US', 'TW'],
      evaluationDate: EVAL_DATE,
    });
    expect(expiredFlag.results.get('MX')?.status).toBe('expired');
    expect(expiredFlag.results.get('MX')?.hasRecognizedBenefit).toBe(false);
    expect(expiredFlag.results.get('US')?.status).toBe('expired');
    expect(expiredFlag.results.get('US')?.hasRecognizedBenefit).toBe(false);

    const pastExpiry = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [makeDoc({ expiryDate: '2026-11-01' })],
      destinationCodes: ['MX', 'US'],
      evaluationDate: EVAL_DATE,
    });
    expect(pastExpiry.results.get('MX')?.status).toBe('expired');
    expect(pastExpiry.results.get('MX')?.hasRecognizedBenefit).toBe(false);
    expect(pastExpiry.results.get('US')?.status).toBe('expired');
  });

  it('7. rejects documents below required minimum remaining validity days', () => {
    const nearExpiryUs = makeDoc({ expiryDate: '2027-01-15' }); // 47 days from 2026-11-29
    const cl = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'CL',
      documents: [nearExpiryUs],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(cl?.hasRecognizedBenefit).toBe(false);
    expect(cl?.status).toBe('not_qualified');
    expect(cl?.usedUserProvidedValidity).toBe(true);
    expect(cl?.reason).toMatch(/below the minimum 180 days/i);

    const mx = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MX',
      documents: [nearExpiryUs],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    // MX only requires validity during stay (>= 1 day)
    expect(mx?.hasRecognizedBenefit).toBe(true);
  });

  it('8. differentiates single-entry vs double-entry vs multiple-entry visas', () => {
    const singleUs = makeDoc({ entryAllowance: 'single' });
    const doubleEu = makeDoc({
      documentId: 'doc_eu',
      category: 'schengen_visa',
      issuingJurisdiction: 'EU',
      entryAllowance: 'double',
    });

    const mxSingle = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MX',
      documents: [singleUs],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(mxSingle?.hasRecognizedBenefit).toBe(false);
    expect(mxSingle?.status).toBe('not_qualified');

    const cyDouble = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'CY',
      documents: [doubleEu],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(cyDouble?.hasRecognizedBenefit).toBe(true);
    expect(cyDouble?.benefitType).toBe('visa_free');

    const xkDouble = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'XK',
      documents: [doubleEu],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(xkDouble?.hasRecognizedBenefit).toBe(false);
  });

  it('9. differentiates previously-used vs unused visas on rules requiring prior entry', () => {
    const unusedUs = makeDoc({ previouslyUsed: false });
    const saUnused = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'SA',
      documents: [unusedUs],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(saUnused?.hasRecognizedBenefit).toBe(false);
    expect(saUnused?.status).toBe('not_qualified');

    const saUsed = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'SA',
      documents: [makeDoc({ previouslyUsed: true })],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(saUsed?.hasRecognizedBenefit).toBe(true);
    expect(saUsed?.benefitType).toBe('visa_on_arrival');
  });

  it('10. enforces visa subcategory distinctions (tourist_visa vs multiple_entry_visa vs residence_permit)', () => {
    const usTourist = makeDoc({
      category: 'us_visa',
      visaSubcategory: 'tourist_visa',
      previouslyUsed: true,
    });
    const usPermit = makeDoc({
      documentId: 'permit_us',
      category: 'additional_residence_permit',
      visaSubcategory: 'residence_permit',
      previouslyUsed: false,
    });

    // Saudi Arabia grants eVisa to permanent residence holders vs VoA to used tourist/business visa holders
    const saWithTourist = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'SA',
      documents: [usTourist],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    const saWithPermit = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'SA',
      documents: [usPermit],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(saWithTourist?.benefitType).toBe('visa_on_arrival');
    expect(saWithPermit?.benefitType).toBe('evisa');

    // A Schengen visa explicitly tagged as tourist_visa only does not match a residence_permit-only rule
    const alRulePermitOnly = makeRule({
      ruleId: 'doc_test_AL_pr',
      destinationCode: 'AL',
      acceptedDocumentCategories: ['us_visa', 'additional_residence_permit'],
      recognizedVisaSubcategories: ['residence_permit'],
      recognizedDocumentCategory: 'Residence Permit Only',
    });
    const mismatchBundle: DocumentRuleBundle = {
      schemaVersion: '1.0',
      generatedAt: '2026-11-29T00:00:00Z',
      rules: [alRulePermitOnly],
    };
    const mismatch = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'AL',
      documents: [usTourist],
      bundle: mismatchBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(mismatch?.hasRecognizedBenefit).toBe(false);
    expect(mismatch?.status).toBe('not_qualified');
    expect(mismatch?.reason).toMatch(/subcategory/i);
  });

  it('11. rejects transit-only visas and electronic e-Visas where physical documents are mandatory', () => {
    const transitUs = makeDoc({ restrictions: ['transit_only'] });
    const transitRes = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MX',
      documents: [transitUs],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(transitRes?.hasRecognizedBenefit).toBe(false);
    expect(transitRes?.status).toBe('not_qualified');

    const eVisaOnlyUk = makeDoc({
      documentId: 'doc_uk_evisa',
      category: 'uk_visa',
      issuingJurisdiction: 'GB',
      restrictions: ['electronic_evisa_only'],
    });
    const ieRes = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'IE',
      documents: [eVisaOnlyUk],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(ieRes?.hasRecognizedBenefit).toBe(false);
    expect(ieRes?.status).toBe('not_qualified');
  });

  it('12 & 13. resolves multiple third-country visas and clears all effects immediately upon document removal', () => {
    const usDoc = makeDoc();
    const euDoc = makeDoc({
      documentId: 'doc_eu',
      category: 'schengen_visa',
      issuingJurisdiction: 'EU',
      documentType: 'Schengen Visa',
    });

    const multiSummary = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [usDoc, euDoc],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });
    expect(multiSummary.results.get('MX')?.hasRecognizedBenefit).toBe(true);
    expect(multiSummary.results.get('XK')?.hasRecognizedBenefit).toBe(true);
    expect(multiSummary.results.get('TR')?.benefitType).toBe('evisa');
    expect(multiSummary.results.get('US')?.benefitType).toBe('visa_held');
    expect(multiSummary.results.get('FR')?.benefitType).toBe('visa_held');

    const afterRemoval = layer3Engine.evaluateSync({
      passportCode: 'IN',
      documents: [euDoc],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });
    expect(afterRemoval.results.get('US')?.hasRecognizedBenefit).toBe(false);
    expect(afterRemoval.results.get('MX')?.hasRecognizedBenefit).toBe(true); // EU also qualifies MX
    expect(afterRemoval.results.get('CL')?.hasRecognizedBenefit).toBe(false); // CL requires US visa
    expect(afterRemoval.results.get('TW')?.hasRecognizedBenefit).toBe(true); // TW TAC accepts EU visa too
  });

  it('14. distinguishes global 6-month assumption from custom_expiry and explicit user expiry dates', () => {
    const progressiveUsNoExpiry = makeDoc({
      expiryDate: null,
      progressiveMode: true,
      documentValidityMode: 'assume_6_months',
    });

    const assumedSummary = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MA', // requires 90 days
      documents: [progressiveUsNoExpiry],
      bundle: docBundle,
      documentValidityMode: 'assume_6_months',
      evaluationDate: EVAL_DATE,
    });
    expect(assumedSummary?.hasRecognizedBenefit).toBe(true);
    expect(assumedSummary?.usedGlobalSixMonthAssumption).toBe(true);
    expect(assumedSummary?.assumptionDisclosures.length).toBeGreaterThan(0);

    const customMissingExpiry = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MA',
      documents: [
        makeDoc({
          expiryDate: null,
          progressiveMode: true,
          documentValidityMode: 'custom_expiry',
        }),
      ],
      bundle: docBundle,
      documentValidityMode: 'custom_expiry',
      evaluationDate: EVAL_DATE,
    });
    expect(customMissingExpiry?.hasRecognizedBenefit).toBe(false);
    expect(customMissingExpiry?.status).toBe('needs_more_info');
    expect(
      customMissingExpiry?.pendingQuestions.some(
        (q) => q.field === 'doc_min_validity'
      )
    ).toBe(true);
  });

  it('15 & 16. enforces strict source validation and never promotes secondary/unverified/conflicting rules', () => {
    expect(() =>
      validateDocumentRuleRecord(makeRule({ sources: [] }), validCodes)
    ).toThrow(/official source/i);

    expect(() =>
      validateDocumentRuleRecord(
        makeRule({
          sources: [
            {
              sourceId: 'src_secondary',
              authorityName: 'Travel Blog',
              sourceType: 'secondary_source',
              url: 'https://blog.example.com/visa',
              retrievedAt: EVAL_DATE,
            },
          ],
        }),
        validCodes
      )
    ).toThrow(/verified_official.*official_gov or official_embassy/i);

    const nonOfficialBundle: DocumentRuleBundle = {
      schemaVersion: '1.0',
      generatedAt: '2026-11-29T00:00:00Z',
      rules: [
        makeRule({
          ruleId: 'doc_sec',
          destinationCode: 'JP',
          confidenceStatus: 'secondary_source_only',
          sources: [
            {
              sourceId: 'src_sec',
              authorityName: 'Secondary Directory',
              sourceType: 'secondary_source',
              url: 'https://secondary.example.com/jp',
              retrievedAt: EVAL_DATE,
            },
          ],
        }),
        makeRule({
          ruleId: 'doc_part',
          destinationCode: 'BR',
          confidenceStatus: 'partially_verified',
          sources: [
            {
              sourceId: 'src_sec2',
              authorityName: 'Secondary Directory',
              sourceType: 'secondary_source',
              url: 'https://secondary.example.com/br',
              retrievedAt: EVAL_DATE,
            },
          ],
        }),
        makeRule({
          ruleId: 'doc_conf',
          destinationCode: 'AR',
          confidenceStatus: 'conflicting',
        }),
      ],
    };

    const jp = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'JP',
      documents: [makeDoc()],
      bundle: nonOfficialBundle,
      evaluationDate: EVAL_DATE,
    });
    const br = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'BR',
      documents: [makeDoc()],
      bundle: nonOfficialBundle,
      evaluationDate: EVAL_DATE,
    });
    const ar = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'AR',
      documents: [makeDoc()],
      bundle: nonOfficialBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(jp?.status).toBe('secondary_source_only');
    expect(jp?.hasRecognizedBenefit).toBe(false);
    expect(br?.status).toBe('partially_verified');
    expect(br?.hasRecognizedBenefit).toBe(false);
    expect(ar?.status).toBe('conflicting');
    expect(ar?.hasRecognizedBenefit).toBe(false);
  });

  it('17. distinguishes conditional needs_more_info from missing/unknown and supports plannedStayDays checks', () => {
    const progressiveUnanswered = makeDoc({
      entryAllowance: null,
      previouslyUsed: null,
      restrictions: [],
      expiryDate: null,
      progressiveMode: true,
    });

    const mxPending = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'MX',
      documents: [progressiveUnanswered],
      bundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(mxPending?.status).toBe('needs_more_info');
    expect(mxPending?.hasRecognizedBenefit).toBe(false);
    expect(mxPending?.pendingQuestions.length).toBeGreaterThan(0);

    const stayExceeded = evaluateThirdCountryVisaDestination({
      passportCode: 'IN',
      destinationCode: 'CR', // max 30 days
      documents: [makeDoc()],
      bundle: docBundle,
      plannedStayDays: 45,
      evaluationDate: EVAL_DATE,
    });
    expect(stayExceeded?.status).toBe('not_qualified');
    expect(stayExceeded?.exceedsPlannedStay).toBe(true);
    expect(stayExceeded?.hasRecognizedBenefit).toBe(false);
  });

  it('18, 19 & 20. preserves Phase 1 and Phase 2 isolation while activating Layer 3 cleanly in phase3_third_country_visas', async () => {
    const repo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (code) => {
        const p = path.resolve(`public/data/rules/passports/${code}.json`);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    });
    const resRepo = new StaticResidenceRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => resBundle,
    });
    const docRepo = new StaticDocumentRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => docBundle,
    });

    const profileWithAllLayers = {
      citizenshipCode: 'IN',
      passportValidity: {
        confirmedBeyondDeparture6m: true,
        confirmedBeyondDeparture3m: true,
      },
      residenceCode: 'AE',
      residencePermit: {
        issuingJurisdiction: 'AE',
        permitType: 'gcc_residence' as const,
        statusCategory: 'standard' as const,
      },
      additionalDocuments: [makeDoc()],
    };

    const p1 = new EligibilityEngine(repo, resRepo, docRepo, {
      phaseMode: 'phase1_passport_only',
    });
    const p2 = new EligibilityEngine(repo, resRepo, docRepo, {
      phaseMode: 'phase2_passport_and_residence',
    });
    const p3 = new EligibilityEngine(repo, resRepo, docRepo, {
      phaseMode: 'phase3_third_country_visas',
    });

    const s1 = await p1.evaluateProfile(profileWithAllLayers, destCodes, EVAL_DATE);
    const s2 = await p2.evaluateProfile(profileWithAllLayers, destCodes, EVAL_DATE);
    const s3 = await p3.evaluateProfile(profileWithAllLayers, destCodes, EVAL_DATE);

    // Phase 1 stays purely ordinary-passport
    expect(s1.results.get('AE')?.category).toBe('visa_required');
    expect(s1.results.get('MX')?.category).toBe('visa_required');
    expect(s1.results.get('US')?.category).toBe('visa_required');

    // Phase 2 adds AE residence (AE/GE/UZ/AM) while keeping US visa inactive
    expect(s2.results.get('AE')?.category).toBe('visa_free');
    expect(s2.results.get('GE')?.category).toBe('visa_free');
    expect(s2.results.get('MX')?.category).toBe('visa_required');
    expect(s2.results.get('US')?.category).toBe('visa_required');
    expect(s2.documentModifiedCount).toBe(0);
    expect(s2.visaHeldCount).toBe(0);

    // Phase 3 activates US visa WITHOUT weakening Phase 1 or Phase 2 results
    expect(s3.results.get('AE')?.category).toBe('visa_free');
    expect(s3.results.get('UZ')?.category).toBe('visa_free');
    expect(s3.results.get('MX')?.category).toBe('visa_free');
    expect(s3.results.get('US')?.category).toBe('visa_held');
    // Uncovered destinations remain strictly visa_required (no unintended global grant)
    expect(s3.results.get('FR')?.category).toBe('visa_required');
    expect(s3.results.get('CN')?.category).toBe('visa_required');
    expect(s3.documentModifiedCount).toBeGreaterThan(15);
    expect(s3.visaHeldCount).toBe(5);
  });

  it('21 & 22. caches async evaluations on ThirdCountryVisaEligibilityEngine and covers all 47 bundle destinations', async () => {
    const repo = new StaticDocumentRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => docBundle,
    });
    const cachedEngine = new ThirdCountryVisaEligibilityEngine({
      repository: repo,
    });

    const first = await cachedEngine.evaluateDestinations({
      passportCode: 'IN',
      documents: [makeDoc()],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });
    const second = await cachedEngine.evaluateDestinations({
      passportCode: 'IN',
      documents: [makeDoc()],
      destinationCodes: destCodes,
      evaluationDate: EVAL_DATE,
    });

    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
    expect(docBundle.datasetVersion).toBe('doc-v2.0.0');
    expect(new Set(docBundle.rules.map((r) => r.destinationCode)).size).toBe(47);
    expect(
      evaluateThirdCountryVisaBatch({
        passportCode: null,
        documents: [makeDoc()],
        destinationCodes: destCodes,
        bundle: docBundle,
        evaluationDate: EVAL_DATE,
      }).results.size
    ).toBe(0);
  });
});
