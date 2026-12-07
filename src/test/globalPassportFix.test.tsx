import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EligibilityEngine,
  evaluateEligibility,
  PassportRuleRepository,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  validateDocumentBundle,
  validatePassportBundle,
  validateResidenceBundle,
} from '../engine';
import { parseGeospatialData } from '../lib/geo/loadBoundaries';
import {
  COUNTRIES_FILL_LAYER_ID,
  COUNTRIES_SOURCE_ID,
  MICROSTATES_SOURCE_ID,
} from '../lib/map/mapStyle';

type ListenerFn = (...args: unknown[]) => void;

const mockMapControl = {
  listeners: new Map<string, ListenerFn[]>(),
  featureStates: new Map<string, Record<string, unknown>>(),
  projection: 'mercator',
  setProjection: vi.fn((opts: { type: string }) => {
    mockMapControl.projection = opts.type;
  }),
  setFeatureState: vi.fn(
    (target: { source: string; id: string | number }, state: Record<string, unknown>) => {
      mockMapControl.featureStates.set(`${target.source}:${target.id}`, state);
    }
  ),
  fitBounds: vi.fn(),
  flyTo: vi.fn(),
  easeTo: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  remove: vi.fn(),
  queryRenderedFeatures: vi.fn(() => [] as unknown[]),
  getCanvas: vi.fn(() => ({ style: { cursor: '' } })),
  on: vi.fn((event: string, layerOrCb: string | ListenerFn, maybeCb?: ListenerFn) => {
    const key = typeof layerOrCb === 'string' ? `${event}:${layerOrCb}` : event;
    const cb = typeof layerOrCb === 'function' ? layerOrCb : maybeCb!;
    const arr = mockMapControl.listeners.get(key) ?? [];
    arr.push(cb);
    mockMapControl.listeners.set(key, arr);
  }),
  emit(key: string, payload?: unknown) {
    const arr = mockMapControl.listeners.get(key) ?? [];
    act(() => {
      for (const fn of arr) fn(payload);
    });
  },
};

vi.mock('maplibre-gl', () => {
  class MockMap {
    constructor() {
      return mockMapControl as unknown as MockMap;
    }
  }
  return {
    Map: MockMap,
    setWorkerUrl: vi.fn(),
  };
});

import App from '../App';

const ROOT_DIR = process.cwd();
const countriesGeo = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/microstates.geo.json'), 'utf8')
);
const catalogRaw = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/countries.catalog.json'), 'utf8')
) as Array<{ countryCode: string; name: string; isSelectablePassport: boolean }>;
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogRaw);

const validCodes = new Set(catalogRaw.map((c) => c.countryCode));
const destCodes = catalogRaw.map((c) => c.countryCode).filter((c) => c !== 'AQ');
const resBundle = validateResidenceBundle(
  JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/rules/residence/index.json'), 'utf8')),
  validCodes
);
const docBundle = validateDocumentBundle(
  JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/rules/documents/index.json'), 'utf8')),
  validCodes
);

