import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import type { GeoJSON } from 'geojson';
import {
  CATEGORY_META_MAP,
  NEUTRAL_BASE_COLOR,
  NEUTRAL_HOVER_COLOR,
} from './colorScale';

export const COUNTRIES_SOURCE_ID = 'countries';
export const MICROSTATES_SOURCE_ID = 'microstates';

export const COUNTRIES_FILL_LAYER_ID = 'countries-fill';
export const COUNTRIES_LINE_LAYER_ID = 'countries-line';
export const COUNTRIES_SELECTED_LAYER_ID = 'countries-selected-line';
export const MICROSTATES_CIRCLE_LAYER_ID = 'microstates-circle';

function buildFillColorExpression(): ExpressionSpecification {
  return [
    'case',
    ['boolean', ['feature-state', 'hover'], false],
    [
      'match',
      ['feature-state', 'category'],
      'visa_free',
      CATEGORY_META_MAP.visa_free.hoverColor,
      'visa_held',
      CATEGORY_META_MAP.visa_held.hoverColor,
      'visa_on_arrival',
      CATEGORY_META_MAP.visa_on_arrival.hoverColor,
      'evisa',
      CATEGORY_META_MAP.evisa.hoverColor,
      'eta',
      CATEGORY_META_MAP.eta.hoverColor,
      'more_information_required',
      CATEGORY_META_MAP.more_information_required.hoverColor,
      'visa_required',
      CATEGORY_META_MAP.visa_required.hoverColor,
      'no_admission',
      CATEGORY_META_MAP.no_admission.hoverColor,
      'unknown',
      CATEGORY_META_MAP.unknown.hoverColor,
      NEUTRAL_HOVER_COLOR,
    ],
    [
      'match',
      ['feature-state', 'category'],
      'visa_free',
      CATEGORY_META_MAP.visa_free.color,
      'visa_held',
      CATEGORY_META_MAP.visa_held.color,
      'visa_on_arrival',
      CATEGORY_META_MAP.visa_on_arrival.color,
      'evisa',
      CATEGORY_META_MAP.evisa.color,
      'eta',
      CATEGORY_META_MAP.eta.color,
      'more_information_required',
      CATEGORY_META_MAP.more_information_required.color,
      'visa_required',
      CATEGORY_META_MAP.visa_required.color,
      'no_admission',
      CATEGORY_META_MAP.no_admission.color,
      'unknown',
      CATEGORY_META_MAP.unknown.color,
      NEUTRAL_BASE_COLOR,
    ],
  ];
}

function buildFillOpacityExpression(): ExpressionSpecification {
  return [
    'case',
    ['boolean', ['feature-state', 'dimmed'], false],
    0.18,
    ['boolean', ['feature-state', 'selected'], false],
    0.95,
    ['boolean', ['feature-state', 'hover'], false],
    0.92,
    0.85,
  ];
}

/**
 * Self-contained MapLibre style specification requiring zero external tile providers or API keys.
 */
export function buildMapStyle(
  countriesData: GeoJSON,
  microstatesData: GeoJSON
): StyleSpecification {
  const fillColor = buildFillColorExpression() as unknown as string;
  const fillOpacity = buildFillOpacityExpression() as unknown as number;

  return {
    version: 8,
    name: 'Global Visa Eligibility Map',
    sky: {
      'sky-color': '#0b1220',
      'sky-horizon-blend': 0.4,
      'horizon-color': '#0f172a',
      'atmosphere-blend': 0.65,
    },
    sources: {
      [COUNTRIES_SOURCE_ID]: {
        type: 'geojson',
        data: countriesData,
        promoteId: 'countryCode',
      },
      [MICROSTATES_SOURCE_ID]: {
        type: 'geojson',
        data: microstatesData,
        promoteId: 'countryCode',
      },
    },
    layers: [
      {
        id: 'ocean-background',
        type: 'background',
        paint: {
          'background-color': '#0b1220',
        },
      },
      {
        id: COUNTRIES_FILL_LAYER_ID,
        type: 'fill',
        source: COUNTRIES_SOURCE_ID,
        paint: {
          'fill-color': fillColor,
          'fill-opacity': fillOpacity,
          'fill-antialias': true,
        },
      },
      {
        id: COUNTRIES_LINE_LAYER_ID,
        type: 'line',
        source: COUNTRIES_SOURCE_ID,
        paint: {
          'line-color': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            '#F8FAFC',
            '#1E293B',
          ],
          'line-width': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            1.6,
            0.7,
          ],
          'line-opacity': 0.85,
        },
      },
      {
        id: COUNTRIES_SELECTED_LAYER_ID,
        type: 'line',
        source: COUNTRIES_SOURCE_ID,
        paint: {
          'line-color': '#FFFFFF',
          'line-width': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            2.4,
            0,
          ],
          'line-opacity': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            1,
            0,
          ],
        },
      },
      {
        id: MICROSTATES_CIRCLE_LAYER_ID,
        type: 'circle',
        source: MICROSTATES_SOURCE_ID,
        maxzoom: 6.5,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1,
            3.5,
            3,
            5,
            5.5,
            6.5,
          ],
          'circle-color': fillColor,
          'circle-opacity': [
            'case',
            ['boolean', ['feature-state', 'dimmed'], false],
            0.2,
            0.92,
          ],
          'circle-stroke-color': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            '#FFFFFF',
            ['boolean', ['feature-state', 'hover'], false],
            '#F8FAFC',
            '#0F172A',
          ],
          'circle-stroke-width': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            2.2,
            ['boolean', ['feature-state', 'hover'], false],
            1.6,
            1,
          ],
        },
      },
    ],
  };
}
