import {
  VISA_CATEGORY_RANK,
  computeEligibilityStatusState,
  filterAndDeduplicatePendingQuestions,
} from './eligibilityState';
import { classifyRecordFreshness } from './freshness';
import {
  PassportEligibilityEngine,
  createEmptyConfidenceDistribution,
  createEmptyVisaCounts,
  getPassportTodayIsoDate,
} from './passportEngine';
import { normalizeResidenceProfile } from './residence';
import { ResidenceEligibilityEngine } from './residenceEngine';
import { normalizeAdditionalDocuments } from './documents';
import {
  ThirdCountryVisaEligibilityEngine,
  type ThirdCountryVisaDestinationOutcome,
} from './thirdCountryVisaEngine';
import type {
  AdditionalTravelDocument,
  ApplicableValidityRequirement,
  AppliedBenefitLayer,
  CitizenshipOutcomeSnapshot,
  CombinedEligibilityResult,
  CombinedReasonCode,
  CombinedRuleVersions,
  ConfidenceStatus,
  DocumentEligibilityResult,
  EligibilityBasis,
  EligibilityEvaluationSummary,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PassportValidityProfile,
  PendingConditionQuestion,
  QualifyingPathwaySummary,
  ResidenceEligibilityResult,
  RuleSourceRef,
  SingleDocumentEvaluation,
  StayDurationUnit,
  ThirdCountryVisaLayerSnapshot,
  TravelProfile,
  TravelPurposeScope,
  VisaCategory,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';

export const COMBINED_RESOLVER_VERSION = 'combined-v1.0.0';

export interface CombinedEligibilityResolverOptions {
  passportEngine: PassportEligibilityEngine;
  residenceEngine: ResidenceEligibilityEngine;
  thirdCountryVisaEngine: ThirdCountryVisaEligibilityEngine;
}

export interface ResolveCombinedDestinationInput {
  destinationCode: string;
  passportCode: string | null;
  residenceCode: string | null;
  thirdCountryDocuments: readonly AdditionalTravelDocument[];
  passportResult: EligibilityResult;
  passportRule?: PassportRuleRecord;
  residenceResult: ResidenceEligibilityResult | null;
  thirdCountryOutcome: ThirdCountryVisaDestinationOutcome | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  evaluationDate: string;
  evaluatedAt: string;
  ruleVersions: CombinedRuleVersions;
}

const LAYER_TIE_ORDER: Record<QualifyingPathwaySummary['layer'], number> = {
  passport: 3,
  residence: 2,
  third_country_visa: 1,
};

function formatCategoryReadable(category: VisaCategory): string {
  switch (category) {
    case 'visa_free':
      return 'Visa-free';
    case 'visa_held':
      return 'Valid visa already held';
    case 'visa_on_arrival':
      return 'Visa on arrival';
    case 'eta':
      return 'eTA / Pre-arrival auth';
    case 'evisa':
      return 'eVisa';
    case 'more_information_required':
      return 'More information required';
    case 'visa_required':
      return 'Visa required';
    case 'no_admission':
      return 'No admission';
    case 'unknown':
      return 'Unknown / Unverified';
  }
}

function formatVerificationStatusLabel(confidenceStatus: ConfidenceStatus): string {
  switch (confidenceStatus) {
    case 'verified_official':
      return 'Verified official source';
    case 'partially_verified':
      return 'Partially verified (shown as Unknown)';
    case 'secondary_source_only':
      return 'Secondary reference only (shown as Unknown)';
    case 'unverified':
      return 'Unverified';
    case 'expired':
      return 'Expired (requires re-verification)';
    case 'conflicting':
      return 'Conflicting sources (shown as Unknown)';
  }
}

function mergeSources(
  ...groups: Array<readonly RuleSourceRef[] | undefined | null>
): RuleSourceRef[] {
  const seen = new Set<string>();
  const merged: RuleSourceRef[] = [];
  for (const group of groups) {
    if (!group) continue;
    for (const s of group) {
      const key = `${s.sourceId}|${s.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(s);
      }
    }
  }
  return merged;
}

function maxIsoDate(
  ...dates: Array<string | null | undefined>
): string | null {
  let best: string | null = null;
  for (const d of dates) {
    if (!d) continue;
    if (!best || d > best) best = d;
  }
  return best;
}

function normalizePlannedStayDays(raw?: number | null): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.floor(raw);
}

function isPositiveExemptionCategory(category: VisaCategory): boolean {
  return (
    category === 'visa_free' ||
    category === 'visa_held' ||
    category === 'visa_on_arrival' ||
    category === 'eta' ||
    category === 'evisa'
  );
}

function getEffectiveStayMetric(pathway: QualifyingPathwaySummary): number {
  if (pathway.stayUnit === 'unlimited') return Number.MAX_SAFE_INTEGER;
  if (pathway.maxStayDays !== null) return pathway.maxStayDays;
  return 0;
}

function compareQualifyingPathways(
  a: QualifyingPathwaySummary,
  b: QualifyingPathwaySummary
): number {
  const rankDiff = VISA_CATEGORY_RANK[b.category] - VISA_CATEGORY_RANK[a.category];
  if (rankDiff !== 0) return rankDiff;

  const stayDiff = getEffectiveStayMetric(b) - getEffectiveStayMetric(a);
  if (stayDiff !== 0) return stayDiff;

  return LAYER_TIE_ORDER[b.layer] - LAYER_TIE_ORDER[a.layer];
}

function toLayerSnapshot(
  outcome: ThirdCountryVisaDestinationOutcome | null
): ThirdCountryVisaLayerSnapshot | null {
  if (!outcome) return null;
  return {
    status: outcome.status,
    benefitType: outcome.benefitType,
    recognizedDocument: outcome.recognizedDocument,
    confidenceStatus: outcome.confidenceStatus,
    maxStayDays: outcome.maxStayDays,
    stayUnit: outcome.stayUnit,
    stayPeriodNotes: outcome.stayPeriodNotes,
    conditions: outcome.conditions,
    sources: outcome.sources,
    lastVerifiedAt: outcome.lastVerifiedAt,
    reason: outcome.reason,
    exceedsPlannedStay: outcome.exceedsPlannedStay,
    evaluationDetails: outcome.evaluationDetails,
  };
}

function serializeDocumentKey(doc: AdditionalTravelDocument): string {
  return [
    doc.documentId,
    doc.category,
    doc.visaSubcategory ?? 'null',
    doc.issuingJurisdiction,
    doc.validityStatus,
    doc.expiryDate ?? 'noexp',
    doc.documentValidityMode ?? 'assume_6_months',
    doc.entryAllowance ?? 'null',
    String(doc.previouslyUsed ?? 'null'),
    (doc.restrictions ?? []).join(','),
    doc.confirmedValidityDays ?? 'noconf',
    doc.maxRemainingValidityDays ?? 'nomax',
    Boolean(doc.progressiveMode),
  ].join(':');
}

function serializeValidityKey(validity?: PassportValidityProfile | null): string {
  if (!validity) return 'nopassval';
  return [
    validity.documentValidityMode ?? 'assume_6_months',
    validity.expiryDate ?? 'noexp',
    validity.confirmedBeyondDeparture6m ?? 'null',
    validity.confirmedBeyondDeparture3m ?? 'null',
    validity.confirmedBeyondStay3m ?? 'null',
    validity.confirmedValidityDays ?? 'null',
    validity.maxRemainingValidityDays ?? 'null',
    Boolean(validity.progressiveMode),
  ].join(':');
}

function determineEligibilityBasis(params: {
  finalStatus: VisaCategory;
  confidenceStatus: ConfidenceStatus;
  winningLayer: QualifyingPathwaySummary['layer'] | null;
  hasPassportQualifying: boolean;
  hasResidenceQualifying: boolean;
  hasDocQualifying: boolean;
}): EligibilityBasis {
  if (params.finalStatus === 'visa_held') {
    return 'visa_held';
  }
  if (params.finalStatus === 'unknown' || params.confidenceStatus !== 'verified_official') {
    return 'unknown';
  }

  const count =
    (params.hasPassportQualifying ? 1 : 0) +
    (params.hasResidenceQualifying ? 1 : 0) +
    (params.hasDocQualifying ? 1 : 0);

  if (count >= 3) return 'combined';
  if (params.hasPassportQualifying && params.hasResidenceQualifying) return 'both';
  if (params.hasPassportQualifying && params.hasDocQualifying) return 'passport_and_document';
  if (params.hasResidenceQualifying && params.hasDocQualifying) return 'residence_and_document';

  if (params.winningLayer === 'residence') return 'residence_only';
  if (params.winningLayer === 'third_country_visa') return 'document_only';
  return 'passport_only';
}

function collectSecondaryRejectionNotes(
  residenceResult: ResidenceEligibilityResult | null,
  thirdCountryOutcome: ThirdCountryVisaDestinationOutcome | null
): {
  reasonCodes: CombinedReasonCode[];
  notes: string[];
  warnings: string[];
} {
  const reasonCodes: CombinedReasonCode[] = [];
  const notes: string[] = [];
  const warnings: string[] = [];

  if (residenceResult && residenceResult.status !== 'qualified' && residenceResult.status !== 'missing' && residenceResult.status !== 'not_applicable') {
    if (residenceResult.status === 'expired') {
      reasonCodes.push('RESIDENCE_REJECTED_EXPIRED_OR_INVALID');
      notes.push(residenceResult.reason);
    } else if (residenceResult.exceedsPlannedStay) {
      reasonCodes.push('RESIDENCE_PLANNED_STAY_EXCEEDED');
      notes.push(residenceResult.reason);
    } else if (
      residenceResult.status === 'partially_verified' ||
      residenceResult.status === 'secondary_source_only' ||
      residenceResult.status === 'unverified'
    ) {
      reasonCodes.push('RESIDENCE_REJECTED_UNVERIFIED_OR_SECONDARY');
      notes.push(residenceResult.reason);
      warnings.push(residenceResult.reason);
    } else if (residenceResult.status === 'needs_more_info') {
      reasonCodes.push('RESIDENCE_NEEDS_MORE_INFO');
    } else if (residenceResult.status === 'not_qualified') {
      reasonCodes.push('RESIDENCE_REJECTED_EXPIRED_OR_INVALID');
      notes.push(residenceResult.reason);
    }
  }

  if (
    thirdCountryOutcome &&
    thirdCountryOutcome.status !== 'qualified' &&
    thirdCountryOutcome.status !== 'missing' &&
    thirdCountryOutcome.status !== 'not_applicable'
  ) {
    if (thirdCountryOutcome.status === 'expired') {
      reasonCodes.push('THIRD_COUNTRY_VISA_REJECTED_EXPIRED_OR_INVALID');
      notes.push(thirdCountryOutcome.reason);
    } else if (thirdCountryOutcome.exceedsPlannedStay) {
      reasonCodes.push('THIRD_COUNTRY_VISA_PLANNED_STAY_EXCEEDED');
      notes.push(thirdCountryOutcome.reason);
    } else if (
      thirdCountryOutcome.status === 'partially_verified' ||
      thirdCountryOutcome.status === 'secondary_source_only' ||
      thirdCountryOutcome.status === 'unverified'
    ) {
      reasonCodes.push('THIRD_COUNTRY_VISA_REJECTED_UNVERIFIED_OR_SECONDARY');
      notes.push(thirdCountryOutcome.reason);
      warnings.push(thirdCountryOutcome.reason);
    } else if (thirdCountryOutcome.status === 'needs_more_info') {
      reasonCodes.push('THIRD_COUNTRY_VISA_NEEDS_MORE_INFO');
    } else if (thirdCountryOutcome.status === 'not_qualified') {
      reasonCodes.push('THIRD_COUNTRY_VISA_REJECTED_EXPIRED_OR_INVALID');
      notes.push(thirdCountryOutcome.reason);
    }
  }

  return { reasonCodes, notes, warnings };
}

/**
 * Pure deterministic precedence resolver combining Layer 1 (Passport),
 * Layer 2 (Legal Residence), and Layer 3 (Third-Country Visa / Permit).
 * Implements Rules A–E cleanly without altering any underlying layer engine.
 */
export function resolveCombinedDestination(
  input: ResolveCombinedDestinationInput
): EligibilityResult {
  const {
    destinationCode,
    passportCode,
    residenceCode,
    thirdCountryDocuments,
    passportResult,
    passportRule,
    residenceResult,
    thirdCountryOutcome,
    purposeOfTravel = 'short_term_tourism_visitor',
    plannedStayDays = null,
    evaluationDate,
    evaluatedAt,
    ruleVersions,
  } = input;

  const normalizedPlannedStay = normalizePlannedStayDays(plannedStayDays);

  const passportBaselineSnapshot: CitizenshipOutcomeSnapshot = {
    category: passportResult.category,
    confidenceStatus: passportResult.confidenceStatus,
    maxStayDays: passportResult.maxStayDays,
    stayPeriodNotes: passportResult.stayPeriodNotes,
    conditions: passportResult.conditions,
    sources: passportResult.sources,
    lastVerifiedAt: passportResult.lastVerifiedAt,
    ruleId: passportResult.ruleId,
  };

  // Evaluate whether plannedStayDays disqualifies an otherwise verified Layer-1 exemption
  const passportStayExceeded = Boolean(
    normalizedPlannedStay !== null &&
      passportResult.confidenceStatus === 'verified_official' &&
      isPositiveExemptionCategory(passportResult.category) &&
      passportResult.maxStayDays !== null &&
      normalizedPlannedStay > passportResult.maxStayDays
  );

  const effectivePassportCategory: VisaCategory = passportStayExceeded
    ? 'visa_required'
    : passportResult.category;

  const docDetails: DocumentEligibilityResult | null =
    thirdCountryOutcome?.evaluationDetails ?? null;
  const thirdCountrySnapshot = toLayerSnapshot(thirdCountryOutcome);

  const reasonCodes = new Set<CombinedReasonCode>();
  const secondaryNotes = collectSecondaryRejectionNotes(
    residenceResult,
    thirdCountryOutcome
  );
  for (const rc of secondaryNotes.reasonCodes) {
    reasonCodes.add(rc);
  }

  // Track 6-month assumption vs explicit expiry indicators
  const usedSixMonthAssumption = Boolean(
    (passportResult.applicableValidityRequirements ?? []).some(
      (r) => r.isSatisfiedByAssumption
    ) ||
      residenceResult?.usedGlobalSixMonthAssumption ||
      thirdCountryOutcome?.usedGlobalSixMonthAssumption
  );
  const usedUserExpiry = Boolean(
    (passportResult.applicableValidityRequirements ?? []).some(
      (r) => r.isConfirmedByUser || r.isDisqualified
    ) ||
      residenceResult?.usedUserProvidedValidity ||
      thirdCountryOutcome?.usedUserProvidedValidity
  );
  if (usedSixMonthAssumption) reasonCodes.add('ASSUMED_SIX_MONTH_VALIDITY');
  if (usedUserExpiry) reasonCodes.add('USER_PROVIDED_EXPIRY');

  // Helper to attach freshness/combined payload cleanly
  const finalizeOutput = (params: {
    finalStatus: VisaCategory;
    confidenceStatus: ConfidenceStatus;
    eligibilityBasis: EligibilityBasis;
    appliedBenefitLayer: AppliedBenefitLayer;
    alternativeQualifyingPathways: QualifyingPathwaySummary[];
    maxStayDays: number | null;
    stayUnit: StayDurationUnit;
    stayPeriodNotes: string | null;
    conditions: string[];
    sources: RuleSourceRef[];
    lastVerifiedAt: string | null;
    warnings: string[];
    ruleId: string | null;
    pendingQuestions?: PendingConditionQuestion[];
    fallbackCategory?: VisaCategory | null;
    potentialCategory?: VisaCategory | null;
    applicableValidityRequirements?: ApplicableValidityRequirement[];
    assumptionDisclosures?: string[];
    unknownReason?: EligibilityResult['unknownReason'];
    unknownExplanation?: string;
    explanation: string;
    differenceFromPassportExplanation: string | null;
    qualifyingDocumentId?: string | null;
    qualifyingDocumentLabel?: string | null;
    recognizedResidenceCategory?: string | null;
    requiredCombination?: string | null;
  }): EligibilityResult => {
    const tempForState: Pick<
      EligibilityResult,
      'category' | 'eligibilityBasis' | 'conditions' | 'pendingQuestions'
    > = {
      category: params.finalStatus,
      eligibilityBasis: params.eligibilityBasis,
      conditions: params.conditions,
      pendingQuestions: params.pendingQuestions,
    };
    const eligibilityState = computeEligibilityStatusState(tempForState);
    const reasonCodesList = Array.from(reasonCodes);

    const combinedResult: CombinedEligibilityResult = {
      passportCode,
      residenceCode,
      thirdCountryDocuments: [...thirdCountryDocuments],
      destinationCode,
      passportBaselineResult: passportBaselineSnapshot,
      residenceLayerResult: residenceResult,
      thirdCountryVisaLayerResult: thirdCountrySnapshot,
      finalStatus: params.finalStatus,
      eligibilityState,
      appliedBenefitLayer: params.appliedBenefitLayer,
      alternativeQualifyingPathways: params.alternativeQualifyingPathways,
      conditions: params.conditions,
      requiredUserInformation: params.pendingQuestions ?? [],
      maxStayDays: params.maxStayDays,
      stayUnit: params.stayUnit,
      stayPeriodNotes: params.stayPeriodNotes,
      purposeOfTravel,
      plannedStayDays: normalizedPlannedStay,
      sources: params.sources,
      confidenceStatus: params.confidenceStatus,
      verificationStatusLabel: formatVerificationStatusLabel(
        params.confidenceStatus
      ),
      evaluatedAt,
      evaluationDate,
      ruleVersions,
      explanation: params.explanation,
      differenceFromPassportExplanation:
        params.differenceFromPassportExplanation,
      reasonCodes: reasonCodesList,
    };

    const freshnessStatus = classifyRecordFreshness({
      rule: passportRule,
      evaluationDate,
    });
    const lastChangedAt =
      passportRule?.lastChangedAt ?? passportRule?.effectiveFrom ?? null;
    const provenanceTier =
      passportRule?.provenance?.tier ??
      (params.confidenceStatus === 'verified_official'
        ? 1
        : passportRule
          ? 3
          : null);

    return {
      destinationCode,
      category: params.finalStatus,
      confidenceStatus: params.confidenceStatus,
      eligibilityBasis: params.eligibilityBasis,
      maxStayDays: params.maxStayDays,
      stayUnit: params.stayUnit,
      stayPeriodNotes: params.stayPeriodNotes,
      conditions: params.conditions,
      sources: params.sources,
      lastVerifiedAt: params.lastVerifiedAt,
      warnings: params.warnings,
      ruleId: params.ruleId,
      citizenshipResult: passportBaselineSnapshot,
      residenceResult,
      recognizedResidenceCategory:
        params.recognizedResidenceCategory ??
        residenceResult?.recognizedResidenceCategory ??
        null,
      documentResult: docDetails,
      qualifyingDocumentId: params.qualifyingDocumentId ?? null,
      qualifyingDocumentLabel: params.qualifyingDocumentLabel ?? null,
      requiredCombination: params.requiredCombination ?? null,
      basisExplanation: params.explanation,
      eligibilityState,
      pendingQuestions:
        params.pendingQuestions && params.pendingQuestions.length > 0
          ? params.pendingQuestions
          : undefined,
      fallbackCategory: params.fallbackCategory ?? null,
      potentialCategory: params.potentialCategory ?? null,
      applicableValidityRequirements:
        params.applicableValidityRequirements &&
        params.applicableValidityRequirements.length > 0
          ? params.applicableValidityRequirements
          : undefined,
      satisfiedConditions: passportResult.satisfiedConditions,
      missingInformation: passportResult.missingInformation,
      assumptionDisclosures:
        params.assumptionDisclosures && params.assumptionDisclosures.length > 0
          ? params.assumptionDisclosures
          : undefined,
      unknownReason:
        params.finalStatus === 'unknown' ? params.unknownReason : undefined,
      unknownExplanation:
        params.finalStatus === 'unknown' ? params.unknownExplanation : undefined,
      freshnessStatus,
      lastChangedAt,
      provenanceTier,
      researchRecord:
        params.finalStatus === 'unknown'
          ? passportResult.researchRecord
          : undefined,
      appliedBenefitLayer: params.appliedBenefitLayer,
      alternativeQualifyingPathways: params.alternativeQualifyingPathways,
      differenceFromPassportExplanation:
        params.differenceFromPassportExplanation,
      reasonCodes: reasonCodesList,
      ruleVersions,
      evaluatedAt,
      purposeOfTravel,
      plannedStayDays: normalizedPlannedStay,
      combinedResult,
    };
  };

  // No passport selected -> unknown
  if (!passportCode) {
    reasonCodes.add('PASSPORT_UNKNOWN_PRESERVED');
    return finalizeOutput({
      finalStatus: 'unknown',
      confidenceStatus: 'unverified',
      eligibilityBasis: 'unknown',
      appliedBenefitLayer: 'none',
      alternativeQualifyingPathways: [],
      maxStayDays: null,
      stayUnit: 'unspecified',
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      warnings: ['No citizenship passport selected.'],
      ruleId: null,
      unknownReason: 'no_citizenship_selected',
      unknownExplanation:
        'Select a citizenship passport to evaluate official entry rules.',
      explanation: 'No citizenship passport selected.',
      differenceFromPassportExplanation: null,
    });
  }

  // Rule A & Rule E: Conflicting rule handling
  const passportConflicting = passportResult.confidenceStatus === 'conflicting';
  const residenceConflicting = residenceResult?.status === 'conflicting';
  const docConflicting = thirdCountryOutcome?.status === 'conflicting';
  const passportVerifiedVisaFree =
    passportResult.confidenceStatus === 'verified_official' &&
    effectivePassportCategory === 'visa_free';

  if (
    passportConflicting ||
    (!passportVerifiedVisaFree && (residenceConflicting || docConflicting))
  ) {
    reasonCodes.add('CONFLICTING_RULE_UNKNOWN');
    const conflictSources = mergeSources(
      passportResult.sources,
      residenceResult?.sources,
      thirdCountryOutcome?.sources
    );
    const conflictReason = residenceConflicting
      ? residenceResult!.reason
      : docConflicting
        ? thirdCountryOutcome!.reason
        : passportResult.unknownExplanation ??
          'Conflicting official eligibility guidance detected.';

    return finalizeOutput({
      finalStatus: 'unknown',
      confidenceStatus: 'conflicting',
      eligibilityBasis: 'unknown',
      appliedBenefitLayer: 'none',
      alternativeQualifyingPathways: [],
      maxStayDays: null,
      stayUnit: 'unspecified',
      stayPeriodNotes: null,
      conditions: [],
      sources: conflictSources,
      lastVerifiedAt: maxIsoDate(
        passportResult.lastVerifiedAt,
        residenceResult?.lastVerifiedAt,
        thirdCountryOutcome?.lastVerifiedAt
      ),
      warnings: [
        ...passportResult.warnings,
        ...(residenceConflicting ? [residenceResult!.reason] : []),
        ...(docConflicting ? [thirdCountryOutcome!.reason] : []),
      ],
      ruleId:
        residenceResult?.ruleId ??
        docDetails?.ruleId ??
        passportResult.ruleId,
      unknownReason: passportResult.unknownReason ?? 'conflicting_rules',
      unknownExplanation: conflictReason,
      explanation:
        'Conflicting official rules exist for this corridor; marked Unknown until reconciled.',
      differenceFromPassportExplanation:
        !passportConflicting && (residenceConflicting || docConflicting)
          ? `Passport baseline (${formatCategoryReadable(passportResult.category)}) cannot be overridden because an applicable layer rule has conflicting official sources.`
          : null,
    });
  }

  // Rule A & Rule E: Explicit nationality entry ban (no_admission) cannot be casually bypassed
  if (
    passportResult.confidenceStatus === 'verified_official' &&
    effectivePassportCategory === 'no_admission'
  ) {
    reasonCodes.add('PASSPORT_NO_ADMISSION');
    const rejectionSummary =
      secondaryNotes.notes.length > 0
        ? `Passport baseline is No admission; ${secondaryNotes.notes.join(' ')}`
        : null;
    return finalizeOutput({
      finalStatus: 'no_admission',
      confidenceStatus: 'verified_official',
      eligibilityBasis: 'passport_only',
      appliedBenefitLayer: 'passport',
      alternativeQualifyingPathways: [],
      maxStayDays: null,
      stayUnit: 'unspecified',
      stayPeriodNotes: passportResult.stayPeriodNotes,
      conditions: passportResult.conditions,
      sources: passportResult.sources,
      lastVerifiedAt: passportResult.lastVerifiedAt,
      warnings: [
        ...passportResult.warnings,
        ...secondaryNotes.warnings,
      ],
      ruleId: passportResult.ruleId,
      explanation:
        'Ordinary passport rules prohibit admission to this destination.',
      differenceFromPassportExplanation: rejectionSummary,
    });
  }

  // Collect ALL independent verified qualifying positive pathways (Rules A–D)
  const qualifyingPathways: QualifyingPathwaySummary[] = [];

  if (
    passportResult.confidenceStatus === 'verified_official' &&
    isPositiveExemptionCategory(effectivePassportCategory)
  ) {
    reasonCodes.add('PASSPORT_VERIFIED_BASELINE');
    qualifyingPathways.push({
      layer: 'passport',
      category: effectivePassportCategory,
      recognizedCategory: `Ordinary ${passportCode} Passport`,
      ruleId: passportResult.ruleId,
      maxStayDays: passportResult.maxStayDays,
      stayUnit:
        passportRule?.stayUnit ??
        (passportResult.maxStayDays !== null ? 'days' : 'unlimited'),
      stayPeriodNotes: passportResult.stayPeriodNotes,
      conditions: [...passportResult.conditions],
      sources: [...passportResult.sources],
      lastVerifiedAt: passportResult.lastVerifiedAt,
      reason: `Ordinary passport grants ${formatCategoryReadable(effectivePassportCategory)}.`,
    });
  }

  if (
    residenceResult &&
    residenceResult.status === 'qualified' &&
    residenceResult.confidenceStatus === 'verified_official' &&
    residenceResult.category !== null &&
    !residenceResult.exceedsPlannedStay
  ) {
    qualifyingPathways.push({
      layer: 'residence',
      category: residenceResult.category,
      recognizedCategory:
        residenceResult.recognizedResidenceCategory ??
        `${residenceResult.issuingJurisdiction} Legal Residence`,
      ruleId: residenceResult.ruleId,
      maxStayDays: residenceResult.maxStayDays,
      stayUnit:
        residenceResult.stayUnit ??
        (residenceResult.maxStayDays !== null ? 'days' : 'unlimited'),
      stayPeriodNotes: residenceResult.stayPeriodNotes,
      conditions: [...residenceResult.conditions],
      sources: [...residenceResult.sources],
      lastVerifiedAt: residenceResult.lastVerifiedAt,
      reason: residenceResult.reason,
    });
  }

  const qualifyingDocEvaluations: SingleDocumentEvaluation[] = (
    docDetails?.evaluatedDocuments ?? []
  ).filter(
    (ev) =>
      ev.status === 'qualified' &&
      ev.confidenceStatus === 'verified_official' &&
      ev.visaCategory !== null &&
      !ev.exceedsPlannedStay
  );

  for (const ev of qualifyingDocEvaluations) {
    qualifyingPathways.push({
      layer: 'third_country_visa',
      category: ev.visaCategory!,
      recognizedCategory:
        ev.recognizedDocumentCategory ?? ev.documentLabel,
      ruleId: ev.ruleId,
      documentId: ev.documentId,
      maxStayDays: ev.maxStayDays,
      stayUnit:
        ev.stayUnit ??
        (ev.maxStayDays !== null ? 'days' : 'unspecified'),
      stayPeriodNotes: ev.stayPeriodNotes,
      conditions: [...ev.conditions],
      sources: [...ev.sources],
      lastVerifiedAt: ev.lastVerifiedAt,
      reason: ev.reason,
    });
  }

  qualifyingPathways.sort(compareQualifyingPathways);

  const topVerifiedRank =
    qualifyingPathways.length > 0
      ? VISA_CATEGORY_RANK[qualifyingPathways[0].category]
      : 0;

  // Gather progressive pending questions across all applicable layers, filtered strictly against topVerifiedRank
  const rawPendingQuestions: PendingConditionQuestion[] = [
    ...(passportResult.pendingQuestions ?? []),
    ...(residenceResult?.status === 'needs_more_info'
      ? residenceResult.pendingQuestions ?? []
      : []),
    ...(docDetails?.pendingQuestions ?? []),
  ];
  const pendingQuestions = filterAndDeduplicatePendingQuestions(
    rawPendingQuestions,
    topVerifiedRank
  );

  // Case 1: At least one verified positive qualifying pathway exists AND no higher-rank pending question blocks finality
  if (qualifyingPathways.length > 0 && pendingQuestions.length === 0) {
    const winner = qualifyingPathways[0];
    const winningRank = VISA_CATEGORY_RANK[winner.category];

    // Identify distinct layers that independently qualify at the winning rank (or overall positive access)
    const distinctQualifyingLayers = new Set(
      qualifyingPathways.map((p) => p.layer)
    );
    const winningRankLayers = new Set(
      qualifyingPathways
        .filter((p) => VISA_CATEGORY_RANK[p.category] === winningRank)
        .map((p) => p.layer)
    );

    const hasPassportQualifying = distinctQualifyingLayers.has('passport');
    const hasResidenceQualifying = distinctQualifyingLayers.has('residence');
    const hasDocQualifying = distinctQualifyingLayers.has('third_country_visa');

    let appliedBenefitLayer: AppliedBenefitLayer = winner.layer;
    if (winningRankLayers.size > 1) {
      appliedBenefitLayer = 'multiple';
      reasonCodes.add('MULTIPLE_INDEPENDENT_PATHWAYS');
    } else if (
      qualifyingPathways.length > 1 &&
      winner.layer === 'third_country_visa' &&
      qualifyingDocEvaluations.length > 1 &&
      !hasPassportQualifying &&
      !hasResidenceQualifying
    ) {
      // Multiple third-country visas independently qualify
      appliedBenefitLayer = 'third_country_visa';
      reasonCodes.add('MULTIPLE_INDEPENDENT_PATHWAYS');
    }

    if (
      winner.layer === 'residence' ||
      (winningRankLayers.has('residence') && !hasPassportQualifying)
    ) {
      reasonCodes.add(
        hasPassportQualifying &&
          VISA_CATEGORY_RANK[effectivePassportCategory] === winningRank
          ? 'RESIDENCE_CO_EQUAL_PATHWAY'
          : 'RESIDENCE_UPGRADE_APPLIED'
      );
    } else if (hasResidenceQualifying) {
      reasonCodes.add('RESIDENCE_CO_EQUAL_PATHWAY');
    }

    if (winner.category === 'visa_held') {
      reasonCodes.add('THIRD_COUNTRY_VISA_HELD_DIRECT');
    } else if (
      winner.layer === 'third_country_visa' ||
      (winningRankLayers.has('third_country_visa') && !hasPassportQualifying)
    ) {
      reasonCodes.add(
        hasPassportQualifying &&
          VISA_CATEGORY_RANK[effectivePassportCategory] === winningRank
          ? 'THIRD_COUNTRY_VISA_CO_EQUAL_PATHWAY'
          : 'THIRD_COUNTRY_VISA_UPGRADE_APPLIED'
      );
    } else if (hasDocQualifying) {
      reasonCodes.add('THIRD_COUNTRY_VISA_CO_EQUAL_PATHWAY');
    }

    if (passportStayExceeded) {
      reasonCodes.add('PASSPORT_PLANNED_STAY_EXCEEDED');
    }

    // Rule D: Keep winning rule's conditions strictly separated — never merge unrelated conditions
    const isolatedConditions = Array.from(new Set(winner.conditions));

    // Validity requirements & assumption disclosures strictly tied to active/winning layers (or passport baseline)
    const validityReqs: ApplicableValidityRequirement[] = [];
    const disclosures: string[] = [];
    if (winner.layer === 'passport') {
      validityReqs.push(
        ...(passportResult.applicableValidityRequirements ?? [])
      );
      disclosures.push(...(passportResult.assumptionDisclosures ?? []));
    } else if (winner.layer === 'residence') {
      validityReqs.push(
        ...(residenceResult?.applicableValidityRequirements ?? [])
      );
      disclosures.push(...(residenceResult?.assumptionDisclosures ?? []));
    } else {
      const winningDocEval = qualifyingDocEvaluations.find(
        (d) => d.documentId === winner.documentId
      );
      validityReqs.push(
        ...(winningDocEval?.applicableValidityRequirements ??
          docDetails?.applicableValidityRequirements ??
          [])
      );
      disclosures.push(
        ...(winningDocEval?.assumptionDisclosures ??
          docDetails?.assumptionDisclosures ??
          [])
      );
    }

    const warnings = [...secondaryNotes.warnings];
    if (passportVerifiedVisaFree && (residenceConflicting || docConflicting)) {
      reasonCodes.add('CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED');
      warnings.push(
        'Verified ordinary passport visa-free eligibility is preserved; a secondary layer rule had conflicting guidance.'
      );
    }

    const eligibilityBasis = determineEligibilityBasis({
      finalStatus: winner.category,
      confidenceStatus: 'verified_official',
      winningLayer: winner.layer,
      hasPassportQualifying,
      hasResidenceQualifying,
      hasDocQualifying,
    });

    const winningDocEval =
      winner.layer === 'third_country_visa'
        ? qualifyingDocEvaluations.find(
            (d) => d.documentId === winner.documentId
          ) ?? qualifyingDocEvaluations[0]
        : null;

    const passportLabel =
      passportResult.confidenceStatus === 'verified_official'
        ? formatCategoryReadable(passportResult.category)
        : 'Unknown / Unverified';
    const winnerLabel = formatCategoryReadable(winner.category);

    let explanation = winner.reason;
    let differenceFromPassportExplanation: string | null = null;

    if (
      winner.layer === 'passport' &&
      winningRankLayers.size === 1 &&
      qualifyingPathways.length === 1
    ) {
      explanation = `Ordinary ${passportCode} passport grants ${winnerLabel} access.`;
      if (secondaryNotes.notes.length > 0) {
        differenceFromPassportExplanation = `Verified passport baseline (${winnerLabel}) preserved: ${secondaryNotes.notes.join(' ')}`;
      }
    } else if (
      winner.layer === 'passport' &&
      qualifyingPathways.length > 1
    ) {
      const altLabels = qualifyingPathways
        .slice(1)
        .map((p) => p.recognizedCategory);
      explanation = `Ordinary ${passportCode} passport grants ${winnerLabel}; ${altLabels.join(' / ')} also independently qualifies.`;
      differenceFromPassportExplanation = `Passport baseline already provides ${winnerLabel}; additional qualifying pathway (${altLabels.join(', ')}) confirms alternative entry basis.`;
    } else if (
      appliedBenefitLayer === 'multiple' &&
      !hasPassportQualifying
    ) {
      const pathwayNames = qualifyingPathways.map((p) => p.recognizedCategory);
      explanation = `Upgraded from passport baseline (${passportLabel}) to ${winnerLabel}; independently qualified via ${pathwayNames.join(' and ')}.`;
      differenceFromPassportExplanation = `Passport baseline is ${passportLabel}; upgraded to ${winnerLabel} independently via ${pathwayNames.join(' and ')}.`;
    } else if (winner.layer === 'residence') {
      explanation = `Upgraded from passport baseline (${passportLabel}) to ${winnerLabel} based on verified ${winner.recognizedCategory}.`;
      differenceFromPassportExplanation = passportStayExceeded
        ? `Ordinary passport stay (${passportResult.maxStayDays} days) is below your ${normalizedPlannedStay}-day planned stay; verified ${winner.recognizedCategory} qualifies for ${winnerLabel}${winner.maxStayDays ? ` up to ${winner.maxStayDays} days` : ''}.`
        : `Passport baseline is ${passportLabel}; upgraded to ${winnerLabel} using verified ${winner.recognizedCategory}.`;
    } else if (winner.category === 'visa_held') {
      explanation = winner.reason;
      differenceFromPassportExplanation = `Passport baseline is ${passportLabel}; entry is already covered by your valid ${winner.recognizedCategory}.`;
    } else {
      explanation = `Upgraded from passport baseline (${passportLabel}) to ${winnerLabel} based on verified ${winner.recognizedCategory}.`;
      differenceFromPassportExplanation = passportStayExceeded
        ? `Ordinary passport stay (${passportResult.maxStayDays} days) is below your ${normalizedPlannedStay}-day planned stay; verified ${winner.recognizedCategory} qualifies for ${winnerLabel}${winner.maxStayDays ? ` up to ${winner.maxStayDays} days` : ''}.`
        : `Passport baseline is ${passportLabel}; upgraded to ${winnerLabel} using verified ${winner.recognizedCategory}.`;
    }

    const requiredCombination =
      winner.layer === 'third_country_visa' &&
      winningDocEval?.requiredResidenceJurisdictions &&
      winningDocEval.requiredResidenceJurisdictions.length > 0
        ? `${winningDocEval.requiredResidenceJurisdictions.join('/')} Residence + ${winningDocEval.documentLabel}`
        : null;

    return finalizeOutput({
      finalStatus: winner.category,
      confidenceStatus: 'verified_official',
      eligibilityBasis,
      appliedBenefitLayer,
      alternativeQualifyingPathways: qualifyingPathways,
      maxStayDays: winner.maxStayDays,
      stayUnit: winner.stayUnit ?? (winner.maxStayDays !== null ? 'days' : 'unlimited'),
      stayPeriodNotes: winner.stayPeriodNotes,
      conditions: isolatedConditions,
      sources: mergeSources(winner.sources, ...qualifyingPathways.map((p) => p.sources), passportResult.sources),
      lastVerifiedAt: maxIsoDate(
        winner.lastVerifiedAt,
        passportResult.lastVerifiedAt
      ),
      warnings,
      ruleId: winner.ruleId,
      fallbackCategory:
        passportResult.confidenceStatus === 'verified_official'
          ? effectivePassportCategory
          : 'unknown',
      potentialCategory: winner.category,
      applicableValidityRequirements: validityReqs,
      assumptionDisclosures: Array.from(new Set(disclosures)),
      explanation,
      differenceFromPassportExplanation,
      qualifyingDocumentId: winningDocEval?.documentId ?? null,
      qualifyingDocumentLabel:
        winningDocEval?.documentLabel ??
        (winner.layer === 'third_country_visa' ? winner.recognizedCategory : null),
      recognizedResidenceCategory:
        residenceResult?.recognizedResidenceCategory ?? null,
      requiredCombination,
    });
  }

  // Case 2: Pending user questions exist that could raise eligibility above topVerifiedRank
  if (pendingQuestions.length > 0) {
    if (passportResult.category === 'more_information_required') {
      reasonCodes.add('PASSPORT_MORE_INFO_REQUIRED');
    }
    const topPotential = pendingQuestions.reduce<VisaCategory>((best, q) => {
      return VISA_CATEGORY_RANK[q.potentialCategory] > VISA_CATEGORY_RANK[best]
        ? q.potentialCategory
        : best;
    }, pendingQuestions[0].potentialCategory);

    // Safe fallback NEVER converts unknown passport baseline into visa_required!
    const safeFallback: VisaCategory =
      qualifyingPathways.length > 0
        ? qualifyingPathways[0].category
        : passportResult.confidenceStatus === 'verified_official'
          ? effectivePassportCategory === 'more_information_required'
            ? passportResult.fallbackCategory ?? 'visa_required'
            : effectivePassportCategory
          : 'unknown';

    const combinedValidityReqs = [
      ...(passportResult.applicableValidityRequirements ?? []),
      ...(residenceResult?.applicableValidityRequirements ?? []),
      ...(docDetails?.applicableValidityRequirements ?? []),
    ];
    const combinedDisclosures = Array.from(
      new Set([
        ...(passportResult.assumptionDisclosures ?? []),
        ...(residenceResult?.assumptionDisclosures ?? []),
        ...(docDetails?.assumptionDisclosures ?? []),
      ])
    );

    const askingLayers = Array.from(
      new Set(
        pendingQuestions.map((q) =>
          q.targetLayer === 'passport'
            ? 'passport validity'
            : q.targetLayer === 'residence'
              ? 'legal residence'
              : 'third-country visa'
        )
      )
    );

    const hasPassportQuestion = pendingQuestions.some(
      (q) => q.targetLayer === 'passport'
    );
    const hasResidenceQuestion = pendingQuestions.some(
      (q) => q.targetLayer === 'residence'
    );
    const hasDocQuestion = pendingQuestions.some(
      (q) => q.targetLayer === 'document'
    );

    const appliedBenefitLayer: AppliedBenefitLayer =
      hasPassportQuestion && !hasResidenceQuestion && !hasDocQuestion
        ? 'passport'
        : hasResidenceQuestion && !hasPassportQuestion && !hasDocQuestion
          ? 'residence'
          : hasDocQuestion && !hasPassportQuestion && !hasResidenceQuestion
            ? 'third_country_visa'
            : pendingQuestions.length > 1
              ? 'multiple'
              : 'none';

    const eligibilityBasis: EligibilityBasis =
      hasPassportQuestion && !hasResidenceQuestion && !hasDocQuestion
        ? 'passport_only'
        : hasResidenceQuestion && !hasPassportQuestion && !hasDocQuestion
          ? 'residence_only'
          : hasDocQuestion && !hasPassportQuestion && !hasResidenceQuestion
            ? 'document_only'
            : 'combined';

    const passportLabel =
      passportResult.confidenceStatus === 'verified_official'
        ? formatCategoryReadable(passportResult.category)
        : 'Unknown / Unverified';

    const diffExplanation = !hasPassportQuestion
      ? `Passport baseline is ${passportLabel}; confirming your ${askingLayers.join(' and ')} details is required before granting ${formatCategoryReadable(topPotential)}.`
      : null;

    return finalizeOutput({
      finalStatus: 'more_information_required',
      confidenceStatus: 'verified_official',
      eligibilityBasis,
      appliedBenefitLayer,
      alternativeQualifyingPathways: qualifyingPathways,
      maxStayDays:
        qualifyingPathways[0]?.maxStayDays ?? passportResult.maxStayDays,
      stayUnit:
        qualifyingPathways[0]?.stayUnit ??
        passportRule?.stayUnit ??
        'unspecified',
      stayPeriodNotes:
        qualifyingPathways[0]?.stayPeriodNotes ??
        passportResult.stayPeriodNotes,
      conditions:
        qualifyingPathways[0]?.conditions ?? passportResult.conditions,
      sources: mergeSources(
        passportResult.sources,
        residenceResult?.sources,
        thirdCountryOutcome?.sources
      ),
      lastVerifiedAt: maxIsoDate(
        passportResult.lastVerifiedAt,
        residenceResult?.lastVerifiedAt,
        thirdCountryOutcome?.lastVerifiedAt
      ),
      warnings: [...passportResult.warnings, ...secondaryNotes.warnings],
      ruleId:
        residenceResult?.ruleId ?? docDetails?.ruleId ?? passportResult.ruleId,
      pendingQuestions,
      fallbackCategory: safeFallback,
      potentialCategory: topPotential,
      applicableValidityRequirements: combinedValidityReqs,
      assumptionDisclosures: combinedDisclosures,
      explanation: `Additional confirmation needed (${askingLayers.join(', ')}) to evaluate ${formatCategoryReadable(topPotential)} entry.`,
      differenceFromPassportExplanation: diffExplanation,
    });
  }

  // Case 3: No qualifying exemption & no pending questions -> preserve passport baseline (visa_required OR unknown)
  if (passportResult.confidenceStatus !== 'verified_official') {
    reasonCodes.add('PASSPORT_UNKNOWN_PRESERVED');
    const diffExplanation =
      secondaryNotes.notes.length > 0
        ? `Passport baseline remains Unknown / Unverified: ${secondaryNotes.notes.join(' ')}`
        : null;
    return finalizeOutput({
      finalStatus: 'unknown',
      confidenceStatus: passportResult.confidenceStatus,
      eligibilityBasis: 'unknown',
      appliedBenefitLayer: 'none',
      alternativeQualifyingPathways: [],
      maxStayDays: null,
      stayUnit: 'unspecified',
      stayPeriodNotes: null,
      conditions: [],
      sources: mergeSources(
        passportResult.sources,
        residenceResult && residenceResult.status !== 'missing'
          ? residenceResult.sources
          : undefined,
        thirdCountryOutcome && thirdCountryOutcome.status !== 'missing'
          ? thirdCountryOutcome.sources
          : undefined
      ),
      lastVerifiedAt: passportResult.lastVerifiedAt,
      warnings: [...passportResult.warnings, ...secondaryNotes.warnings],
      ruleId: passportResult.ruleId,
      unknownReason: passportResult.unknownReason ?? 'rule_exists_unverified',
      unknownExplanation: passportResult.unknownExplanation,
      explanation:
        passportResult.unknownExplanation ??
        'Ordinary passport rules are not yet officially verified for this corridor.',
      differenceFromPassportExplanation: diffExplanation,
    });
  }

  // Verified passport baseline (visa_required, or visa_free/voa downgraded to visa_required by plannedStayDays)
  if (passportStayExceeded) {
    reasonCodes.add('PASSPORT_PLANNED_STAY_EXCEEDED');
  } else {
    reasonCodes.add('PASSPORT_VISA_REQUIRED');
  }

  const stayExceededWarning = passportStayExceeded
    ? `Planned stay of ${normalizedPlannedStay} days exceeds the ${passportResult.maxStayDays}-day maximum stay allowed under ordinary passport rules.`
    : null;

  const rejectionNotesCombined = [
    ...(stayExceededWarning ? [stayExceededWarning] : []),
    ...secondaryNotes.notes,
  ];

  const diffExplanation =
    rejectionNotesCombined.length > 0
      ? rejectionNotesCombined.join(' ')
      : null;

  return finalizeOutput({
    finalStatus: effectivePassportCategory,
    confidenceStatus: 'verified_official',
    eligibilityBasis: 'passport_only',
    appliedBenefitLayer: passportStayExceeded ? 'none' : 'passport',
    alternativeQualifyingPathways: [],
    maxStayDays: passportStayExceeded ? null : passportResult.maxStayDays,
    stayUnit: passportStayExceeded
      ? 'unspecified'
      : passportRule?.stayUnit ??
        (passportResult.maxStayDays !== null ? 'days' : 'unspecified'),
    stayPeriodNotes: passportStayExceeded
      ? stayExceededWarning
      : passportResult.stayPeriodNotes,
    conditions: passportResult.conditions,
    sources: mergeSources(
      passportResult.sources,
      residenceResult && residenceResult.status !== 'missing'
        ? residenceResult.sources
        : undefined,
      thirdCountryOutcome && thirdCountryOutcome.status !== 'missing'
        ? thirdCountryOutcome.sources
        : undefined
    ),
    lastVerifiedAt: passportResult.lastVerifiedAt,
    warnings: [
      ...passportResult.warnings,
      ...(stayExceededWarning ? [stayExceededWarning] : []),
      ...secondaryNotes.warnings,
    ],
    ruleId: passportResult.ruleId,
    fallbackCategory: 'visa_required',
    potentialCategory: passportResult.potentialCategory ?? effectivePassportCategory,
    applicableValidityRequirements: passportResult.applicableValidityRequirements,
    assumptionDisclosures: passportResult.assumptionDisclosures,
    explanation:
      stayExceededWarning ??
      `Evaluated from ordinary ${passportCode} passport rules: ${formatCategoryReadable(effectivePassportCategory)}.`,
    differenceFromPassportExplanation: diffExplanation,
  });
}

/**
 * Isolated Phase 4 Combined Eligibility Resolver.
 * Evaluates Layer 1 (PassportEligibilityEngine), Layer 2 (ResidenceEligibilityEngine),
 * and Layer 3 (ThirdCountryVisaEligibilityEngine) independently without modifying their logic,
 * then applies deterministic precedence Rules A–E to produce an explainable global result.
 */
export class CombinedEligibilityResolver {
  private readonly passportEngine: PassportEligibilityEngine;
  private readonly residenceEngine: ResidenceEligibilityEngine;
  private readonly thirdCountryVisaEngine: ThirdCountryVisaEligibilityEngine;
  private readonly cache = new Map<string, EligibilityEvaluationSummary>();

  constructor(options: CombinedEligibilityResolverOptions) {
    this.passportEngine = options.passportEngine;
    this.residenceEngine = options.residenceEngine;
    this.thirdCountryVisaEngine = options.thirdCountryVisaEngine;
  }

  public getPhaseMode() {
    return 'combined' as const;
  }

  public getPassportEngine(): PassportEligibilityEngine {
    return this.passportEngine;
  }

  public getResidenceEngine(): ResidenceEligibilityEngine {
    return this.residenceEngine;
  }

  public getThirdCountryVisaEngine(): ThirdCountryVisaEligibilityEngine {
    return this.thirdCountryVisaEngine;
  }

  public clearCache(): void {
    this.cache.clear();
    this.passportEngine.clearCache();
    this.residenceEngine.clearCache();
    this.thirdCountryVisaEngine.clearCache();
  }

  public invalidatePassport(passportCode?: string): void {
    this.passportEngine.invalidatePassport(passportCode);
    this.cache.clear();
  }

  public invalidateResidence(): void {
    this.residenceEngine.clearCache();
    this.cache.clear();
  }

  public invalidateDocuments(): void {
    this.thirdCountryVisaEngine.clearCache();
    this.cache.clear();
  }

  public invalidateAll(): void {
    this.clearCache();
  }

  public async getPassportBundle(
    passportCode: string
  ): Promise<PassportRuleBundle | null> {
    return this.passportEngine.getPassportBundle(passportCode);
  }

  public async evaluateProfile(
    profile: TravelProfile,
    destinationCodes: readonly string[],
    evaluationDate: string = getPassportTodayIsoDate()
  ): Promise<EligibilityEvaluationSummary> {
    if (!isValidIsoDate(evaluationDate)) {
      throw new Error(
        `Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`
      );
    }

    const start = performance.now();
    const rawCitizenship = profile.citizenshipCode?.trim().toUpperCase() ?? null;
    if (rawCitizenship !== null) {
      const check = CountryCodeSchema.safeParse(rawCitizenship);
      if (!check.success) {
        throw new Error(
          `Invalid citizenship code "${profile.citizenshipCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
        );
      }
    }

    const normalizedResidence = normalizeResidenceProfile(profile);
    const normalizedDocs = normalizeAdditionalDocuments(profile);
    const purposeOfTravel: TravelPurposeScope =
      profile.purposeOfTravel ?? 'short_term_tourism_visitor';
    const plannedStayDays = normalizePlannedStayDays(profile.plannedStayDays);
    const documentValidityMode =
      profile.passportValidity?.documentValidityMode ?? 'assume_6_months';

    const effectiveDocs = normalizedDocs.map((doc) => ({
      ...doc,
      documentValidityMode: doc.documentValidityMode ?? documentValidityMode,
    }));

    const [
      passportSummary,
      passportBundle,
      residenceBundle,
      documentBundle,
      residenceSummary,
      thirdCountrySummary,
    ] = await Promise.all([
      this.passportEngine.evaluatePassport(rawCitizenship, destinationCodes, {
        passportValidity: profile.passportValidity ?? null,
        evaluationDate,
        plannedStayDays,
      }),
      rawCitizenship
        ? this.passportEngine.getPassportBundle(rawCitizenship)
        : Promise.resolve(null),
      this.residenceEngine.getResidenceBundle(),
      this.thirdCountryVisaEngine.getDocumentBundle(),
      rawCitizenship && normalizedResidence
        ? this.residenceEngine.evaluateDestinations({
            passportCode: rawCitizenship,
            residenceCode: normalizedResidence.issuingJurisdiction,
            residencePermit: normalizedResidence,
            destinationCodes,
            purposeOfTravel,
            plannedStayDays,
            documentValidityMode,
            evaluationDate,
          })
        : Promise.resolve(null),
      rawCitizenship && effectiveDocs.length > 0
        ? this.thirdCountryVisaEngine.evaluateDestinations({
            passportCode: rawCitizenship,
            documents: effectiveDocs,
            destinationCodes,
            residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
            purposeOfTravel,
            plannedStayDays,
            documentValidityMode,
            evaluationDate,
          })
        : Promise.resolve(null),
    ]);

    const ruleVersions: CombinedRuleVersions = {
      resolverVersion: COMBINED_RESOLVER_VERSION,
      passportDatasetVersion:
        passportBundle?.datasetVersion ?? passportBundle?.generatedAt ?? null,
      residenceDatasetVersion:
        residenceBundle?.datasetVersion ?? residenceBundle?.generatedAt ?? null,
      documentDatasetVersion:
        documentBundle?.datasetVersion ?? documentBundle?.generatedAt ?? null,
    };

    const resKey = normalizedResidence
      ? `${normalizedResidence.issuingJurisdiction}:${normalizedResidence.permitType ?? 'null'}:${normalizedResidence.statusCategory ?? 'null'}:${normalizedResidence.expiryDate ?? 'noexp'}:${normalizedResidence.documentValidityMode}:${normalizedResidence.confirmedValidityDays ?? 'noconf'}:${normalizedResidence.maxRemainingValidityDays ?? 'nomax'}:${normalizedResidence.progressiveMode}`
      : 'nores';

    const docsKey =
      effectiveDocs.length > 0
        ? effectiveDocs.map(serializeDocumentKey).join(';')
        : 'nodocs';

    const passValKey = serializeValidityKey(profile.passportValidity);

    const cacheKey = [
      COMBINED_RESOLVER_VERSION,
      rawCitizenship ?? 'none',
      passValKey,
      resKey,
      docsKey,
      purposeOfTravel,
      plannedStayDays ?? 'nostay',
      evaluationDate,
      ruleVersions.passportDatasetVersion ?? 'nopb',
      ruleVersions.residenceDatasetVersion ?? 'norb',
      ruleVersions.documentDatasetVersion ?? 'nodb',
      destinationCodes.length,
    ].join('|');

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    const rulesByDest = new Map<string, PassportRuleRecord>();
    if (
      passportBundle &&
      rawCitizenship &&
      passportBundle.passportCode === rawCitizenship
    ) {
      for (const r of passportBundle.rules) {
        rulesByDest.set(r.destinationCode, r);
      }
    }

    const evaluatedAt = new Date().toISOString();
    const results = new Map<string, EligibilityResult>();
    const counts = createEmptyVisaCounts();
    const confidenceDistribution = createEmptyConfidenceDistribution();
    let confirmedOfficialCount = 0;
    let residenceModifiedCount = 0;
    let documentModifiedCount = 0;
    let visaHeldCount = 0;
    let moreInfoRequiredCount = 0;

    const seen = new Set<string>();
    for (const rawDest of destinationCodes) {
      const destCode = rawDest.trim().toUpperCase();
      if (!destCode || destCode === 'AQ' || seen.has(destCode)) continue;
      seen.add(destCode);

      const passportResult = passportSummary.results.get(destCode);
      if (!passportResult) continue;

      const passportRule = rulesByDest.get(destCode);
      const residenceResult = residenceSummary?.results.get(destCode) ?? null;
      const thirdCountryOutcome =
        thirdCountrySummary?.results.get(destCode) ?? null;

      const resolved = resolveCombinedDestination({
        destinationCode: destCode,
        passportCode: rawCitizenship,
        residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
        thirdCountryDocuments: effectiveDocs,
        passportResult,
        passportRule,
        residenceResult,
        thirdCountryOutcome,
        purposeOfTravel,
        plannedStayDays,
        evaluationDate,
        evaluatedAt,
        ruleVersions,
      });

      results.set(destCode, resolved);
      counts[resolved.category] += 1;

      if (
        resolved.confidenceStatus === 'verified_official' &&
        resolved.category !== 'more_information_required' &&
        resolved.category !== 'unknown'
      ) {
        confirmedOfficialCount += 1;
      }

      if (resolved.category === 'visa_held') {
        visaHeldCount += 1;
      }

      if (resolved.eligibilityState === 'more_information_required') {
        moreInfoRequiredCount += 1;
      }

      // Count residence / third-country upgrades cleanly
      if (resolved.category !== passportResult.category) {
        if (
          resolved.appliedBenefitLayer === 'residence' ||
          resolved.reasonCodes?.includes('RESIDENCE_UPGRADE_APPLIED') ||
          (resolved.appliedBenefitLayer === 'multiple' &&
            residenceResult?.status === 'qualified' &&
            residenceResult.category === resolved.category)
        ) {
          residenceModifiedCount += 1;
        }
        if (
          resolved.category !== 'visa_held' &&
          (resolved.appliedBenefitLayer === 'third_country_visa' ||
            resolved.reasonCodes?.includes('THIRD_COUNTRY_VISA_UPGRADE_APPLIED') ||
            (resolved.appliedBenefitLayer === 'multiple' &&
              thirdCountryOutcome?.hasRecognizedBenefit &&
              thirdCountryOutcome.benefitType === resolved.category))
        ) {
          documentModifiedCount += 1;
        }
      }

      if (
        !passportRule &&
        resolved.confidenceStatus === 'unverified' &&
        resolved.eligibilityBasis === 'unknown'
      ) {
        confidenceDistribution.missing += 1;
      } else {
        confidenceDistribution[resolved.confidenceStatus] += 1;
      }
    }

    const evaluationDurationMs = Number((performance.now() - start).toFixed(3));
    const summary: EligibilityEvaluationSummary = {
      passportCode: rawCitizenship,
      activePhase: 'combined',
      passportValidity: profile.passportValidity ?? null,
      residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
      residencePermit: normalizedResidence
        ? {
            issuingJurisdiction: normalizedResidence.issuingJurisdiction,
            permitType: normalizedResidence.permitType,
            statusCategory: normalizedResidence.statusCategory,
            expiryDate: normalizedResidence.expiryDate,
            documentValidityMode: normalizedResidence.documentValidityMode,
            confirmedValidityDays: normalizedResidence.confirmedValidityDays,
            maxRemainingValidityDays:
              normalizedResidence.maxRemainingValidityDays,
            progressiveMode: normalizedResidence.progressiveMode,
          }
        : null,
      additionalDocuments: effectiveDocs,
      purposeOfTravel,
      plannedStayDays,
      evaluationDate,
      evaluatedAt,
      ruleVersions,
      results,
      counts,
      confidenceDistribution,
      confirmedOfficialCount,
      residenceModifiedCount,
      documentModifiedCount,
      visaHeldCount,
      moreInfoRequiredCount,
      fromCache: false,
      evaluationDurationMs,
    };

    this.cache.set(cacheKey, summary);
    return summary;
  }
}
