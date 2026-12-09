import type {
  ApplicableValidityRequirement,
  CitizenshipOutcomeSnapshot,
  ConfidenceStatus,
  EligibilityResult,
  PendingConditionQuestion,
  ResidenceEligibilityResult,
  ResidencePermitProfile,
  ResidencePermitType,
  ResidenceRuleRecord,
  ResidenceStatusCategory,
  RuleSourceRef,
  TravelProfile,
  TravelPurposeScope,
  VisaCategory,
} from './types';
import {
  VISA_CATEGORY_RANK,
  computeEligibilityStatusState,
  filterAndDeduplicatePendingQuestions,
} from './eligibilityState';
import { CountryCodeSchema, isValidIsoDate } from './validation';

export { VISA_CATEGORY_RANK };

const GCC_COUNTRIES = new Set(['AE', 'SA', 'QA', 'BH', 'KW', 'OM']);
const EU_SCHENGEN_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'IE',
  'CY',
]);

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

const ALL_STATUS_CATEGORIES: ResidenceStatusCategory[] = [
  'standard',
  'skilled_professional',
  'golden_long_term',
  'investor_executive',
];

export interface NormalizedResidencePermit {
  issuingJurisdiction: string;
  permitType: ResidencePermitType | null;
  statusCategory: ResidenceStatusCategory | null;
  expiryDate: string | null;
  documentValidityMode: 'assume_6_months' | 'custom_expiry';
  confirmedValidityDays: number | null;
  maxRemainingValidityDays: number | null;
  progressiveMode: boolean;
}

export interface ResidenceEvaluationOptions {
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
}

