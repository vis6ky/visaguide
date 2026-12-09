import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBackendDataDir } from '../src/config/paths';
import {
  evaluateEligibility,
  validateDocumentBundle,
  validatePassportBundle,
  validateResidenceBundle,
  type AdditionalTravelDocument,
  type EligibilityEvaluationSummary,
} from '../src/engine';

const DATA_DIR = resolveBackendDataDir();

const catalogRaw = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'countries.catalog.json'), 'utf8')
) as Array<{ countryCode: string; name: string }>;

const validCodes = new Set(catalogRaw.map((c) => c.countryCode));
const destCodes = catalogRaw
  .map((c) => c.countryCode)
  .filter((c) => c !== 'AQ');

const resBundle = validateResidenceBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules', 'residence', 'index.json'), 'utf8')),
  validCodes
);
const docBundle = validateDocumentBundle(
  JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules', 'documents', 'index.json'), 'utf8')),
  validCodes
);

const EVAL_DATE = '2026-11-30';

function loadPassportBundle(code: string) {
  return validatePassportBundle(
    JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules', 'passports', `${code}.json`), 'utf8')),
    validCodes
  );
}

function assertCounterInvariants(summary: EligibilityEvaluationSummary, expectedTotal = 241) {
  const { counts, confidenceDistribution, confirmedOfficialCount } = summary;
  const legendTotal =
    counts.visa_free +
    counts.visa_held +
    counts.visa_on_arrival +
    counts.evisa +
    counts.eta +
    counts.more_information_required +
    counts.visa_required +
    counts.no_admission +
    counts.unknown;

  expect(legendTotal).toBe(expectedTotal);
  expect(summary.results.size).toBe(expectedTotal);

  const finalizedVerifiedSum =
    counts.visa_free +
    counts.visa_held +
    counts.visa_on_arrival +
    counts.evisa +
    counts.eta +
    counts.visa_required +
    counts.no_admission;

  expect(confirmedOfficialCount).toBe(finalizedVerifiedSum);
  expect(confirmedOfficialCount + counts.more_information_required + counts.unknown).toBe(
    expectedTotal
  );

  expect(confirmedOfficialCount).toBeLessThanOrEqual(confidenceDistribution.verified_official);
  expect(confidenceDistribution.verified_official - confirmedOfficialCount).toBe(
    counts.more_information_required
  );
  expect(summary.moreInfoRequiredCount ?? 0).toBe(counts.more_information_required);

  expect(counts.unknown).toBe(
    confidenceDistribution.partially_verified +
      confidenceDistribution.secondary_source_only +
      confidenceDistribution.unverified +
      confidenceDistribution.expired +
      confidenceDistribution.conflicting +
      confidenceDistribution.missing
  );
}

describe('Phase 2.2 Backend Counter Consistency, Taxonomy & Double-Counting Invariants', () => {
  it('enforces exact header-vs-legend invariants for Indian passport across baseline, confirmed validity, residence, and multi-document states', () => {
    const inBundle = loadPassportBundle('IN');

    const baseline = evaluateEligibility({
      profile: { citizenshipCode: 'IN' },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    assertCounterInvariants(baseline, 241);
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
    expect(baseline.confirmedOfficialCount).toBe(225);
    expect(baseline.moreInfoRequiredCount).toBe(0);

    const customMode = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: { documentValidityMode: 'custom_expiry' },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(customMode.confirmedOfficialCount).toBe(219);
    expect(customMode.moreInfoRequiredCount).toBe(6);

    const confirmed = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondStay3m: true,
        },
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    assertCounterInvariants(confirmed, 241);
    expect(confirmed.confirmedOfficialCount).toBe(225);
    expect(confirmed.counts.more_information_required).toBe(0);

    const multiRouteDocs: AdditionalTravelDocument[] = [
      {
        documentId: 'us_v',
        category: 'us_visa',
        issuingJurisdiction: 'US',
        documentType: 'US B1/B2 Visa',
        validityStatus: 'valid',
        expiryDate: '2029-06-01',
        entryAllowance: 'multiple',
        previouslyUsed: true,
        restrictions: ['unrestricted'],
      },
      {
        documentId: 'eu_v',
        category: 'schengen_visa',
        issuingJurisdiction: 'EU',
        documentType: 'Schengen Type C Visa',
        validityStatus: 'valid',
        expiryDate: '2029-06-01',
        entryAllowance: 'multiple',
        previouslyUsed: true,
        restrictions: ['unrestricted'],
      },
    ];
    const combined = evaluateEligibility({
      profile: {
        citizenshipCode: 'IN',
        passportValidity: {
          confirmedBeyondDeparture6m: true,
          confirmedBeyondStay3m: true,
        },
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
          expiryDate: '2029-06-01',
        },
        additionalDocuments: multiRouteDocs,
      },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    assertCounterInvariants(combined, 241);
    expect(combined.visaHeldCount).toBe(34);
    expect(combined.counts.visa_held).toBe(34);
    expect(combined.results.get('US')?.category).toBe('visa_held');
    expect(combined.results.get('PR')?.category).toBe('visa_held');
    expect(combined.results.get('DE')?.category).toBe('visa_held');
    expect(combined.results.get('GE')?.category).toBe('visa_free');
  });

  it('prevents double-counting across duplicate destination codes, microstates, territories, and other passport bundles', () => {
    const inBundle = loadPassportBundle('IN');

    const duplicatedList = [
      ...destCodes,
      'SG',
      'sg',
      'HK',
      'MO',
      'PR',
      'BM',
      'PN',
      'AI',
      'SH',
      'AE',
      'AQ',
    ];
    const dedupedSummary = evaluateEligibility({
      profile: { citizenshipCode: 'IN' },
      destinationCodes: duplicatedList,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });
    assertCounterInvariants(dedupedSummary, 241);

    for (const passportCode of ['US', 'GB', 'JP', 'DE', 'BR']) {
      const bundle = loadPassportBundle(passportCode);
      const summary = evaluateEligibility({
        profile: { citizenshipCode: passportCode },
        destinationCodes: destCodes,
        bundle,
        residenceBundle: resBundle,
        documentBundle: docBundle,
        evaluationDate: EVAL_DATE,
      });
      assertCounterInvariants(summary, 241);
    }

    expect(inBundle.rules.find((r) => r.destinationCode === 'LK')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'ZA')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'KE')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'SC')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'HK')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'OM')?.category).toBe('evisa');
    expect(inBundle.rules.find((r) => r.destinationCode === 'CI')?.category).toBe('evisa');
    expect(inBundle.rules.find((r) => r.destinationCode === 'QA')?.category).toBe('visa_on_arrival');
  });
});
