import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBackendDataDir } from '../src/config/paths';
import {
  evaluateEligibility,
  VALIDITY_REMINDER_NOTIFICATION,
  evaluatePassportValidityRequirements,
  validatePassportBundle,
  validateResidenceBundle,
  validateDocumentBundle,
  type AdditionalTravelDocument,
  type PassportValidityProfile,
} from '../src/engine';

const DATA_DIR = resolveBackendDataDir();
const EVAL_DATE = '2026-11-27';

const catalog = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'countries.catalog.json'), 'utf8')
) as Array<{ countryCode: string }>;
const validCodes = new Set(catalog.map((c) => c.countryCode));
const destCodes = catalog.map((c) => c.countryCode);

const inBundle = validatePassportBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/passports/IN.json'), 'utf8')),
  validCodes
);
const brBundle = validatePassportBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/passports/BR.json'), 'utf8')),
  validCodes
);
const resBundle = validateResidenceBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/residence/index.json'), 'utf8')),
  validCodes
);
const docBundle = validateDocumentBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/documents/index.json'), 'utf8')),
  validCodes
);

describe('Global Visa Eligibility Map — Validity Assumptions & Conditional Eligibility (Orange Status)', () => {
  it('Scenario 1: Passport baseline validity assumption (<= 180 days from arrival satisfied without prompting)', () => {
    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
      },
      destinationCodes: ['FM'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const fm = res.results.get('FM');
    expect(fm?.category).toBe('visa_free');
    expect(fm?.eligibilityState).toBe('confirmed_eligibility');
    const assumedReq = fm?.applicableValidityRequirements?.find(
      (r) => r.layer === 'passport' && r.isSatisfiedByAssumption
    );
    expect(assumedReq).toBeDefined();
    expect(assumedReq?.minDays).toBe(120);
    expect(VALIDITY_REMINDER_NOTIFICATION).toContain(
      'initially assumes your passport and selected visas have at least 6 months'
    );
  });

  it('Scenario 2: Additional visa validity assumption (<= 180 days from arrival treated as assumed valid without upfront forms)', () => {
    const usDoc: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: 'multiple',
      previouslyUsed: true,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDoc],
      },
      destinationCodes: ['AE'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const ae = res.results.get('AE');
    expect(ae?.category).toBe('visa_on_arrival');
    const visaReq = ae?.applicableValidityRequirements?.find(
      (r) => r.layer === 'document' && r.isSatisfiedByAssumption
    );
    expect(visaReq).toBeDefined();
    expect(visaReq?.minDays).toBe(180);
  });

  it('Scenario 3: Residence permit validity assumption (currently valid assumed, destination-specific duration > 1d prompts if unconfirmed)', () => {
    const resUnconfirmed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: null,
          progressiveMode: true,
        },
      },
      destinationCodes: ['OM'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const om = resUnconfirmed.results.get('OM');
    expect(om?.category).toBe('more_information_required');
    expect(om?.eligibilityState).toBe('more_information_required');
  });

  it('Scenario 4: Destination requiring six months beyond departure is satisfied by global ASSUME_6_MONTHS without prompting', () => {
    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
      },
      destinationCodes: ['PH', 'WS', 'CK', 'KI'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    for (const code of ['PH', 'WS', 'CK', 'KI']) {
      const dest = res.results.get(code);
      expect(dest?.category).toBe('visa_free');
      expect(dest?.eligibilityState).not.toBe('more_information_required');
      const assumedReq = dest?.applicableValidityRequirements?.find(
        (r) => r.layer === 'passport' && r.isSatisfiedByAssumption
      );
      expect(assumedReq).toBeDefined();
      expect(assumedReq?.isSatisfiedByAssumption).toBe(true);
      expect(dest?.assumptionDisclosures?.length).toBeGreaterThan(0);
      expect(dest?.assumptionDisclosures?.[0]).toContain(
        'Document validity assumed to be at least six months'
      );
    }
  });

  it('Scenario 5: Destination requiring three months beyond stay (Germany, Niue, Uzbekistan) is satisfied by global ASSUME_6_MONTHS', () => {
    const evalGermany = evaluatePassportValidityRequirements(
      ['Valid for 3 months beyond the period of intended stay.'],
      'DE',
      'visa_free',
      undefined,
      '2026-11-27'
    );
    expect(evalGermany.status).toBe('satisfied');
    expect(evalGermany.pendingQuestions?.length ?? 0).toBe(0);
    expect(evalGermany.assumptionDisclosures[0]).toContain(
      'Document validity assumed to be at least six months beyond your planned return date'
    );

    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
      },
      destinationCodes: ['NU', 'UZ'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const nu = res.results.get('NU');
    expect(nu?.category).toBe('visa_free');
    expect(nu?.eligibilityState).not.toBe('more_information_required');

    const uz = res.results.get('UZ');
    expect(uz?.category).toBe('evisa');
    expect(uz?.eligibilityState).not.toBe('more_information_required');
  });

  it('Scenario 6: Destination requiring more than 6 months (e.g. 9 months, 1 year) prompts for more information', () => {
    const evalExceeding = evaluatePassportValidityRequirements(
      ['Passport must be valid for at least 9 months from arrival.'],
      'TEST',
      'visa_free',
      undefined,
      '2026-11-27'
    );
    expect(evalExceeding.status).toBe('needs_more_info');
    expect(evalExceeding.pendingQuestions?.length).toBeGreaterThan(0);
    expect(evalExceeding.pendingQuestions?.[0]?.minValidityDays).toBe(270);
  });

  it('Scenario 7: Custom expiry mode without entered date prompts for destination validity conditions', () => {
    const resCustom = evaluatePassportValidityRequirements(
      ['Passport must be valid for at least 6 months beyond departure date.'],
      'PH',
      'visa_free',
      {
        documentValidityMode: 'custom_expiry',
        expiryDate: null,
      },
      '2026-11-27'
    );

    expect(resCustom.status).toBe('needs_more_info');
    expect(resCustom.pendingQuestions?.length).toBeGreaterThan(0);
    expect(resCustom.pendingQuestions?.[0]?.questionId).toContain('pass_beyond_departure_6m');
    expect(resCustom.pendingQuestions?.[0]?.allowExpiryDateInput).toBe(true);
  });

  it('Scenario 8: Satisfying condition converts orange to confirmed category', () => {
    const resConfirmed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondDeparture3m: true,
        },
      },
      destinationCodes: ['PH', 'WS', 'CK', 'KI'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(resConfirmed.results.get('PH')?.category).toBe('visa_free');
    expect(resConfirmed.results.get('WS')?.category).toBe('visa_free');
    expect(resConfirmed.results.get('CK')?.category).toBe('visa_free');
    expect(resConfirmed.results.get('KI')?.category).toBe('visa_free');
  });

  it('Scenario 9: Failing condition resolves safely to visa_required or unknown (never false eligibility)', () => {
    const resDenied = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: false,
        },
      },
      destinationCodes: ['PH'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const ph = resDenied.results.get('PH');
    expect(ph?.category).toBe('visa_required');
    expect(ph?.eligibilityState).toBe('visa_required');
  });

  it('Scenario 10: Document removal invalidates conditional eligibility and recalculates', () => {
    const usDoc: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: 'multiple',
      previouslyUsed: true,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const withDoc = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDoc],
      },
      destinationCodes: ['MX'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withDoc.results.get('MX')?.category).toBe('visa_free');

    const withoutDoc = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [],
      },
      destinationCodes: ['MX'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(withoutDoc.results.get('MX')?.category).not.toBe('visa_free');
    expect(withoutDoc.results.get('MX')?.category).toBe('visa_required');
  });

  it('Scenario 11: Citizenship change invalidates conditional eligibility and resets for new nationality', () => {
    const inRes = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
        },
      },
      destinationCodes: ['PH'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(inRes.results.get('PH')?.category).toBe('visa_free');

    const brRes = evaluateEligibility({
      profile: {
        citizenshipCode: 'BR',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
        },
      },
      destinationCodes: ['PH', 'EG'],
      bundle: brBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(brRes.results.get('PH')?.category).toBe('visa_free');
    expect(brRes.results.get('EG')?.category).toBe('unknown');
  });

  it('Scenario 12: Multiple conditions evaluated in correct sequence without missing dependencies', () => {
    const usDocProgressive: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: null,
      previouslyUsed: null,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const eval1 = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocProgressive],
      },
      destinationCodes: ['SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(eval1.results.get('SA')?.category).toBe('more_information_required');

    const usDocWithEntries: AdditionalTravelDocument = {
      ...usDocProgressive,
      entryAllowance: 'multiple',
    };
    const eval2 = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocWithEntries],
      },
      destinationCodes: ['SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(eval2.results.get('SA')?.category).toBe('more_information_required');
    expect(
      eval2.results.get('SA')?.pendingQuestions?.some((q) => q.questionId.includes('previously_used'))
    ).toBe(true);

    const usDocFullyConfirmed: AdditionalTravelDocument = {
      ...usDocWithEntries,
      previouslyUsed: true,
    };
    const eval3 = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocFullyConfirmed],
      },
      destinationCodes: ['SA'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(eval3.results.get('SA')?.category).toBe('visa_on_arrival');
  });

  it('Scenario 13: Reusable answers applied to multiple destinations', () => {
    const usDocUnanswered: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: null,
      previouslyUsed: null,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const resUnanswered = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocUnanswered],
      },
      destinationCodes: ['MX', 'CR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(resUnanswered.results.get('MX')?.category).toBe('more_information_required');
    expect(resUnanswered.results.get('CR')?.category).toBe('more_information_required');

    const usDocAnswered: AdditionalTravelDocument = {
      ...usDocUnanswered,
      entryAllowance: 'multiple',
    };
    const resAnswered = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocAnswered],
      },
      destinationCodes: ['MX', 'CR'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(resAnswered.results.get('MX')?.category).toBe('visa_free');
    expect(resAnswered.results.get('CR')?.category).toBe('visa_free');
  });

  it('Scenario 14: Skip option maintains orange status without false eligibility', () => {
    const usDocSkipped: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: null,
      previouslyUsed: null,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocSkipped],
      },
      destinationCodes: ['MX'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    const mx = res.results.get('MX');
    expect(mx?.category).toBe('more_information_required');
    expect(mx?.eligibilityState).toBe('more_information_required');
  });

  it('Scenario 15: User edit updates map immediately (Yes -> No transition)', () => {
    const usDocSingle: AdditionalTravelDocument = {
      documentId: 'doc_us',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'US Visa',
      validityStatus: 'valid',
      expiryDate: null,
      entryAllowance: 'single',
      previouslyUsed: true,
      restrictions: [],
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
      progressiveMode: true,
    };

    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        additionalDocuments: [usDocSingle],
      },
      destinationCodes: ['MX'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(res.results.get('MX')?.category).toBe('visa_required');
  });

  it('Scenario 16: Regression tests across complete 8-category legend and unique destination counters', () => {
    const res = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    expect(res.counts.visa_free).toBeGreaterThan(0);
    expect(res.counts.visa_on_arrival).toBeGreaterThan(0);
    expect(res.counts.evisa).toBeGreaterThan(0);
    expect(res.counts.eta).toBeGreaterThanOrEqual(0);
    expect(res.counts.visa_held).toBe(0);
    expect(res.counts.more_information_required).toBe(0);
    expect(res.counts.visa_required).toBeGreaterThan(0);
    expect(res.counts.unknown).toBeGreaterThan(0);

    const sum =
      res.counts.visa_free +
      res.counts.visa_on_arrival +
      res.counts.evisa +
      res.counts.eta +
      res.counts.visa_held +
      res.counts.more_information_required +
      res.counts.visa_required +
      res.counts.unknown;
    expect(sum).toBe(destCodes.filter((c) => c !== 'AQ').length);
  });

  it('Scenario 17: User entering custom expiry date with insufficient remaining days disqualifies', () => {
    const resShortValidity = evaluatePassportValidityRequirements(
      ['Valid for 3 months beyond the period of intended stay.'],
      'DE',
      'visa_free',
      {
        expiryDate: '2027-01-26',
      },
      '2026-11-27'
    );

    expect(resShortValidity.status).toBe('disqualified');
    expect(resShortValidity.disqualificationReason).toContain(
      'requires passport validity of at least 90 days'
    );
    expect(resShortValidity.applicableRequirements[0]?.isDisqualified).toBe(true);
  });

  it('Scenario 18: Profile persistence: documentValidityMode and custom expiry date persist across evaluations', () => {
    const profileMode: PassportValidityProfile = {
      documentValidityMode: 'custom_expiry',
      expiryDate: '2028-12-31',
    };

    const res1 = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: profileMode,
      },
      destinationCodes: ['PH'],
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(res1.results.get('PH')?.category).toBe('visa_free');

    const res2 = evaluateEligibility({
      profile: {
        citizenshipCode: 'BR',
        passportValidity: profileMode,
      },
      destinationCodes: ['PH'],
      bundle: brBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(res2.passportValidity?.documentValidityMode).toBe('custom_expiry');
    expect(res2.passportValidity?.expiryDate).toBe('2028-12-31');
  });
});
