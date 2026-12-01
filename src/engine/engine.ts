import type { DocumentRuleRepository } from './documentRepository';
import {
  combineCitizenshipResidenceAndDocuments,
  evaluateAdditionalDocuments,
  normalizeAdditionalDocuments,
} from './documents';
import type { RuleRepository } from './repository';
import type { ResidenceRuleRepository } from './residenceRepository';
import {
  combineCitizenshipAndResidence,
  evaluateResidenceEligibility,
  normalizeResidenceProfile,
} from './residence';
import type {
  ConfidenceDistribution,
  ConfidenceStatus,
  DocumentRuleBundle,
  DocumentRuleRecord,
  EligibilityEvaluationSummary,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PassportValidityProfile,
  ResidenceRuleBundle,
  ResidenceRuleRecord,
  TravelProfile,
  VisaCategory,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';
import { evaluatePassportValidityRequirements } from './validity';
import { classifyRecordFreshness } from './freshness';

function createEmptyCounts(): Record<VisaCategory, number> {
  return {
    visa_free: 0,
    visa_held: 0,
    visa_on_arrival: 0,
    evisa: 0,
    eta: 0,
    more_information_required: 0,
    visa_required: 0,
    unknown: 0,
  };
}

function createEmptyConfidenceDistribution(): ConfidenceDistribution {
  return {
    verified_official: 0,
    partially_verified: 0,
    unverified: 0,
    expired: 0,
    conflicting: 0,
    missing: 0,
  };
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Pure deterministic evaluation of a single destination citizenship record under strict data confidence policy.
 * Only `verified_official` rules within active effective dates produce colored eligibility.
 */
export function evaluateDestination(
  rule: PassportRuleRecord | undefined,
  destinationCode: string,
  passportCode: string | null,
  evaluationDate: string,
  passportValidity?: PassportValidityProfile | null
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

  // 2. Enforce Critical Data Confidence Policy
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
      unknownReason: isSourceUnavailable ? 'source_unavailable' : 'rule_exists_unverified',
      unknownExplanation:
        rule.notes ?? 'Entry rule has not been verified against an official government source.',
    };
  }

  // 3. Officially verified and temporally active rule -> evaluate passport validity requirements
  const validityCheck = evaluatePassportValidityRequirements(
    rule.conditions,
    destinationCode,
    rule.category,
    passportValidity,
    evaluationDate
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

export interface EvaluateEligibilityInput {
  profile: TravelProfile;
  destinationCodes: readonly string[];
  bundle: PassportRuleBundle | null;
  residenceBundle?: ResidenceRuleBundle | null;
  documentBundle?: DocumentRuleBundle | null;
  evaluationDate?: string;
}

/**
 * Pure synchronous eligibility evaluation combining citizenship, legal residence, and additional travel documents.
 */
export function evaluateEligibility({
  profile,
  destinationCodes,
  bundle,
  residenceBundle = null,
  documentBundle = null,
  evaluationDate = getTodayIsoDate(),
}: EvaluateEligibilityInput): EligibilityEvaluationSummary {
  const start = performance.now();

  if (!isValidIsoDate(evaluationDate)) {
    throw new Error(`Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`);
  }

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
  const normalizedDocuments = normalizeAdditionalDocuments(profile);

  const results = new Map<string, EligibilityResult>();
  const counts = createEmptyCounts();
  const confidenceDistribution = createEmptyConfidenceDistribution();
  let confirmedOfficialCount = 0;
  let residenceModifiedCount = 0;
  let documentModifiedCount = 0;
  let visaHeldCount = 0;
  let moreInfoRequiredCount = 0;

  const rulesByDestination = new Map<string, PassportRuleRecord>();
  if (bundle && rawCitizenship && bundle.passportCode === rawCitizenship) {
    for (const rule of bundle.rules) {
      rulesByDestination.set(rule.destinationCode, rule);
    }
  }

  const residenceRulesByDestination = new Map<string, ResidenceRuleRecord[]>();
  if (residenceBundle && normalizedResidence) {
    for (const resRule of residenceBundle.rules) {
      if (resRule.issuingJurisdiction !== normalizedResidence.issuingJurisdiction) {
        continue;
      }
      const list = residenceRulesByDestination.get(resRule.destinationCode);
      if (list) {
        list.push(resRule);
      } else {
        residenceRulesByDestination.set(resRule.destinationCode, [resRule]);
      }
    }
  }

  const documentRulesByDestination = new Map<string, DocumentRuleRecord[]>();
  if (documentBundle && normalizedDocuments.length > 0) {
    for (const docRule of documentBundle.rules) {
      const list = documentRulesByDestination.get(docRule.destinationCode);
      if (list) {
        list.push(docRule);
      } else {
        documentRulesByDestination.set(docRule.destinationCode, [docRule]);
      }
    }
  }

  const seenDestinations = new Set<string>();
  for (const rawDestCode of destinationCodes) {
    const destCode = rawDestCode.trim().toUpperCase();
    if (!destCode || destCode === 'AQ' || seenDestinations.has(destCode)) continue;
    seenDestinations.add(destCode);
    const rule = rulesByDestination.get(destCode);
    const citizenshipResult = evaluateDestination(
      rule,
      destCode,
      rawCitizenship,
      evaluationDate,
      profile.passportValidity
    );

    const candidateResRules = residenceRulesByDestination.get(destCode) ?? [];
    const residenceResult = evaluateResidenceEligibility(
      candidateResRules,
      destCode,
      rawCitizenship,
      normalizedResidence,
      evaluationDate
    );

    const citResOnly = combineCitizenshipAndResidence(
      citizenshipResult,
      residenceResult
    );

    const candidateDocRules = documentRulesByDestination.get(destCode) ?? [];
    const documentResult = evaluateAdditionalDocuments(
      candidateDocRules,
      destCode,
      rawCitizenship,
      normalizedResidence?.issuingJurisdiction ?? null,
      normalizedDocuments,
      evaluationDate
    );

    const finalResult = combineCitizenshipResidenceAndDocuments(
      citizenshipResult,
      residenceResult,
      documentResult
    );

    finalResult.freshnessStatus = classifyRecordFreshness({
      rule,
      evaluationDate,
    });
    finalResult.lastChangedAt = rule?.lastChangedAt ?? rule?.effectiveFrom ?? null;
    finalResult.provenanceTier =
      rule?.provenance?.tier ??
      (finalResult.confidenceStatus === 'verified_official' ? 1 : rule ? 3 : null);

    if (
      (citResOnly.eligibilityBasis === 'residence_only' ||
        citResOnly.eligibilityBasis === 'both' ||
        (residenceResult?.status === 'conflicting' &&
          citResOnly.category !== citizenshipResult.category)) &&
      citResOnly.category !== citizenshipResult.category
    ) {
      residenceModifiedCount += 1;
    }

    if (
      finalResult.category !== citResOnly.category &&
      finalResult.category !== 'visa_held' &&
      (finalResult.eligibilityBasis === 'document_only' ||
        finalResult.eligibilityBasis === 'passport_and_document' ||
        finalResult.eligibilityBasis === 'residence_and_document' ||
        finalResult.eligibilityBasis === 'combined' ||
        documentResult?.status === 'conflicting')
    ) {
      documentModifiedCount += 1;
    }

    if (finalResult.category === 'visa_held') {
      visaHeldCount += 1;
    }

    if (finalResult.eligibilityState === 'more_information_required') {
      moreInfoRequiredCount += 1;
    }

    results.set(destCode, finalResult);
    counts[finalResult.category] += 1;

    if (
      finalResult.confidenceStatus === 'verified_official' &&
      finalResult.category !== 'more_information_required' &&
      finalResult.category !== 'unknown'
    ) {
      confirmedOfficialCount += 1;
    }

    if (
      !rule &&
      finalResult.confidenceStatus === 'unverified' &&
      finalResult.eligibilityBasis === 'unknown'
    ) {
      confidenceDistribution.missing += 1;
    } else {
      const statusKey: ConfidenceStatus = finalResult.confidenceStatus;
      confidenceDistribution[statusKey] += 1;
    }
  }

  const evaluationDurationMs = Number((performance.now() - start).toFixed(3));
  return {
    passportCode: rawCitizenship,
    passportValidity: profile.passportValidity ?? null,
    residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
    residencePermit: normalizedResidence
      ? {
          issuingJurisdiction: normalizedResidence.issuingJurisdiction,
          permitType: normalizedResidence.permitType,
          statusCategory: normalizedResidence.statusCategory,
          expiryDate: normalizedResidence.expiryDate,
          confirmedValidityDays: normalizedResidence.confirmedValidityDays,
          maxRemainingValidityDays: normalizedResidence.maxRemainingValidityDays,
          progressiveMode: normalizedResidence.progressiveMode,
        }
      : null,
    additionalDocuments: normalizedDocuments,
    evaluationDate,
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
}

export class EligibilityEngine {
  private readonly repository: RuleRepository;
  private readonly residenceRepository?: ResidenceRuleRepository;
  private readonly documentRepository?: DocumentRuleRepository;
  private readonly evaluationCache = new Map<string, EligibilityEvaluationSummary>();

  constructor(
    repository: RuleRepository,
    residenceRepository?: ResidenceRuleRepository,
    documentRepository?: DocumentRuleRepository
  ) {
    this.repository = repository;
    this.residenceRepository = residenceRepository;
    this.documentRepository = documentRepository;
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

  public async evaluateProfile(
    profile: TravelProfile,
    destinationCodes: readonly string[],
    evaluationDate: string = getTodayIsoDate()
  ): Promise<EligibilityEvaluationSummary> {
    if (!isValidIsoDate(evaluationDate)) {
      throw new Error(`Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`);
    }

    const normalizedResidence = normalizeResidenceProfile(profile);
    const normalizedDocs = normalizeAdditionalDocuments(profile);
    const passportCode = profile.citizenshipCode?.trim().toUpperCase() ?? null;

    if (!passportCode) {
      return evaluateEligibility({
        profile: {
          citizenshipCode: null,
          residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
          residencePermit: normalizedResidence ?? null,
          additionalDocuments: normalizedDocs,
        },
        destinationCodes,
        bundle: null,
        residenceBundle: null,
        documentBundle: null,
        evaluationDate,
      });
    }

    const check = CountryCodeSchema.safeParse(passportCode);
    if (!check.success) {
      throw new Error(
        `Invalid citizenship code "${profile.citizenshipCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }

    const bundle = await this.repository.getPassportBundle(passportCode);
    const residenceBundle =
      normalizedResidence && this.residenceRepository
        ? await this.residenceRepository.getResidenceBundle()
        : null;
    const documentBundle =
      normalizedDocs.length > 0 && this.documentRepository
        ? await this.documentRepository.getDocumentBundle()
        : null;

    const resKey = normalizedResidence
      ? `${normalizedResidence.issuingJurisdiction}:${normalizedResidence.permitType ?? 'null'}:${normalizedResidence.statusCategory ?? 'null'}:${normalizedResidence.expiryDate ?? 'noexp'}:${normalizedResidence.confirmedValidityDays ?? 'noconf'}:${normalizedResidence.maxRemainingValidityDays ?? 'nomax'}:${normalizedResidence.progressiveMode}`
      : 'nores';

    const docKey =
      normalizedDocs.length > 0
        ? normalizedDocs
            .map(
              (d) =>
                `${d.documentId}:${d.category}:${d.issuingJurisdiction}:${d.validityStatus}:${d.expiryDate ?? 'noexp'}:${d.entryAllowance ?? 'null'}:${String(d.previouslyUsed ?? 'null')}:${(d.restrictions ?? []).join(',')}:${d.confirmedValidityDays ?? 'noconf'}:${d.maxRemainingValidityDays ?? 'nomax'}:${Boolean(d.progressiveMode)}`
            )
            .join(';')
        : 'nodocs';

    const passValKey = profile.passportValidity
      ? `${profile.passportValidity.expiryDate ?? 'noexp'}:${profile.passportValidity.confirmedBeyondDeparture6m ?? 'null'}:${profile.passportValidity.confirmedBeyondDeparture3m ?? 'null'}:${profile.passportValidity.confirmedBeyondStay3m ?? 'null'}:${profile.passportValidity.confirmedValidityDays ?? 'null'}:${profile.passportValidity.maxRemainingValidityDays ?? 'null'}:${Boolean(profile.passportValidity.progressiveMode)}`
      : 'nopassval';

    const cacheKey = `${passportCode}|${passValKey}|${resKey}|${docKey}|${evaluationDate}|${bundle?.generatedAt ?? 'none'}|${residenceBundle?.generatedAt ?? 'noresbundle'}|${documentBundle?.generatedAt ?? 'nodocbundle'}|${destinationCodes.length}`;

    const cached = this.evaluationCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    const summary = evaluateEligibility({
      profile: {
        citizenshipCode: passportCode,
        passportValidity: profile.passportValidity ?? null,
        residenceCode: normalizedResidence?.issuingJurisdiction ?? null,
        residencePermit: normalizedResidence ?? null,
        additionalDocuments: normalizedDocs,
      },
      destinationCodes,
      bundle,
      residenceBundle,
      documentBundle,
      evaluationDate,
    });

    this.evaluationCache.set(cacheKey, summary);
    return summary;
  }
}
