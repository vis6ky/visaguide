import type {
  DataFreshnessStatus,
  EligibilityResult,
  EligibilityStatusState,
  GlobalSearchCatalogItem,
  GlobalSearchMatch,
  ResidencePermitType,
  ResidenceStatusCategory,
  SourceRegistryRecord,
  VisaCategory,
} from '@visaguide/shared-types';

const CONDITIONAL_ARRIVAL_PATTERN =
  /\b(fee|discover qatar|yellow fever|temporary|registration|declaration|ed form|etravel|mdac|tdac|arrival card|pre-arrival|permit|authorization|sponsorship)\b/i;

export function formatEligibilityStateLabel(state: EligibilityStatusState): string {
  switch (state) {
    case 'confirmed_eligibility':
      return 'Confirmed eligibility';
    case 'conditional_eligibility':
      return 'Conditional eligibility';
    case 'more_information_required':
      return 'More information required';
    case 'visa_required':
      return 'Visa required';
    case 'no_admission':
      return 'No admission';
    case 'unknown_unverified':
      return 'Unknown / unverified';
    case 'destination_visa_held':
      return 'Destination visa already held';
  }
}

export function computeEligibilityStatusState(
  result: Pick<
    EligibilityResult,
    'category' | 'eligibilityBasis' | 'conditions' | 'pendingQuestions'
  >
): EligibilityStatusState {
  if (result.category === 'visa_held') {
    return 'destination_visa_held';
  }

  if (
    result.category === 'more_information_required' ||
    (result.pendingQuestions && result.pendingQuestions.length > 0)
  ) {
    return 'more_information_required';
  }

  if (result.category === 'no_admission') {
    return 'no_admission';
  }

  if (result.category === 'visa_required') {
    return 'visa_required';
  }

  if (result.category === 'unknown') {
    return 'unknown_unverified';
  }

  if (
    result.category === 'visa_on_arrival' ||
    result.category === 'evisa' ||
    result.category === 'eta'
  ) {
    return 'conditional_eligibility';
  }

  if (result.eligibilityBasis !== 'passport_only') {
    return 'conditional_eligibility';
  }

  if (result.conditions.some((cond) => CONDITIONAL_ARRIVAL_PATTERN.test(cond))) {
    return 'conditional_eligibility';
  }

  return 'confirmed_eligibility';
}

export const FRESHNESS_META: Record<
  DataFreshnessStatus,
  {
    label: string;
    shortLabel: string;
    description: string;
    tone: 'emerald' | 'amber' | 'orange' | 'blue' | 'slate' | 'rose';
  }
> = {
  recently_verified: {
    label: 'Recently verified',
    shortLabel: 'Current',
    description:
      'Verified against an authoritative Tier 1 or Tier 2 source within its current verification cycle.',
    tone: 'emerald',
  },
  verification_due: {
    label: 'Verification due',
    shortLabel: 'Due',
    description:
      'Verified official rule approaching its scheduled re-verification deadline.',
    tone: 'amber',
  },
  stale: {
    label: 'Stale',
    shortLabel: 'Stale',
    description:
      'Official verification date has exceeded its scheduled cycle and needs re-checking.',
    tone: 'orange',
  },
  update_detected_pending_validation: {
    label: 'Update detected — awaiting validation',
    shortLabel: 'Update pending',
    description:
      'A potential change was detected at the official source; the prior verified rule stays active until reviewed.',
    tone: 'blue',
  },
  unverified: {
    label: 'Unverified',
    shortLabel: 'Unverified',
    description:
      'Record comes from a Tier 3 research baseline or awaits official confirmation; freshness check does not verify eligibility.',
    tone: 'slate',
  },
  source_unavailable: {
    label: 'Source unavailable',
    shortLabel: 'Source down',
    description:
      'The referenced official portal or endpoint is currently unavailable, suspended, or unreachable.',
    tone: 'rose',
  },
  no_data_available: {
    label: 'No data available',
    shortLabel: 'No data',
    description: 'No rule record exists for this passport-destination combination.',
    tone: 'slate',
  },
};

