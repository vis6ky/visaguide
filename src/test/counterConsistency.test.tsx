import fs from 'node:fs';
import path from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  evaluateEligibility,
  validatePassportBundle,
  validateResidenceBundle,
  validateDocumentBundle,
  type AdditionalTravelDocument,
  type EligibilityEvaluationSummary,
} from '../engine';
import { CategoryLegend } from '../components/CategoryLegend';
import { CountryDetailPanel } from '../components/CountryDetailPanel';
import { parseGeospatialData } from '../lib/geo/loadBoundaries';

const countriesGeo = JSON.parse(
  fs.readFileSync(path.resolve('public/data/countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.resolve('public/data/microstates.geo.json'), 'utf8')
);
const catalogRaw = JSON.parse(
  fs.readFileSync(path.resolve('public/data/countries.catalog.json'), 'utf8')
) as Array<{ countryCode: string; name: string }>;
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogRaw);

const validCodes = new Set(catalogRaw.map((c) => c.countryCode));
const destCodes = catalogRaw.map((c) => c.countryCode).filter((c) => c !== 'AQ');

const resBundle = validateResidenceBundle(
  JSON.parse(fs.readFileSync(path.resolve('public/data/rules/residence/index.json'), 'utf8')),
  validCodes
);
const docBundle = validateDocumentBundle(
  JSON.parse(fs.readFileSync(path.resolve('public/data/rules/documents/index.json'), 'utf8')),
  validCodes
);

const EVAL_DATE = '2026-11-30';

function loadPassportBundle(code: string) {
  return validatePassportBundle(
    JSON.parse(fs.readFileSync(path.resolve(`public/data/rules/passports/${code}.json`), 'utf8')),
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

  // Official finalized header count MUST exclude more_information_required & all unknown/unverified/conflicting states
  expect(confirmedOfficialCount).toBeLessThanOrEqual(confidenceDistribution.verified_official);
  expect(confidenceDistribution.verified_official - confirmedOfficialCount).toBe(
    counts.more_information_required
  );
  expect(summary.moreInfoRequiredCount ?? 0).toBe(counts.more_information_required);

  // Unknown count must equal sum of non-verified confidence statuses
  expect(counts.unknown).toBe(
    confidenceDistribution.partially_verified +
      confidenceDistribution.secondary_source_only +
      confidenceDistribution.unverified +
      confidenceDistribution.expired +
      confidenceDistribution.conflicting +
      confidenceDistribution.missing
  );
}

describe('Phase 2.2 Counter Consistency, Taxonomy & Unknown Interaction Audit', () => {
  it('enforces exact header-vs-legend invariants for Indian passport across baseline, confirmed validity, residence, and multi-document states', () => {
    const inBundle = loadPassportBundle('IN');

    // 1. Baseline Indian passport (default 6-month-from-arrival assumption -> 6 Orange more_information_required)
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
    // Under ASSUME_6_MONTHS, verifiedCount is 225 (all official rules satisfied by assumption)
    expect(baseline.confirmedOfficialCount).toBe(225);
    expect(baseline.moreInfoRequiredCount).toBe(0);

    // In custom_expiry mode without date, 6 destinations require validity confirmation -> 219 official, 6 need info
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

    // 2. Confirmed beyond-departure/stay passport validity -> 225 official, 0 more_info, 16 unknown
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

    // 3. Combined India + UAE residence + US visa + Schengen visa (multiple routes + visa_held)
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
    // Held visas (US/PR/VI/GU/MP + 29 Schengen) are never counted inside visa_free
    expect(combined.results.get('US')?.category).toBe('visa_held');
    expect(combined.results.get('PR')?.category).toBe('visa_held');
    expect(combined.results.get('DE')?.category).toBe('visa_held');
    // Multi-route qualified destinations (e.g. GE via passport+AE+US+Schengen, RS/AL/MX) appear exactly once
    expect(combined.results.get('GE')?.category).toBe('visa_free');
  });

  it('prevents double-counting across duplicate destination codes, microstates, territories, and other passport bundles', () => {
    const inBundle = loadPassportBundle('IN');

    // Duplicate country codes + lowercase + AQ injected into destination list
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

    // Every non-IN major bundle obeys strict counter & confidence invariants across all 241 destinations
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

    // Check category taxonomy separations for India
    expect(inBundle.rules.find((r) => r.destinationCode === 'LK')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'ZA')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'KE')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'SC')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'HK')?.category).toBe('eta');
    expect(inBundle.rules.find((r) => r.destinationCode === 'OM')?.category).toBe('evisa');
    expect(inBundle.rules.find((r) => r.destinationCode === 'CI')?.category).toBe('evisa');
    expect(inBundle.rules.find((r) => r.destinationCode === 'QA')?.category).toBe('visa_on_arrival');
  });

  it('keeps CategoryLegend header totals synchronized with legend counts and renders clear unknown explanations in CountryDetailPanel', () => {
    const inBundle = loadPassportBundle('IN');
    const baseline = evaluateEligibility({
      profile: { citizenshipCode: 'IN' },
      destinationCodes: destCodes,
      bundle: inBundle,
      residenceBundle: resBundle,
      documentBundle: docBundle,
      evaluationDate: EVAL_DATE,
    });

    const onToggle = vi.fn();
    render(
      <CategoryLegend
        counts={baseline.counts}
        overlayMode="engine"
        citizenshipIso2="IN"
        visaHeldCount={baseline.visaHeldCount}
        moreInfoRequiredCount={baseline.moreInfoRequiredCount}
        verifiedCount={baseline.confirmedOfficialCount}
        activeFilterCategory={null}
        onToggleFilterCategory={onToggle}
      />
    );

    const legend = screen.getByLabelText('Visa eligibility color legend');
    expect(legend).toHaveTextContent('225 official');
    expect(legend).toHaveTextContent('16 unknown');

    // Inspect Unknown destination interactions across distinct unknownReason classifications
    const cases: Array<{
      code: string;
      expectedStatusRegex: RegExp;
    }> = [
      { code: 'GM', expectedStatusRegex: /Conflicting rules detected/i },
      { code: 'PS', expectedStatusRegex: /Jurisdiction \/ border control conflict/i },
      { code: 'LS', expectedStatusRegex: /Official source currently unavailable/i },
      { code: 'EH', expectedStatusRegex: /No verified rule available/i },
    ];

    for (const item of cases) {
      const country = geoData.catalog.find((c) => c.countryCode === item.code)!;
      const result = baseline.results.get(item.code)!;
      const onClose = vi.fn();

      const { unmount } = render(
        <CountryDetailPanel
          country={country}
          visualState={{ countryCode: item.code, category: 'unknown', isTestSample: false }}
          eligibilityResult={result}
          citizenshipName="India"
          onClose={onClose}
        />
      );

      const unknownBox = screen.getByLabelText('Unknown eligibility explanation');
      expect(unknownBox).toHaveTextContent(/Eligibility Not Yet Officially Verified/i);
      expect(unknownBox).toHaveTextContent(item.expectedStatusRegex);
      expect(unknownBox).toHaveTextContent(/Research status:/i);
      expect(unknownBox).toHaveTextContent(/Unknown does NOT mean visa required/i);

      // Must NOT display unverified researchRecord predictions in public recommendation text
      expect(unknownBox).not.toHaveTextContent(/recommended|visa_free/i);

      unmount();
    }

    // Confirm filtering works on click cleanly
    fireEvent.click(screen.getByRole('button', { name: /Unknown/i }));
    expect(onToggle).toHaveBeenCalledWith('unknown');
  });
});
