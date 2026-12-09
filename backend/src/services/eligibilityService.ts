import type {
  DataFreshnessStatus,
  EligibilityEvaluationSummary,
  EligibilityResult,
  EvaluateEligibilityRequest,
  EvaluateEligibilityResponse,
  PassportRuleRecord,
  PendingRuleUpdate,
  SourceRegistryRecord,
} from '@visaguide/shared-types';
import { CombinedEligibilityResolver } from '../engine/combinedEligibilityResolver.ts';
import { EligibilityEngine, getTodayIsoDate } from '../engine/engine.ts';
import { classifyRecordFreshness } from '../engine/freshness.ts';
import { PassportEligibilityEngine } from '../engine/passportEngine.ts';
import { ResidenceEligibilityEngine } from '../engine/residenceEngine.ts';
import { ThirdCountryVisaEligibilityEngine } from '../engine/thirdCountryVisaEngine.ts';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';
import { StaticDocumentRuleRepository } from '../repositories/documentRepository.ts';
import { PassportRuleRepository } from '../repositories/repository.ts';
import { StaticResidenceRuleRepository } from '../repositories/residenceRepository.ts';

export class ServerEligibilityService {
  private readonly store: VisaGovernanceStore;

  constructor(store: VisaGovernanceStore) {
    this.store = store;
  }

