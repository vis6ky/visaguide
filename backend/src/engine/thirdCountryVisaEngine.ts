import type { DocumentRuleRepository } from '../repositories/documentRepository';
import {
  evaluateAdditionalDocuments,
  normalizeAdditionalDocuments,
  type DocumentEvaluationOptions,
} from './documents';
import { getPassportTodayIsoDate } from './passportEngine';
import type {
  AdditionalTravelDocument,
  ConfidenceStatus,
  DocumentEligibilityResult,
  DocumentEvaluationStatus,
  DocumentRuleBundle,
  DocumentRuleRecord,
  PendingConditionQuestion,
  RuleSourceRef,
  SourceTier,
  StayDurationUnit,
  TravelPurposeScope,
  VisaCategory,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';

export interface EvaluateThirdCountryVisaDestinationInput {
  passportCode: string | null;
  destinationCode: string;
  documents: readonly AdditionalTravelDocument[];
  bundle: DocumentRuleBundle | null;
  residenceCode?: string | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  evaluationDate?: string;
}

export interface EvaluateThirdCountryVisaBatchInput {
  passportCode: string | null;
  documents: readonly AdditionalTravelDocument[];
  destinationCodes: readonly string[];
  bundle: DocumentRuleBundle | null;
  residenceCode?: string | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  evaluationDate?: string;
}

export interface ThirdCountryVisaDestinationOutcome {
  destinationCode: string;
  hasRecognizedBenefit: boolean;
  benefitType: VisaCategory | null;
  recognizedDocument: string | null;
  status: DocumentEvaluationStatus;
  confidenceStatus: ConfidenceStatus;
  maxStayDays: number | null;
  stayUnit: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  pendingQuestions: PendingConditionQuestion[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  provenanceTier: SourceTier | null;
  reason: string;
  assumptionDisclosures: string[];
  usedGlobalSixMonthAssumption: boolean;
  usedUserProvidedValidity: boolean;
  exceedsPlannedStay: boolean;
  evaluationDetails: DocumentEligibilityResult | null;
}

export interface ThirdCountryVisaEvaluationSummary {
  passportCode: string | null;
  documents: AdditionalTravelDocument[];
  residenceCode: string | null;
  purposeOfTravel: TravelPurposeScope;
  plannedStayDays: number | null;
  documentValidityMode: 'assume_6_months' | 'custom_expiry';
  evaluationDate: string;
  results: Map<string, ThirdCountryVisaDestinationOutcome>;
  qualifiedCount: number;
  directHeldCount: number;
  moreInfoRequiredCount: number;
  notQualifiedCount: number;
  missingCount: number;
  fromCache: boolean;
  evaluationDurationMs: number;
}

export interface ThirdCountryVisaEligibilityEngineOptions {
  repository?: DocumentRuleRepository;
  bundle?: DocumentRuleBundle | null;
}

function normalizeDocsWithMode(
  rawDocs: readonly AdditionalTravelDocument[],
  documentValidityMode?: 'assume_6_months' | 'custom_expiry'
): AdditionalTravelDocument[] {
  const normalized = normalizeAdditionalDocuments({
    citizenshipCode: null,
    additionalDocuments: rawDocs,
  });
  if (!documentValidityMode) return normalized;
  return normalized.map((doc) => ({
    ...doc,
    documentValidityMode: doc.documentValidityMode ?? documentValidityMode,
  }));
}

function toDestinationOutcome(
  destinationCode: string,
  evalResult: DocumentEligibilityResult | null
): ThirdCountryVisaDestinationOutcome | null {
  if (!evalResult) return null;
  const hasRecognizedBenefit =
    evalResult.status === 'qualified' &&
    evalResult.category !== null &&
    evalResult.confidenceStatus === 'verified_official';

  return {
    destinationCode,
    hasRecognizedBenefit,
    benefitType: hasRecognizedBenefit ? evalResult.category : null,
    recognizedDocument:
      evalResult.recognizedDocumentCategory ?? evalResult.qualifyingDocumentLabel,
    status: evalResult.status,
    confidenceStatus: evalResult.confidenceStatus,
    maxStayDays: hasRecognizedBenefit ? evalResult.maxStayDays : null,
    stayUnit: evalResult.stayUnit ?? (evalResult.maxStayDays !== null ? 'days' : 'unspecified'),
    stayPeriodNotes: hasRecognizedBenefit ? evalResult.stayPeriodNotes : null,
    conditions: evalResult.conditions,
    pendingQuestions: evalResult.pendingQuestions ?? [],
    sources: evalResult.sources,
    lastVerifiedAt: evalResult.lastVerifiedAt,
    provenanceTier: evalResult.provenanceTier ?? null,
    reason: evalResult.reason,
    assumptionDisclosures: evalResult.assumptionDisclosures ?? [],
    usedGlobalSixMonthAssumption: Boolean(evalResult.usedGlobalSixMonthAssumption),
    usedUserProvidedValidity: Boolean(evalResult.usedUserProvidedValidity),
    exceedsPlannedStay: Boolean(evalResult.exceedsPlannedStay),
    evaluationDetails: evalResult,
  };
}

/**
 * Pure Layer-3 single-destination evaluator for third-country visas and qualifying permits.
 * Strictly isolated from Layer-1 passport rules and Layer-2 residence rules.
 */
export function evaluateThirdCountryVisaDestination({
  passportCode,
  destinationCode,
  documents,
  bundle,
  residenceCode = null,
  purposeOfTravel = 'short_term_tourism_visitor',
  plannedStayDays = null,
  documentValidityMode = 'assume_6_months',
  evaluationDate = getPassportTodayIsoDate(),
}: EvaluateThirdCountryVisaDestinationInput): ThirdCountryVisaDestinationOutcome | null {
  if (!isValidIsoDate(evaluationDate)) {
    throw new Error(
      `Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`
    );
  }

  const normalizedPassport = passportCode?.trim().toUpperCase() ?? null;
  if (normalizedPassport !== null) {
    const check = CountryCodeSchema.safeParse(normalizedPassport);
    if (!check.success) {
      throw new Error(
        `Invalid passportCode "${passportCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }
  }

  const normalizedDest = destinationCode.trim().toUpperCase();
  const destCheck = CountryCodeSchema.safeParse(normalizedDest);
  if (!destCheck.success) {
    throw new Error(
      `Invalid destinationCode "${destinationCode}": ${destCheck.error.issues[0]?.message ?? 'Invalid format'}`
    );
  }

  const normalizedResidence = residenceCode?.trim().toUpperCase() ?? null;
  const normalizedDocs = normalizeDocsWithMode(documents, documentValidityMode);
  if (!normalizedPassport || normalizedDocs.length === 0) {
    return null;
  }

  const candidateRules = (bundle?.rules ?? []).filter(
    (r) => r.destinationCode === normalizedDest
  );
  const options: DocumentEvaluationOptions = {
    purposeOfTravel,
    plannedStayDays,
    documentValidityMode,
  };

  const evalResult = evaluateAdditionalDocuments(
    candidateRules,
    normalizedDest,
    normalizedPassport,
    normalizedResidence,
    normalizedDocs,
    evaluationDate,
    options
  );

  return toDestinationOutcome(normalizedDest, evalResult);
}

/**
 * Pure synchronous Layer-3 batch evaluator across destination jurisdictions.
 */
export function evaluateThirdCountryVisaBatch({
  passportCode,
  documents,
  destinationCodes,
  bundle,
  residenceCode = null,
  purposeOfTravel = 'short_term_tourism_visitor',
  plannedStayDays = null,
  documentValidityMode = 'assume_6_months',
  evaluationDate = getPassportTodayIsoDate(),
}: EvaluateThirdCountryVisaBatchInput): ThirdCountryVisaEvaluationSummary {
  if (!isValidIsoDate(evaluationDate)) {
    throw new Error(
      `Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`
    );
  }

  const normalizedPassport = passportCode?.trim().toUpperCase() ?? null;
  if (normalizedPassport !== null) {
    const check = CountryCodeSchema.safeParse(normalizedPassport);
    if (!check.success) {
      throw new Error(
        `Invalid passportCode "${passportCode}": ${check.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }
  }

  const normalizedResidence = residenceCode?.trim().toUpperCase() ?? null;
  const normalizedDocs = normalizeDocsWithMode(documents, documentValidityMode);
  const start = performance.now();
  const results = new Map<string, ThirdCountryVisaDestinationOutcome>();
  let qualifiedCount = 0;
  let directHeldCount = 0;
  let moreInfoRequiredCount = 0;
  let notQualifiedCount = 0;
  let missingCount = 0;

  if (normalizedPassport && normalizedDocs.length > 0) {
    const rulesByDestination = new Map<string, DocumentRuleRecord[]>();
    if (bundle) {
      for (const rule of bundle.rules) {
        const list = rulesByDestination.get(rule.destinationCode);
        if (list) {
          list.push(rule);
        } else {
          rulesByDestination.set(rule.destinationCode, [rule]);
        }
      }
    }

    const options: DocumentEvaluationOptions = {
      purposeOfTravel,
      plannedStayDays,
      documentValidityMode,
    };

    const seen = new Set<string>();
    for (const rawDest of destinationCodes) {
      const destCode = rawDest.trim().toUpperCase();
      if (!destCode || destCode === 'AQ' || seen.has(destCode)) continue;
      seen.add(destCode);

      const candidateRules = rulesByDestination.get(destCode) ?? [];
      const evalResult = evaluateAdditionalDocuments(
        candidateRules,
        destCode,
        normalizedPassport,
        normalizedResidence,
        normalizedDocs,
        evaluationDate,
        options
      );
      const outcome = toDestinationOutcome(destCode, evalResult);
      if (!outcome) continue;

      results.set(destCode, outcome);
      if (outcome.hasRecognizedBenefit) {
        if (outcome.benefitType === 'visa_held') {
          directHeldCount += 1;
        } else {
          qualifiedCount += 1;
        }
      } else if (outcome.status === 'needs_more_info') {
        moreInfoRequiredCount += 1;
      } else if (outcome.status === 'missing') {
        missingCount += 1;
      } else {
        notQualifiedCount += 1;
      }
    }
  }

  const evaluationDurationMs = Number((performance.now() - start).toFixed(3));
  return {
    passportCode: normalizedPassport,
    documents: normalizedDocs,
    residenceCode: normalizedResidence,
    purposeOfTravel,
    plannedStayDays,
    documentValidityMode,
    evaluationDate,
    results,
    qualifiedCount,
    directHeldCount,
    moreInfoRequiredCount,
    notQualifiedCount,
    missingCount,
    fromCache: false,
    evaluationDurationMs,
  };
}

/**
 * Isolated Layer-3 Third-Country Visa & Permit Eligibility Engine.
 * Evaluates third-country visa/permit exemptions independently of ordinary passport
 * baselines (Layer 1) and residence exemptions (Layer 2).
 */
export class ThirdCountryVisaEligibilityEngine {
  private readonly repository?: DocumentRuleRepository;
  private readonly staticBundle: DocumentRuleBundle | null;
  private readonly cache = new Map<string, ThirdCountryVisaEvaluationSummary>();

  constructor(options: ThirdCountryVisaEligibilityEngineOptions = {}) {
    this.repository = options.repository;
    this.staticBundle = options.bundle ?? null;
  }

  public clearCache(): void {
    this.cache.clear();
    this.repository?.clearCache();
  }

  public async getDocumentBundle(): Promise<DocumentRuleBundle | null> {
    if (this.repository) {
      return this.repository.getDocumentBundle();
    }
    return this.staticBundle;
  }

  public evaluateSync(
    input: Omit<EvaluateThirdCountryVisaBatchInput, 'bundle'> & {
      bundle?: DocumentRuleBundle | null;
    }
  ): ThirdCountryVisaEvaluationSummary {
    return evaluateThirdCountryVisaBatch({
      ...input,
      bundle: input.bundle ?? this.staticBundle,
    });
  }

  public async evaluateDestination(
    input: Omit<EvaluateThirdCountryVisaDestinationInput, 'bundle'>
  ): Promise<ThirdCountryVisaDestinationOutcome | null> {
    const bundle = await this.getDocumentBundle();
    return evaluateThirdCountryVisaDestination({
      ...input,
      bundle,
    });
  }

  public async evaluateDestinations(
    input: Omit<EvaluateThirdCountryVisaBatchInput, 'bundle'>
  ): Promise<ThirdCountryVisaEvaluationSummary> {
    const evaluationDate = input.evaluationDate ?? getPassportTodayIsoDate();
    if (!isValidIsoDate(evaluationDate)) {
      throw new Error(
        `Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`
      );
    }

    const bundle = await this.getDocumentBundle();
    const passportCode = input.passportCode?.trim().toUpperCase() ?? null;
    const residenceCode = input.residenceCode?.trim().toUpperCase() ?? null;
    const purposeOfTravel =
      input.purposeOfTravel ?? 'short_term_tourism_visitor';
    const plannedStayDays = input.plannedStayDays ?? null;
    const documentValidityMode = input.documentValidityMode ?? 'assume_6_months';
    const normalizedDocs = normalizeDocsWithMode(
      input.documents,
      documentValidityMode
    );

    const docsKey =
      normalizedDocs.length > 0
        ? normalizedDocs
            .map(
              (d) =>
                `${d.documentId}:${d.category}:${d.visaSubcategory ?? 'null'}:${d.issuingJurisdiction}:${d.validityStatus}:${d.expiryDate ?? 'noexp'}:${d.documentValidityMode ?? 'assume_6_months'}:${d.entryAllowance ?? 'null'}:${String(d.previouslyUsed ?? 'null')}:${(d.restrictions ?? []).join(',')}:${d.confirmedValidityDays ?? 'noconf'}:${d.maxRemainingValidityDays ?? 'nomax'}:${Boolean(d.progressiveMode)}`
            )
            .join(';')
        : 'nodocs';

    const bundleKey = bundle?.datasetVersion ?? bundle?.generatedAt ?? 'nobundle';
    const cacheKey = `${passportCode ?? 'none'}|${residenceCode ?? 'nores'}|${docsKey}|${purposeOfTravel}|${plannedStayDays ?? 'nostay'}|${documentValidityMode}|${evaluationDate}|${bundleKey}|${input.destinationCodes.length}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    const summary = evaluateThirdCountryVisaBatch({
      ...input,
      evaluationDate,
      bundle,
    });
    this.cache.set(cacheKey, summary);
    return summary;
  }
}
