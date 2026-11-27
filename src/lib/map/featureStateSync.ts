import type {
  CountryVisualState,
  EligibilityCategory,
  MapPerformanceSample,
} from '../../types/map';
import type { NormalizedCountryProperties } from '../geo/normalizeCountry';
import { COUNTRIES_SOURCE_ID, MICROSTATES_SOURCE_ID } from './mapStyle';

export interface FeatureStateTargetMap {
  setFeatureState(
    feature: { source: string; id: string | number },
    state: Record<string, unknown>
  ): void;
}

export function syncMapVisualStates(
  map: FeatureStateTargetMap,
  countries: NormalizedCountryProperties[],
  visualStates: Map<string, CountryVisualState>,
  options: {
    selectedCode: string | null;
    hoveredCode: string | null;
    activeFilterCategory: EligibilityCategory | null;
  }
): MapPerformanceSample {
  const start = performance.now();
  let updatedFeatureCount = 0;

  for (const country of countries) {
    const code = country.countryCode;
    const state = visualStates.get(code);
    const category = state?.category ?? 'neutral';

    const dimmed =
      options.activeFilterCategory !== null &&
      (category === 'neutral'
        ? options.activeFilterCategory !== 'unknown'
        : category !== options.activeFilterCategory);

    const payload = {
      category,
      selected: options.selectedCode === code,
      hover: options.hoveredCode === code,
      dimmed,
    };

    map.setFeatureState({ source: COUNTRIES_SOURCE_ID, id: code }, payload);
    updatedFeatureCount += 1;

    if (country.isMicrostate) {
      map.setFeatureState({ source: MICROSTATES_SOURCE_ID, id: code }, payload);
      updatedFeatureCount += 1;
    }
  }

  const recolorDurationMs = Number((performance.now() - start).toFixed(3));
  return {
    recolorDurationMs,
    updatedFeatureCount,
    timestamp: Date.now(),
  };
}
