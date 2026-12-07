import type { CategoryCounts, CountryVisualState, EligibilityCategory } from '../../types/map';
import type { NormalizedCountryProperties } from '../geo/normalizeCountry';

export interface CategoryMeta {
  id: EligibilityCategory;
  label: string;
  shortLabel: string;
  color: string;
  hoverColor: string;
  dotTextClass: string;
  symbol: string;
  description: string;
}

export const NEUTRAL_BASE_COLOR = '#475569';
export const NEUTRAL_HOVER_COLOR = '#64748B';

export const ELIGIBILITY_CATEGORIES: readonly CategoryMeta[] = [
  {
    id: 'visa_free',
    label: 'Visa-free',
    shortLabel: 'Visa-free',
    color: '#16A34A',
    hoverColor: '#22C55E',
    dotTextClass: 'text-emerald-600',
    symbol: '✓',
    description: 'Entry permitted without prior visa or authorization',
  },
  {
    id: 'visa_held',
    label: 'Visa held',
    shortLabel: 'Visa held',
    color: '#0D9488',
    hoverColor: '#14B8A6',
    dotTextClass: 'text-teal-600',
    symbol: '★',
    description: 'Valid visa already held for this issuing jurisdiction or covered territory',
  },
  {
    id: 'visa_on_arrival',
    label: 'Visa on arrival',
    shortLabel: 'On arrival',
    color: '#EAB308',
    hoverColor: '#FACC15',
    dotTextClass: 'text-amber-500',
    symbol: '◐',
    description: 'Visa issued at border checkpoint upon arrival',
  },
  {
    id: 'evisa',
    label: 'eVisa',
    shortLabel: 'eVisa',
    color: '#2563EB',
    hoverColor: '#3B82F6',
    dotTextClass: 'text-blue-600',
    symbol: '◈',
    description: 'Electronic visa required online before departure',
  },
  {
    id: 'eta',
    label: 'eTA',
    shortLabel: 'eTA',
    color: '#9333EA',
    hoverColor: '#A855F7',
    dotTextClass: 'text-purple-600',
    symbol: '✦',
    description: 'Electronic Travel Authorization required prior to boarding',
  },
  {
    id: 'more_information_required',
    label: 'More information required',
    shortLabel: 'More info',
    color: '#F97316',
    hoverColor: '#FB923C',
    dotTextClass: 'text-orange-600',
    symbol: '◇',
    description: 'Additional condition or document validity details required before travel',
  },
  {
    id: 'visa_required',
    label: 'Visa required',
    shortLabel: 'Visa req.',
    color: '#DC2626',
    hoverColor: '#EF4444',
    dotTextClass: 'text-red-600',
    symbol: '✕',
    description: 'Embassy or consulate visa required in advance',
  },
  {
    id: 'no_admission',
    label: 'No admission',
    shortLabel: 'No entry',
    color: '#7F1D1D',
    hoverColor: '#991B1B',
    dotTextClass: 'text-rose-900',
    symbol: '⊘',
    description: 'Entry currently prohibited or suspended for ordinary passport holders',
  },
  {
    id: 'unknown',
    label: 'Unknown / unverified',
    shortLabel: 'Unknown',
    color: '#64748B',
    hoverColor: '#94A3B8',
    dotTextClass: 'text-slate-500',
    symbol: '?',
    description: 'Eligibility unavailable, unverified, or no citizenship selected',
  },
] as const;

export const CATEGORY_META_MAP: Record<EligibilityCategory, CategoryMeta> =
  ELIGIBILITY_CATEGORIES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<EligibilityCategory, CategoryMeta>
  );

export function createEmptyCategoryCounts(): CategoryCounts {
  return {
    visa_free: 0,
    visa_held: 0,
    visa_on_arrival: 0,
    evisa: 0,
    eta: 0,
    more_information_required: 0,
    visa_required: 0,
    no_admission: 0,
    unknown: 0,
  };
}

/**
 * Computes neutral-grey initial state for all countries when no citizenship is selected
 * or before Phase 2 eligibility rules are connected.
 */
export function buildNeutralVisualStates(
  countries: NormalizedCountryProperties[]
): Map<string, CountryVisualState> {
  const states = new Map<string, CountryVisualState>();
  for (const country of countries) {
    states.set(country.countryCode, {
      countryCode: country.countryCode,
      category: 'neutral',
      isTestSample: false,
    });
  }
  return states;
}

/**
 * PHASE 1 VISUAL INTERACTION TEST ONLY — NOT REAL VISA ELIGIBILITY DATA.
 * Generates deterministic synthetic color states from a seed code solely to verify
 * GPU feature-state recoloring, legend filtering, and projection invariance in Phase 1.
 */
export function buildSyntheticTestVisualStates(
  countries: NormalizedCountryProperties[],
  seedCode: string
): Map<string, CountryVisualState> {
  const palette: EligibilityCategory[] = [
    'visa_free',
    'visa_on_arrival',
    'evisa',
    'eta',
    'visa_required',
    'unknown',
  ];
  const states = new Map<string, CountryVisualState>();
  const seedHash = seedCode
    .split('')
    .reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);

  for (const country of countries) {
    if (country.countryCode === 'AQ' || country.isDisputed) {
      states.set(country.countryCode, {
        countryCode: country.countryCode,
        category: 'unknown',
        isTestSample: true,
      });
      continue;
    }
    if (country.countryCode === seedCode) {
      states.set(country.countryCode, {
        countryCode: country.countryCode,
        category: 'visa_free',
        isTestSample: true,
      });
      continue;
    }

    const codeHash = country.countryCode
      .split('')
      .reduce((acc, ch) => acc * 17 + ch.charCodeAt(0), seedHash);
    const idx = Math.abs(codeHash) % palette.length;
    states.set(country.countryCode, {
      countryCode: country.countryCode,
      category: palette[idx],
      isTestSample: true,
    });
  }
  return states;
}

export function computeCategoryCounts(
  countries: NormalizedCountryProperties[],
  visualStates: Map<string, CountryVisualState>
): CategoryCounts {
  const counts = createEmptyCategoryCounts();
  for (const country of countries) {
    if (country.countryCode === 'AQ') continue;
    const state = visualStates.get(country.countryCode);
    const cat = state?.category;
    if (!cat || cat === 'neutral') {
      counts.unknown += 1;
    } else {
      counts[cat] += 1;
    }
  }
  return counts;
}
