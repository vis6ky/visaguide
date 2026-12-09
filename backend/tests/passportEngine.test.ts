import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import {
  EligibilityEngine,
  PassportEligibilityEngine,
  PassportRuleRepository,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  evaluatePassportDestination,
  evaluatePassportEligibility,
  validateDocumentBundle,
  validatePassportBundle,
  validateResidenceBundle,
  type AdditionalTravelDocument,
} from '../src/engine';
import {
  classifyVisaFreelySource,
  mapVisaFreelyRowToRule,
  mapVisaFreelyStatus,
  parseVisaFreelyCsv,
} from '../scripts/adapters/visaFreelyAdapter';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();
const EVAL_DATE = '2026-12-01';

const catalog = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'countries.catalog.json'), 'utf8')
) as Array<{ countryCode: string; isSelectablePassport: boolean }>;
const validCodes = new Set(catalog.map((c) => c.countryCode));
const destCodes = catalog.map((c) => c.countryCode).filter((c) => c !== 'AQ');

function createRepositories() {
  const passportRepo = new PassportRuleRepository({
    validCountryCodes: validCodes,
    loader: async (code) => {
      const p = path.join(DATA_DIR, `rules/passports/${code}.json`);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  const residenceRepo = new StaticResidenceRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/residence/index.json'), 'utf8')),
  });
  const documentRepo = new StaticDocumentRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/documents/index.json'), 'utf8')),
  });
  return { passportRepo, residenceRepo, documentRepo };
}

