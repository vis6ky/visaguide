import type { RuleRepository } from '../repositories/repository';
import type {
  ConfidenceDistribution,
  ConfidenceStatus,
  EligibilityEvaluationSummary,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PassportValidityProfile,
  VisaCategory,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';
import { evaluatePassportValidityRequirements } from './validity';
import { classifyRecordFreshness } from './freshness';

export function createEmptyVisaCounts(): Record<VisaCategory, number> {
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

export function createEmptyConfidenceDistribution(): ConfidenceDistribution {
  return {
    verified_official: 0,
    partially_verified: 0,
    secondary_source_only: 0,
    unverified: 0,
    expired: 0,
    conflicting: 0,
    missing: 0,
  };
}

export function getPassportTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Pure Layer-1 evaluation of a single ordinary-passport destination rule for short-term tourism/visitor travel.
 * Strictly independent of residence permits and third-country visas.
 * Only `verified_official` rules within active effective dates produce non-Unknown eligibility.
 */
export function evaluatePassportDestination(
  rule: PassportRuleRecord | undefined,
  destinationCode: string,
  passportCode: string | null,
  evaluationDate: string,
  passportValidity?: PassportValidityProfile | null,
  plannedStayDays?: number | null
): EligibilityResult {
  if (!passportCode) {
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'unverified',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      warnings: ['No citizenship passport selected.'],
      ruleId: null,
      unknownReason: 'no_citizenship_selected',
      unknownExplanation: 'Select a citizenship passport to evaluate official entry rules.',
    };
  }

  if (!rule) {
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'unverified',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      warnings: [
        `No visa rule record found for passport ${passportCode} to ${destinationCode}.`,
      ],
      ruleId: null,
      unknownReason: 'no_rule_available',
      unknownExplanation:
        'No verified entry rule record is published for this territory or special jurisdiction.',
    };
  }

  // 1. Evaluate effective and expiration dates
  if (rule.effectiveFrom > evaluationDate) {
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'unverified',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: rule.conditions,
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        `Rule ${rule.ruleId} is not yet effective (effective from ${rule.effectiveFrom}).`,
      ],
      ruleId: rule.ruleId,
      unknownReason: 'other_technical_error',
      unknownExplanation: `Rule ${rule.ruleId} is not yet effective on ${evaluationDate} (effective from ${rule.effectiveFrom}).`,
    };
  }

  if (
    rule.confidenceStatus === 'expired' ||
    (rule.effectiveUntil !== null && rule.effectiveUntil < evaluationDate)
  ) {
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'expired',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: rule.conditions,
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        rule.effectiveUntil
          ? `Visa rule expired on ${rule.effectiveUntil} and cannot be displayed as confirmed.`
          : 'Visa rule is marked expired and requires re-verification.',
      ],
      ruleId: rule.ruleId,
      unknownReason: 'expired_rule',
      unknownExplanation: rule.effectiveUntil
        ? `Official rule expired on ${rule.effectiveUntil} and requires re-verification.`
        : 'Rule is marked expired pending re-verification.',
    };
  }

  // 2. Enforce strict evidence & confidence policy
  if (rule.confidenceStatus === 'conflicting') {
    const isJurisdictionConflict = /jurisdiction|border-control/i.test(rule.notes ?? '');
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'conflicting',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        rule.notes ??
          'Conflicting source information detected; marked Unknown until resolved against an official authority.',
      ],
      ruleId: rule.ruleId,
      unknownReason: isJurisdictionConflict ? 'jurisdiction_mismatch' : 'conflicting_rules',
      unknownExplanation:
        rule.notes ??
        'Conflicting source information detected; marked Unknown until resolved against an official authority.',
    };
  }

  if (rule.confidenceStatus === 'secondary_source_only') {
    const primarySource = rule.sources[0];
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'secondary_source_only',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        'Only secondary or third-party compiled references are currently cited for this corridor; displayed as Unknown until confirmed against a primary government source.',
      ],
      ruleId: rule.ruleId,
      unknownReason: 'secondary_source_only',
      unknownExplanation:
        'A secondary reference exists, but no primary government or intergovernmental immigration authority source has been verified yet.',
      researchRecord: {
        rawRequirement: rule.rawRequirement,
        proposedCategory: rule.proposedCategory,
        confidenceStatus: rule.confidenceStatus,
        sourceName: primarySource?.authorityName ?? 'Secondary reference',
        sourceUrl: primarySource?.url ?? '',
      },
    };
  }

  if (rule.confidenceStatus === 'partially_verified') {
    const primarySource = rule.sources[0];
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'partially_verified',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        'Baseline dataset record is partially verified (no official government source confirmation yet). Displayed as Unknown / Grey.',
      ],
      ruleId: rule.ruleId,
      unknownReason: 'rule_exists_unverified',
      unknownExplanation:
        'A preliminary baseline record exists, but it has not yet been confirmed against an official government immigration authority.',
      researchRecord: {
        rawRequirement: rule.rawRequirement,
        proposedCategory: rule.proposedCategory,
        confidenceStatus: rule.confidenceStatus,
        sourceName: primarySource?.authorityName ?? 'Research baseline',
        sourceUrl: primarySource?.url ?? '',
      },
    };
  }

  if (rule.confidenceStatus !== 'verified_official') {
    const isSourceUnavailable = /source unavailable/i.test(rule.notes ?? '');
    const isNotCovered = /not covered/i.test(rule.notes ?? '');
    return {
      destinationCode,
      category: 'unknown',
      confidenceStatus: 'unverified',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        rule.notes ?? 'Entry rule has not been verified against an official government source.',
      ],
      ruleId: rule.ruleId,
      unknownReason: isSourceUnavailable
        ? 'source_unavailable'
        : isNotCovered
          ? 'destination_not_covered_by_source'
          : 'rule_exists_unverified',
      unknownExplanation:
        rule.notes ?? 'Entry rule has not been verified against an official government source.',
    };
  }

  // 3. Officially verified and temporally active rule -> evaluate ordinary passport validity requirements
  const validityCheck = evaluatePassportValidityRequirements(
    rule.conditions,
    destinationCode,
    rule.category,
    passportValidity,
    evaluationDate,
    plannedStayDays
  );

  if (validityCheck.status === 'disqualified') {
    return {
      destinationCode,
      category: 'visa_required',
      confidenceStatus: 'verified_official',
      eligibilityBasis: 'passport_only',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: rule.conditions,
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [
        validityCheck.disqualificationReason ?? 'Passport validity requirement not met.',
      ],
      ruleId: rule.ruleId,
      fallbackCategory: 'visa_required',
      potentialCategory: rule.category,
      applicableValidityRequirements: validityCheck.applicableRequirements,
      satisfiedConditions: validityCheck.satisfiedConditions,
      missingInformation: validityCheck.missingConditions,
      assumptionDisclosures: validityCheck.assumptionDisclosures,
    };
  }

  if (validityCheck.status === 'needs_more_info') {
    return {
      destinationCode,
      category: 'more_information_required',
      confidenceStatus: 'verified_official',
      eligibilityBasis: 'passport_only',
      maxStayDays: rule.maxStayDays,
      stayPeriodNotes: rule.stayPeriodNotes,
      conditions: rule.conditions,
      sources: rule.sources,
      lastVerifiedAt: rule.lastVerifiedAt,
      warnings: [],
      ruleId: rule.ruleId,
      eligibilityState: 'more_information_required',
      pendingQuestions: validityCheck.pendingQuestions,
      fallbackCategory: 'visa_required',
      potentialCategory: rule.category,
      applicableValidityRequirements: validityCheck.applicableRequirements,
      satisfiedConditions: validityCheck.satisfiedConditions,
      missingInformation: validityCheck.missingConditions,
      assumptionDisclosures: validityCheck.assumptionDisclosures,
    };
  }

  return {
    destinationCode,
    category: rule.category,
    confidenceStatus: 'verified_official',
    eligibilityBasis: 'passport_only',
    maxStayDays: rule.maxStayDays,
    stayPeriodNotes: rule.stayPeriodNotes,
    conditions: rule.conditions,
    sources: rule.sources,
    lastVerifiedAt: rule.lastVerifiedAt,
    warnings: [],
    ruleId: rule.ruleId,
    fallbackCategory: 'visa_required',
    potentialCategory: rule.category,
    applicableValidityRequirements: validityCheck.applicableRequirements,
    satisfiedConditions: validityCheck.satisfiedConditions,
    missingInformation: validityCheck.missingConditions,
    assumptionDisclosures: validityCheck.assumptionDisclosures,
  };
}

