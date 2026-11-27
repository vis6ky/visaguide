import type {
  CitizenshipOutcomeSnapshot,
  ConfidenceStatus,
  EligibilityResult,
  ResidenceEligibilityResult,
  ResidencePermitProfile,
  ResidencePermitType,
  ResidenceRuleRecord,
  ResidenceStatusCategory,
  RuleSourceRef,
  TravelProfile,
  VisaCategory,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';

const GCC_COUNTRIES = new Set(['AE', 'SA', 'QA', 'BH', 'KW', 'OM']);
const EU_SCHENGEN_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'IE',
  'CY',
]);

export const VISA_CATEGORY_RANK: Record<VisaCategory, number> = {
  visa_free: 5,
  visa_on_arrival: 4,
  eta: 3,
  evisa: 2,
  visa_required: 1,
  unknown: 0,
};

export function inferDefaultPermitType(issuingJurisdiction: string): ResidencePermitType {
  if (GCC_COUNTRIES.has(issuingJurisdiction)) return 'gcc_residence';
  if (EU_SCHENGEN_COUNTRIES.has(issuingJurisdiction)) return 'eu_residence';
  return 'ordinary_residence';
}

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

export function normalizeResidenceProfile(
  profile: TravelProfile
): {
  issuingJurisdiction: string;
  permitType: ResidencePermitType;
  statusCategory: ResidenceStatusCategory;
  expiryDate: string | null;
} | null {
  const rawCode =
    profile.residencePermit?.issuingJurisdiction?.trim().toUpperCase() ??
    profile.residenceCode?.trim().toUpperCase() ??
    null;

  if (!rawCode) return null;

  const codeCheck = CountryCodeSchema.safeParse(rawCode);
  if (!codeCheck.success) {
    throw new Error(
      `Invalid residence code "${rawCode}": ${codeCheck.error.issues[0]?.message ?? 'Invalid format'}`
    );
  }

  const expiryDate = profile.residencePermit?.expiryDate?.trim() || null;
  if (expiryDate !== null && !isValidIsoDate(expiryDate)) {
    throw new Error(
      `Invalid residence permit expiry date "${expiryDate}" (expected YYYY-MM-DD)`
    );
  }

  return {
    issuingJurisdiction: rawCode,
    permitType:
      profile.residencePermit?.permitType ?? inferDefaultPermitType(rawCode),
    statusCategory: profile.residencePermit?.statusCategory ?? 'standard',
    expiryDate,
  };
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.floor((toUtc - fromUtc) / 86_400_000);
}

interface SingleRuleCheckOutcome {
  rule: ResidenceRuleRecord;
  status:
    | 'qualified'
    | 'not_qualified'
    | 'expired'
    | 'conflicting'
    | 'partially_verified'
    | 'unverified';
  reason: string;
}

