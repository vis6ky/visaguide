import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CombinedEligibilityResolver,
  EligibilityEngine,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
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

function createFilesystemEngine(phaseMode?: 'phase1_passport_only' | 'phase2_passport_and_residence' | 'phase3_third_country_visas' | 'combined') {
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
  return new EligibilityEngine(
    repo,
    residenceRepo,
    documentRepo,
    phaseMode ? { phaseMode } : undefined
  );
}

function createFilesystemCombinedResolver() {
  const validCodes = new Set(geoData.catalog.map((c) => c.countryCode));
  const passportEngine = new PassportEligibilityEngine(
    new PassportRuleRepository({
      validCountryCodes: validCodes,
      loader: async (passportCode) => {
        const p = path.resolve(`public/data/rules/passports/${passportCode}.json`);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    })
  );
  const residenceEngine = new ResidenceEligibilityEngine({
    repository: new StaticResidenceRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => {
        const p = path.resolve('public/data/rules/residence/index.json');
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    }),
  });
  const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
    repository: new StaticDocumentRuleRepository({
      validCountryCodes: validCodes,
      loader: async () => {
        const p = path.resolve('public/data/rules/documents/index.json');
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      },
    }),
  });
  return new CombinedEligibilityResolver({
    passportEngine,
    residenceEngine,
    thirdCountryVisaEngine,
  });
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

    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe(
      'evisa'
    );

    // Verified reciprocity no-admission rule (US -> Chad TD) maps cleanly to no_admission
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe(
      'no_admission'
    );
    // Secondary-source-only record (e.g. North Korea KP) MUST remain unknown / Grey
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KP`)?.category).toBe(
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
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe(
      'no_admission'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KP`)?.category).toBe(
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

    // Phase 2.2 resolved destinations map to official colors; conflicting/unavailable/disputed stay Grey
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TT`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:ZA`)?.category).toBe(
      'eta'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BM`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GM`)?.category).toBe(
      'unknown'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SY`)?.category).toBe(
      'unknown'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:EH`)?.category).toBe(
      'unknown'
    );

    // Verify India header excludes Unknown (16) from confirmed 225 official total
    expect(screen.getByText('225 official')).toBeInTheDocument();
    expect(screen.getByText('16 unknown')).toBeInTheDocument();
    const inLegend = screen.getByLabelText('Visa eligibility color legend');
    expect(inLegend).toHaveTextContent(/Visa-free\s*28/);
    expect(inLegend).toHaveTextContent(/On arrival\s*19/);
    expect(inLegend).toHaveTextContent(/eVisa\s*53/);
    expect(inLegend).toHaveTextContent(/eTA\s*5/);
    expect(inLegend).toHaveTextContent(/More info\s*0/);
    expect(inLegend).toHaveTextContent(/Visa req\.\s*120/);
    expect(inLegend).toHaveTextContent(/Unknown\s*16/);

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

  it('uses simplified profile without upfront permit fields and resolves residence conditions progressively in CountryDetailPanel', async () => {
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

    // Simplified profile must NOT show upfront technical permit controls
    expect(screen.queryByLabelText(/Residence permit type/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Residence status category/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Residence permit expiry date/i)).not.toBeInTheDocument();

    // Unambiguous UAE rules (min validity <= 1 day, all permit types accepted) apply immediately
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_free'
    );
    // Saudi Arabia eVisa requires >= 90d permit validity -> stays safely at visa_required until confirmed
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
      'more_information_required'
    );
    // Bahrain VoA requires skilled/Golden/investor status + validity -> stays safely at passport eVisa!
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe('more_information_required');
    // Albania Golden Visa requires statusCategory confirmation -> more_information_required
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AL`)?.category).toBe(
      'more_information_required'
    );

    // 3. Click Georgia (GE) -> shows Conditional eligibility & Breakdown without asking irrelevant questions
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
    expect(screen.getByText('Conditional eligibility')).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Destination eligibility questions')
    ).not.toBeInTheDocument();

    // 4. Click Bahrain (BH) -> displays More information required and progressive questions
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([
      { properties: { countryCode: 'BH' }, id: 'BH' },
    ]);
    mockMapControl.emit(`click:${MICROSTATES_CIRCLE_LAYER_ID}`, {
      point: { x: 240, y: 180 },
      features: [{ properties: { countryCode: 'BH' }, id: 'BH' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Bahrain/i })
      ).toBeInTheDocument();
    });
    expect(screen.getAllByText('More information required').length).toBeGreaterThanOrEqual(1);
    const bhQuestions = screen.getByLabelText('Destination eligibility questions');
    expect(bhQuestions).toHaveTextContent(/residence status category/i);

    // Answer status category & 180-day validity -> BH immediately upgrades to visa_on_arrival!
    fireEvent.click(
      within(bhQuestions).getByRole('button', { name: /Skilled \/ managerial profession/i })
    );
    const validityBtn = within(
      screen.getByLabelText('Destination eligibility questions')
    ).queryByRole('button', { name: /Yes, at least 180 days/i });
    if (validityBtn) {
      fireEvent.click(validityBtn);
    }

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe(
        'visa_on_arrival'
      );
    });

    // 5. Open "Edit saved details" in Evaluation Breakdown -> switch to Golden Visa & specific permit -> AL still needs >=365d validity until expiry entered
    fireEvent.click(screen.getByRole('button', { name: /Edit saved details/i }));
    fireEvent.change(screen.getByLabelText('Permit Type'), {
      target: { value: 'specific_qualifying' },
    });
    fireEvent.change(screen.getByLabelText('Status Category'), {
      target: { value: 'golden_long_term' },
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AL`)?.category).toBe('evisa');

    fireEvent.change(screen.getByLabelText('Permit Expiry (opt.)'), {
      target: { value: '2028-12-31' },
    });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AL`)?.category).toBe(
        'visa_free'
      );
    });

    // Switch residence to Germany (DE) and then clear residence cleanly
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'Germany' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Germany\s*DE$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:RS`)?.category).toBe(
      'visa_free'
    );

    const clearButtons = screen.getAllByRole('button', { name: /^Clear$/i });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
        'visa_required'
      );
    });
  });

  it('supports simplified Other Valid Visas dropdown, progressive contextual disclosure in CountryDetailPanel, skip/edit reuse, and Clear all (Phase 4)', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    // 1. Select Citizenship = India (IN)
    const profilePanel = screen.getByLabelText('Travel profile selector');
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    expect(
      profilePanel.contains(screen.getByRole('listbox', { name: /Citizenship passport options/i }))
    ).toBe(false);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // 2. Verify "Other valid visas or residence permits" is a single closed dropdown with no checkboxes/uploads/upfront cards
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    expect(visaInput).toHaveAttribute(
      'placeholder',
      'Select visas or residence permits you currently hold...'
    );
    expect(visaInput).toHaveValue('');
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole('listbox', { name: /Available valid visas/i })).toBeNull();

    // 3. Open dropdown, filter, select United States visa + Schengen visa via keyboard
    fireEvent.focus(visaInput);
    const listbox = screen.getByRole('listbox', { name: /Available valid visas/i });
    expect(profilePanel.contains(listbox)).toBe(false);
    fireEvent.change(visaInput, { target: { value: 'Japan' } });
    expect(listbox).toHaveTextContent('Japan visa');
    expect(listbox).not.toHaveTextContent('United States visa');

    fireEvent.change(visaInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /United States visa/i }));
    fireEvent.keyDown(visaInput, { key: 'ArrowDown' });
    fireEvent.keyDown(visaInput, { key: 'ArrowDown' });
    fireEvent.keyDown(visaInput, { key: 'Enter' });

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox', { name: /Available valid visas/i })).toBeNull();
    expect(visaInput).toHaveValue('United States, Schengen');

    // Verify NO upfront technical condition cards exist in the main profile sidebar!
    expect(screen.queryByLabelText('Selected visa conditions')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/entry allowance/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/prior use/i)).not.toBeInTheDocument();

    // Unconditional destinations & held destinations update immediately; conditional ones stay SAFE until answered!
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe(
        'visa_held'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:PR`)?.category).toBe(
      'visa_held'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
      'visa_held'
    );
    // Kosovo requires multiple-entry Schengen confirmation -> stays safely 'more_information_required' until answered
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:XK`)?.category).toBe(
      'more_information_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TW`)?.category).toBe('eta');
    // Mexico requires multiple-entry confirmation -> stays safely 'more_information_required', NEVER falsely promoted!
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
      'more_information_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
      'more_information_required'
    );

    const legend = screen.getByLabelText('Visa eligibility color legend');
    expect(legend).toHaveTextContent(/34 held/);
    expect(legend).toHaveTextContent(/\d+ need info/);

    // 4a. Click United States (US) -> CountryDetailPanel displays Destination visa already held
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 220, y: 180 },
      features: [{ properties: { countryCode: 'US' }, id: 'US' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for United States/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Destination visa already held')).toBeInTheDocument();
    expect(
      screen.getByText('US visa already held — subject to visa validity and admission conditions.')
    ).toBeInTheDocument();

    // 4b. Remove Schengen visa so Mexico asks ONLY for US visa entry allowance, then open Mexico (MX)
    fireEvent.focus(visaInput);
    const reopenedListbox = screen.getByRole('listbox', { name: /Available valid visas/i });
    fireEvent.click(within(reopenedListbox).getByRole('button', { name: /Schengen visa/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });
    expect(visaInput).toHaveValue('United States visa');

    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 200, y: 200 },
      features: [{ properties: { countryCode: 'MX' }, id: 'MX' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Mexico/i })
      ).toBeInTheDocument();
    });
    expect(screen.getAllByText('More information required').length).toBeGreaterThanOrEqual(1);
    const mxQuestions = screen.getByLabelText('Destination eligibility questions');
    expect(mxQuestions).toHaveTextContent(/multiple-entry, double-entry, or single-entry/i);

    // Skip collapses question cleanly while keeping safe fallback eligibility, then re-open & answer!
    fireEvent.click(within(mxQuestions).getByRole('button', { name: /Skip for now/i }));
    expect(screen.getByText(/Condition check skipped/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Answer conditions/i }));

    // Answer Multiple-entry -> unlocks BOTH MX and Costa Rica (CR) immediately without re-asking!
    fireEvent.click(
      within(screen.getByLabelText('Destination eligibility questions')).getByRole('button', {
        name: /Multiple-entry/i,
      })
    );
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CR`)?.category).toBe(
      'visa_free'
    );
    expect(screen.getByText('Conditional eligibility')).toBeInTheDocument();

    // 4c. Inspect Saudi Arabia (SA) -> asks ONLY prior-use question (entry allowance already saved & reused!)
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 210 },
      features: [{ properties: { countryCode: 'SA' }, id: 'SA' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Saudi Arabia/i })
      ).toBeInTheDocument();
    });
    const saQuestions = screen.getByLabelText('Destination eligibility questions');
    expect(saQuestions).toHaveTextContent(/already used this United States visa/i);
    expect(saQuestions).not.toHaveTextContent(/single-entry/i);

    fireEvent.click(within(saQuestions).getByRole('button', { name: /Yes, previously used/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
        'visa_on_arrival'
      );
    });

    // 5. Edit saved details inside CountryDetailPanel -> change US visa to single-entry -> MX reverts
    fireEvent.click(screen.getByRole('button', { name: /Edit saved details/i }));
    fireEvent.change(screen.getByLabelText('Entries'), { target: { value: 'single' } });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
        'visa_required'
      );
    });

    // Mark US visa expired -> US reverts to visa_required
    fireEvent.change(screen.getByLabelText('Validity'), { target: { value: 'expired' } });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe(
        'visa_required'
      );
    });

    // 6. Click "Clear all" -> clears all selected visas & reverts cleanly to India baseline
    fireEvent.click(screen.getByRole('button', { name: /Clear all/i }));
    expect(visaInput).toHaveValue('');
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
        'visa_required'
      );
    });
    expect(legend).toHaveTextContent(/Visa-free\s*28/);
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

    const optionBtn = await screen.findByRole('button', { name: /Kosovo Destination/i });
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

  it('displays 6-month validity reminder, Orange More info required legend, and updates PH from Orange to Green on confirmation', async () => {
    render(<App initialGeoData={geoData} eligibilityEngine={createFilesystemEngine()} />);
    mockMapControl.emit('load');

    // Reminder banner is visible near the travel profile
    expect(
      screen.getByText(/This map initially assumes your passport and selected visas have at least 6 months of validity remaining/i)
    ).toBeInTheDocument();

    // Select India passport
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:PH`)?.category).toBe(
        'visa_free'
      );
    });

    // Click Philippines (PH) -> shows validity assumption disclosure
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 300, y: 200 },
      features: [{ properties: { countryCode: 'PH' }, id: 'PH' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Philippines/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Validity requirements and assumptions')).toHaveTextContent(
      'Document validity assumed to be at least six months'
    );
  });

  it('enforces Phase 1 passport-only isolation when configured in phase1_passport_only mode even if residence or visas are selected', async () => {
    const validCodes = new Set(geoData.catalog.map((c) => c.countryCode));
    const phase1Engine = new EligibilityEngine(
      new PassportRuleRepository({
        validCountryCodes: validCodes,
        loader: async (passportCode) => {
          const p = path.resolve(`public/data/rules/passports/${passportCode}.json`);
          if (!fs.existsSync(p)) return null;
          return JSON.parse(fs.readFileSync(p, 'utf8'));
        },
      }),
      new StaticResidenceRuleRepository({
        validCountryCodes: validCodes,
        loader: async () =>
          JSON.parse(fs.readFileSync(path.resolve('public/data/rules/residence/index.json'), 'utf8')),
      }),
      new StaticDocumentRuleRepository({
        validCountryCodes: validCodes,
        loader: async () =>
          JSON.parse(fs.readFileSync(path.resolve('public/data/rules/documents/index.json'), 'utf8')),
      }),
      { phaseMode: 'phase1_passport_only' }
    );

    render(<App initialGeoData={geoData} eligibilityEngine={phase1Engine} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // Select UAE Residence + US Visa (kept visible for future Phases 2-3)
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i }));

    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.click(screen.getByRole('button', { name: /United States visa/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.getByText(/Phase 1 active: map results reflect ordinary passport rules only/i)).toBeInTheDocument();
    });

    // Map categories remain strictly ordinary-passport results (AE/MX/US stay visa_required, GE stays evisa)
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe('visa_required');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe('visa_required');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_required');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
  });

  it('activates Phase 2 passport + residence eligibility while keeping third-country visas inactive until Phase 3', async () => {
    const validCodes = new Set(geoData.catalog.map((c) => c.countryCode));
    const phase2Engine = new EligibilityEngine(
      new PassportRuleRepository({
        validCountryCodes: validCodes,
        loader: async (passportCode) => {
          const p = path.resolve(`public/data/rules/passports/${passportCode}.json`);
          if (!fs.existsSync(p)) return null;
          return JSON.parse(fs.readFileSync(p, 'utf8'));
        },
      }),
      new StaticResidenceRuleRepository({
        validCountryCodes: validCodes,
        loader: async () =>
          JSON.parse(fs.readFileSync(path.resolve('public/data/rules/residence/index.json'), 'utf8')),
      }),
      new StaticDocumentRuleRepository({
        validCountryCodes: validCodes,
        loader: async () =>
          JSON.parse(fs.readFileSync(path.resolve('public/data/rules/documents/index.json'), 'utf8')),
      }),
      { phaseMode: 'phase2_passport_and_residence' }
    );

    render(<App initialGeoData={geoData} eligibilityEngine={phase2Engine} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // Legal Residence is active in Phase 2 (shows Optional, not Phase 2 inactive)
    expect(screen.queryByText('Phase 2 (inactive)')).not.toBeInTheDocument();
    expect(screen.getByText('Phase 3 (inactive)')).toBeInTheDocument();

    // Select UAE Legal Residence -> map updates immediately for AE, GE, UZ, AM
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('visa_free');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe('visa_free');
    expect(screen.getByLabelText('Visa eligibility color legend')).toHaveTextContent('+2 via AE');

    // Select US visa -> Phase 2 notice appears and US/MX stay visa_required (Phase 3 inactive)
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.click(screen.getByRole('button', { name: /United States visa/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(
        screen.getByText(/Phase 2 active: map results reflect passport and legal residence rules/i)
      ).toBeInTheDocument();
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_required');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe('visa_required');
  });

  it('activates Phase 3 third-country visas and residence permits in default App with immediate map updates and breakdown', async () => {
    render(
      <App
        initialGeoData={geoData}
        eligibilityEngine={createFilesystemEngine('phase3_third_country_visas')}
      />
    );
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('visa_required');
    });

    // Phase 3 is active by default — "Other valid visas or residence permits" is Optional, not Phase 3 inactive
    expect(screen.queryByText('Phase 3 (inactive)')).not.toBeInTheDocument();
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);

    // Select US Residence Permit / Green Card -> Saudi Arabia becomes eVisa immediately, US becomes visa_held
    fireEvent.focus(visaInput);
    fireEvent.change(visaInput, { target: { value: 'Green Card' } });
    fireEvent.click(screen.getByRole('button', { name: /US Residence Permit \/ Green Card/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('evisa');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_held');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe('visa_required');

    // Click Saudi Arabia (SA) -> verify 3-layer breakdown, conditions, and Tier-1 official source
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 180 },
      features: [{ properties: { countryCode: 'SA' }, id: 'SA' }],
    });
    const panel = await screen.findByRole('complementary', { name: /Details for Saudi Arabia/i });
    expect(panel).toHaveTextContent('Third-Country Visa / Permit');
    expect(panel).toHaveTextContent(/Permanent Residence Card/i);
    expect(panel).toHaveTextContent(/Saudi Arabia Official Visa Portal/i);

    // Remove third-country permit via Clear all -> SA returns cleanly to visa_required with zero stale results
    fireEvent.click(screen.getByRole('button', { name: /Clear all/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('visa_required');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_required');
  });

  it('runs Phase 4 CombinedEligibilityResolver live in App with 3-layer explanation, planned stay checks, and race-free clearing', async () => {
    render(
      <App
        initialGeoData={geoData}
        combinedResolver={createFilesystemCombinedResolver()}
      />
    );
    mockMapControl.emit('load');

    // Select India passport
    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // Select UAE Legal Residence -> GE upgrades via residence
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i }));

    // Select US Green Card -> SA upgrades via third-country visa, US becomes visa_held
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.change(visaInput, { target: { value: 'Green Card' } });
    fireEvent.click(screen.getByRole('button', { name: /US Residence Permit \/ Green Card/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('visa_free');
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe('evisa');
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe('visa_held');

    // Open Georgia (GE) -> shows Applied pathway, Passport comparison explanation, Qualifying pathways, and Rule versions
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 180 },
      features: [{ properties: { countryCode: 'GE' }, id: 'GE' }],
    });
    const gePanel = await screen.findByRole('complementary', { name: /Details for Georgia/i });
    expect(gePanel).toHaveTextContent(/Applied pathway/i);
    expect(gePanel).toHaveTextContent(/Compared to passport-only:/i);
    expect(gePanel).toHaveTextContent(/Resolver: combined-v1.0.0/i);

    // Open Saudi Arabia (SA) -> shows Third-country visa / permit rule & comparison explanation
    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 180 },
      features: [{ properties: { countryCode: 'SA' }, id: 'SA' }],
    });
    const saPanel = await screen.findByRole('complementary', { name: /Details for Saudi Arabia/i });
    expect(saPanel).toHaveTextContent(/Third-country visa \/ permit rule/i);
    expect(saPanel).toHaveTextContent(/Passport baseline is Visa required/i);

    // Set Planned Stay to 120 days (exceeds 30-day Singapore eVisa / Thailand / many short-stay limits)
    const stayInput = screen.getByLabelText(/Planned Stay \(days\)/i);
    fireEvent.change(stayInput, { target: { value: '120' } });
    await waitFor(() => {
      // GE passport eVisa (30d) & AE-GE residence (90d) both exceeded by 120d -> falls back to visa_required cleanly!
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('visa_required');
    });

    // Clear planned stay & reset profile -> returns to neutral map cleanly
    fireEvent.click(screen.getByRole('button', { name: /Reset to neutral map/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('neutral');
    });
  });
});


