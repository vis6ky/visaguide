import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGeospatialData } from '../src/lib/geo/loadBoundaries';
import {
  COUNTRIES_FILL_LAYER_ID,
  COUNTRIES_SOURCE_ID,
  MICROSTATES_CIRCLE_LAYER_ID,
  MICROSTATES_SOURCE_ID,
} from '../src/lib/map/mapStyle';
import { MockStatefulApiClient } from './helpers/mockApiClient';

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

import App from '../src/App';

const PUBLIC_DATA_DIR = path.resolve(import.meta.dirname, '..', 'public', 'data');
const countriesGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'microstates.geo.json'), 'utf8')
);
const catalogJson = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.catalog.json'), 'utf8')
);
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);

describe('Standalone Frontend App Integration over VisaguideApiClient', () => {
  beforeEach(() => {
    mockMapControl.listeners.clear();
    mockMapControl.featureStates.clear();
    mockMapControl.projection = 'mercator';
    vi.clearAllMocks();
  });

  it('starts with neutral Grey world map, no preselected passport, and hides visual test overlay in production', () => {
    const mockApi = new MockStatefulApiClient();
    render(<App initialGeoData={geoData} apiClient={mockApi} />);
    mockMapControl.emit('load');

    expect(mockMapControl.setProjection).toHaveBeenCalledWith({ type: 'mercator' });
    expect(screen.getByPlaceholderText('Select citizenship country...')).toHaveValue('');
    expect(screen.getByText(/Select a passport to begin/i)).toBeInTheDocument();
    expect(screen.queryByText(/Visual Test Overlay/i)).not.toBeInTheDocument();
    expect(mockMapControl.featureStates.get('countries:JP')?.category).toBe('neutral');
  });

  it('evaluates citizenship rules via API, updates polygons & microstates, keeps unverified Grey, and switches passports cleanly without stale state', async () => {
    const mockApi = new MockStatefulApiClient();
    render(<App initialGeoData={geoData} apiClient={mockApi} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'US' } });
    fireEvent.click(await screen.findByRole('button', { name: /United States of America/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JP`)?.category).toBe(
        'visa_free'
      );
    });

    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GB`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IN`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:ID`)?.category).toBe(
      'visa_on_arrival'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:SG`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:BR`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe(
      'no_admission'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KP`)?.category).toBe('unknown');

    const renderableCount = geoData.catalog.filter((c) => c.countryCode !== 'AQ').length;
    const legendButtons = screen
      .getByLabelText('Visa eligibility color legend')
      .querySelectorAll('button[aria-pressed]');
    const sumCounts = Array.from(legendButtons).reduce((acc, btn) => {
      const nums = btn.textContent?.match(/(\d+)$/);
      return acc + (nums ? Number(nums[1]) : 0);
    }, 0);
    expect(sumCounts).toBe(renderableCount);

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

    // Switch to Globe projection -> state persists
    fireEvent.click(screen.getByRole('button', { name: /Globe/i }));
    expect(mockMapControl.setProjection).toHaveBeenCalledWith({ type: 'globe' });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:IN`)?.category).toBe('evisa');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe(
      'no_admission'
    );

    // Switch to India (IN)
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:PH`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JP`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:AE`)?.category).toBe(
      'visa_required'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:HK`)?.category).toBe('eta');
    expect(screen.getByText('225 official')).toBeInTheDocument();
    expect(screen.getByText('16 unknown')).toBeInTheDocument();

    // Switch to UAE (AE) -> updates immediately & KP Tier-3 candidate never promoted
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:CN`)?.category).toBe(
      'visa_free'
    );
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GB`)?.category).toBe('eta');
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
      'more_information_required'
    );
    expect(screen.getByLabelText('Visa eligibility color legend')).toHaveTextContent(
      /37 Grey destinations reflect unverified, conflicting, or unavailable official rules/i
    );

    // Switch to Germany (DE) & Singapore (SG) -> immediate re-evaluation
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'Germany' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Germany\s*DE$/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:FR`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:RU`)?.category).toBe('evisa');

    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'Singapore' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Singapore\s*SG$/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:KH`)?.category).toBe(
        'visa_free'
      );
    });

    // Switch back to US and open KP Tier-3 disclaimer
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'United States' } });
    fireEvent.click(await screen.findByRole('button', { name: /United States of America\s*US$/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:TD`)?.category).toBe(
        'no_admission'
      );
    });

    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 200 },
      features: [{ properties: { countryCode: 'KP' }, id: 'KP' }],
    });
    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for North Korea/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.getByLabelText('Unverified Tier 3 research candidate')
    ).toHaveTextContent(/Not Official — Cannot Authorize Entry/i);
  });

  it('uses simplified profile without upfront permit fields and resolves residence & document conditions progressively in CountryDetailPanel', async () => {
    const mockApi = new MockStatefulApiClient();
    render(<App initialGeoData={geoData} apiClient={mockApi} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // Legal Residence = AE -> no upfront permit selects
    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(
      await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i })
    );

    expect(screen.queryByLabelText(/Residence permit type/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Residence status category/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_free'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
      'more_information_required'
    );
    expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe(
      'more_information_required'
    );

    // Click Bahrain (BH) -> answer status & validity progressively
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
    const bhQuestions = screen.getByLabelText('Destination eligibility questions');
    fireEvent.click(
      within(bhQuestions).getByRole('button', { name: /Skilled \/ managerial profession/i })
    );
    const validityBtn = await within(
      screen.getByLabelText('Destination eligibility questions')
    ).findByRole('button', { name: /Yes, at least 180 days/i });
    fireEvent.click(validityBtn);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${MICROSTATES_SOURCE_ID}:BH`)?.category).toBe(
        'visa_on_arrival'
      );
    });

    // Clear residence before third-country visa progressive test
    const clearButtons = screen.getAllByRole('button', { name: /^Clear$/i });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    // Select US visa -> MX asks entry allowance -> Skip & re-open & answer Multiple-entry -> unlocks MX & CR
    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.click(screen.getByRole('button', { name: /United States visa/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe(
        'visa_held'
      );
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:MX`)?.category).toBe(
      'more_information_required'
    );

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

    const mxQuestions = screen.getByLabelText('Destination eligibility questions');
    fireEvent.click(within(mxQuestions).getByRole('button', { name: /Skip for now/i }));
    expect(screen.getByText(/Condition check skipped/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Answer conditions/i }));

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

    // Clear all resets visas cleanly
    fireEvent.click(screen.getByRole('button', { name: /Clear all/i }));
    expect(visaInput).toHaveValue('');
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:US`)?.category).toBe(
        'visa_required'
      );
    });
  });

  it('handles hover tooltip, microstate selection, country search flyTo, visual test mode, and mobile drawer', async () => {
    const mockApi = new MockStatefulApiClient();
    render(
      <App initialGeoData={geoData} apiClient={mockApi} enableVisualTestMode={true} />
    );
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

    const searchInput = screen.getByLabelText('Search destination country');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'XK' } });
    const optionBtn = await screen.findByRole('button', { name: /Kosovo Destination/i });
    fireEvent.mouseDown(optionBtn);

    await waitFor(() => {
      expect(
        screen.getByRole('complementary', { name: /Details for Kosovo/i })
      ).toBeInTheDocument();
    });
    expect(mockMapControl.fitBounds).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('switch'));
    const visaFreeBtn = screen.getByRole('button', { name: /Visa-free/i });
    fireEvent.click(visaFreeBtn);
    expect(visaFreeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Clear filter/i })).toBeInTheDocument();

    const mobileTrigger = screen.getByRole('button', { name: /Select passport/i });
    fireEvent.click(mobileTrigger);
    expect(
      screen.getByRole('dialog', { name: /Travel profile configuration/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close travel profile/i }));
    expect(
      screen.queryByRole('dialog', { name: /Travel profile configuration/i })
    ).not.toBeInTheDocument();
  });

  it('displays graceful error UI & Retry button when API fails, and handles MapLibre WebGL error alerts', async () => {
    const mockApi = new MockStatefulApiClient({ failPassportCodes: ['US'] });
    render(<App initialGeoData={geoData} apiClient={mockApi} />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'US' } });
    fireEvent.click(await screen.findByRole('button', { name: /United States of America/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid passport rule bundle/i);
    });

    // Clear failure condition and click Retry -> recovers cleanly
    mockApi.failPassportCodes.clear();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:JP`)?.category).toBe(
        'visa_free'
      );
    });

    mockMapControl.emit('error', { error: new Error('WebGL context lost') });
    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      expect(alerts.some((el) => /WebGL context lost/i.test(el.textContent ?? ''))).toBe(true);
    });
  });

  it('enforces Phase 1, Phase 2, Phase 3, and Phase 4 phaseMode banners, plannedStayDays checks, and Reset to neutral map', async () => {
    const mockApi = new MockStatefulApiClient();

    // 1. Phase 1 isolation banner
    const { unmount } = render(
      <App initialGeoData={geoData} apiClient={mockApi} phaseMode="phase1_passport_only" />
    );
    mockMapControl.emit('load');
    const c1 = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(c1);
    fireEvent.change(c1, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });
    const r1 = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(r1);
    fireEvent.change(r1, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Phase 1 active: map results reflect ordinary passport rules only/i)
      ).toBeInTheDocument();
    });
    expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    unmount();

    // 2. Phase 4 Combined mode -> 3 layers + plannedStayDays check + Reset to neutral map
    render(<App initialGeoData={geoData} apiClient={mockApi} phaseMode="combined" />);
    mockMapControl.emit('load');

    const citizenshipInput = screen.getByLabelText(/Citizenship \/ Passport/i);
    fireEvent.focus(citizenshipInput);
    fireEvent.change(citizenshipInput, { target: { value: 'India' } });
    fireEvent.click(await screen.findByRole('button', { name: /^India\s*IN$/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe('evisa');
    });

    const residenceInput = screen.getByLabelText(/^Legal Residence$/i);
    fireEvent.focus(residenceInput);
    fireEvent.change(residenceInput, { target: { value: 'United Arab Emirates' } });
    fireEvent.click(
      await screen.findByRole('button', { name: /United Arab Emirates\s*AE$/i })
    );

    const visaInput = screen.getByLabelText(/Other valid visas or residence permits/i);
    fireEvent.focus(visaInput);
    fireEvent.change(visaInput, { target: { value: 'Green Card' } });
    fireEvent.click(screen.getByRole('button', { name: /US Residence Permit \/ Green Card/i }));
    fireEvent.keyDown(visaInput, { key: 'Escape' });

    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_free'
      );
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:SA`)?.category).toBe(
        'evisa'
      );
    });

    mockMapControl.queryRenderedFeatures.mockReturnValueOnce([]);
    mockMapControl.emit(`click:${COUNTRIES_FILL_LAYER_ID}`, {
      point: { x: 260, y: 180 },
      features: [{ properties: { countryCode: 'GE' }, id: 'GE' }],
    });
    const gePanel = await screen.findByRole('complementary', { name: /Details for Georgia/i });
    expect(gePanel).toHaveTextContent(/Applied pathway/i);
    expect(gePanel).toHaveTextContent(/Resolver: combined-v1.0.0/i);

    const stayInput = screen.getByLabelText(/Planned Stay \(days\)/i);
    fireEvent.change(stayInput, { target: { value: '120' } });
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'visa_required'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset to neutral map/i }));
    await waitFor(() => {
      expect(mockMapControl.featureStates.get(`${COUNTRIES_SOURCE_ID}:GE`)?.category).toBe(
        'neutral'
      );
    });
  });
});