function evaluateSingleResidenceRule(
  rule: ResidenceRuleRecord,
  citizenshipCode: string,
  permit: {
    issuingJurisdiction: string;
    permitType: ResidencePermitType;
    statusCategory: ResidenceStatusCategory;
    expiryDate: string | null;
  },
  evaluationDate: string
): SingleRuleCheckOutcome {
  // 1. Conflicting or unverified rule checks FIRST (never promote unverified/conflicting)
  if (rule.confidenceStatus === 'conflicting') {
    return {
      rule,
      status: 'conflicting',
      reason: `Conflicting official guidance exists for ${permit.issuingJurisdiction} residents entering ${rule.destinationCode}.`,
    };
  }

  if (rule.confidenceStatus === 'partially_verified') {
    return {
      rule,
      status: 'partially_verified',
      reason: `Residence exemption for ${rule.destinationCode} is only partially verified and cannot override eligibility.`,
    };
  }

  if (rule.confidenceStatus === 'unverified') {
    return {
      rule,
      status: 'unverified',
      reason: `Residence exemption for ${rule.destinationCode} is unverified and cannot override eligibility.`,
    };
  }

  // 2. Rule temporal validity
  if (rule.effectiveFrom > evaluationDate) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Residence rule ${rule.ruleId} is not effective until ${rule.effectiveFrom}.`,
    };
  }

  if (
    rule.confidenceStatus === 'expired' ||
    (rule.effectiveUntil !== null && rule.effectiveUntil < evaluationDate)
  ) {
    return {
      rule,
      status: 'expired',
      reason: rule.effectiveUntil
        ? `Official residence rule expired on ${rule.effectiveUntil}.`
        : 'Official residence rule is marked expired.',
    };
  }

  // 3. Permit expiry & minimum remaining validity check
  if (permit.expiryDate !== null) {
    const remainingDays = diffDaysIso(evaluationDate, permit.expiryDate);
    if (remainingDays < 0) {
      return {
        rule,
        status: 'expired',
        reason: `Your residence permit expired on ${permit.expiryDate} and does not qualify for residence-based entry.`,
      };
    }
    if (
      rule.minPermitValidityDays !== null &&
      remainingDays < rule.minPermitValidityDays
    ) {
      return {
        rule,
        status: 'not_qualified',
        reason: `Permit expires in ${remainingDays} days, below the minimum ${rule.minPermitValidityDays} days required (${rule.minPermitValidityNotes ?? 'official validity rule'}).`,
      };
    }
  }

  // 4. Citizenship applicability check
  if (rule.citizenshipScope === 'listed_only') {
    if (!rule.applicableCitizenships?.includes(citizenshipCode)) {
      return {
        rule,
        status: 'not_qualified',
        reason: `Passport citizenship (${citizenshipCode}) is not included in the destination's eligible nationality list for this residence exemption.`,
      };
    }
  } else if (rule.excludedCitizenships?.includes(citizenshipCode)) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Passport citizenship (${citizenshipCode}) is excluded from this residence exemption under destination immigration rules.`,
    };
  }

  // 5. Permit type check
  if (!rule.acceptedPermitTypes.includes(permit.permitType)) {
    const acceptedLabels = rule.acceptedPermitTypes.map(formatPermitTypeLabel).join(' or ');
    return {
      rule,
      status: 'not_qualified',
      reason: `Your selected ${formatPermitTypeLabel(permit.permitType)} does not qualify; destination requires ${acceptedLabels} (${rule.recognizedResidenceCategory}).`,
    };
  }

  // 6. Status category check (e.g. Golden Visa 10y, Skilled Profession)
  if (
    rule.requiredStatusCategories !== null &&
    !rule.requiredStatusCategories.includes(permit.statusCategory)
  ) {
    const requiredLabels = rule.requiredStatusCategories
      .map(formatStatusCategoryLabel)
      .join(' or ');
    return {
      rule,
      status: 'not_qualified',
      reason: `Requires ${requiredLabels} (${rule.recognizedResidenceCategory}); selected status "${formatStatusCategoryLabel(permit.statusCategory)}" does not qualify.`,
    };
  }

  return {
    rule,
    status: 'qualified',
    reason: `Valid ${rule.recognizedResidenceCategory} qualifies for ${rule.category.replace(/_/g, ' ')} entry.`,
  };
}

/**
 * Pure residence-only evaluation for a destination and normalized residence profile.
 */
export function evaluateResidenceEligibility(
  candidateRules: readonly ResidenceRuleRecord[],
  destinationCode: string,
  citizenshipCode: string | null,
  permit: {
    issuingJurisdiction: string;
    permitType: ResidencePermitType;
    statusCategory: ResidenceStatusCategory;
    expiryDate: string | null;
  } | null,
  evaluationDate: string
): ResidenceEligibilityResult | null {
  if (!permit || !citizenshipCode) {
    return null;
  }

  const matchingRules = candidateRules.filter(
    (r) =>
      r.issuingJurisdiction === permit.issuingJurisdiction &&
      r.destinationCode === destinationCode
  );

  if (matchingRules.length === 0) {
    return {
      issuingJurisdiction: permit.issuingJurisdiction,
      permitType: permit.permitType,
      statusCategory: permit.statusCategory,
      expiryDate: permit.expiryDate,
      status: 'missing',
      category: null,
      confidenceStatus: 'unverified',
      recognizedResidenceCategory: null,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      ruleId: null,
      reason: `No verified residence-based exemption exists for ${permit.issuingJurisdiction} residents entering ${destinationCode}.`,
    };
  }

  const outcomes = matchingRules.map((rule) =>
    evaluateSingleResidenceRule(rule, citizenshipCode, permit, evaluationDate)
  );

  // Rule 4: Any conflicting rule on this corridor forces conflicting outcome
  const conflicting = outcomes.find((o) => o.status === 'conflicting');
  if (conflicting) {
    return {
      issuingJurisdiction: permit.issuingJurisdiction,
      permitType: permit.permitType,
      statusCategory: permit.statusCategory,
      expiryDate: permit.expiryDate,
      status: 'conflicting',
      category: 'unknown',
      confidenceStatus: 'conflicting',
      recognizedResidenceCategory: conflicting.rule.recognizedResidenceCategory,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: conflicting.rule.sources,
      lastVerifiedAt: conflicting.rule.lastVerifiedAt,
      ruleId: conflicting.rule.ruleId,
      reason: conflicting.reason,
    };
  }

  // Qualified verified rules: pick the most permissive qualified category
  const qualified = outcomes
    .filter((o) => o.status === 'qualified')
    .sort(
      (a, b) =>
        VISA_CATEGORY_RANK[b.rule.category] - VISA_CATEGORY_RANK[a.rule.category]
    );

  if (qualified.length > 0) {
    const best = qualified[0];
    return {
      issuingJurisdiction: permit.issuingJurisdiction,
      permitType: permit.permitType,
      statusCategory: permit.statusCategory,
      expiryDate: permit.expiryDate,
      status: 'qualified',
      category: best.rule.category,
      confidenceStatus: 'verified_official',
      recognizedResidenceCategory: best.rule.recognizedResidenceCategory,
      maxStayDays: best.rule.maxStayDays,
      stayPeriodNotes: best.rule.stayPeriodNotes,
      conditions: best.rule.conditions,
      sources: best.rule.sources,
      lastVerifiedAt: best.rule.lastVerifiedAt,
      ruleId: best.rule.ruleId,
      reason: best.reason,
    };
  }

  // Otherwise pick the highest-priority informative rejection (expired > not_qualified > partially_verified > unverified)
  const priorityOrder: SingleRuleCheckOutcome['status'][] = [
    'expired',
    'not_qualified',
    'partially_verified',
    'unverified',
  ];
  outcomes.sort(
    (a, b) => priorityOrder.indexOf(a.status) - priorityOrder.indexOf(b.status)
  );
  const topFailure = outcomes[0];

  return {
    issuingJurisdiction: permit.issuingJurisdiction,
    permitType: permit.permitType,
    statusCategory: permit.statusCategory,
    expiryDate: permit.expiryDate,
    status: topFailure.status,
    category: null,
    confidenceStatus: topFailure.rule.confidenceStatus,
    recognizedResidenceCategory: topFailure.rule.recognizedResidenceCategory,
    maxStayDays: null,
    stayPeriodNotes: null,
    conditions: topFailure.rule.conditions,
    sources: topFailure.rule.sources,
    lastVerifiedAt: topFailure.rule.lastVerifiedAt,
    ruleId: topFailure.rule.ruleId,
    reason: topFailure.reason,
  };
}

function mergeSources(
  primary: readonly RuleSourceRef[],
  secondary: readonly RuleSourceRef[]
): RuleSourceRef[] {
  const seen = new Set<string>();
  const merged: RuleSourceRef[] = [];
  for (const s of [...primary, ...secondary]) {
    const key = `${s.sourceId}|${s.url}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(s);
    }
  }
  return merged;
}

