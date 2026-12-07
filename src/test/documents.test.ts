import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  EligibilityEngine,
  PassportRuleRepository,
  RuleValidationError,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  combineCitizenshipResidenceAndDocuments,
  evaluateAdditionalDocuments,
  evaluateDestination,
  evaluateEligibility,
  validateDocumentBundle,
  validateDocumentRuleRecord,
  validatePassportBundle,
  validateResidenceBundle,
  type AdditionalTravelDocument,
  type DocumentRuleBundle,
  type DocumentRuleRecord,
} from '../engine';

const EVAL_DATE = '2026-11-27';

const OFFICIAL_DOC_SOURCE = {
  sourceId: 'src_doc_test_gov',
  authorityName: 'Test Immigration Authority',
  sourceType: 'official_gov' as const,
  url: 'https://immigration.example.gov/visa-waiver',
  retrievedAt: EVAL_DATE,
};

function makeDocumentRule(
  overrides: Partial<DocumentRuleRecord> = {}
): DocumentRuleRecord {
  return {
    ruleId: 'doc_test_MX_us',
    destinationCode: 'MX',
    acceptedDocumentCategories: ['us_visa'],
    acceptedIssuingJurisdictions: ['US'],
    recognizedDocumentCategory: 'Valid Multiple-Entry US Visa',
    citizenshipScope: 'all_except_excluded',
    applicableCitizenships: null,
    excludedCitizenships: null,
    requiredEntryAllowances: ['multiple'],
    requiresPreviouslyUsed: false,
    disallowsTransitOnly: true,
    requiresPhysicalDocument: false,
    minDocumentValidityDays: 1,
    minDocumentValidityNotes: 'Valid throughout stay',
    requiredResidenceJurisdictions: null,
    category: 'visa_free',
    maxStayDays: 180,
    stayPeriodNotes: 'Up to 180 days visa-free',
    confidenceStatus: 'verified_official',
    conditions: ['Valid multiple-entry US visa required.'],
    sources: [OFFICIAL_DOC_SOURCE],
    effectiveFrom: '2020-01-01',
    effectiveUntil: null,
    lastVerifiedAt: EVAL_DATE,
    notes: null,
    ...overrides,
  };
}

function makeDoc(
  overrides: Partial<AdditionalTravelDocument> = {}
): AdditionalTravelDocument {
  return {
    documentId: 'doc_1',
    category: 'us_visa',
    issuingJurisdiction: 'US',
    documentType: 'US B1/B2 Visitor Visa',
    validityStatus: 'valid',
    expiryDate: '2029-11-27',
    entryAllowance: 'multiple',
    previouslyUsed: true,
    restrictions: ['unrestricted'],
    ...overrides,
  };
}