  public async evaluate(
    payload: EvaluateEligibilityRequest,
    evaluationDate: string = getTodayIsoDate()
  ): Promise<EvaluateEligibilityResponse> {
    const state = this.store.loadState();
    const catalog = this.store.getDestinationCatalog();
    const validCountryCodes =
      catalog.length > 0 ? new Set(catalog.map((c) => c.countryCode)) : undefined;

    const destinationCodes =
      payload.destinationCodes && payload.destinationCodes.length > 0
        ? payload.destinationCodes
        : catalog.map((c) => c.countryCode);

    const passportRepo = new PassportRuleRepository({
      validCountryCodes,
      loader: async (code) => this.store.getPassportBundleWithOverrides(code, state),
    });
    const residenceRepo = new StaticResidenceRuleRepository({
      validCountryCodes,
      loader: async () => this.store.getResidenceBundleWithOverrides(state),
    });
    const documentRepo = new StaticDocumentRuleRepository({
      validCountryCodes,
      loader: async () => this.store.getDocumentBundleWithOverrides(state),
    });

    const bundle = await passportRepo.getPassportBundle(payload.citizenshipCode);
    const travelProfile = {
      citizenshipCode: payload.citizenshipCode,
      passportValidity: payload.passportValidity ?? null,
      residenceCode: payload.residenceCode ?? null,
      residencePermit: payload.residencePermit ?? null,
      additionalDocuments: payload.additionalDocuments ?? [],
      purposeOfTravel: payload.purposeOfTravel ?? 'short_term_tourism_visitor',
      plannedStayDays: payload.plannedStayDays ?? null,
    };

    let summary: EligibilityEvaluationSummary;
    if (payload.phaseMode && payload.phaseMode !== 'combined') {
      const phasedEngine = new EligibilityEngine(
        passportRepo,
        residenceRepo,
        documentRepo,
        { phaseMode: payload.phaseMode }
      );
      summary = await phasedEngine.evaluateProfile(
        travelProfile,
        destinationCodes,
        evaluationDate
      );
    } else {
      const resolver = new CombinedEligibilityResolver({
        passportEngine: new PassportEligibilityEngine(passportRepo),
        residenceEngine: new ResidenceEligibilityEngine({ repository: residenceRepo }),
        thirdCountryVisaEngine: new ThirdCountryVisaEligibilityEngine({
          repository: documentRepo,
        }),
      });
      summary = await resolver.evaluateProfile(
        travelProfile,
        destinationCodes,
        evaluationDate
      );
    }

    const sourcesById = new Map<string, SourceRegistryRecord>(
      state.sources.map((s) => [s.sourceId, s])
    );
    const rulesByDest = new Map<string, PassportRuleRecord>(
      (bundle?.rules ?? []).map((r) => [r.destinationCode, r])
    );

    const pendingByPair: Record<string, PendingRuleUpdate> = {};
    const normalizedPassport = payload.citizenshipCode.trim().toUpperCase();
    for (const upd of state.manifest.pendingUpdates ?? []) {
      if (
        upd.status !== 'published' &&
        upd.status !== 'rejected' &&
        (!upd.passportCode || upd.passportCode.toUpperCase() === normalizedPassport)
      ) {
        const key = `${upd.passportCode ?? normalizedPassport}:${upd.destinationCode}`;
        pendingByPair[key] = upd;
      }
    }

    const freshnessCounts: Record<DataFreshnessStatus, number> = {
      recently_verified: 0,
      verification_due: 0,
      stale: 0,
      update_detected_pending_validation: 0,
      unverified: 0,
      source_unavailable: 0,
      no_data_available: 0,
    };

    let latestVerifiedAt: string | null = null;
    const serializedResults: Record<string, EligibilityResult> = {};

    for (const [destCode, result] of summary.results.entries()) {
      const rule = rulesByDest.get(destCode);
      const primarySource = result.sources[0] ?? rule?.sources[0];
      const sourceRecord = primarySource ? sourcesById.get(primarySource.sourceId) : undefined;
      const pendingUpdate = pendingByPair[`${normalizedPassport}:${destCode}`];

      const freshnessStatus = classifyRecordFreshness({
        rule,
        evaluationDate,
        sourceRecord,
        pendingUpdate,
      });

      result.freshnessStatus = freshnessStatus;
      result.hasPendingUpdate = pendingUpdate?.status === 'pending_validation';
      result.lastChangedAt = rule?.lastChangedAt ?? rule?.effectiveFrom ?? null;
      result.provenanceTier =
        rule?.provenance?.tier ??
        (result.confidenceStatus === 'verified_official' ? 1 : rule ? 3 : null);

      freshnessCounts[freshnessStatus] += 1;

      if (
        result.confidenceStatus === 'verified_official' &&
        result.lastVerifiedAt &&
        (!latestVerifiedAt || result.lastVerifiedAt > latestVerifiedAt)
      ) {
        latestVerifiedAt = result.lastVerifiedAt;
      }

      serializedResults[destCode] = result;
    }

    return {
      datasetVersion:
        bundle?.datasetVersion ??
        summary.ruleVersions?.passportDatasetVersion ??
        state.manifest.currentVersion ??
        'v2.6.0',
      latestVerifiedAt,
      bundleGeneratedAt: bundle?.generatedAt ?? null,
      freshnessCounts,
      staleCount: freshnessCounts.stale + freshnessCounts.verification_due,
      pendingByPair,
      summary: {
        passportCode: summary.passportCode,
        activePhase: summary.activePhase,
        passportValidity: summary.passportValidity,
        residenceCode: summary.residenceCode,
        residencePermit: summary.residencePermit,
        additionalDocuments: summary.additionalDocuments,
        purposeOfTravel: summary.purposeOfTravel,
        plannedStayDays: summary.plannedStayDays,
        evaluationDate: summary.evaluationDate,
        evaluatedAt: summary.evaluatedAt,
        ruleVersions: summary.ruleVersions,
        results: serializedResults,
        counts: summary.counts,
        confidenceDistribution: summary.confidenceDistribution,
        confirmedOfficialCount: summary.confirmedOfficialCount,
        residenceModifiedCount: summary.residenceModifiedCount,
        documentModifiedCount: summary.documentModifiedCount,
        visaHeldCount: summary.visaHeldCount,
        moreInfoRequiredCount: summary.moreInfoRequiredCount,
        fromCache: summary.fromCache,
        evaluationDurationMs: summary.evaluationDurationMs,
      },
    };
  }
}
