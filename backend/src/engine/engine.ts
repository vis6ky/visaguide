import type { DocumentRuleRepository } from '../repositories/documentRepository';
import {
  combineCitizenshipResidenceAndDocuments,
  evaluateAdditionalDocuments,
  normalizeAdditionalDocuments,
} from './documents';
import type { RuleRepository } from '../repositories/repository';
import type { ResidenceRuleRepository } from '../repositories/residenceRepository';
import {
  combineCitizenshipAndResidence,
  evaluateResidenceEligibility,
  normalizeResidenceProfile,
} from './residence';
import {
  createEmptyConfidenceDistribution,
  createEmptyVisaCounts,
  evaluatePassportDestination,
  evaluatePassportEligibility,
  getPassportTodayIsoDate,
} from './passportEngine';
import type {
  ConfidenceStatus,
  DocumentRuleBundle,
  DocumentRuleRecord,
  EligibilityEvaluationSummary,
  EligibilityPhaseMode,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PassportValidityProfile,
  ResidenceRuleBundle,
  ResidenceRuleRecord,
  TravelProfile,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';
import { classifyRecordFreshness } from './freshness';

export function getTodayIsoDate(): string {
  return getPassportTodayIsoDate();
}

/**
 * Pure deterministic evaluation of a single destination citizenship record under strict data confidence policy.
 * Delegates directly to Layer-1 `evaluatePassportDestination`.
 */
export function evaluateDestination(
  rule: PassportRuleRecord | undefined,
  destinationCode: string,
  passportCode: string | null,
  evaluationDate: string,
  passportValidity?: PassportValidityProfile | null
): EligibilityResult {
  return evaluatePassportDestination(
    rule,
    destinationCode,
    passportCode,
    evaluationDate,
    passportValidity
  );
}

export interface EvaluateEligibilityInput {
  profile: TravelProfile;
  destinationCodes: readonly string[];
  bundle: PassportRuleBundle | null;
  residenceBundle?: ResidenceRuleBundle | null;
  documentBundle?: DocumentRuleBundle | null;
  evaluationDate?: string;
  phaseMode?: EligibilityPhaseMode;
}

/**
 * Pure synchronous eligibility evaluation.
 * In `phase1_passport_only` mode, strictly evaluates ordinary passport eligibility only (keeping
 * residence and additional document profile fields inert for future phases).
 */
export function evaluateEligibility({
  profile,
  destinationCodes,
  bundle,
  residenceBundle = null,
  documentBundle = null,
  evaluationDate = getTodayIsoDate(),
  phaseMode = 'combined',
}: EvaluateEligibilityInput): EligibilityEvaluationSummary {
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

  if (phaseMode === 'phase1_passport_only') {
    const passportSummary = evaluatePassportEligibility({
      passportCode: rawCitizenship,
      passportValidity: profile.passportValidity ?? null,
      destinationCodes,
      bundle,
      evaluationDate,
    });
    return {
      ...passportSummary,
      activePhase: 'phase1_passport_only',
      // Keep profile selections echoed for UI state without allowing them to alter Phase 1 outputs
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
    };
  }

  const start = performance.now();
  const results = new Map<string, EligibilityResult>();
  const counts = createEmptyVisaCounts();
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

  const supportsThirdCountryVisas =
    phaseMode === 'phase3_third_country_visas' || phaseMode === 'combined';
  const documentRulesByDestination = new Map<string, DocumentRuleRecord[]>();
  if (supportsThirdCountryVisas && documentBundle && normalizedDocuments.length > 0) {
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
    const citizenshipResult = evaluatePassportDestination(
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
    const documentResult = !supportsThirdCountryVisas
      ? null
      : evaluateAdditionalDocuments(
          candidateDocRules,
          destCode,
          rawCitizenship,
          normalizedResidence?.issuingJurisdiction ?? null,
          normalizedDocuments,
          evaluationDate,
          {
            documentValidityMode:
              profile.passportValidity?.documentValidityMode ?? 'assume_6_months',
          }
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
    activePhase: phaseMode,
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

export interface EligibilityEngineOptions {
  phaseMode?: EligibilityPhaseMode;
}

export class EligibilityEngine {
  private readonly repository: RuleRepository;
  private readonly residenceRepository?: ResidenceRuleRepository;
  private readonly documentRepository?: DocumentRuleRepository;
  private readonly phaseMode: EligibilityPhaseMode;
  private readonly evaluationCache = new Map<string, EligibilityEvaluationSummary>();

  constructor(
    repository: RuleRepository,
    residenceRepository?: ResidenceRuleRepository,
    documentRepository?: DocumentRuleRepository,
    options: EligibilityEngineOptions = {}
  ) {
    this.repository = repository;
    this.residenceRepository = residenceRepository;
    this.documentRepository = documentRepository;
    this.phaseMode = options.phaseMode ?? 'combined';
  }

  public getPhaseMode(): EligibilityPhaseMode {
    return this.phaseMode;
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
        phaseMode: this.phaseMode,
      });
    }

    const check = CountryCodeSchema.safeParse(passportCode);
    if (!check.success) {
      throw new Error(
        `Invalid citizenship code "${profile.citizenshipCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }

    const bundle = await this.repository.getPassportBundle(passportCode);
    const isPhase1Only = this.phaseMode === 'phase1_passport_only';
    const supportsThirdCountryVisas =
      this.phaseMode === 'phase3_third_country_visas' ||
      this.phaseMode === 'combined';
    const residenceBundle =
      !isPhase1Only && normalizedResidence && this.residenceRepository
        ? await this.residenceRepository.getResidenceBundle()
        : null;
    const documentBundle =
      supportsThirdCountryVisas &&
      normalizedDocs.length > 0 &&
      this.documentRepository
        ? await this.documentRepository.getDocumentBundle()
        : null;

    const resKey = normalizedResidence
      ? `${normalizedResidence.issuingJurisdiction}:${normalizedResidence.permitType ?? 'null'}:${normalizedResidence.statusCategory ?? 'null'}:${normalizedResidence.expiryDate ?? 'noexp'}:${normalizedResidence.documentValidityMode}:${normalizedResidence.confirmedValidityDays ?? 'noconf'}:${normalizedResidence.maxRemainingValidityDays ?? 'nomax'}:${normalizedResidence.progressiveMode}`
      : 'nores';

    const docKey =
      normalizedDocs.length > 0
        ? normalizedDocs
            .map(
              (d) =>
                `${d.documentId}:${d.category}:${d.visaSubcategory ?? 'null'}:${d.issuingJurisdiction}:${d.validityStatus}:${d.expiryDate ?? 'noexp'}:${d.documentValidityMode ?? 'assume_6_months'}:${d.entryAllowance ?? 'null'}:${String(d.previouslyUsed ?? 'null')}:${(d.restrictions ?? []).join(',')}:${d.confirmedValidityDays ?? 'noconf'}:${d.maxRemainingValidityDays ?? 'nomax'}:${Boolean(d.progressiveMode)}`
            )
            .join(';')
        : 'nodocs';

    const passValKey = profile.passportValidity
      ? `${profile.passportValidity.documentValidityMode ?? 'assume_6_months'}:${profile.passportValidity.expiryDate ?? 'noexp'}:${profile.passportValidity.confirmedBeyondDeparture6m ?? 'null'}:${profile.passportValidity.confirmedBeyondDeparture3m ?? 'null'}:${profile.passportValidity.confirmedBeyondStay3m ?? 'null'}:${profile.passportValidity.confirmedValidityDays ?? 'null'}:${profile.passportValidity.maxRemainingValidityDays ?? 'null'}:${Boolean(profile.passportValidity.progressiveMode)}`
      : 'nopassval';

    const cacheKey = `${this.phaseMode}|${passportCode}|${passValKey}|${resKey}|${docKey}|${evaluationDate}|${bundle?.generatedAt ?? 'none'}|${residenceBundle?.generatedAt ?? 'noresbundle'}|${documentBundle?.generatedAt ?? 'nodocbundle'}|${destinationCodes.length}`;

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
      phaseMode: this.phaseMode,
    });

    this.evaluationCache.set(cacheKey, summary);
    return summary;
  }
}