export function normalizeResidenceProfile(
  profile: TravelProfile
): NormalizedResidencePermit | null {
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

  const progressiveMode = Boolean(profile.residencePermit?.progressiveMode);
  const rawPermitType = profile.residencePermit?.permitType;
  const permitType =
    rawPermitType !== undefined
      ? rawPermitType
      : progressiveMode
        ? null
        : inferDefaultPermitType(rawCode);

  const rawStatusCategory = profile.residencePermit?.statusCategory;
  const statusCategory =
    rawStatusCategory !== undefined
      ? rawStatusCategory
      : progressiveMode
        ? null
        : 'standard';

  const documentValidityMode =
    profile.residencePermit?.documentValidityMode ??
    profile.passportValidity?.documentValidityMode ??
    'assume_6_months';

  return {
    issuingJurisdiction: rawCode,
    permitType,
    statusCategory,
    expiryDate,
    documentValidityMode,
    confirmedValidityDays: profile.residencePermit?.confirmedValidityDays ?? null,
    maxRemainingValidityDays:
      profile.residencePermit?.maxRemainingValidityDays ?? null,
    progressiveMode,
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
    | 'needs_more_info'
    | 'not_qualified'
    | 'expired'
    | 'conflicting'
    | 'partially_verified'
    | 'secondary_source_only'
    | 'unverified';
  reason: string;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  assumptionDisclosures?: string[];
  usedGlobalSixMonthAssumption?: boolean;
  usedUserProvidedValidity?: boolean;
  exceedsPlannedStay?: boolean;
}

const RESIDENCE_ASSUMPTION_TEXT =
  'Residence permit validity assumed to be at least six months beyond your planned return date. Actual permit expiry has not been verified.';

function evaluateSingleResidenceRule(
  rule: ResidenceRuleRecord,
  citizenshipCode: string,
  permit: NormalizedResidencePermit,
  evaluationDate: string,
  options: ResidenceEvaluationOptions = {}
): SingleRuleCheckOutcome {
  // 1. Conflicting or non-official rule checks FIRST (never promote unverified/secondary/conflicting)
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

  if (rule.confidenceStatus === 'secondary_source_only') {
    return {
      rule,
      status: 'secondary_source_only',
      reason: `Residence rule candidate for ${rule.destinationCode} relies on a secondary reference only and cannot authorize entry without primary official verification.`,
    };
  }

  if (rule.confidenceStatus === 'unverified') {
    return {
      rule,
      status: 'unverified',
      reason: `Residence exemption for ${rule.destinationCode} is unverified and cannot override eligibility.`,
    };
  }

  // 2. Rule temporal validity & travel purpose scope
  if (
    options.purposeOfTravel &&
    rule.purposeOfTravel &&
    rule.purposeOfTravel !== options.purposeOfTravel
  ) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Residence rule ${rule.ruleId} covers ${String(rule.purposeOfTravel).replace(/_/g, ' ')} only.`,
    };
  }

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

  // 3. Permit expiry & known validity disqualifiers (actual expiry takes strict precedence over assumptions)
  const targetLabel = `${permit.issuingJurisdiction} Residence Permit`;
  if (permit.expiryDate !== null) {
    const remainingDays = diffDaysIso(evaluationDate, permit.expiryDate);
    if (remainingDays < 0) {
      const reason = `Your residence permit expired on ${permit.expiryDate} and does not qualify for residence-based entry.`;
      return {
        rule,
        status: 'expired',
        reason,
        usedUserProvidedValidity: true,
        applicableValidityRequirements: [
          {
            layer: 'residence',
            targetId: 'residence',
            targetLabel,
            requirementText:
              rule.minPermitValidityNotes ?? 'Unexpired legal residence permit required',
            minDays: rule.minPermitValidityDays ?? 0,
            anchor: 'from_arrival',
            isSatisfiedByAssumption: false,
            isConfirmedByUser: true,
            isDisqualified: true,
            disqualificationReason: reason,
          },
        ],
      };
    }
    if (
      rule.minPermitValidityDays !== null &&
      remainingDays < rule.minPermitValidityDays
    ) {
      const reason = `Permit expires in ${remainingDays} days, below the minimum ${rule.minPermitValidityDays} days required (${rule.minPermitValidityNotes ?? 'official validity rule'}).`;
      return {
        rule,
        status: 'not_qualified',
        reason,
        usedUserProvidedValidity: true,
        applicableValidityRequirements: [
          {
            layer: 'residence',
            targetId: 'residence',
            targetLabel,
            requirementText:
              rule.minPermitValidityNotes ??
              `At least ${rule.minPermitValidityDays} days permit validity required`,
            minDays: rule.minPermitValidityDays,
            anchor: 'from_arrival',
            isSatisfiedByAssumption: false,
            isConfirmedByUser: true,
            isDisqualified: true,
            disqualificationReason: reason,
          },
        ],
      };
    }
  } else if (
    permit.maxRemainingValidityDays !== null &&
    rule.minPermitValidityDays !== null &&
    permit.maxRemainingValidityDays < rule.minPermitValidityDays
  ) {
    const reason = `Permit has less than ${rule.minPermitValidityDays} days of remaining validity required (${rule.minPermitValidityNotes ?? 'official validity rule'}).`;
    return {
      rule,
      status: 'not_qualified',
      reason,
      usedUserProvidedValidity: true,
      applicableValidityRequirements: [
        {
          layer: 'residence',
          targetId: 'residence',
          targetLabel,
          requirementText:
            rule.minPermitValidityNotes ??
            `At least ${rule.minPermitValidityDays} days permit validity required`,
          minDays: rule.minPermitValidityDays,
          anchor: 'from_arrival',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason: reason,
        },
      ],
    };
  }

  // 4. Citizenship applicability check (filter out ineligible passports BEFORE asking questions)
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

  // 5. Known disqualifiers for permit type and status category
  if (
    permit.permitType !== null &&
    !rule.acceptedPermitTypes.includes(permit.permitType)
  ) {
    const acceptedLabels = rule.acceptedPermitTypes
      .map(formatPermitTypeLabel)
      .join(' or ');
    return {
      rule,
      status: 'not_qualified',
      reason: `Your ${formatPermitTypeLabel(permit.permitType)} does not qualify; destination requires ${acceptedLabels} (${rule.recognizedResidenceCategory}).`,
    };
  }

  if (
    rule.requiredStatusCategories !== null &&
    permit.statusCategory !== null &&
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

  // 5b. Planned length of stay check (when provided)
  if (
    options.plannedStayDays !== null &&
    options.plannedStayDays !== undefined &&
    options.plannedStayDays > 0 &&
    rule.maxStayDays !== null &&
    options.plannedStayDays > rule.maxStayDays
  ) {
    return {
      rule,
      status: 'not_qualified',
      exceedsPlannedStay: true,
      reason: `Planned stay of ${options.plannedStayDays} days exceeds the ${rule.maxStayDays}-day maximum stay permitted under ${rule.recognizedResidenceCategory}.`,
    };
  }

  // 6. Progressive disclosure: collect unanswered conditions only when not already disqualified
  const pendingQuestions: PendingConditionQuestion[] = [];
  const supportedPermitTypes = getSupportedPermitTypesForJurisdiction(
    permit.issuingJurisdiction
  );

  if (permit.permitType === null) {
    const acceptsAllSupported = supportedPermitTypes.every((t) =>
      rule.acceptedPermitTypes.includes(t)
    );
    if (!acceptsAllSupported) {
      const acceptedLabels = rule.acceptedPermitTypes
        .map(formatPermitTypeLabel)
        .join(' or ');
      pendingQuestions.push({
        questionId: `res_permit_type:${permit.issuingJurisdiction}`,
        targetLayer: 'residence',
        targetId: 'residence',
        targetLabel: `${permit.issuingJurisdiction} Legal Residence`,
        field: 'res_permit_type',
        prompt: `What type of ${permit.issuingJurisdiction} residence permit do you hold?`,
        explanation: `${rule.destinationCode} grants ${rule.category.replace(/_/g, ' ')} only to ${acceptedLabels} (${rule.recognizedResidenceCategory}).`,
        potentialCategory: rule.category,
        options: supportedPermitTypes.map((t) => ({
          value: t,
          label: formatPermitTypeLabel(t),
        })),
      });
    }
  }

  if (rule.requiredStatusCategories !== null && permit.statusCategory === null) {
    const requiredLabels = rule.requiredStatusCategories
      .map(formatStatusCategoryLabel)
      .join(' or ');
    pendingQuestions.push({
      questionId: `res_status_category:${permit.issuingJurisdiction}`,
      targetLayer: 'residence',
      targetId: 'residence',
      targetLabel: `${permit.issuingJurisdiction} Legal Residence`,
      field: 'res_status_category',
      prompt: `What is your ${permit.issuingJurisdiction} residence status category?`,
      explanation: `${rule.destinationCode} requires ${requiredLabels} (${rule.recognizedResidenceCategory}) to qualify for ${rule.category.replace(/_/g, ' ')}.`,
      potentialCategory: rule.category,
      options: ALL_STATUS_CATEGORIES.map((s) => ({
        value: s,
        label: formatStatusCategoryLabel(s),
      })),
    });
  }

  const effectiveValidityMode =
    options.documentValidityMode ?? permit.documentValidityMode;
  const requiresValidityConfirmation =
    rule.minPermitValidityDays !== null &&
    permit.expiryDate === null &&
    (permit.confirmedValidityDays === null ||
      permit.confirmedValidityDays < rule.minPermitValidityDays) &&
    ((permit.progressiveMode && rule.minPermitValidityDays > 1) ||
      (effectiveValidityMode === 'custom_expiry' && rule.minPermitValidityDays >= 1));

  if (requiresValidityConfirmation && rule.minPermitValidityDays !== null) {
    const minDays = rule.minPermitValidityDays;
    pendingQuestions.push({
      questionId: `res_min_validity:${permit.issuingJurisdiction}`,
      targetLayer: 'residence',
      targetId: 'residence',
      targetLabel: `${permit.issuingJurisdiction} Legal Residence`,
      field: 'res_min_validity',
      prompt: `Does your ${permit.issuingJurisdiction} residence permit have at least ${minDays} days of validity remaining?`,
      explanation: `${rule.destinationCode} requires at least ${minDays} days of remaining permit validity (${rule.minPermitValidityNotes ?? 'official validity rule'}).`,
      potentialCategory: rule.category,
      minValidityDays: minDays,
      allowExpiryDateInput: true,
      options: [
        {
          value: `confirm:${minDays}`,
          label: `Yes, at least ${minDays} days`,
        },
        {
          value: `below:${Math.max(0, minDays - 1)}`,
          label: `No, less than ${minDays} days`,
        },
      ],
    });
  }

  const applicableValidityRequirements: ApplicableValidityRequirement[] = [];
  const assumptionDisclosures: string[] = [];
  let usedGlobalSixMonthAssumption = false;
  let usedUserProvidedValidity = false;

  if (rule.minPermitValidityDays !== null && rule.minPermitValidityDays > 0) {
    const confirmedByDate = permit.expiryDate !== null;
    const confirmedByAnswer =
      permit.confirmedValidityDays !== null &&
      permit.confirmedValidityDays >= rule.minPermitValidityDays;
    const isConfirmedByUser = confirmedByDate || confirmedByAnswer;
    const isSatisfiedByAssumption =
      !isConfirmedByUser && !requiresValidityConfirmation;

    if (isConfirmedByUser) {
      usedUserProvidedValidity = true;
    }
    if (isSatisfiedByAssumption) {
      usedGlobalSixMonthAssumption = true;
      assumptionDisclosures.push(RESIDENCE_ASSUMPTION_TEXT);
    }

    applicableValidityRequirements.push({
      layer: 'residence',
      targetId: 'residence',
      targetLabel,
      requirementText:
        rule.minPermitValidityNotes ??
        `${rule.minPermitValidityDays} days remaining validity required`,
      minDays: rule.minPermitValidityDays,
      anchor: 'from_arrival',
      isSatisfiedByAssumption,
      assumptionDescription: isSatisfiedByAssumption
        ? RESIDENCE_ASSUMPTION_TEXT
        : undefined,
      isConfirmedByUser,
      isDisqualified: false,
    });
  }

  if (pendingQuestions.length > 0) {
    return {
      rule,
      status: 'needs_more_info',
      reason: `Additional residence permit details needed to verify ${rule.category.replace(/_/g, ' ')} access via ${rule.recognizedResidenceCategory}.`,
      pendingQuestions,
      applicableValidityRequirements:
        applicableValidityRequirements.length > 0
          ? applicableValidityRequirements
          : undefined,
      assumptionDisclosures:
        assumptionDisclosures.length > 0 ? assumptionDisclosures : undefined,
      usedGlobalSixMonthAssumption,
      usedUserProvidedValidity,
    };
  }

  return {
    rule,
    status: 'qualified',
    reason: `Valid ${rule.recognizedResidenceCategory} qualifies for ${rule.category.replace(/_/g, ' ')} entry.`,
    applicableValidityRequirements:
      applicableValidityRequirements.length > 0
        ? applicableValidityRequirements
        : undefined,
    assumptionDisclosures:
      assumptionDisclosures.length > 0 ? assumptionDisclosures : undefined,
    usedGlobalSixMonthAssumption,
    usedUserProvidedValidity,
  };
}

/**
 * Pure residence-only evaluation for a destination and normalized residence profile.
 */
export function evaluateResidenceEligibility(
  candidateRules: readonly ResidenceRuleRecord[],
  destinationCode: string,
  citizenshipCode: string | null,
  rawPermit:
    | (Omit<ResidencePermitProfile, 'permitType' | 'statusCategory' | 'expiryDate'> & {
        permitType?: ResidencePermitType | null;
        statusCategory?: ResidenceStatusCategory | null;
        expiryDate?: string | null;
      })
    | null,
  evaluationDate: string,
  options: ResidenceEvaluationOptions = {}
): ResidenceEligibilityResult | null {
  if (!rawPermit || !citizenshipCode) {
    return null;
  }

  const progressiveMode = Boolean(rawPermit.progressiveMode);
  const effectiveValidityMode =
    options.documentValidityMode ?? rawPermit.documentValidityMode ?? 'assume_6_months';

  const permit: NormalizedResidencePermit = {
    issuingJurisdiction: rawPermit.issuingJurisdiction,
    permitType:
      rawPermit.permitType !== undefined
        ? rawPermit.permitType
        : progressiveMode
          ? null
          : inferDefaultPermitType(rawPermit.issuingJurisdiction),
    statusCategory:
      rawPermit.statusCategory !== undefined
        ? rawPermit.statusCategory
        : progressiveMode
          ? null
          : 'standard',
    expiryDate: rawPermit.expiryDate ?? null,
    documentValidityMode: effectiveValidityMode,
    confirmedValidityDays: rawPermit.confirmedValidityDays ?? null,
    maxRemainingValidityDays: rawPermit.maxRemainingValidityDays ?? null,
    progressiveMode,
  };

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
      documentValidityMode: permit.documentValidityMode,
      status: 'missing',
      category: null,
      confidenceStatus: 'unverified',
      recognizedResidenceCategory: null,
      purposeOfTravel: options.purposeOfTravel ?? 'short_term_tourism_visitor',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      provenanceTier: null,
      ruleId: null,
      reason: `No verified residence-based exemption exists for ${permit.issuingJurisdiction} residents entering ${destinationCode}.`,
    };
  }

  const outcomes = matchingRules.map((rule) =>
    evaluateSingleResidenceRule(rule, citizenshipCode, permit, evaluationDate, options)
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

  const needsMoreInfo = outcomes
    .filter((o) => o.status === 'needs_more_info')
    .sort(
      (a, b) =>
        VISA_CATEGORY_RANK[b.rule.category] - VISA_CATEGORY_RANK[a.rule.category]
    );

  if (qualified.length > 0) {
    const best = qualified[0];
    const bestRank = VISA_CATEGORY_RANK[best.rule.category];
    const higherPending = filterAndDeduplicatePendingQuestions(
      needsMoreInfo.flatMap((o) => o.pendingQuestions ?? []),
      bestRank
    );
    return {
      issuingJurisdiction: permit.issuingJurisdiction,
      permitType: permit.permitType,
      statusCategory: permit.statusCategory,
      expiryDate: permit.expiryDate,
      documentValidityMode: permit.documentValidityMode,
      status: 'qualified',
      category: best.rule.category,
      confidenceStatus: 'verified_official',
      recognizedResidenceCategory: best.rule.recognizedResidenceCategory,
      purposeOfTravel: best.rule.purposeOfTravel ?? 'short_term_tourism_visitor',
      maxStayDays: best.rule.maxStayDays,
      stayUnit: best.rule.stayUnit ?? (best.rule.maxStayDays !== null ? 'days' : 'unlimited'),
      stayPeriodNotes: best.rule.stayPeriodNotes,
      conditions: best.rule.conditions,
      sources: best.rule.sources,
      lastVerifiedAt: best.rule.lastVerifiedAt,
      provenanceTier: best.rule.provenance?.tier ?? 1,
      ruleId: best.rule.ruleId,
      reason: best.reason,
      pendingQuestions: higherPending.length > 0 ? higherPending : undefined,
      applicableValidityRequirements: best.applicableValidityRequirements,
      assumptionDisclosures: best.assumptionDisclosures,
      usedGlobalSixMonthAssumption: best.usedGlobalSixMonthAssumption,
      usedUserProvidedValidity: best.usedUserProvidedValidity,
    };
  }

  if (needsMoreInfo.length > 0) {
    const topPending = needsMoreInfo[0];
    const dedupedQuestions = filterAndDeduplicatePendingQuestions(
      needsMoreInfo.flatMap((o) => o.pendingQuestions ?? []),
      0
    );
    return {
      issuingJurisdiction: permit.issuingJurisdiction,
      permitType: permit.permitType,
      statusCategory: permit.statusCategory,
      expiryDate: permit.expiryDate,
      documentValidityMode: permit.documentValidityMode,
      status: 'needs_more_info',
      category: null,
      confidenceStatus: topPending.rule.confidenceStatus,
      recognizedResidenceCategory: topPending.rule.recognizedResidenceCategory,
      purposeOfTravel: topPending.rule.purposeOfTravel ?? 'short_term_tourism_visitor',
      maxStayDays: null,
      stayUnit: topPending.rule.stayUnit,
      stayPeriodNotes: null,
      conditions: topPending.rule.conditions,
      sources: topPending.rule.sources,
      lastVerifiedAt: topPending.rule.lastVerifiedAt,
      provenanceTier: topPending.rule.provenance?.tier ?? 1,
      ruleId: topPending.rule.ruleId,
      reason: topPending.reason,
      pendingQuestions: dedupedQuestions,
      applicableValidityRequirements: topPending.applicableValidityRequirements,
      assumptionDisclosures: topPending.assumptionDisclosures,
      usedGlobalSixMonthAssumption: topPending.usedGlobalSixMonthAssumption,
      usedUserProvidedValidity: topPending.usedUserProvidedValidity,
    };
  }

  // Otherwise pick the highest-priority informative rejection
  const priorityOrder: SingleRuleCheckOutcome['status'][] = [
    'expired',
    'not_qualified',
    'partially_verified',
    'secondary_source_only',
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
    documentValidityMode: permit.documentValidityMode,
    status: topFailure.status,
    category: null,
    confidenceStatus: topFailure.rule.confidenceStatus,
    recognizedResidenceCategory: topFailure.rule.recognizedResidenceCategory,
    purposeOfTravel: topFailure.rule.purposeOfTravel ?? 'short_term_tourism_visitor',
    maxStayDays: null,
    stayUnit: topFailure.rule.stayUnit,
    stayPeriodNotes: null,
    conditions: topFailure.rule.conditions,
    sources: topFailure.rule.sources,
    lastVerifiedAt: topFailure.rule.lastVerifiedAt,
    provenanceTier:
      topFailure.rule.provenance?.tier ??
      (topFailure.rule.confidenceStatus === 'verified_official' ? 1 : 3),
    ruleId: topFailure.rule.ruleId,
    reason: topFailure.reason,
    applicableValidityRequirements: topFailure.applicableValidityRequirements,
    usedGlobalSixMonthAssumption: topFailure.usedGlobalSixMonthAssumption,
    usedUserProvidedValidity: topFailure.usedUserProvidedValidity,
    exceedsPlannedStay: topFailure.exceedsPlannedStay,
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

function finalizeResultState(result: EligibilityResult): EligibilityResult {
  const verifiedRank =
    result.confidenceStatus === 'verified_official' &&
    result.category !== 'more_information_required'
      ? VISA_CATEGORY_RANK[result.category]
      : 0;
  const filteredPending = filterAndDeduplicatePendingQuestions(
    result.pendingQuestions ?? [],
    verifiedRank
  );
  const updated: EligibilityResult = {
    ...result,
    pendingQuestions: filteredPending.length > 0 ? filteredPending : undefined,
  };
  updated.eligibilityState = computeEligibilityStatusState(updated);
  if (updated.pendingQuestions && updated.pendingQuestions.length > 0) {
    if (!updated.fallbackCategory) {
      updated.fallbackCategory =
        result.category !== 'more_information_required'
          ? result.category
          : 'visa_required';
    }
    if (!updated.potentialCategory && updated.pendingQuestions[0]) {
      updated.potentialCategory = updated.pendingQuestions[0].potentialCategory;
    }
    updated.category = 'more_information_required';
  }
  if (updated.category !== 'unknown') {
    updated.unknownReason = undefined;
    updated.unknownExplanation = undefined;
  }
  return updated;
}

/**
 * Deterministic precedence engine combining independent Citizenship and Residence evaluations.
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
    return finalizeResultState({
      ...citizenship,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: null,
      recognizedResidenceCategory: null,
      basisExplanation:
        citizenship.confidenceStatus === 'verified_official'
          ? 'Evaluated solely from selected citizenship passport rules.'
          : null,
    });
  }

  // 1. Conflicting residence rule -> force Grey / Unknown
  if (residence.status === 'conflicting' || citizenship.confidenceStatus === 'conflicting') {
    return finalizeResultState({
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
      unknownReason: citizenship.unknownReason ?? 'conflicting_rules',
      unknownExplanation:
        residence.status === 'conflicting'
          ? residence.reason
          : (citizenship.unknownExplanation ?? 'Conflicting official eligibility guidance detected.'),
      researchRecord: citizenship.researchRecord,
    });
  }

  // 2. Non-qualifying / needs_more_info / expired / secondary / unverified / missing residence rule -> preserve citizenship result
  if (residence.status !== 'qualified' || !residence.category) {
    const warnings = [...citizenship.warnings];
    if (
      residence.status === 'partially_verified' ||
      residence.status === 'secondary_source_only' ||
      residence.status === 'unverified'
    ) {
      warnings.push(residence.reason);
    }

    const combinedPending = [
      ...(citizenship.pendingQuestions ?? []),
      ...(residence.pendingQuestions ?? []),
    ];

    const combinedValidityReqs = [
      ...(citizenship.applicableValidityRequirements ?? []),
      ...(residence.applicableValidityRequirements ?? []),
    ];
    const combinedDisclosures = Array.from(
      new Set([
        ...(citizenship.assumptionDisclosures ?? []),
        ...(residence.assumptionDisclosures ?? []),
      ])
    );

    return finalizeResultState({
      ...citizenship,
      warnings,
      sources:
        residence.status !== 'missing'
          ? mergeSources(citizenship.sources, residence.sources)
          : citizenship.sources,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence.recognizedResidenceCategory,
      pendingQuestions: combinedPending.length > 0 ? combinedPending : undefined,
      applicableValidityRequirements:
        combinedValidityReqs.length > 0 ? combinedValidityReqs : undefined,
      assumptionDisclosures:
        combinedDisclosures.length > 0 ? combinedDisclosures : undefined,
      basisExplanation:
        residence.status === 'missing'
          ? 'No residence-based exemption applies; result reflects citizenship passport rules.'
          : residence.reason,
    });
  }

  // 3. Qualified verified_official residence rule!
  const citRank = VISA_CATEGORY_RANK[citizenship.category];
  const resRank = VISA_CATEGORY_RANK[residence.category];

  // Case 3a: Residence strictly improves eligibility (including upgrading unknown/unverified MIT baseline)
  if (resRank > citRank) {
    const conditions = Array.from(new Set(residence.conditions));
    const combinedPending = [...(residence.pendingQuestions ?? [])];
    const resValidityReqs = residence.applicableValidityRequirements ?? [];
    const resDisclosures = Array.from(new Set(residence.assumptionDisclosures ?? []));

    return finalizeResultState({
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
      pendingQuestions: combinedPending.length > 0 ? combinedPending : undefined,
      applicableValidityRequirements:
        resValidityReqs.length > 0 ? resValidityReqs : undefined,
      assumptionDisclosures: resDisclosures.length > 0 ? resDisclosures : undefined,
      basisExplanation: `Upgraded from citizenship baseline (${citizenship.category.replace(/_/g, ' ')}) to ${residence.category.replace(/_/g, ' ')} based on verified ${residence.recognizedResidenceCategory}.`,
      researchRecord: citizenship.researchRecord,
    });
  }

  // Case 3b: Citizenship & Residence achieve the same verified category
  if (
    resRank === citRank &&
    citizenship.confidenceStatus === 'verified_official'
  ) {
    const pickResidenceStay =
      residence.maxStayDays !== null &&
      (citizenship.maxStayDays === null || residence.maxStayDays > citizenship.maxStayDays);
    const combinedPending = [
      ...(citizenship.pendingQuestions ?? []),
      ...(residence.pendingQuestions ?? []),
    ];
    const combinedValidityReqs = [
      ...(citizenship.applicableValidityRequirements ?? []),
      ...(residence.applicableValidityRequirements ?? []),
    ];
    const combinedDisclosures = Array.from(
      new Set([
        ...(citizenship.assumptionDisclosures ?? []),
        ...(residence.assumptionDisclosures ?? []),
      ])
    );

    return finalizeResultState({
      ...citizenship,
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
      pendingQuestions: combinedPending.length > 0 ? combinedPending : undefined,
      applicableValidityRequirements:
        combinedValidityReqs.length > 0 ? combinedValidityReqs : undefined,
      assumptionDisclosures:
        combinedDisclosures.length > 0 ? combinedDisclosures : undefined,
      basisExplanation: `Both your citizenship passport and ${residence.recognizedResidenceCategory} independently grant ${citizenship.category.replace(/_/g, ' ')} access.`,
      researchRecord: citizenship.researchRecord,
    });
  }

  // Case 3c: Citizenship already grants equal or strictly MORE permissive verified access
  const combinedPending = [
    ...(citizenship.pendingQuestions ?? []),
    ...(residence.pendingQuestions ?? []),
  ];
  const combinedValidityReqs = [
    ...(citizenship.applicableValidityRequirements ?? []),
    ...(residence.applicableValidityRequirements ?? []),
  ];
  const combinedDisclosures = Array.from(
    new Set([
      ...(citizenship.assumptionDisclosures ?? []),
      ...(residence.assumptionDisclosures ?? []),
    ])
  );
  return finalizeResultState({
    ...citizenship,
    sources: mergeSources(citizenship.sources, residence.sources),
    citizenshipResult: citizenshipSnapshot,
    residenceResult: residence,
    recognizedResidenceCategory: residence.recognizedResidenceCategory,
    pendingQuestions: combinedPending.length > 0 ? combinedPending : undefined,
    applicableValidityRequirements:
      combinedValidityReqs.length > 0 ? combinedValidityReqs : undefined,
    assumptionDisclosures:
      combinedDisclosures.length > 0 ? combinedDisclosures : undefined,
    basisExplanation: `Citizenship passport already provides ${citizenship.category.replace(/_/g, ' ')}, which is more permissive than the ${residence.category.replace(/_/g, ' ')} option via ${residence.recognizedResidenceCategory}.`,
  });
}