export interface EvaluatePassportEligibilityInput {
  passportCode: string | null;
  passportValidity?: PassportValidityProfile | null;
  destinationCodes: readonly string[];
  bundle: PassportRuleBundle | null;
  evaluationDate?: string;
  plannedStayDays?: number | null;
}

/**
 * Pure synchronous Layer-1 passport eligibility evaluation across all canonical destinations.
 */
export function evaluatePassportEligibility({
  passportCode,
  passportValidity = null,
  destinationCodes,
  bundle,
  evaluationDate = getPassportTodayIsoDate(),
  plannedStayDays = null,
}: EvaluatePassportEligibilityInput): EligibilityEvaluationSummary {
  const start = performance.now();

  if (!isValidIsoDate(evaluationDate)) {
    throw new Error(`Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`);
  }

  const rawCitizenship = passportCode?.trim().toUpperCase() ?? null;
  if (rawCitizenship !== null) {
    const check = CountryCodeSchema.safeParse(rawCitizenship);
    if (!check.success) {
      throw new Error(
        `Invalid citizenship code "${passportCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }
  }

  const results = new Map<string, EligibilityResult>();
  const counts = createEmptyVisaCounts();
  const confidenceDistribution = createEmptyConfidenceDistribution();
  let confirmedOfficialCount = 0;
  let moreInfoRequiredCount = 0;

  const rulesByDestination = new Map<string, PassportRuleRecord>();
  if (bundle && rawCitizenship && bundle.passportCode === rawCitizenship) {
    for (const rule of bundle.rules) {
      rulesByDestination.set(rule.destinationCode, rule);
    }
  }

  const seenDestinations = new Set<string>();
  for (const rawDestCode of destinationCodes) {
    const destCode = rawDestCode.trim().toUpperCase();
    if (!destCode || destCode === 'AQ' || seenDestinations.has(destCode)) continue;
    seenDestinations.add(destCode);

    const rule = rulesByDestination.get(destCode);
    const result = evaluatePassportDestination(
      rule,
      destCode,
      rawCitizenship,
      evaluationDate,
      passportValidity,
      plannedStayDays
    );

    result.freshnessStatus = classifyRecordFreshness({
      rule,
      evaluationDate,
    });
    result.lastChangedAt = rule?.lastChangedAt ?? rule?.effectiveFrom ?? null;
    result.provenanceTier =
      rule?.provenance?.tier ??
      (result.confidenceStatus === 'verified_official' ? 1 : rule ? 3 : null);

    if (result.eligibilityState === 'more_information_required') {
      moreInfoRequiredCount += 1;
    }

    results.set(destCode, result);
    counts[result.category] += 1;

    if (
      result.confidenceStatus === 'verified_official' &&
      result.category !== 'more_information_required' &&
      result.category !== 'unknown'
    ) {
      confirmedOfficialCount += 1;
    }

    if (
      !rule &&
      result.confidenceStatus === 'unverified' &&
      result.eligibilityBasis === 'unknown'
    ) {
      confidenceDistribution.missing += 1;
    } else {
      const statusKey: ConfidenceStatus = result.confidenceStatus;
      confidenceDistribution[statusKey] += 1;
    }
  }

  const evaluationDurationMs = Number((performance.now() - start).toFixed(3));
  return {
    passportCode: rawCitizenship,
    activePhase: 'phase1_passport_only',
    passportValidity: passportValidity ?? null,
    residenceCode: null,
    residencePermit: null,
    additionalDocuments: [],
    evaluationDate,
    results,
    counts,
    confidenceDistribution,
    confirmedOfficialCount,
    residenceModifiedCount: 0,
    documentModifiedCount: 0,
    visaHeldCount: 0,
    moreInfoRequiredCount,
    fromCache: false,
    evaluationDurationMs,
  };
}

/**
 * Pure Layer-1 Passport Eligibility Engine.
 * Evaluates ordinary passports for short-term tourist/visitor stays strictly without residence or third-country visa inputs.
 */
export class PassportEligibilityEngine {
  private readonly repository: RuleRepository;
  private readonly evaluationCache = new Map<string, EligibilityEvaluationSummary>();

  constructor(repository: RuleRepository) {
    this.repository = repository;
  }

  public clearCache(): void {
    this.evaluationCache.clear();
  }

  public invalidatePassport(passportCode?: string): void {
    if (passportCode && this.repository.invalidatePassport) {
      this.repository.invalidatePassport(passportCode);
    } else if (!passportCode) {
      this.repository.clearCache();
    }
    this.evaluationCache.clear();
  }

  public async getPassportBundle(passportCode: string): Promise<PassportRuleBundle | null> {
    return this.repository.getPassportBundle(passportCode);
  }

  public async evaluatePassport(
    passportCode: string | null,
    destinationCodes: readonly string[],
    options: {
      passportValidity?: PassportValidityProfile | null;
      evaluationDate?: string;
      plannedStayDays?: number | null;
    } = {}
  ): Promise<EligibilityEvaluationSummary> {
    const evaluationDate = options.evaluationDate ?? getPassportTodayIsoDate();
    const plannedStayDays = options.plannedStayDays ?? null;
    if (!isValidIsoDate(evaluationDate)) {
      throw new Error(`Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`);
    }

    const normalizedCode = passportCode?.trim().toUpperCase() ?? null;
    if (!normalizedCode) {
      return evaluatePassportEligibility({
        passportCode: null,
        passportValidity: options.passportValidity ?? null,
        destinationCodes,
        bundle: null,
        evaluationDate,
        plannedStayDays,
      });
    }

    const check = CountryCodeSchema.safeParse(normalizedCode);
    if (!check.success) {
      throw new Error(
        `Invalid passport code "${passportCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }

    const bundle = await this.repository.getPassportBundle(normalizedCode);
    const passValKey = options.passportValidity
      ? `${options.passportValidity.documentValidityMode ?? 'assume_6_months'}:${options.passportValidity.expiryDate ?? 'noexp'}:${options.passportValidity.confirmedBeyondDeparture6m ?? 'null'}:${options.passportValidity.confirmedBeyondDeparture3m ?? 'null'}:${options.passportValidity.confirmedBeyondStay3m ?? 'null'}:${options.passportValidity.confirmedValidityDays ?? 'null'}:${options.passportValidity.maxRemainingValidityDays ?? 'null'}:${Boolean(options.passportValidity.progressiveMode)}`
      : 'nopassval';

    const cacheKey = `${normalizedCode}|${passValKey}|${plannedStayDays ?? 'nostay'}|${evaluationDate}|${bundle?.generatedAt ?? 'none'}|${destinationCodes.length}`;
    const cached = this.evaluationCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    const summary = evaluatePassportEligibility({
      passportCode: normalizedCode,
      passportValidity: options.passportValidity ?? null,
      destinationCodes,
      bundle,
      evaluationDate,
      plannedStayDays,
    });

    this.evaluationCache.set(cacheKey, summary);
    return summary;
  }
}