describe('Phase 4 Additional Travel Documents Engine — Pure Architecture & Rules', () => {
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

  it('keeps pure document modules free of React, MapLibre, and DOM imports', () => {
    for (const file of [
      'documents.ts',
      'documentValidation.ts',
      'documentRepository.ts',
      'engine.ts',
    ]) {
      const content = fs.readFileSync(path.resolve('src/engine', file), 'utf8');
      expect(content).not.toMatch(/from\s+['"]react['"]/);
      expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
      expect(content).not.toMatch(/\bwindow\.|\bdocument\.|\bHTMLElement\b|\blocalStorage\b/);
    }
  });

  it('validates production document rule bundle schema, all 7 categories, official sources, and rejection rules', () => {
    expect(docBundle.schemaVersion).toBe('1.0');
    expect(docBundle.rules.length).toBe(58);
    const coveredDests = new Set(docBundle.rules.map((r) => r.destinationCode));
    expect(coveredDests.size).toBe(47);

    const coveredCategories = new Set(
      docBundle.rules.flatMap((r) => r.acceptedDocumentCategories)
    );
    expect(coveredCategories).toEqual(
      new Set([
        'us_visa',
        'uk_visa',
        'schengen_visa',
        'canadian_visa',
        'australian_visa',
        'national_visa',
        'additional_residence_permit',
      ])
    );
    expect(docBundle.rules.every((r) => r.confidenceStatus === 'verified_official')).toBe(
      true
    );

    expect(() =>
      validateDocumentRuleRecord(
        makeDocumentRule({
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
      validateDocumentRuleRecord(
        makeDocumentRule({ effectiveFrom: '2026-08-01', effectiveUntil: '2026-01-01' }),
        validCodes
      )
    ).toThrow(/cannot precede effectiveFrom/);

    expect(() =>
      validateDocumentRuleRecord(
        makeDocumentRule({ acceptedIssuingJurisdictions: ['XX'] }),
        validCodes
      )
    ).toThrow(/Unsupported document issuing jurisdiction/);

    expect(() =>
      validateDocumentBundle(
        {
          schemaVersion: '1.0',
          generatedAt: '2026-11-27T00:00:00Z',
          rules: [makeDocumentRule({ ruleId: 'dup_doc' }), makeDocumentRule({ ruleId: 'dup_doc' })],
        } satisfies DocumentRuleBundle,
        validCodes
      )
    ).toThrow(/Duplicate document ruleId/);
  });

  it('preserves Phase 2 & Phase 3 baselines identically when no additional documents are attached', () => {
    const phase2Baseline = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: null,
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(phase2Baseline.counts).toEqual({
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
    expect(phase2Baseline.documentModifiedCount).toBe(0);
    expect(phase2Baseline.visaHeldCount).toBe(0);

    const phase3Baseline = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(phase3Baseline.counts).toEqual({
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
    expect(phase3Baseline.residenceModifiedCount).toBe(8);
    expect(phase3Baseline.documentModifiedCount).toBe(0);
    expect(phase3Baseline.visaHeldCount).toBe(0);
  });

  it('evaluates each supported document category independently with strict corridor boundaries', () => {
    // 1. US Visa (multiple-entry, used, valid >180d)
    const withUsVisa = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [makeDoc()],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withUsVisa.documentModifiedCount).toBe(39);
    expect(withUsVisa.visaHeldCount).toBe(5);
    expect(withUsVisa.results.get('US')?.category).toBe('visa_held');
    expect(withUsVisa.results.get('US')?.eligibilityBasis).toBe('visa_held');
    expect(withUsVisa.results.get('US')?.basisExplanation).toBe(
      'US visa already held — subject to visa validity and admission conditions.'
    );
    expect(withUsVisa.results.get('MX')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('MX')?.eligibilityBasis).toBe('document_only');
    expect(withUsVisa.results.get('PA')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('CR')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('CO')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('GE')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('AL')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('RS')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('ME')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('AM')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withUsVisa.results.get('SA')?.category).toBe('visa_on_arrival');
    expect(withUsVisa.results.get('OM')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('TR')?.category).toBe('evisa');
    expect(withUsVisa.results.get('TW')?.category).toBe('eta');
    // US visa does NOT unlock Kosovo (Schengen only) or visa-free UK/Canada/Schengen
    expect(withUsVisa.results.get('XK')?.category).toBe('visa_required');
    expect(withUsVisa.results.get('GB')?.category).toBe('visa_required');
    expect(withUsVisa.results.get('CA')?.category).toBe('visa_required');
    expect(withUsVisa.results.get('FR')?.category).toBe('visa_required');
    // Tie at top: Qatar passport VoA (rank 4) beats Hayya A3 eTA (rank 1) -> passport_only preserved
    expect(withUsVisa.results.get('QA')?.category).toBe('visa_on_arrival');
    expect(withUsVisa.results.get('QA')?.eligibilityBasis).toBe('passport_only');
    // Equal rank: Philippines passport visa_free (14d) & AJACSSUK (14d) -> passport_and_document
    expect(withUsVisa.results.get('PH')?.category).toBe('visa_free');
    expect(withUsVisa.results.get('PH')?.eligibilityBasis).toBe('passport_and_document');

    // 2. UK Visa -> unlocks MX, PA, GE, AL, RS, ME, AE, OM, TR, SA, TW; does NOT unlock XK, CR, CO, AM
    const withUkVisa = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'uk1',
            category: 'uk_visa',
            issuingJurisdiction: 'GB',
            documentType: 'UK Standard Visitor Visa',
          }),
        ],
      },
      destinationCodes: ['MX', 'PA', 'CR', 'CO', 'XK', 'AL', 'SA', 'TR', 'AE', 'AM'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withUkVisa.results.get('MX')?.category).toBe('visa_free');
    expect(withUkVisa.results.get('PA')?.category).toBe('visa_free');
    expect(withUkVisa.results.get('AL')?.category).toBe('visa_free');
    expect(withUkVisa.results.get('SA')?.category).toBe('visa_on_arrival');
    expect(withUkVisa.results.get('TR')?.category).toBe('evisa');
    expect(withUkVisa.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withUkVisa.results.get('XK')?.category).toBe('visa_required');
    expect(withUkVisa.results.get('CR')?.category).toBe('visa_required');
    expect(withUkVisa.results.get('CO')?.category).toBe('evisa');
    expect(withUkVisa.results.get('AM')?.category).toBe('evisa'); // passport eVisa unchanged

    // 3. Schengen Visa (issued by DE) -> unlocks Kosovo (XK) in addition to MX/CR/CO/AL/SA/TR
    const withSchengen = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'sch1',
            category: 'schengen_visa',
            issuingJurisdiction: 'DE',
            documentType: 'Schengen Type C Visa (DE)',
          }),
        ],
      },
      destinationCodes: ['XK', 'MX', 'CR', 'CO', 'AL', 'SA', 'TR', 'FR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withSchengen.results.get('XK')?.category).toBe('visa_free');
    expect(withSchengen.results.get('XK')?.maxStayDays).toBe(15);
    expect(withSchengen.results.get('MX')?.category).toBe('visa_free');
    expect(withSchengen.results.get('SA')?.category).toBe('visa_on_arrival');
    expect(withSchengen.results.get('FR')?.category).toBe('visa_held');
    expect(withSchengen.results.get('FR')?.eligibilityBasis).toBe('visa_held');

    // 4. Canadian Visa -> unlocks MX, PA, CR, GE, ME, AE, OM, TW; NOT SA, AL, TR, XK
    const withCanada = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'ca1',
            category: 'canadian_visa',
            issuingJurisdiction: 'CA',
            documentType: 'Canada Visitor Visa (TRV)',
          }),
        ],
      },
      destinationCodes: ['MX', 'PA', 'CR', 'GE', 'ME', 'AE', 'OM', 'TW', 'SA', 'AL', 'TR', 'XK'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withCanada.results.get('MX')?.category).toBe('visa_free');
    expect(withCanada.results.get('CR')?.category).toBe('visa_free');
    expect(withCanada.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withCanada.results.get('TW')?.category).toBe('eta');
    expect(withCanada.results.get('SA')?.category).toBe('visa_required');
    expect(withCanada.results.get('AL')?.category).toBe('evisa');
    expect(withCanada.results.get('TR')?.category).toBe('visa_required');
    expect(withCanada.results.get('XK')?.category).toBe('visa_required');

    // 5. Australian Visa -> unlocks PA, GE, ME, AE, OM, TW; NOT MX or SA
    const withAustralia = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'au1',
            category: 'australian_visa',
            issuingJurisdiction: 'AU',
            documentType: 'Australia Subclass 600 Visa',
          }),
        ],
      },
      destinationCodes: ['PA', 'GE', 'ME', 'AE', 'OM', 'TW', 'MX', 'SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withAustralia.results.get('PA')?.category).toBe('visa_free');
    expect(withAustralia.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withAustralia.results.get('TW')?.category).toBe('eta');
    expect(withAustralia.results.get('MX')?.category).toBe('visa_required');
    expect(withAustralia.results.get('SA')?.category).toBe('visa_required');

    // 6. National Visa (Japan JP) -> unlocks MX, PA, CR, GE, ME, AE, OM, TW
    const withJapan = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'jp1',
            category: 'national_visa',
            issuingJurisdiction: 'JP',
            documentType: 'Japan Multiple-Entry Visa',
          }),
        ],
      },
      destinationCodes: ['MX', 'PA', 'CR', 'GE', 'ME', 'AE', 'OM', 'TW', 'XK', 'SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withJapan.results.get('MX')?.category).toBe('visa_free');
    expect(withJapan.results.get('CR')?.category).toBe('visa_free');
    expect(withJapan.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(withJapan.results.get('XK')?.category).toBe('visa_required');
    expect(withJapan.results.get('SA')?.category).toBe('visa_required');

    // 7. Additional Residence Permit (US Green Card) -> unlocks AL without requiring previouslyUsed, SA as eVisa, MX, PA, CO, AM
    const withAdditionalPermit = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'pr1',
            category: 'additional_residence_permit',
            issuingJurisdiction: 'US',
            documentType: 'US Permanent Resident Card',
            previouslyUsed: false,
          }),
        ],
      },
      destinationCodes: ['AL', 'SA', 'MX', 'PA', 'CO', 'AM', 'AE'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withAdditionalPermit.results.get('AL')?.category).toBe('visa_free');
    expect(withAdditionalPermit.results.get('SA')?.category).toBe('evisa');
    expect(withAdditionalPermit.results.get('MX')?.category).toBe('visa_free');
    expect(withAdditionalPermit.results.get('AE')?.category).toBe('visa_on_arrival');
  });

  it('combines residence and multiple documents accurately without losing any provenance layer', () => {
    // India + UAE Residence + US Visa (used, multiple)
    const combined = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [
          makeDoc({
            documentId: 'us1',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'US B1/B2 Visitor Visa',
            entryAllowance: 'multiple',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    // AE: UAE residence gives visa_free (rank 5) which outranks US visa VoA (rank 4)
    expect(combined.results.get('AE')?.category).toBe('visa_free');
    expect(combined.results.get('AE')?.eligibilityBasis).toBe('residence_only');

    // SA: Used US visa gives VoA (rank 4) which outranks UAE residence eVisa (rank 2)
    expect(combined.results.get('SA')?.category).toBe('visa_on_arrival');
    expect(combined.results.get('SA')?.eligibilityBasis).toBe('document_only');
    expect(combined.results.get('SA')?.residenceResult?.category).toBe('evisa');
    expect(combined.results.get('SA')?.documentResult?.category).toBe('visa_on_arrival');

    // GE & OM & AM: Residence and US visa tie at visa_free -> residence_and_document
    expect(combined.results.get('GE')?.category).toBe('visa_free');
    expect(combined.results.get('GE')?.eligibilityBasis).toBe('residence_and_document');
    expect(combined.results.get('OM')?.category).toBe('visa_free');
    expect(combined.results.get('OM')?.eligibilityBasis).toBe('residence_and_document');
    expect(combined.results.get('AM')?.category).toBe('visa_free');
    expect(combined.results.get('AM')?.eligibilityBasis).toBe('residence_and_document');

    // MX & TR: Upgraded purely via US visa
    expect(combined.results.get('MX')?.category).toBe('visa_free');
    expect(combined.results.get('MX')?.eligibilityBasis).toBe('document_only');
    expect(combined.results.get('TR')?.category).toBe('evisa');
    expect(combined.results.get('TR')?.eligibilityBasis).toBe('document_only');

    // Multiple documents where single-entry unused US visa fails MX/XK/AL, while multiple-entry Schengen succeeds
    const multiDoc = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'us_single_unused',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            entryAllowance: 'single',
            previouslyUsed: false,
          }),
          makeDoc({
            documentId: 'sch_multi_used',
            category: 'schengen_visa',
            issuingJurisdiction: 'FR',
            documentType: 'Schengen Visa (FR)',
            entryAllowance: 'multiple',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: ['MX', 'XK', 'AL'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(multiDoc.results.get('MX')?.category).toBe('visa_free');
    expect(multiDoc.results.get('MX')?.qualifyingDocumentId).toBe('sch_multi_used');
    expect(multiDoc.results.get('XK')?.category).toBe('visa_free');
    expect(multiDoc.results.get('AL')?.category).toBe('visa_free');
    const mxEvaluated = multiDoc.results.get('MX')?.documentResult?.evaluatedDocuments ?? [];
    expect(mxEvaluated.find((d) => d.documentId === 'us_single_unused')?.status).toBe(
      'not_qualified'
    );
    expect(mxEvaluated.find((d) => d.documentId === 'sch_multi_used')?.status).toBe('qualified');

    // India + UAE + US + Schengen both qualifying -> identifies both qualifying visas cleanly
    const dualQualifying = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [
          makeDoc({
            documentId: 'visa_us',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            previouslyUsed: false,
          }),
          makeDoc({
            documentId: 'visa_schengen',
            category: 'schengen_visa',
            issuingJurisdiction: 'EU',
            documentType: 'Schengen visa',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: ['MX', 'XK', 'SA', 'AE'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(dualQualifying.results.get('MX')?.qualifyingDocumentLabel).toBe(
      'United States visa (US) / Schengen visa (EU)'
    );
    expect(dualQualifying.results.get('XK')?.qualifyingDocumentLabel).toBe('Schengen visa (EU)');
    expect(dualQualifying.results.get('SA')?.qualifyingDocumentLabel).toBe('Schengen visa (EU)');
    expect(dualQualifying.results.get('AE')?.eligibilityBasis).toBe('residence_only');
  });

  it('never treats expired, revoked, or short-validity documents as valid', () => {
    // 1. Expired by expiryDate < evaluationDate
    const expiredByDate = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ expiryDate: '2026-10-01' })],
      },
      destinationCodes: ['MX', 'GE', 'AE', 'SA', 'TW', 'TR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(expiredByDate.documentModifiedCount).toBe(0);
    expect(expiredByDate.results.get('MX')?.category).toBe('visa_required');
    expect(expiredByDate.results.get('MX')?.documentResult?.status).toBe('expired');
    expect(expiredByDate.results.get('TW')?.category).toBe('visa_required');
    expect(expiredByDate.results.get('AE')?.category).toBe('visa_required');
    expect(expiredByDate.results.get('GE')?.category).toBe('evisa');

    // 2. Expired by validityStatus: 'expired' even with future expiryDate
    const expiredByStatus = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({ validityStatus: 'expired', expiryDate: '2030-01-01' }),
        ],
      },
      destinationCodes: ['MX', 'GE', 'TW'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(expiredByStatus.results.get('MX')?.category).toBe('visa_required');
    expect(expiredByStatus.results.get('MX')?.documentResult?.status).toBe('expired');
    expect(expiredByStatus.results.get('TW')?.category).toBe('visa_required');

    // 3. Revoked or invalid
    const revoked = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ validityStatus: 'revoked_or_invalid' })],
      },
      destinationCodes: ['MX', 'GE'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(revoked.results.get('MX')?.category).toBe('visa_required');
    expect(revoked.results.get('MX')?.documentResult?.status).toBe('not_qualified');

    // 4. 120 days remaining validity (2027-03-27): passes MX/GE/OM (>=90d), fails PA/CO/AE/AM (>=180d)
    const shortValidity = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ expiryDate: '2027-03-27' })],
      },
      destinationCodes: ['MX', 'GE', 'OM', 'PA', 'CO', 'AE', 'AM'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(shortValidity.results.get('MX')?.category).toBe('visa_free');
    expect(shortValidity.results.get('GE')?.category).toBe('visa_free');
    expect(shortValidity.results.get('OM')?.category).toBe('visa_free');
    expect(shortValidity.results.get('PA')?.category).toBe('visa_required');
    expect(shortValidity.results.get('CO')?.category).toBe('evisa');
    expect(shortValidity.results.get('AE')?.category).toBe('visa_required');
    expect(shortValidity.results.get('AM')?.category).toBe('evisa');
  });

  it('enforces previously-used, single-vs-multiple entry, and restriction rules', () => {
    // Unused single-entry US visa -> fails MX, PA, CR, AL, SA; passes GE, AE, OM, TW, TR
    const unusedSingle = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            entryAllowance: 'single',
            previouslyUsed: false,
          }),
        ],
      },
      destinationCodes: ['MX', 'PA', 'CR', 'AL', 'SA', 'GE', 'AE', 'OM', 'TW', 'TR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(unusedSingle.results.get('MX')?.category).toBe('visa_required');
    expect(unusedSingle.results.get('PA')?.category).toBe('visa_required');
    expect(unusedSingle.results.get('CR')?.category).toBe('visa_required');
    expect(unusedSingle.results.get('AL')?.category).toBe('evisa');
    expect(unusedSingle.results.get('SA')?.category).toBe('visa_required');
    expect(unusedSingle.results.get('SA')?.documentResult?.reason).toMatch(/previously used/i);
    expect(unusedSingle.results.get('GE')?.category).toBe('visa_free');
    expect(unusedSingle.results.get('AE')?.category).toBe('visa_on_arrival');
    expect(unusedSingle.results.get('OM')?.category).toBe('visa_free');
    expect(unusedSingle.results.get('TW')?.category).toBe('eta');
    expect(unusedSingle.results.get('TR')?.category).toBe('evisa');

    // Transit-only US visa fails transit-disallowing rules (MX, SA, AE, TR)
    const transitOnly = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ restrictions: ['transit_only'] })],
      },
      destinationCodes: ['MX', 'SA', 'AE', 'TR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(transitOnly.results.get('MX')?.category).toBe('visa_required');
    expect(transitOnly.results.get('SA')?.category).toBe('visa_required');
    expect(transitOnly.results.get('AE')?.category).toBe('visa_required');
    expect(transitOnly.results.get('TR')?.category).toBe('visa_required');

    // Electronic-only visa fails Türkiye physical sticker/card requirement
    const eVisaOnly = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ restrictions: ['electronic_evisa_only'] })],
      },
      destinationCodes: ['TR', 'AE'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(eVisaOnly.results.get('TR')?.category).toBe('visa_required');
    expect(eVisaOnly.results.get('TR')?.documentResult?.reason).toMatch(/physical/i);
    expect(eVisaOnly.results.get('AE')?.category).toBe('visa_on_arrival');
  });

  it('enforces requiredResidenceJurisdictions, preserves conditions, and handles conflicting/unverified rules', () => {
    const baseCitizenship = evaluateDestination(
      inBundle.rules.find((r) => r.destinationCode === 'JP'),
      'JP',
      'IN',
      EVAL_DATE
    );

    // 1. Required residence combination rule (must hold BOTH AE residence AND US visa)
    const comboRule = makeDocumentRule({
      destinationCode: 'JP',
      requiredResidenceJurisdictions: ['AE'],
      conditions: ['Requires active AE residence + valid US visa.'],
    });
    const withoutRes = evaluateAdditionalDocuments(
      [comboRule],
      'JP',
      'IN',
      null,
      [makeDoc()],
      EVAL_DATE
    );
    expect(withoutRes?.status).toBe('not_qualified');
    expect(withoutRes?.reason).toMatch(/Requires legal residence in AE/i);

    const wrongRes = evaluateAdditionalDocuments(
      [comboRule],
      'JP',
      'IN',
      'SA',
      [makeDoc()],
      EVAL_DATE
    );
    expect(wrongRes?.status).toBe('not_qualified');

    const withAeRes = evaluateAdditionalDocuments(
      [comboRule],
      'JP',
      'IN',
      'AE',
      [makeDoc()],
      EVAL_DATE
    );
    expect(withAeRes?.status).toBe('qualified');
    const combinedRes = combineCitizenshipResidenceAndDocuments(
      baseCitizenship,
      null,
      withAeRes
    );
    expect(combinedRes.category).toBe('visa_free');
    expect(combinedRes.conditions).toContain('Requires active AE residence + valid US visa.');

    // 2. Conflicting document rule -> strictly Unknown / Grey
    const conflictDoc = evaluateAdditionalDocuments(
      [makeDocumentRule({ destinationCode: 'JP', confidenceStatus: 'conflicting' })],
      'JP',
      'IN',
      null,
      [makeDoc()],
      EVAL_DATE
    );
    const conflictCombined = combineCitizenshipResidenceAndDocuments(
      baseCitizenship,
      null,
      conflictDoc
    );
    expect(conflictCombined.category).toBe('unknown');
    expect(conflictCombined.confidenceStatus).toBe('conflicting');

    // 3. Partially verified / unverified document rules NEVER grant confirmed eligibility
    const partialDoc = evaluateAdditionalDocuments(
      [makeDocumentRule({ destinationCode: 'JP', confidenceStatus: 'partially_verified' })],
      'JP',
      'IN',
      null,
      [makeDoc()],
      EVAL_DATE
    );
    const partialCombined = combineCitizenshipResidenceAndDocuments(
      baseCitizenship,
      null,
      partialDoc
    );
    expect(partialCombined.category).toBe('visa_required');
    expect(partialCombined.warnings[0]).toMatch(/partially verified/i);

    const unverifiedDoc = evaluateAdditionalDocuments(
      [makeDocumentRule({ destinationCode: 'JP', confidenceStatus: 'unverified' })],
      'JP',
      'IN',
      null,
      [makeDoc()],
      EVAL_DATE
    );
    const unverifiedCombined = combineCitizenshipResidenceAndDocuments(
      baseCitizenship,
      null,
      unverifiedDoc
    );
    expect(unverifiedCombined.category).toBe('visa_required');
    expect(unverifiedCombined.warnings[0]).toMatch(/unverified/i);
  });

  it('supports dynamic add, update, remove, and caching in EligibilityEngine & StaticDocumentRuleRepository', async () => {
    const passRepo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => inBundle,
    });
    const resRepo = new StaticResidenceRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => resBundle,
    });
    const docLoader = vi.fn(async () => docBundle);
    const docRepo = new StaticDocumentRuleRepository({
      validCountryCodes: validCodes,
      loader: docLoader,
    });
    const engine = new EligibilityEngine(passRepo, resRepo, docRepo);

    // Step 1: Add unused single-entry US visa -> MX stays unknown, GE becomes visa_free
    const step1 = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'dyn1',
            entryAllowance: 'single',
            previouslyUsed: false,
          }),
        ],
      },
      destCodes,
      EVAL_DATE
    );
    expect(step1.fromCache).toBe(false);
    expect(step1.results.get('MX')?.category).toBe('visa_required');
    expect(step1.results.get('GE')?.category).toBe('visa_free');

    // Step 2: Identical call hits cache & document repository loads once
    const step1Cached = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'dyn1',
            entryAllowance: 'single',
            previouslyUsed: false,
          }),
        ],
      },
      destCodes,
      EVAL_DATE
    );
    expect(step1Cached.fromCache).toBe(true);
    expect(docLoader).toHaveBeenCalledTimes(1);

    // Step 3: Upgrade same document to multiple-entry + previously used -> MX & SA unlock
    const step3 = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'dyn1',
            entryAllowance: 'multiple',
            previouslyUsed: true,
          }),
        ],
      },
      destCodes,
      EVAL_DATE
    );
    expect(step3.fromCache).toBe(false);
    expect(step3.results.get('MX')?.category).toBe('visa_free');
    expect(step3.results.get('SA')?.category).toBe('visa_on_arrival');

    // Step 4: Remove all documents -> reverts cleanly to Phase 2.2 baseline
    const step4 = await engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [],
      },
      destCodes,
      EVAL_DATE
    );
    expect(step4.counts).toEqual({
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
    expect(step4.results.get('MX')?.category).toBe('visa_required');
  });

  it('passes complete Phase I 10-profile regression suite, territory coverage, and zero double-counting checks', () => {
    const brBundle = validatePassportBundle(
      JSON.parse(fs.readFileSync(path.resolve('public/data/rules/passports/BR.json'), 'utf8')),
      validCodes
    );

    // Profile 2a/2b: India + US visa (unused vs previously used) & territories PR/VI/GU/MP
    const inUsUnused = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [makeDoc({ previouslyUsed: false })],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inUsUnused.visaHeldCount).toBe(5);
    expect(inUsUnused.documentModifiedCount).toBe(35);
    for (const usTerr of ['US', 'PR', 'VI', 'GU', 'MP']) {
      expect(inUsUnused.results.get(usTerr)?.category).toBe('visa_held');
    }
    expect(inUsUnused.results.get('CL')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('CO')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('PE')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('DO')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('BS')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('AW')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('CW')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('SX')?.category).toBe('visa_free');
    expect(inUsUnused.results.get('MA')?.category).toBe('evisa');
    expect(inUsUnused.results.get('AL')?.category).toBe('evisa'); // requires previouslyUsed; baseline eVisa remains
    expect(inUsUnused.results.get('EG')?.category).toBe('evisa'); // VoA requires previouslyUsed; falls back to IN passport eVisa
    expect(inUsUnused.results.get('BH')?.category).toBe('evisa'); // VoA requires previouslyUsed; falls back to IN passport eVisa

    const inUsUsed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [makeDoc({ previouslyUsed: true })],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inUsUsed.visaHeldCount).toBe(5);
    expect(inUsUsed.documentModifiedCount).toBe(39);
    expect(inUsUsed.results.get('AL')?.category).toBe('visa_free');
    expect(inUsUsed.results.get('EG')?.category).toBe('visa_on_arrival');
    expect(inUsUsed.results.get('BH')?.category).toBe('visa_on_arrival');
    expect(inUsUsed.results.get('SA')?.category).toBe('visa_on_arrival');

    // Profile 3: India + UK visa -> GB, GG, JE, IM as visa_held + IE SSVWP when physical & used
    const inUkUsed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'uk_v',
            category: 'uk_visa',
            issuingJurisdiction: 'GB',
            documentType: 'United Kingdom visa',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inUkUsed.visaHeldCount).toBe(4);
    for (const cta of ['GB', 'GG', 'JE', 'IM']) {
      expect(inUkUsed.results.get(cta)?.category).toBe('visa_held');
    }
    expect(inUkUsed.results.get('IE')?.category).toBe('visa_free');
    expect(inUkUsed.results.get('KY')?.category).toBe('visa_free');
    expect(inUkUsed.results.get('BM')?.category).toBe('visa_free');
    expect(inUkUsed.results.get('TC')?.category).toBe('visa_free');
    expect(inUkUsed.results.get('VG')?.category).toBe('visa_free');

    // Profile 4: India + Schengen visa -> 29 Schengen states visa_held + CY/BY/XK/BA/MD/MK
    const inSchengenUsed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [
          makeDoc({
            documentId: 'sch_v',
            category: 'schengen_visa',
            issuingJurisdiction: 'EU',
            documentType: 'Schengen visa',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inSchengenUsed.visaHeldCount).toBe(29);
    expect(inSchengenUsed.documentModifiedCount).toBe(35);
    expect(inSchengenUsed.results.get('DE')?.category).toBe('visa_held');
    expect(inSchengenUsed.results.get('FR')?.category).toBe('visa_held');
    expect(inSchengenUsed.results.get('CY')?.category).toBe('visa_free');
    expect(inSchengenUsed.results.get('BY')?.category).toBe('visa_free');
    expect(inSchengenUsed.results.get('XK')?.category).toBe('visa_free');
    expect(inSchengenUsed.results.get('BA')?.category).toBe('visa_free');
    expect(inSchengenUsed.results.get('MD')?.category).toBe('visa_free');
    expect(inSchengenUsed.results.get('MK')?.category).toBe('visa_free');

    // Profile 5 & 6: India + CA visa, India + AU visa
    const inCa = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          makeDoc({
            documentId: 'ca_v',
            category: 'canadian_visa',
            issuingJurisdiction: 'CA',
            documentType: 'Canadian visa',
            previouslyUsed: false,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inCa.visaHeldCount).toBe(1);
    expect(inCa.results.get('CA')?.category).toBe('visa_held');
    expect(inCa.results.get('MX')?.category).toBe('visa_free');
    expect(inCa.results.get('PE')?.category).toBe('visa_free');
    expect(inCa.results.get('CL')?.category).toBe('visa_required'); // Chile exempts IN on US visa only, not CA visa

    const inAu = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        additionalDocuments: [
          makeDoc({
            documentId: 'au_v',
            category: 'australian_visa',
            issuingJurisdiction: 'AU',
            documentType: 'Australian visa',
            previouslyUsed: false,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inAu.visaHeldCount).toBe(1);
    expect(inAu.results.get('AU')?.category).toBe('visa_held');
    expect(inAu.documentModifiedCount).toBe(7);

    // Profile 7 & 9: Combined IN + AE residence + US + Schengen
    const inAeUsSchengen = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2029-11-27',
        },
        additionalDocuments: [
          makeDoc({
            documentId: 'visa_us',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            previouslyUsed: true,
          }),
          makeDoc({
            documentId: 'visa_schengen',
            category: 'schengen_visa',
            issuingJurisdiction: 'EU',
            documentType: 'Schengen visa',
            previouslyUsed: true,
          }),
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inAeUsSchengen.visaHeldCount).toBe(34);
    expect(inAeUsSchengen.residenceModifiedCount).toBe(8);
    expect(inAeUsSchengen.documentModifiedCount).toBe(38);

    // Profile 10: Brazil + US visa -> Canada eTA (NOT available for IN) + US held
    const brWithUs = evaluateEligibility({
      profile: {
        citizenshipCode: 'BR',
        additionalDocuments: [makeDoc({ previouslyUsed: false })],
      },
      destinationCodes: destCodes,
      bundle: brBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(brWithUs.visaHeldCount).toBe(5);
    expect(brWithUs.results.get('US')?.category).toBe('visa_held');
    expect(brWithUs.results.get('CA')?.category).toBe('eta');
    expect(brWithUs.results.get('EG')?.category).toBe('unknown'); // BR hasn't used visa

    // Edge cases: Transit-only US visa gives ZERO held/third-country upgrades; missing expiry triggers validityWarning
    const usTransit = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ restrictions: ['transit_only'], previouslyUsed: false })],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(usTransit.visaHeldCount).toBe(0);
    expect(usTransit.documentModifiedCount).toBe(0);
    expect(usTransit.results.get('US')?.category).toBe('visa_required');

    const noExpiryUs = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [makeDoc({ expiryDate: null, previouslyUsed: false })],
      },
      destinationCodes: ['AE', 'PA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(noExpiryUs.results.get('AE')?.warnings.some((w) => /Expiry date not specified/i.test(w))).toBe(true);
    expect(noExpiryUs.results.get('PA')?.warnings.some((w) => /Expiry date not specified/i.test(w))).toBe(true);

    // Total counts sum invariant across all renderable jurisdictions (241)
    const renderableTotal = destCodes.filter((c) => c !== 'AQ').length;
    for (const summary of [inUsUnused, inUsUsed, inUkUsed, inSchengenUsed, inCa, inAu, inAeUsSchengen, brWithUs, usTransit]) {
      const total = Object.values(summary.counts).reduce((acc, n) => acc + n, 0);
      expect(total).toBe(renderableTotal);
    }
  });

  it('supports progressive document disclosure, all 6 EligibilityStatusState values, and never invents defaults', () => {
    // Simplified Travel Profile adds US Visa with all optional conditions unanswered (null / progressiveMode: true)
    const progressiveUs = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          {
            documentId: 'us_visa',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            validityStatus: 'valid',
            expiryDate: null,
            entryAllowance: null,
            previouslyUsed: null,
            restrictions: [],
            confirmedValidityDays: null,
            maxRemainingValidityDays: null,
            progressiveMode: true,
          },
        ],
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    // 1. Destination visa already held (US)
    expect(progressiveUs.results.get('US')?.category).toBe('visa_held');
    expect(progressiveUs.results.get('US')?.eligibilityState).toBe('destination_visa_held');

    // 2. Confirmed eligibility (passport visa-free without arrival card/fee conditions, e.g. NP/BT/MU/BB)
    expect(progressiveUs.results.get('NP')?.category).toBe('visa_free');
    expect(progressiveUs.results.get('NP')?.eligibilityState).toBe('confirmed_eligibility');

    // 3. Conditional eligibility (no missing doc questions needed: GE/RS/ME/TW immediately qualify)
    expect(progressiveUs.results.get('GE')?.category).toBe('visa_free');
    expect(progressiveUs.results.get('GE')?.eligibilityState).toBe('conditional_eligibility');
    expect(progressiveUs.results.get('GE')?.pendingQuestions).toBeUndefined();
    expect(progressiveUs.results.get('TW')?.category).toBe('eta');
    expect(progressiveUs.results.get('TW')?.eligibilityState).toBe('conditional_eligibility');

    // 4. More information required (NEVER falsely classified as visa_free!)
    const mx = progressiveUs.results.get('MX');
    expect(mx?.category).toBe('more_information_required');
    expect(mx?.eligibilityState).toBe('more_information_required');
    expect(mx?.pendingQuestions?.map((q) => q.field)).toEqual(['doc_entry_allowance']);

    const sa = progressiveUs.results.get('SA');
    expect(sa?.category).toBe('more_information_required');
    expect(sa?.eligibilityState).toBe('more_information_required');
    expect(sa?.pendingQuestions?.map((q) => q.field)).toEqual(['doc_previously_used']);

    const tr = progressiveUs.results.get('TR');
    expect(tr?.category).toBe('more_information_required');
    expect(tr?.eligibilityState).toBe('more_information_required');
    expect(tr?.pendingQuestions?.map((q) => q.field)).toEqual(['doc_physical_sticker']);

    // AE requires 180d visa validity -> covered by default 6-month assumption!
    const ae = progressiveUs.results.get('AE');
    expect(ae?.category).toBe('visa_on_arrival');
    expect(ae?.eligibilityState).toBe('conditional_eligibility');
    expect(ae?.applicableValidityRequirements?.some((r) => r.isSatisfiedByAssumption)).toBe(true);

    // 5. Visa required (no US visa exemption for JP)
    expect(progressiveUs.results.get('JP')?.category).toBe('visa_required');
    expect(progressiveUs.results.get('JP')?.eligibilityState).toBe('visa_required');
    expect(progressiveUs.results.get('JP')?.pendingQuestions).toBeUndefined();

    // 6. Unknown / unverified (conflicting / source-unavailable baseline entry e.g. BO)
    expect(progressiveUs.results.get('ZA')?.category).toBe('eta');
    expect(progressiveUs.results.get('BO')?.category).toBe('unknown');
    expect(progressiveUs.results.get('BO')?.eligibilityState).toBe('unknown_unverified');
    expect(progressiveUs.results.get('BO')?.pendingQuestions).toBeUndefined();

    // Lower-rank document question is suppressed when passport already gives higher verified rank (QA VoA > eTA)
    expect(progressiveUs.results.get('QA')?.category).toBe('visa_on_arrival');
    expect(progressiveUs.results.get('QA')?.pendingQuestions).toBeUndefined();

    // Answering entryAllowance = 'multiple' unlocks MX and CR simultaneously without touching SA/TR
    const answeredEntries = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          {
            documentId: 'us_visa',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            validityStatus: 'valid',
            expiryDate: null,
            entryAllowance: 'multiple',
            previouslyUsed: null,
            restrictions: [],
            confirmedValidityDays: null,
            maxRemainingValidityDays: null,
            progressiveMode: true,
          },
        ],
      },
      destinationCodes: ['MX', 'CR', 'SA', 'TR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(answeredEntries.results.get('MX')?.category).toBe('visa_free');
    expect(answeredEntries.results.get('MX')?.eligibilityState).toBe('conditional_eligibility');
    expect(answeredEntries.results.get('CR')?.category).toBe('visa_free');
    expect(answeredEntries.results.get('SA')?.category).toBe('more_information_required');
    expect(answeredEntries.results.get('SA')?.eligibilityState).toBe('more_information_required');

    // Answering 'below' minimum validity days disqualifies cleanly without re-asking
    const shortConfirmed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [
          {
            documentId: 'us_visa',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            validityStatus: 'valid',
            expiryDate: null,
            entryAllowance: 'multiple',
            previouslyUsed: true,
            restrictions: ['physical_sticker_or_card_required'],
            confirmedValidityDays: null,
            maxRemainingValidityDays: 179,
            progressiveMode: true,
          },
        ],
      },
      destinationCodes: ['AE', 'PA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(shortConfirmed.results.get('AE')?.category).toBe('visa_required');
    expect(shortConfirmed.results.get('AE')?.eligibilityState).toBe('visa_required');
    expect(shortConfirmed.results.get('AE')?.pendingQuestions).toBeUndefined();
    expect(shortConfirmed.results.get('PA')?.category).toBe('visa_required');
    expect(shortConfirmed.results.get('PA')?.eligibilityState).toBe('visa_required');
  });
});