describe('Phase 1 — Standalone PassportEligibilityEngine & Isolation', () => {
  it('keeps passportEngine.ts free of React, MapLibre, DOM, residence, and document imports', () => {
    const content = fs.readFileSync(
      path.join(BACKEND_ROOT, 'src', 'engine', 'passportEngine.ts'),
      'utf8'
    );
    expect(content).not.toMatch(/from\s+['"]react['"]/);
    expect(content).not.toMatch(/from\s+['"]maplibre-gl['"]/);
    expect(content).not.toMatch(/from\s+['"].*(residence|document)/i);
    expect(content).not.toMatch(/\bwindow\.|\bdocument\.|\bHTMLElement\b|\blocalStorage\b/);
  });

  it('evaluates PassportEligibilityEngine independently with caching, no_admission, secondary_source_only, and MIT seed gates', async () => {
    const { passportRepo } = createRepositories();
    const layer1 = new PassportEligibilityEngine(passportRepo);

    const usFirst = await layer1.evaluatePassport('US', destCodes, { evaluationDate: EVAL_DATE });
    expect(usFirst.activePhase).toBe('phase1_passport_only');
    expect(usFirst.fromCache).toBe(false);
    expect(usFirst.residenceModifiedCount).toBe(0);
    expect(usFirst.documentModifiedCount).toBe(0);
    expect(usFirst.visaHeldCount).toBe(0);

    // Verified no_admission corridors for US (GA, ML, TD) are counted separately from visa_required & unknown
    expect(usFirst.counts.no_admission).toBe(3);
    expect(usFirst.results.get('TD')?.category).toBe('no_admission');
    expect(usFirst.results.get('ML')?.category).toBe('no_admission');
    expect(usFirst.results.get('GA')?.category).toBe('no_admission');

    // Secondary-source-only record (US -> KP) stays unknown publicly with researchRecord retained
    const usKp = usFirst.results.get('KP');
    expect(usKp?.category).toBe('unknown');
    expect(usKp?.confidenceStatus).toBe('secondary_source_only');
    expect(usKp?.unknownReason).toBe('secondary_source_only');
    expect(usKp?.researchRecord?.proposedCategory).toBe('visa_required');

    const usCached = await layer1.evaluatePassport('US', destCodes, { evaluationDate: EVAL_DATE });
    expect(usCached.fromCache).toBe(true);

    // AE -> SS is one of the 56 MIT seed rows and MUST stay partially_verified / unknown
    const aeSummary = await layer1.evaluatePassport('AE', destCodes, { evaluationDate: EVAL_DATE });
    const aeSs = aeSummary.results.get('SS');
    expect(aeSs?.category).toBe('unknown');
    expect(aeSs?.confidenceStatus).toBe('partially_verified');
    expect(aeSs?.unknownReason).toBe('rule_exists_unverified');
  });

  it('isolates Layer-1 results when EligibilityEngine runs in phase1_passport_only even with residence and visas attached', async () => {
    const { passportRepo, residenceRepo, documentRepo } = createRepositories();
    const phase1Engine = new EligibilityEngine(passportRepo, residenceRepo, documentRepo, {
      phaseMode: 'phase1_passport_only',
    });

    const usVisa: AdditionalTravelDocument = {
      documentId: 'us_visa',
      category: 'us_visa',
      issuingJurisdiction: 'US',
      documentType: 'United States visa',
      validityStatus: 'valid',
      expiryDate: '2029-06-01',
      entryAllowance: 'multiple',
      previouslyUsed: true,
      restrictions: ['unrestricted'],
    };

    const baseline = await phase1Engine.evaluateProfile(
      { citizenshipCode: 'IN' },
      destCodes,
      EVAL_DATE
    );
    const withExtras = await phase1Engine.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'golden_long_term',
          expiryDate: '2029-06-01',
        },
        additionalDocuments: [usVisa],
      },
      destCodes,
      EVAL_DATE
    );

    expect(withExtras.activePhase).toBe('phase1_passport_only');
    expect(withExtras.residenceModifiedCount).toBe(0);
    expect(withExtras.documentModifiedCount).toBe(0);
    expect(withExtras.visaHeldCount).toBe(0);
    expect(withExtras.counts).toEqual(baseline.counts);

    // Destinations that would normally upgrade in Phases 2-3 (AE, MX, US, GE) stay at Phase 1 passport rules
    expect(withExtras.results.get('AE')?.category).toBe('visa_required');
    expect(withExtras.results.get('MX')?.category).toBe('visa_required');
    expect(withExtras.results.get('US')?.category).toBe('visa_required');
    expect(withExtras.results.get('GE')?.category).toBe('evisa');
  });

  it('supports combined mode explicitly when evaluating Layers 1-3 together', () => {
    const inBundle = validatePassportBundle(
      JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'rules/passports/IN.json'), 'utf8')),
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

    const directLayer1 = evaluatePassportEligibility({
      passportCode: 'IN',
      destinationCodes: ['AE', 'US', 'GE'],
      bundle: inBundle,
      evaluationDate: EVAL_DATE,
    });
    expect(directLayer1.results.get('AE')?.category).toBe('visa_required');
    expect(directLayer1.results.get('US')?.category).toBe('visa_required');
    expect(directLayer1.results.get('GE')?.category).toBe('evisa');

    const emptyRes = evaluatePassportDestination(undefined, 'ZZ', null, EVAL_DATE);
    expect(emptyRes.unknownReason).toBe('no_citizenship_selected');
    expect(resBundle.rules.length).toBeGreaterThan(0);
    expect(docBundle.rules.length).toBeGreaterThan(0);
  });
});

describe('Phase 1 — Visa Freely Import Adapter Verification', () => {
  it('maps all 6 Visa Freely statuses, rejects unknown statuses, and enforces provenance grading without fabricating sources', () => {
    expect(mapVisaFreelyStatus('visa free')).toBe('visa_free');
    expect(mapVisaFreelyStatus('visa on arrival')).toBe('visa_on_arrival');
    expect(mapVisaFreelyStatus('e-visa')).toBe('evisa');
    expect(mapVisaFreelyStatus('eta')).toBe('eta');
    expect(mapVisaFreelyStatus('visa required')).toBe('visa_required');
    expect(mapVisaFreelyStatus('no admission')).toBe('no_admission');
    expect(() => mapVisaFreelyStatus('unknown_magic')).toThrow(/refusing to fabricate/i);

    const csv = [
      'passport_code,passport,destination_code,destination,status,max_stay_days,verified,last_verified,source_url,source_name',
      'US,United States,TD,Chad,no admission,,True,2026-10-30,https://travel.state.gov/chad,U.S. Department of State',
      'AE,UAE,SS,South Sudan,e-visa,,False,,,',
      'BR,Brazil,KP,North Korea,visa required,,True,2026-11-01,https://www.koryogroup.com/blog/north-korea-visa,Koryo Group',
      'DE,Germany,AT,Austria,visa free,90,True,2026-11-02,http://www.bmeia.gv.at/reise,Austrian MFA',
    ].join('\n');

    const rows = parseVisaFreelyCsv(csv);
    expect(rows).toHaveLength(4);

    const noAdmRule = mapVisaFreelyRowToRule(rows[0], { datasetVersion: 'v2.6.0' });
    expect(noAdmRule.category).toBe('no_admission');
    expect(noAdmRule.confidenceStatus).toBe('verified_official');
    expect(noAdmRule.sources[0].url).toBe('https://travel.state.gov/chad');

    const seedRule = mapVisaFreelyRowToRule(rows[1], { datasetVersion: 'v2.6.0' });
    expect(seedRule.category).toBe('unknown');
    expect(seedRule.proposedCategory).toBe('evisa');
    expect(seedRule.confidenceStatus).toBe('partially_verified');
    expect(seedRule.lastVerifiedAt).toBeNull();
    expect(seedRule.provenance?.license).toBe('MIT');

    const secondaryRule = mapVisaFreelyRowToRule(rows[2], { datasetVersion: 'v2.6.0' });
    expect(secondaryRule.category).toBe('unknown');
    expect(secondaryRule.confidenceStatus).toBe('secondary_source_only');
    expect(secondaryRule.sources[0].sourceType).toBe('secondary_source');
    expect(secondaryRule.provenance?.tier).toBe(3);

    const bmeiaRule = mapVisaFreelyRowToRule(rows[3], { datasetVersion: 'v2.6.0' });
    expect(bmeiaRule.sources[0].url).toBe('https://www.bmeia.gv.at/reise');
    expect(bmeiaRule.confidenceStatus).toBe('verified_official');

    const wikiCheck = classifyVisaFreelySource(
      'https://en.wikipedia.org/wiki/Visa_policy_of_Egypt',
      'Wikipedia',
      true
    );
    expect(wikiCheck.confidenceStatus).toBe('secondary_source_only');
    expect(wikiCheck.tier).toBe(3);
  });
});
