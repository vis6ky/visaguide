import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseGeospatialData } from '../lib/geo/loadBoundaries';
import {
  buildNeutralVisualStates,
  buildSyntheticTestVisualStates,
  computeCategoryCounts,
  ELIGIBILITY_CATEGORIES,
} from '../lib/map/colorScale';
import {
  buildMapStyle,
  COUNTRIES_FILL_LAYER_ID,
  COUNTRIES_SOURCE_ID,
  MICROSTATES_CIRCLE_LAYER_ID,
  MICROSTATES_SOURCE_ID,
} from '../lib/map/mapStyle';
import { syncMapVisualStates, type FeatureStateTargetMap } from '../lib/map/featureStateSync';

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

describe('Map Style, Recoloring & Performance Benchmarking', () => {
  it('builds a self-contained MapLibre style with promoteId and microstate layer', () => {
    const style = buildMapStyle(geoData.countriesGeoJson, geoData.microstatesGeoJson);

    expect(style.version).toBe(8);
    expect((style.sources[COUNTRIES_SOURCE_ID] as { promoteId?: string }).promoteId).toBe(
      'countryCode'
    );
    expect((style.sources[MICROSTATES_SOURCE_ID] as { promoteId?: string }).promoteId).toBe(
      'countryCode'
    );

    const layerIds = style.layers.map((l) => l.id);
    expect(layerIds).toContain(COUNTRIES_FILL_LAYER_ID);
    expect(layerIds).toContain(MICROSTATES_CIRCLE_LAYER_ID);
    expect(ELIGIBILITY_CATEGORIES).toHaveLength(9);
    const fillLayer = style.layers.find((l) => l.id === COUNTRIES_FILL_LAYER_ID) as {
      paint?: { 'fill-color'?: unknown };
    };
    expect(JSON.stringify(fillLayer?.paint?.['fill-color'])).toContain('visa_held');
    expect(JSON.stringify(fillLayer?.paint?.['fill-color'])).toContain('no_admission');
  });

  it('starts in neutral Grey state where unknown/unselected counts match renderable jurisdictions', () => {
    const neutral = buildNeutralVisualStates(geoData.catalog);
    const counts = computeCategoryCounts(geoData.catalog, neutral);

    expect(counts.visa_free).toBe(0);
    expect(counts.visa_held).toBe(0);
    expect(counts.visa_on_arrival).toBe(0);
    expect(counts.evisa).toBe(0);
    expect(counts.eta).toBe(0);
    expect(counts.visa_required).toBe(0);
    expect(counts.no_admission).toBe(0);
    // All non-Antarctica jurisdictions count under unknown/neutral initially
    expect(counts.unknown).toBe(geoData.catalog.filter((c) => c.countryCode !== 'AQ').length);
  });

  it('benchmarks batch country polygon and microstate recoloring within 50ms budget', () => {
    const stateStore = new Map<string, Record<string, unknown>>();
    const mockMap: FeatureStateTargetMap = {
      setFeatureState: vi.fn((target, state) => {
        stateStore.set(`${target.source}:${target.id}`, state);
      }),
    };

    const testStates = buildSyntheticTestVisualStates(geoData.catalog, 'IN');
    const benchmark = syncMapVisualStates(mockMap, geoData.catalog, testStates, {
      selectedCode: 'JP',
      hoveredCode: 'SG',
      activeFilterCategory: 'visa_free',
    });

    expect(benchmark.recolorDurationMs).toBeLessThan(50);
    expect(benchmark.updatedFeatureCount).toBe(
      geoData.catalog.length + geoData.microstatesGeoJson.features.length
    );

    // Selected polygon state
    expect(stateStore.get(`${COUNTRIES_SOURCE_ID}:JP`)?.selected).toBe(true);
    // Microstate marker synchronized with polygon state
    expect(stateStore.get(`${MICROSTATES_SOURCE_ID}:SG`)?.hover).toBe(true);
    expect(stateStore.get(`${COUNTRIES_SOURCE_ID}:SG`)?.hover).toBe(true);
  });
});
