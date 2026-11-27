import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EligibilityEngine,
  PassportRuleRepository,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
} from '../engine';
import { parseGeospatialData } from '../lib/geo/loadBoundaries';
import {
  COUNTRIES_FILL_LAYER_ID,
  COUNTRIES_SOURCE_ID,
  MICROSTATES_CIRCLE_LAYER_ID,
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

const countriesGeo = JSON.parse(
  fs.readFileSync(path.resolve('public/data/countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.resolve('public/data/microstates.geo.json'), 'utf8')
);
const catalogJson = JSON.parse(
  fs.readFileSync(path.resolve('public/data/countries.catalog.json'), 'utf8')
);
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);

function createFilesystemEngine() {
  const validCodes = new Set(geoData.catalog.map((c) => c.countryCode));
  const repo = new PassportRuleRepository({
    validCountryCodes: validCodes,
    loader: async (passportCode) => {
      const p = path.resolve(`public/data/rules/passports/${passportCode}.json`);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  const residenceRepo = new StaticResidenceRuleRepository({
    validCountryCodes: validCodes,
    loader: async () => {
      const p = path.resolve('public/data/rules/residence/index.json');
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  const documentRepo = new StaticDocumentRuleRepository({
    validCountryCodes: validCodes,
    loader: async () => {
      const p = path.resolve('public/data/rules/documents/index.json');
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    },
  });
  return new EligibilityEngine(repo, residenceRepo, documentRepo);
}

describe('Global Visa Eligibility Map — Phase 1 & Phase 2 Integration', () => {
  beforeEach(() => {
    mockMapControl.listeners.clear();
    mockMapControl.featureStates.clear();
    mockMapControl.projection = 'mercator';
    vi.clearAllMocks();
  });

  it('starts with neutral Grey world map, no preselected passport, and hides visual test overlay in production', () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    expect(mockMapControl.setProjection).toHaveBeenCalledWith({ type: 'mercator' });
    expect(screen.getByPlaceholderText('Select citizenship country...')).toHaveValue('');
    expect(screen.getByText(/Select a passport to begin/i)).toBeInTheDocument();
    expect(screen.queryByText(/Visual Test Overlay/i)).not.toBeInTheDocument();
    expect(mockMapControl.featureStates.get('countries:JP')?.category).toBe('neutral');
  });

  it('evaluates citizenship rules end-to-end, updates polygons & microstates, keeps unverified Grey, and switches passports', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    // 1. Select US Passport
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'US' } });

    const usBtn = await screen.findByRole('button', {
      name: /United States of America/i,
    });
    fireEvent.mouseDown(usBtn);
    fireEvent.click(usBtn);

    // Wait for verified US rules to apply to map polygons & microstates
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JP`)?.category).toBe(
        'visa_free'
      );
    });

    // Verified official US rules across multiple categories & microstate SG
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GB`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IN`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:ID`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:SG`)?.category).toBe(
      'visa_free'
    );

    // Partially verified MIT baseline record (e.g. Brazil BR) MUST remain unknown / Grey
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe(
      'unknown'
    );

    // Verify legend counters sum cleanly to all renderable jurisdictions (excluding AQ)
    const renderableCount = geoData.catalog.filter((c) => c.countryCode !== 'AQ').length;
    const legendButtons = screen
      .getByLabelText('Visa eligibility color legend')
      .querySelectorAll('button[aria-pressed]');
    const sumCounts = Array.from(legendButtons).reduce((acc, btn) => {
      const nums = btn.textContent?.match(/(\d+)$/);
      return acc + (nums ? Number(nums[1]) : 0);
    }, 0);
    expect(sumCounts).toBe(renderableCount);

    // Click India to verify official source & conditions in CountryDetailPanel
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 250, y: 200 },
      features: [{ properties: { countryCode: 'IN' }, id: 'IN' }],
    });

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for India/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Verified official source/i)).toBeInTheDocument();
    expect(screen.getAllByText(/180 days/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('link', { name: /Open source/i })[0]).toHaveAttribute(
      'href',
      'https://indianvisaonline.gov.in/evisa/tvoa.html'
    );

    // 2. Switch to Globe projection and verify eligibility states remain identical
    fireEvent.click(screen.getByRole('button', { name: /Globe/i }));
    expect(mockMapControl.setProjection).toHaveBeenCalledWith({ type: 'globe' });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IN`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe(
      'unknown'
    );

    // 3. Switch passport to India (IN) and verify map polygons + microstates recolor immediately
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    const inOption = await screen.findByRole('button', { name: /^India\s*IN$/i });
    fireEvent.click(inOption);

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:PH`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JP`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IR`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CN`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KR`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:ID`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JO`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:NP`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:VN`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:OM`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:LK`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_required'
    );

    // Separately governed territories & microstates keep distinct feature-states from parent states
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:SG`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:MV`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:SC`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:HK`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:MO`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:CK`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:NU`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:MS`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe('evisa');

    // Conflicting/unverified MIT entries and missing territories stay Grey
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TT`)?.category).toBe(
      'unknown'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:ZA`)?.category).toBe(
      'unknown'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BM`)?.category).toBe(
      'unknown'
    );

    // Verify India legend shows 94 official records and exact category counts (25/12/10/4/43/147)
    expect(screen.getByText('94 official')).toBeInTheDocument();
    const inLegend = screen.getByLabelText('Visa eligibility color legend');
    expect(inLegend).toHaveTextContent(/Visa-free\s*25/);
    expect(inLegend).toHaveTextContent(/On arrival\s*12/);
    expect(inLegend).toHaveTextContent(/eVisa\s*10/);
    expect(inLegend).toHaveTextContent(/eTA\s*4/);
    expect(inLegend).toHaveTextContent(/Visa req\.\s*43/);
    expect(inLegend).toHaveTextContent(/Unknown\s*147/);

    // Click Hong Kong SAR microstate and inspect CountryDetailPanel for India
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([
      { properties: { countryCode: 'HK' }, id: 'HK' },
    ]);
    mockMapControl.emit(`click:${MICROSTATES_CIRCLE_LAYER_ID}`, {
      point: { x: 180, y: 140 },
      features: [{ properties: { countryCode: 'HK' }, id: 'HK' }],
    });

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Hong Kong/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Separate Immigration Jurisdiction \(SAR\)/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Special Administrative Region/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Verified official source/i)).toBeInTheDocument();
    expect(screen.getAllByText(/14 days/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Pre-arrival Registration/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('link', { name: /Open source/i })[0]).toHaveAttribute(
      'href',
      'https://www.immd.gov.hk/'
    );
  });

  it('evaluates Legal Residence + permit attributes live on map, legend, and CountryDetailPanel (Phase 3)', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    // 1. Select Citizenship = India (IN)
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // 2. Select Legal Residence = United Arab Emirates (AE)
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    expect(residenceInput).not.toBeDisabled();
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(
      await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i })
    );

    // Map updates immediately without reload
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:UZ`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:OM`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AZ`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KW`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('evisa');
    // Standard GCC permit does NOT qualify for Albania or skilled-only Bahrain VoA
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AL`)?.category).toBe('unknown');
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe('evisa');

    // Legend updates immediately with +8 via AE badge and exact upgraded counts
    const legend = screen.getByLabelText('Visa eligibility color legend');
    expect(screen.getByText('+8 via AE')).toBeInTheDocument();
    expect(legend).toHaveTextContent(/Visa-free\s*30/);
    expect(legend).toHaveTextContent(/On arrival\s*14/);
    expect(legend).toHaveTextContent(/eVisa\s*6/);
    expect(legend).toHaveTextContent(/Visa req\.\s*41/);
    expect(legend).toHaveTextContent(/Unknown\s*146/);

    // 3. Click Georgia (GE) and inspect CountryDetailPanel Citizenship vs Residence breakdown
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 240, y: 180 },
      features: [{ properties: { countryCode: 'GE' }, id: 'GE' }],
    });

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Georgia/i })
      ).toBeInTheDocument();
    });
    const breakdown = screen.getByLabelText('Citizenship and residence evaluation breakdown');
    expect(breakdown).toHaveTextContent('Evaluation Breakdown');
    expect(breakdown).toHaveTextContent('Citizenship (India)');
    expect(breakdown).toHaveTextContent('Residence (United Arab Emirates)');
    expect(breakdown).toHaveTextContent('Recognized category');
    expect(breakdown).toHaveTextContent(/Valid GCC Residence Permit/i);
    expect(screen.getByText('Residence exemption')).toBeInTheDocument();
    expect(screen.getByText(/Upgraded from citizenship baseline/i)).toBeInTheDocument();

    // 4. Switch permit attributes: Skilled -> BH becomes VoA; Golden Visa -> AL becomes visa_free
    const statusSelect = screen.getByLabelText(/Residence status category/i);
    fireEvent.change(statusSelect, { target: { value: 'skilled_professional' } });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe(
        'visa_on_arrival'
      );
    });

    const permitTypeSelect = screen.getByLabelText(/Residence permit type/i);
    fireEvent.change(permitTypeSelect, { target: { value: 'specific_qualifying' } });
    fireEvent.change(statusSelect, { target: { value: 'golden_long_term' } });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AL`)?.category).toBe(
        'visa_free'
      );
    });

    // 5. Enter an expired permit date -> shows inline notice and reverts map to India baseline
    const expiryInput = screen.getByLabelText(/Residence permit expiry date/i);
    fireEvent.change(expiryInput, { target: { value: '2025-01-01' } });
    expect(
      screen.getByText(/Permit expired on 2025-01-01 — residence exemptions do not qualify\./i)
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
        'visa_required'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    expect(legend).toHaveTextContent(/Visa-free\s*25/);

    // 6. Switch residence repeatedly (SA -> DE) and then clear residence cleanly
    fireEvent.change(expiryInput, { target: { value: '' } });
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'Germany' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Germany\s*DE$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TR`)?.category).toBe('evisa');

    // Clear residence via Clear button
    const clearButtons = screen.getAllByRole('button', { name: /^Clear$/i });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
        'visa_required'
      );
    });
    expect(legend).toHaveTextContent(/Visa-free\s*25/);
  });

  it('supports adding, modifying, and removing additional travel documents dynamically across map, legend, and CountryDetailPanel (Phase 4)', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    // 1. Select Citizenship = India (IN)
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // 2. Open Additional Visas & Permits builder and add an unused single-entry US visa
    fireEvent.click(screen.getByRole('button', { name: /Additional Visas & Permits/i }));
    fireEvent.change(screen.getByLabelText(/Number of entries/i), {
      target: { value: 'single' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add document/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TR`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TW`)?.category).toBe('eta');
    // Single-entry unused US visa does NOT unlock Mexico (multiple-entry) or Saudi Arabia (previously used)
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
      'unknown'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
      'visa_required'
    );

    const legend = screen.getByLabelText('Visa eligibility color legend');
    expect(legend).toHaveTextContent(/\+\d+ via docs/);

    // 3. Toggle "Used" checkbox and switch Entries -> "Multiple" on the attached visa
    const attachedList = screen.getByLabelText('Attached travel documents');
    const usedCheckbox = attachedList.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(usedCheckbox);
    fireEvent.change(screen.getByLabelText(/Entries for US B1\/B2 Visitor Visa/i), {
      target: { value: 'multiple' },
    });

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
      'visa_on_arrival'
    );

    // 4. Inspect Mexico in CountryDetailPanel
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 180, y: 210 },
      features: [{ properties: { countryCode: 'MX' }, id: 'MX' }],
    });

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Mexico/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Additional travel document')).toBeInTheDocument();
    expect(screen.getByText('Benefit document')).toBeInTheDocument();
    expect(screen.getByText('Required combination')).toBeInTheDocument();
    expect(screen.getAllByText(/US B1\/B2 Visitor Visa/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Additional Documents')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Open source/i })[0]).toHaveAttribute(
      'href',
      'https://www.gob.mx/'
    );
    expect(screen.getByText(/Verified 2026-11-27/i)).toBeInTheDocument();

    // 5. Add UAE Legal Residence alongside US Visa -> AE becomes visa_free (residence), MX stays visa_free (docs)
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(
      await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i })
    );

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
      'visa_free'
    );
    expect(screen.getByText(/\+8 via AE/)).toBeInTheDocument();
    expect(screen.getByText(/\+\d+ via docs/)).toBeInTheDocument();

    // 6. Remove the US visa -> reverts cleanly to IN + AE Phase 3 state
    fireEvent.click(screen.getByRole('button', { name: /Remove US B1\/B2 Visitor Visa/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
        'unknown'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_free'
    );
    expect(legend).toHaveTextContent(/Visa-free\s*30/);
    expect(legend).toHaveTextContent(/On arrival\s*14/);
  });

  it('handles hover tooltip and microstate click selection', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    mockMapControl.emit(`mousemove:${COUNTRIES_FILL_LAYER_ID}`, {
      features: [{ properties: { countryCode: 'JP' }, id: 'JP' }],
      originalEvent: { clientX: 200, clientY: 180 },
    });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Japan');
    });

    mockMapControl.emit(`mouseleave:${COUNTRIES_FILL_LAYER_ID}`);
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([
      { properties: { countryCode: 'SG' }, id: 'SG' },
    ]);
    mockMapControl.emit(`click:${MICROSTATES_CIRCLE_LAYER_ID}`, {
      point: { x: 100, y: 100 },
      features: [{ properties: { countryCode: 'SG' }, id: 'SG' }],
    });

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Singapore/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Close country details/i }));
    await waitFor(() => {
      expect(
        screen.queryByRole('complementary', { name: /Details for Singapore/i })
      ).not.toBeInTheDocument();
    });
  });

  it('supports destination country search and flies to selected country', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    const searchInput = screen.getByLabelText('Search destination country');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'XK' } });

    const optionBtn = await screen.findByRole('button', { name: /Kosovo/i });
    fireEvent.mouseDown(optionBtn);

    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: /Details for Kosovo/i })).toBeInTheDocument();
    });
    expect(mockMapControl.fitBounds).toHaveBeenCalled();
  });

  it('supports legend filtering in isolated visual test mode and responsive mobile controls', async () => {
    render(
      <App
        initialGeoData={geoData}
        eligibilityEngine={createFilesystemEngine()}
        enableVisualTestMode={true}
      />
    );
    mockMapControl.emit('load');

    fireEvent.click(screen.getByRole('switch'));
    const visaFreeBtn = screen.getByRole('button', { name: /Visa-free/i });
    fireEvent.click(visaFreeBtn);

    expect(visaFreeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Clear filter/i })).toBeInTheDocument();

    const mobileTrigger = screen.getByRole('button', { name: /Select passport/i });
    fireEvent.click(mobileTrigger);
    expect(screen.getByRole('dialog', { name: /Travel profile configuration/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close travel profile/i }));
    expect(
      screen.queryByRole('dialog', { name: /Travel profile configuration/i })
    ).not.toBeInTheDocument();
  });

  it('displays graceful error UI when MapLibre emits a rendering error or rule validation fails', async () => {
    const brokenRepo = new PassportRuleRepository({
      loader: async () => ({ invalid: 'schema' }),
    });
    render(
      <App
        initialGeoData={geoData}
        eligibilityEngine={new EligibilityEngine(brokenRepo)}
      />
    );
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'US' } });
    const usBtn = await screen.findByRole('button', {
      name: /United States of America/i,
    });
    fireEvent.click(usBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid passport rule bundle/i);
    });

    mockMapControl.emit('error', { error: new Error('WebGL context lost') });
    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      expect(alerts.some((el) => /WebGL context lost/i.test(el.textContent ?? ''))).toBe(true);
    });
  });
});
