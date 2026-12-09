import { getPassportTodayIsoDate } from './passportEngine';
import {
  evaluateResidenceEligibility,
  normalizeResidenceProfile,
  type ResidenceEvaluationOptions,
} from './residence';
import type { ResidenceRuleRepository } from '../repositories/residenceRepository';
import type {
  ResidenceEligibilityResult,
  ResidencePermitProfile,
  ResidenceRuleBundle,
  ResidenceRuleRecord,
  TravelPurposeScope,
} from './types';
import { CountryCodeSchema, isValidIsoDate } from './validation';

export interface EvaluateResidenceDestinationInput {
  passportCode: string | null;
  residenceCode: string | null;
  residencePermit?: ResidencePermitProfile | null;
  destinationCode: string;
  bundle: ResidenceRuleBundle | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  evaluationDate?: string;
}

export interface EvaluateResidenceBatchInput {
  passportCode: string | null;
  residenceCode: string | null;
  residencePermit?: ResidencePermitProfile | null;
  destinationCodes: readonly string[];
  bundle: ResidenceRuleBundle | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  evaluationDate?: string;
}

export interface ResidenceEvaluationSummary {
  passportCode: string | null;
  residenceCode: string | null;
  residencePermit: ResidencePermitProfile | null;
  purposeOfTravel: TravelPurposeScope;
  plannedStayDays: number | null;
  documentValidityMode: 'assume_6_months' | 'custom_expiry';
  evaluationDate: string;
  results: Map<string, ResidenceEligibilityResult>;
  qualifiedCount: number;
  moreInfoRequiredCount: number;
  notQualifiedCount: number;
  missingCount: number;
  fromCache: boolean;
  evaluationDurationMs: number;
}

export interface ResidenceEligibilityEngineOptions {
  repository?: ResidenceRuleRepository;
  bundle?: ResidenceRuleBundle | null;
}

function buildEffectivePermit(
  residenceCode: string | null,
  residencePermit?: ResidencePermitProfile | null,
  documentValidityMode?: 'assume_6_months' | 'custom_expiry'
) {
  const effectiveCode =
    residencePermit?.issuingJurisdiction?.trim().toUpperCase() ??
    residenceCode?.trim().toUpperCase() ??
    null;
  if (!effectiveCode) return null;

  const permit: ResidencePermitProfile = residencePermit
    ? {
        ...residencePermit,
        issuingJurisdiction: effectiveCode,
        documentValidityMode:
          documentValidityMode ?? residencePermit.documentValidityMode,
      }
    : {
        issuingJurisdiction: effectiveCode,
        documentValidityMode,
      };

  return normalizeResidenceProfile({
    citizenshipCode: null,
    residenceCode: effectiveCode,
    residencePermit: permit,
  });
}

/**
 * Pure Layer-2 single-destination evaluator for residence-based eligibility.
 */
export function evaluateResidenceDestination({
  passportCode,
  residenceCode,
  residencePermit = null,
  destinationCode,
  bundle,
  purposeOfTravel = 'short_term_tourism_visitor',
  plannedStayDays = null,
  documentValidityMode,
  evaluationDate = getPassportTodayIsoDate(),
}: EvaluateResidenceDestinationInput): ResidenceEligibilityResult | null {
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

  const normalizedPermit = buildEffectivePermit(
    residenceCode,
    residencePermit,
    documentValidityMode
  );
  if (!normalizedPermit || !normalizedPassport) {
    return null;
  }

  const candidateRules = (bundle?.rules ?? []).filter(
    (r) =>
      r.issuingJurisdiction === normalizedPermit.issuingJurisdiction &&
      r.destinationCode === normalizedDest
  );

  const options: ResidenceEvaluationOptions = {
    purposeOfTravel,
    plannedStayDays,
    documentValidityMode:
      documentValidityMode ?? normalizedPermit.documentValidityMode,
  };

  return evaluateResidenceEligibility(
    candidateRules,
    normalizedDest,
    normalizedPassport,
    normalizedPermit,
    evaluationDate,
    options
  );
}

/**
 * Pure synchronous Layer-2 batch evaluator across destination jurisdictions.
 */