function maxIsoDate(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/**
 * Deterministic precedence engine combining independent Citizenship and Residence evaluations.
 *
 * Precedence Policy:
 * 1. Conflicting rules (on citizenship or residence) -> strictly Unknown / Grey (`conflicting`).
 * 2. Expired or non-qualifying residence permits -> ignored for coloring; citizenship result stands.
 * 3. Unverified / partially_verified residence rules -> never shown as confirmed eligibility; citizenship result stands.
 * 4. Verified official qualified residence rule:
 *    - Improves citizenship eligibility if strictly more permissive (`VISA_CATEGORY_RANK[res] > VISA_CATEGORY_RANK[cit]`).
 *    - If equal permissive category and both verified_official -> `eligibilityBasis = 'both'`.
 *    - Never silently overrides a MORE permissive verified citizenship rule (`passport_only` stands, with residence path surfaced in detail panel).
 */
export function combineCitizenshipAndResidence(
  citizenship: EligibilityResult,
  residence: ResidenceEligibilityResult | null
): EligibilityResult {
  const citizenshipSnapshot: CitizenshipOutcomeSnapshot = {
    category: citizenship.category,
    confidenceStatus: citizenship.confidenceStatus,
    maxStayDays: citizenship.maxStayDays,
    stayPeriodNotes: citizenship.stayPeriodNotes,
    conditions: citizenship.conditions,
    sources: citizenship.sources,
    lastVerifiedAt: citizenship.lastVerifiedAt,
    ruleId: citizenship.ruleId,
  };

  if (!residence) {
    return {
      ...citizenship,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: null,
      recognizedResidenceCategory: null,
      basisExplanation:
        citizenship.confidenceStatus === 'verified_official'
          ? 'Evaluated solely from selected citizenship passport rules.'
          : null,
    };
  }

  // 1. Conflicting residence rule -> force Grey / Unknown
  if (residence.status === 'conflicting' || citizenship.confidenceStatus === 'conflicting') {
    return {
      destinationCode: citizenship.destinationCode,
      category: 'unknown',
      confidenceStatus: 'conflicting',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: mergeSources(residence.sources, citizenship.sources),
      lastVerifiedAt: maxIsoDate(citizenship.lastVerifiedAt, residence.lastVerifiedAt),
      warnings: [
        ...citizenship.warnings,
        residence.status === 'conflicting'
          ? residence.reason
          : 'Conflicting official eligibility guidance detected.',
      ],
      ruleId: residence.ruleId ?? citizenship.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence.recognizedResidenceCategory,
      basisExplanation:
        'Conflicting official rules exist for this corridor; displayed as Unknown (Grey) until reconciled.',
      researchRecord: citizenship.researchRecord,
    };
  }

  // 2. Non-qualifying / expired / unverified / missing residence rule -> preserve citizenship result
  if (residence.status !== 'qualified' || !residence.category) {
    const warnings = [...citizenship.warnings];
    if (
      residence.status === 'partially_verified' ||
      residence.status === 'unverified'
    ) {
      warnings.push(residence.reason);
    }

    return {
      ...citizenship,
      warnings,
      sources:
        residence.status !== 'missing'
          ? mergeSources(citizenship.sources, residence.sources)
          : citizenship.sources,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence.recognizedResidenceCategory,
      basisExplanation:
        residence.status === 'missing'
          ? 'No residence-based exemption applies; result reflects citizenship passport rules.'
          : residence.reason,
    };
  }

  // 3. Qualified verified_official residence rule!
  const citRank = VISA_CATEGORY_RANK[citizenship.category];
  const resRank = VISA_CATEGORY_RANK[residence.category];

  // Case 3a: Residence strictly improves eligibility (including upgrading unknown/unverified MIT baseline)
  if (resRank > citRank) {
    const conditions = Array.from(new Set(residence.conditions));

    return {
      destinationCode: citizenship.destinationCode,
      category: residence.category,
      confidenceStatus: 'verified_official',
      eligibilityBasis: 'residence_only',
      maxStayDays: residence.maxStayDays,
      stayPeriodNotes: residence.stayPeriodNotes,
      conditions,
      sources: mergeSources(residence.sources, citizenship.sources),
      lastVerifiedAt: maxIsoDate(residence.lastVerifiedAt, citizenship.lastVerifiedAt),
      warnings: [],
      ruleId: residence.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence.recognizedResidenceCategory,
      basisExplanation: `Upgraded from citizenship baseline (${citizenship.category.replace(/_/g, ' ')}) to ${residence.category.replace(/_/g, ' ')} based on verified ${residence.recognizedResidenceCategory}.`,
      researchRecord: citizenship.researchRecord,
    };
  }

  // Case 3b: Citizenship & Residence achieve the same verified category
  if (
    resRank === citRank &&
    citizenship.confidenceStatus === 'verified_official'
  ) {
    const pickResidenceStay =
      residence.maxStayDays !== null &&
      (citizenship.maxStayDays === null || residence.maxStayDays > citizenship.maxStayDays);

    return {
      destinationCode: citizenship.destinationCode,
      category: citizenship.category,
      confidenceStatus: 'verified_official',
      eligibilityBasis: 'both',
      maxStayDays: pickResidenceStay ? residence.maxStayDays : citizenship.maxStayDays,
      stayPeriodNotes: pickResidenceStay
        ? residence.stayPeriodNotes
        : citizenship.stayPeriodNotes,
      conditions: Array.from(new Set([...citizenship.conditions, ...residence.conditions])),
      sources: mergeSources(citizenship.sources, residence.sources),
      lastVerifiedAt: maxIsoDate(citizenship.lastVerifiedAt, residence.lastVerifiedAt),
      warnings: [],
      ruleId: citizenship.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence.recognizedResidenceCategory,
      basisExplanation: `Both your citizenship passport and ${residence.recognizedResidenceCategory} independently grant ${citizenship.category.replace(/_/g, ' ')} access.`,
      researchRecord: citizenship.researchRecord,
    };
  }

  // Case 3c: Citizenship already grants equal or strictly MORE permissive verified access
  return {
    ...citizenship,
    sources: mergeSources(citizenship.sources, residence.sources),
    citizenshipResult: citizenshipSnapshot,
    residenceResult: residence,
    recognizedResidenceCategory: residence.recognizedResidenceCategory,
    basisExplanation: `Citizenship passport already provides ${citizenship.category.replace(/_/g, ' ')}, which is more permissive than the ${residence.category.replace(/_/g, ' ')} option via ${residence.recognizedResidenceCategory}.`,
  };
}