function createFilesystemEngine() {
  const repo = new PassportRuleRepository({
    validCountryCodes: validCodes,
    loader: async (passportCode) => {
      const p = path.resolve(ROOT_DIR, `public/data/rules/passports/${passportCode}.json`);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  const residenceRepo = new StaticResidenceRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(
        fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/rules/residence/index.json'), 'utf8')
      ),
  });
  const documentRepo = new StaticDocumentRuleRepository({
    validCountryCodes: validCodes,
    loader: async () =>
      JSON.parse(
        fs.readFileSync(path.resolve(ROOT_DIR, 'public/data/rules/documents/index.json'), 'utf8')
      ),
  });
  return new EligibilityEngine(repo, residenceRepo, documentRepo);
}

describe('Critical Global Passport Functionality Fix — All 199 Passports', () => {
  beforeEach(() => {
    mockMapControl.listeners.clear();
    mockMapControl.featureStates.clear();
    mockMapControl.projection = 'mercator';
    vi.clearAllMocks();
  });

  it('validates all 199 selectable passport bundles contain verified official rules and zero stale/0-verified regressions', () => {
    const selectable = catalogRaw.filter((c) => c.isSelectablePassport).map((c) => c.countryCode);
    expect(selectable).toHaveLength(199);

    for (const passportCode of selectable) {
      const raw = JSON.parse(
        fs.readFileSync(path.resolve(ROOT_DIR, `public/data/rules/passports/${passportCode}.json`), 'utf8')
      );
      const bundle = validatePassportBundle(raw, validCodes);
      const verifiedRules = bundle.rules.filter((r) => r.confidenceStatus === 'verified_official');
      expect(verifiedRules.length).toBeGreaterThanOrEqual(32);

      const selfRule = bundle.rules.find((r) => r.destinationCode === passportCode);
      expect(selfRule).toBeDefined();
      expect(selfRule?.confidenceStatus).toBe('verified_official');
      expect(selfRule?.category).toBe('visa_free');
    }
  });

  it('produces nationality-accurate official rules across all 10 major test passports and sample global peers', () => {
    const EVAL_DATE = '2026-12-01';
    const cases: Array<{
      passport: string;
      checks: Array<[string, string]>;
    }> = [
      {
        passport: 'IN',
        checks: [
          ['IN', 'visa_free'],
          ['NP', 'visa_free'],
          ['TH', 'visa_free'],
          ['ID', 'visa_on_arrival'],
          ['MV', 'visa_on_arrival'],
          ['VN', 'evisa'],
          ['LK', 'eta'],
          ['US', 'visa_required'],
          ['GB', 'visa_required'],
          ['FR', 'visa_required'],
          ['PH', 'visa_free'],
        ],
      },
      {
        passport: 'AE',
        checks: [
          ['AE', 'visa_free'],
          ['SA', 'visa_free'],
          ['QA', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_free'],
          ['HK', 'visa_free'],
          ['GB', 'eta'],
          ['KR', 'eta'],
          ['IN', 'evisa'],
          ['US', 'visa_required'],
          ['TW', 'visa_required'],
          ['MX', 'visa_required'],
          ['ZA', 'visa_required'],
          ['TD', 'visa_free'],
          ['SS', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'US',
        checks: [
          ['US', 'visa_free'],
          ['CA', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_required'],
          ['RU', 'visa_required'],
          ['GB', 'eta'],
          ['BR', 'evisa'],
          ['IN', 'evisa'],
          ['ID', 'visa_on_arrival'],
          ['FR', 'more_information_required'],
          ['TD', 'no_admission'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'GB',
        checks: [
          ['GB', 'visa_free'],
          ['IE', 'visa_free'],
          ['JP', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['CA', 'eta'],
          ['RU', 'visa_required'],
          ['IN', 'evisa'],
          ['FR', 'more_information_required'],
        ],
      },
      {
        passport: 'DE',
        checks: [
          ['DE', 'visa_free'],
          ['FR', 'visa_free'],
          ['ES', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['RU', 'evisa'],
          ['IN', 'evisa'],
          ['PH', 'visa_free'],
          ['MO', 'visa_free'],
        ],
      },
      {
        passport: 'FR',
        checks: [
          ['FR', 'visa_free'],
          ['DE', 'visa_free'],
          ['IT', 'visa_free'],
          ['CN', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['RU', 'evisa'],
          ['IN', 'evisa'],
        ],
      },
      {
        passport: 'JP',
        checks: [
          ['JP', 'visa_free'],
          ['SG', 'visa_free'],
          ['CN', 'visa_free'],
          ['KR', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['AU', 'eta'],
          ['IN', 'evisa'],
          ['RU', 'evisa'],
        ],
      },
      {
        passport: 'SG',
        checks: [
          ['SG', 'visa_free'],
          ['CN', 'visa_free'],
          ['JP', 'visa_free'],
          ['KH', 'visa_free'],
          ['KE', 'visa_free'],
          ['US', 'eta'],
          ['GB', 'eta'],
          ['IN', 'evisa'],
          ['RU', 'evisa'],
        ],
      },
      {
        passport: 'CA',
        checks: [
          ['CA', 'visa_free'],
          ['US', 'visa_free'],
          ['CN', 'visa_free'],
          ['GB', 'eta'],
          ['AU', 'eta'],
          ['BR', 'evisa'],
          ['RU', 'visa_required'],
        ],
      },
      {
        passport: 'AU',
        checks: [
          ['AU', 'visa_free'],
          ['NZ', 'visa_free'],
          ['CN', 'visa_free'],
          ['GB', 'eta'],
          ['US', 'eta'],
          ['BR', 'evisa'],
          ['RU', 'visa_required'],
        ],
      },
      {
        passport: 'BR',
        checks: [
          ['BR', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['GB', 'eta'],
          ['IL', 'eta'],
          ['US', 'visa_required'],
          ['FR', 'more_information_required'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'CN',
        checks: [
          ['CN', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['DE', 'visa_required'],
          ['US', 'visa_required'],
          ['GB', 'visa_required'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
      {
        passport: 'CU',
        checks: [
          ['CU', 'visa_free'],
          ['MV', 'visa_on_arrival'],
          ['DE', 'visa_required'],
          ['FR', 'visa_required'],
          ['TD', 'evisa'],
          ['EG', 'unknown'],
          ['KP', 'unknown'],
        ],
      },
    ];

    for (const c of cases) {
      const bundle = validatePassportBundle(
        JSON.parse(
          fs.readFileSync(path.resolve(ROOT_DIR, `public/data/rules/passports/${c.passport}.json`), 'utf8')
        ),
        validCodes
      );
      const summary = evaluateEligibility({
        profile: { citizenshipCode: c.passport },
        destinationCodes: destCodes,
        bundle,
        residenceBundle: resBundle,
        documentBundle: docBundle,
        evaluationDate: EVAL_DATE,
      });

      const total = Object.values(summary.counts).reduce((a, b) => a + b, 0);
      expect(total).toBe(241);
      for (const [dest, expectedCategory] of c.checks) {
        expect(summary.results.get(dest)?.category, `${c.passport} -> ${dest}`).toBe(expectedCategory);
      }
    }
  });

  it('dynamically switches passports in live UI without retaining stale India state, updates open panel & Tier-3 candidate disclosure, and keeps third-country rules nationality-scoped', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    const selectPassport = async (query: string, buttonRegex: RegExp) => {
      fireEvent.focus(citizenshipInput);
      fireEvent.change(citizenshipInput, { target: { value: query } });
      const opt = await screen.findByRole('button', { name: buttonRegex });
      fireEvent.click(opt);
    };

    // Open France (FR) detail panel first while no passport is selected -> neutral
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 250, y: 180 },
      features: [{ properties: { countryCode: 'FR' }, id: 'FR' }],
    });
    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: /Details for France/i })).toBeInTheDocument();
    });

    // 1. Switch to India (IN) -> FR becomes visa_required, CN is visa_required, GB is visa_required
    await selectPassport('India', /^India\s*IN$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe('visa_required');
    });
    expect(screen.getByText('225 official')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: /Details for France/i })).toHaveTextContent(/Visa required/i);

    // Add US Visa on India -> MX asks condition, TW becomes eta
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.click(screen.getByRole('button', { name: /United States visa/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TW`)?.category).toBe('eta');
    });

    // 2. Switch to UAE (AE) -> FR becomes more_information_required, SA becomes visa_free, GB becomes eta
    //    AND CN becomes visa_free (NO stale India visa_required!)
    await selectPassport('United Arab Emirates', /United Arab Emirates\s*AE$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('visa_free');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CN`)?.category).toBe('visa_free');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GB`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_held');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe('more_information_required');
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:SG`)?.category).toBe('visa_free');
    expect(screen.getByRole('complementary', { name: /Details for France/i })).toHaveTextContent(
      /More information required/i
    );
    expect(screen.getByLabelText('Visa eligibility color legend')).toHaveTextContent(
      /37 Grey destinations reflect unverified, conflicting, or unavailable official rules/i
    );

    // Clear US Visa before remaining switches
    fireEvent.click(screen.getByRole('button', { name: /Clear all/i }));

    // 3. Switch to Germany (DE) -> FR flips immediately to Visa-free (EU freedom of movement), RU becomes eVisa
    await selectPassport('Germany', /^Germany\s*DE$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe('visa_free');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:RU`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('eta');
    expect(screen.getByRole('complementary', { name: /Details for France/i })).toHaveTextContent(/Visa-free/i);

    // 4. Switch to US -> CA visa_free, BR evisa, CN visa_required, TD no_admission; inspect secondary-only North Korea (KP) displays Tier-3 candidate cleanly
    await selectPassport('United States', /United States of America\s*US$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe('evisa');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CA`)?.category).toBe('visa_free');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CN`)?.category).toBe('visa_required');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe('no_admission');

    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 200 },
      features: [{ properties: { countryCode: 'KP' }, id: 'KP' }],
    });
    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: /Details for North Korea/i })).toBeInTheDocument();
    });
    expect(
      screen.getByLabelText('Unverified Tier 3 research candidate')
    ).toHaveTextContent(/Not Official — Cannot Authorize Entry/i);

    // 5. Switch to Singapore (SG) -> KH visa_free, KE visa_free, IN evisa
    await selectPassport('Singapore', /^Singapore\s*SG$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KH`)?.category).toBe('visa_free');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KE`)?.category).toBe('visa_free');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IN`)?.category).toBe('evisa');

    // 6. Switch back to India (IN) -> restores exact 219 official baseline with zero leftover SG/US/DE/AE state
    await selectPassport('India', /^India\s*IN$/i);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KE`)?.category).toBe('eta');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe('visa_required');
    expect(screen.getByText('225 official')).toBeInTheDocument();
  });

  it('rejects unsupported passport identifiers gracefully without falling back to India', async () => {
    const repo = new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (passportCode) => {
        const p = path.resolve(ROOT_DIR, `public/data/rules/passports/${passportCode}.json`);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    });
    await expect(repo.getPassportBundle('INVALID')).rejects.toThrow(/Invalid passport code/i);
    expect(await repo.getPassportBundle('ZZ')).toBeNull();
  });
});