export function evaluateResidenceEligibilityBatch({
  passportCode,
  residenceCode,
  residencePermit = null,
  destinationCodes,
  bundle,
  purposeOfTravel = 'short_term_tourism_visitor',
  plannedStayDays = null,
  documentValidityMode,
  evaluationDate = getPassportTodayIsoDate(),
}: EvaluateResidenceBatchInput): ResidenceEvaluationSummary {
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

  const normalizedPermit = buildEffectivePermit(
    residenceCode,
    residencePermit,
    documentValidityMode
  );
  const effectiveValidityMode =
    documentValidityMode ??
    normalizedPermit?.documentValidityMode ??
    'assume_6_months';

  const start = performance.now();
  const results = new Map<string, ResidenceEligibilityResult>();
  let qualifiedCount = 0;
  let moreInfoRequiredCount = 0;
  let notQualifiedCount = 0;
  let missingCount = 0;

  if (normalizedPassport && normalizedPermit) {
    const rulesByDestination = new Map<string, ResidenceRuleRecord[]>();
    if (bundle) {
      for (const rule of bundle.rules) {
        if (rule.issuingJurisdiction !== normalizedPermit.issuingJurisdiction) {
          continue;
        }
        const existing = rulesByDestination.get(rule.destinationCode);
        if (existing) {
          existing.push(rule);
        } else {
          rulesByDestination.set(rule.destinationCode, [rule]);
        }
      }
    }

    const options: ResidenceEvaluationOptions = {
      purposeOfTravel,
      plannedStayDays,
      documentValidityMode: effectiveValidityMode,
    };

    const seen = new Set<string>();
    for (const rawDest of destinationCodes) {
      const destCode = rawDest.trim().toUpperCase();
      if (!destCode || destCode === 'AQ' || seen.has(destCode)) continue;
      seen.add(destCode);

      const candidateRules = rulesByDestination.get(destCode) ?? [];
      const res = evaluateResidenceEligibility(
        candidateRules,
        destCode,
        normalizedPassport,
        normalizedPermit,
        evaluationDate,
        options
      );

      if (!res) continue;
      results.set(destCode, res);
      if (res.status === 'qualified') {
        qualifiedCount += 1;
      } else if (res.status === 'needs_more_info') {
        moreInfoRequiredCount += 1;
      } else if (res.status === 'missing') {
        missingCount += 1;
      } else {
        notQualifiedCount += 1;
      }
    }
  }

  const evaluationDurationMs = Number((performance.now() - start).toFixed(3));
  return {
    passportCode: normalizedPassport,
    residenceCode: normalizedPermit?.issuingJurisdiction ?? null,
    residencePermit: normalizedPermit
      ? {
          issuingJurisdiction: normalizedPermit.issuingJurisdiction,
          permitType: normalizedPermit.permitType,
          statusCategory: normalizedPermit.statusCategory,
          expiryDate: normalizedPermit.expiryDate,
          documentValidityMode: normalizedPermit.documentValidityMode,
          confirmedValidityDays: normalizedPermit.confirmedValidityDays,
          maxRemainingValidityDays: normalizedPermit.maxRemainingValidityDays,
          progressiveMode: normalizedPermit.progressiveMode,
        }
      : null,
    purposeOfTravel,
    plannedStayDays,
    documentValidityMode: effectiveValidityMode,
    evaluationDate,
    results,
    qualifiedCount,
    moreInfoRequiredCount,
    notQualifiedCount,
    missingCount,
    fromCache: false,
    evaluationDurationMs,
  };
}

/**
 * Isolated Layer-2 Residence Eligibility Engine.
 * Evaluates residence-based exemptions independently of ordinary passport baselines
 * and never reads third-country visa rules.
 */
export class ResidenceEligibilityEngine {
  private readonly repository?: ResidenceRuleRepository;
  private readonly staticBundle: ResidenceRuleBundle | null;
  private readonly cache = new Map<string, ResidenceEvaluationSummary>();

  constructor(options: ResidenceEligibilityEngineOptions = {}) {
    this.repository = options.repository;
    this.staticBundle = options.bundle ?? null;
  }

  public clearCache(): void {
    this.cache.clear();
    this.repository?.clearCache();
  }

  public async getResidenceBundle(): Promise<ResidenceRuleBundle | null> {
    if (this.repository) {
      return this.repository.getResidenceBundle();
    }
    return this.staticBundle;
  }

  public evaluateSync(
    input: Omit<EvaluateResidenceBatchInput, 'bundle'> & {
      bundle?: ResidenceRuleBundle | null;
    }
  ): ResidenceEvaluationSummary {
    return evaluateResidenceEligibilityBatch({
      ...input,
      bundle: input.bundle ?? this.staticBundle,
    });
  }

  public async evaluateDestination(
    input: Omit<EvaluateResidenceDestinationInput, 'bundle'>
  ): Promise<ResidenceEligibilityResult | null> {
    const bundle = await this.getResidenceBundle();
    return evaluateResidenceDestination({
      ...input,
      bundle,
    });
  }

  public async evaluateDestinations(
    input: Omit<EvaluateResidenceBatchInput, 'bundle'>
  ): Promise<ResidenceEvaluationSummary> {
    const evaluationDate = input.evaluationDate ?? getPassportTodayIsoDate();
    if (!isValidIsoDate(evaluationDate)) {
      throw new Error(
        `Invalid evaluationDate "${evaluationDate}" (expected YYYY-MM-DD)`
      );
    }

    const bundle = await this.getResidenceBundle();
    const normalizedPermit = buildEffectivePermit(
      input.residenceCode,
      input.residencePermit,
      input.documentValidityMode
    );
    const passportCode = input.passportCode?.trim().toUpperCase() ?? null;
    const purposeOfTravel =
      input.purposeOfTravel ?? 'short_term_tourism_visitor';
    const plannedStayDays = input.plannedStayDays ?? null;
    const validityMode =
      input.documentValidityMode ??
      normalizedPermit?.documentValidityMode ??
      'assume_6_months';

    const permitKey = normalizedPermit
      ? `${normalizedPermit.issuingJurisdiction}:${normalizedPermit.permitType ?? 'null'}:${normalizedPermit.statusCategory ?? 'null'}:${normalizedPermit.expiryDate ?? 'noexp'}:${normalizedPermit.documentValidityMode}:${normalizedPermit.confirmedValidityDays ?? 'noconf'}:${normalizedPermit.maxRemainingValidityDays ?? 'nomax'}:${normalizedPermit.progressiveMode}`
      : 'nores';

    const bundleKey = bundle?.datasetVersion ?? bundle?.generatedAt ?? 'nobundle';
    const cacheKey = `${passportCode ?? 'none'}|${permitKey}|${purposeOfTravel}|${plannedStayDays ?? 'nostay'}|${validityMode}|${evaluationDate}|${bundleKey}|${input.destinationCodes.length}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    const summary = evaluateResidenceEligibilityBatch({
      ...input,
      evaluationDate,
      bundle,
    });
    this.cache.set(cacheKey, summary);
    return summary;
  }
}