export function formatFreshnessLabel(status: DataFreshnessStatus): string {
  return FRESHNESS_META[status].label;
}

export function getFreshnessBadgeClasses(status: DataFreshnessStatus): string {
  const tone = FRESHNESS_META[status].tone;
  switch (tone) {
    case 'emerald':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'amber':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'orange':
      return 'border-orange-200 bg-orange-50 text-orange-800';
    case 'blue':
      return 'border-blue-200 bg-blue-50 text-blue-800';
    case 'rose':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'slate':
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

const GCC_COUNTRIES = new Set(['AE', 'SA', 'QA', 'BH', 'KW', 'OM']);
const EU_SCHENGEN_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'IE',
  'CY',
]);

export function getSupportedPermitTypesForJurisdiction(
  issuingJurisdiction: string
): ResidencePermitType[] {
  const base: ResidencePermitType[] = [];
  if (GCC_COUNTRIES.has(issuingJurisdiction)) {
    base.push('gcc_residence', 'specific_qualifying', 'ordinary_residence', 'permanent_residence');
  } else if (EU_SCHENGEN_COUNTRIES.has(issuingJurisdiction)) {
    base.push('eu_residence', 'permanent_residence', 'ordinary_residence', 'specific_qualifying');
  } else {
    base.push('ordinary_residence', 'permanent_residence', 'specific_qualifying');
  }
  return base;
}

export function formatPermitTypeLabel(permitType: ResidencePermitType): string {
  switch (permitType) {
    case 'ordinary_residence':
      return 'Ordinary residence permit';
    case 'permanent_residence':
      return 'Permanent residence permit';
    case 'gcc_residence':
      return 'GCC residence permit';
    case 'eu_residence':
      return 'EU / Schengen residence permit';
    case 'specific_qualifying':
      return 'Specific qualifying permit';
  }
}

export function formatStatusCategoryLabel(status: ResidenceStatusCategory): string {
  switch (status) {
    case 'standard':
      return 'Standard resident';
    case 'skilled_professional':
      return 'Skilled / managerial profession';
    case 'golden_long_term':
      return '10-year / Golden Visa';
    case 'investor_executive':
      return 'Investor / executive';
  }
}

const ELIGIBILITY_KEYWORDS: Array<{
  category: VisaCategory;
  keywords: string[];
  label: string;
}> = [
  { category: 'visa_free', keywords: ['visa free', 'visa-free', 'exempt'], label: 'Visa-free' },
  { category: 'visa_held', keywords: ['visa held', 'held visa'], label: 'Visa held' },
  { category: 'visa_on_arrival', keywords: ['visa on arrival', 'voa', 'on arrival'], label: 'Visa on arrival' },
  { category: 'evisa', keywords: ['evisa', 'e-visa', 'electronic visa'], label: 'eVisa' },
  { category: 'eta', keywords: ['eta', 'e-ta', 'travel auth', 'par'], label: 'eTA / Pre-arrival auth' },
  {
    category: 'more_information_required',
    keywords: ['more info', 'more information', 'pending', 'need info'],
    label: 'More information required',
  },
  { category: 'visa_required', keywords: ['visa required', 'embassy visa', 'consular'], label: 'Visa required' },
  { category: 'no_admission', keywords: ['no admission', 'banned', 'entry prohibited', 'no entry'], label: 'No admission' },
  { category: 'unknown', keywords: ['unknown', 'unverified', 'grey'], label: 'Unknown / Unverified' },
];

export function searchGlobalVisaRecords(params: {
  query: string;
  catalog: readonly GlobalSearchCatalogItem[];
  resultsByDestination?: ReadonlyMap<string, EligibilityResult> | null;
  sources?: readonly SourceRegistryRecord[];
  limitPerGroup?: number;
}): GlobalSearchMatch[] {
  const trimmed = params.query.trim().toLowerCase();
  if (!trimmed) return [];
  const limit = params.limitPerGroup ?? 6;
  const matches: GlobalSearchMatch[] = [];

  const destMatches: Array<{ item: GlobalSearchCatalogItem; score: number }> = [];
  for (const c of params.catalog) {
    if (c.countryCode === 'AQ') continue;
    const code = c.countryCode.toLowerCase();
    const iso3 = c.iso3.toLowerCase();
    const name = c.name.toLowerCase();
    const official = c.officialName.toLowerCase();
    let score = 0;
    if (code === trimmed || iso3 === trimmed) score = 100;
    else if (name.startsWith(trimmed)) score = 80;
    else if (official.startsWith(trimmed)) score = 65;
    else if (name.includes(trimmed)) score = 50;
    else if (official.includes(trimmed)) score = 30;
    if (score > 0) destMatches.push({ item: c, score });
  }
  destMatches.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  for (const { item } of destMatches.slice(0, limit)) {
    const res = params.resultsByDestination?.get(item.countryCode);
    matches.push({
      kind: 'destination',
      id: `dest:${item.countryCode}`,
      title: `${item.flag} ${item.name}`,
      subtitle: res
        ? `Destination · ${res.category.replace(/_/g, ' ')}${res.lastVerifiedAt ? ` · Verified ${res.lastVerifiedAt}` : ''}`
        : `Destination (${item.countryCode})`,
      countryCode: item.countryCode,
      category: res?.category,
      freshnessStatus: res?.freshnessStatus,
    });
  }

  for (const { item } of destMatches.filter((m) => m.item.isSelectablePassport).slice(0, 4)) {
    matches.push({
      kind: 'passport',
      id: `pass:${item.countryCode}`,
      title: `${item.flag} ${item.name} Passport`,
      subtitle: `Switch passport nationality (${item.countryCode})`,
      passportCode: item.countryCode,
    });
  }

  if (params.resultsByDestination && params.resultsByDestination.size > 0) {
    const matchedCat = ELIGIBILITY_KEYWORDS.find((entry) =>
      entry.keywords.some((kw) => kw.includes(trimmed) || trimmed.includes(kw))
    );
    if (matchedCat) {
      const catMatches: GlobalSearchCatalogItem[] = [];
      for (const c of params.catalog) {
        if (c.countryCode === 'AQ') continue;
        const r = params.resultsByDestination.get(c.countryCode);
        if (r?.category === matchedCat.category) {
          catMatches.push(c);
        }
      }
      for (const c of catMatches.slice(0, limit)) {
        const r = params.resultsByDestination.get(c.countryCode);
        matches.push({
          kind: 'eligibility',
          id: `elig:${matchedCat.category}:${c.countryCode}`,
          title: `${c.flag} ${c.name}`,
          subtitle: `${matchedCat.label}${r?.maxStayDays ? ` · ${r.maxStayDays}d` : ''}`,
          countryCode: c.countryCode,
          category: matchedCat.category,
          freshnessStatus: r?.freshnessStatus,
        });
      }
    }
  }

  if (params.sources && params.sources.length > 0 && trimmed.length >= 2) {
    const srcMatches = params.sources.filter(
      (s) =>
        s.authorityName.toLowerCase().includes(trimmed) ||
        s.url.toLowerCase().includes(trimmed) ||
        s.sourceId.toLowerCase().includes(trimmed)
    );
    for (const src of srcMatches.slice(0, 4)) {
      matches.push({
        kind: 'source',
        id: `src:${src.sourceId}`,
        title: src.authorityName,
        subtitle: `Tier ${src.tier} source · ${src.status} · ${src.updateFrequency}`,
        sourceUrl: src.url,
      });
    }
  }

  return matches;
}
