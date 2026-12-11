import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Compass, Loader2, Minus, Plus, RefreshCw } from 'lucide-react';
import type {
  AdditionalTravelDocument,
  EligibilityEvaluationSummary,
  EligibilityPhaseMode,
  GlobalDatasetSnapshot,
  PassportValidityProfile,
  RefreshResult,
  ResidencePermitProfile,
  SourceRegistryRecord,
  TravelPurposeScope,
  TravellerProfileRecord,
} from '@visaguide/shared-types';
import { loadGeospatialData, type LoadedGeospatialData } from './lib/geo/loadBoundaries';
import type { NormalizedCountryProperties } from './lib/geo/normalizeCountry';
import {
  buildNeutralVisualStates,
  buildSyntheticTestVisualStates,
  computeCategoryCounts,
} from './lib/map/colorScale';
import {
  VisaguideApiClient,
  apiClient as defaultApiClient,
  hydrateDatasetSnapshot,
  type AccountAuthSessionPayload,
} from './services/apiClient';
import type {
  CountryVisualState,
  EligibilityCategory,
  HoverInfo,
  MapPerformanceSample,
  ProjectionMode,
  TravelProfileSelection,
  VisualOverlayMode,
} from './types/map';
import { WorldMap, type WorldMapHandle } from './components/WorldMap';
import { TravelProfilePanel } from './components/TravelProfilePanel';
import { MapToolbar } from './components/MapToolbar';
import { CategoryLegend } from './components/CategoryLegend';
import { CountryDetailPanel } from './components/CountryDetailPanel';
import { CountryTooltip } from './components/CountryTooltip';
import { AdminGovernanceModal } from './components/AdminGovernanceModal';
import { AccountModal, type AccountWorkspaceTab } from './components/AccountModal';

export interface AppProps {
  initialGeoData?: LoadedGeospatialData;
  apiClient?: VisaguideApiClient;
  phaseMode?: EligibilityPhaseMode;
  enableVisualTestMode?: boolean;
}

export default function App({
  initialGeoData,
  apiClient = defaultApiClient,
  phaseMode = 'combined',
  enableVisualTestMode = false,
}: AppProps = {}) {
  const mapHandleRef = useRef<WorldMapHandle>(null);

  const [geoData, setGeoData] = useState<LoadedGeospatialData | null>(
    initialGeoData ?? null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialGeoData);

  const [projection, setProjection] = useState<ProjectionMode>('mercator');
  const [profile, setProfile] = useState<TravelProfileSelection>({
    citizenshipIso2: null,
    passportValidity: null,
    residenceIso2: null,
    residencePermit: null,
    additionalDocuments: [],
    purposeOfTravel: 'short_term_tourism_visitor',
    plannedStayDays: null,
  });
  const [overlayMode, setOverlayMode] = useState<VisualOverlayMode>('neutral');
  const [activeFilterCategory, setActiveFilterCategory] =
    useState<EligibilityCategory | null>(null);
  const [selectedCountry, setSelectedCountry] =
    useState<NormalizedCountryProperties | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [, setLastBenchmark] = useState<MapPerformanceSample | null>(null);

  const [evaluationSummary, setEvaluationSummary] =
    useState<EligibilityEvaluationSummary | null>(null);
  const [datasetSnapshot, setDatasetSnapshot] =
    useState<GlobalDatasetSnapshot | null>(null);
  const [sourcesRegistry, setSourcesRegistry] = useState<SourceRegistryRecord[]>([]);
  const [isEvaluatingRules, setIsEvaluatingRules] = useState(false);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [isRefreshingDest, setIsRefreshingDest] = useState(false);
  const [refreshOutcomeByPair, setRefreshOutcomeByPair] = useState<
    Record<string, RefreshResult>
  >({});
  const [governanceOpen, setGovernanceOpen] = useState(false);
  const [governanceRevision, setGovernanceRevision] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<AccountWorkspaceTab>('account');
  const [accountSession, setAccountSession] = useState<AccountAuthSessionPayload | null>(null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [isMobileProfileOpen, setIsMobileProfileOpen] = useState(false);
  const citizenshipRef = useRef<string | null>(profile.citizenshipIso2);
  citizenshipRef.current = profile.citizenshipIso2;
  const evalSeqRef = useRef(0);

  const refreshUnreadNotificationCount = useCallback(async () => {
    if (!accountSession?.token || typeof apiClient.getUnreadNotificationCount !== 'function') {
      setUnreadNotificationCount(0);
      return;
    }
    try {
      const res = await apiClient.getUnreadNotificationCount(accountSession.token);
      setUnreadNotificationCount(res.unreadCount ?? 0);
    } catch {
      // Non-blocking: ignore transient unread count polling failure
    }
  }, [accountSession?.token, apiClient]);

  useEffect(() => {
    void refreshUnreadNotificationCount();
  }, [refreshUnreadNotificationCount]);

  const fetchBoundaries = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await loadGeospatialData();
      setGeoData(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load world boundary data.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialGeoData) {
      void fetchBoundaries();
    }
  }, [initialGeoData, fetchBoundaries]);

  useEffect(() => {
    let cancelled = false;
    void apiClient
      .getSources()
      .then((bundle) => {
        if (!cancelled && bundle?.sources) {
          setSourcesRegistry(bundle.sources);
        }
      })
      .catch(() => {
        // Non-blocking: source search metadata degrades gracefully if backend is unreachable at startup
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, governanceRevision]);

  const destinationCodes = useMemo(
    () => (geoData ? geoData.catalog.map((c) => c.countryCode) : []),
    [geoData]
  );

  const runEvaluation = useCallback(
    async (
      citizenshipIso2: string | null,
      passportValidity: PassportValidityProfile | null,
      residenceIso2: string | null,
      residencePermit: ResidencePermitProfile | null,
      additionalDocuments: AdditionalTravelDocument[],
      purposeOfTravel: TravelPurposeScope = 'short_term_tourism_visitor',
      plannedStayDays: number | null = null
    ) => {
      const seq = ++evalSeqRef.current;
      if (!geoData || !citizenshipIso2) {
        setEvaluationSummary(null);
        setDatasetSnapshot(null);
        setRuleError(null);
        setIsEvaluatingRules(false);
        return;
      }

      setIsEvaluatingRules(true);
      setRuleError(null);
      try {
        const response = await apiClient.evaluateEligibility({
          citizenshipCode: citizenshipIso2,
          passportValidity,
          residenceCode: residenceIso2,
          residencePermit,
          additionalDocuments,
          purposeOfTravel,
          plannedStayDays,
          destinationCodes,
          phaseMode,
        });
        if (seq !== evalSeqRef.current) return;
        const snapshot = hydrateDatasetSnapshot(response);
        setDatasetSnapshot(snapshot);
        setEvaluationSummary(snapshot.summary);
      } catch (err) {
        if (seq !== evalSeqRef.current) return;
        setEvaluationSummary(null);
        setDatasetSnapshot(null);
        setRuleError(
          err instanceof Error
            ? err.message
            : 'Failed to load or validate visa rules.'
        );
      } finally {
        if (seq === evalSeqRef.current) {
          setIsEvaluatingRules(false);
        }
      }
    },
    [geoData, apiClient, destinationCodes, phaseMode]
  );

  useEffect(() => {
    let cancelled = false;
    const seq = ++evalSeqRef.current;
    const execute = async () => {
      if (!geoData || !profile.citizenshipIso2) {
        setEvaluationSummary(null);
        setDatasetSnapshot(null);
        setRuleError(null);
        return;
      }
      setIsEvaluatingRules(true);
      setRuleError(null);
      try {
        const response = await apiClient.evaluateEligibility({
          citizenshipCode: profile.citizenshipIso2,
          passportValidity: profile.passportValidity ?? null,
          residenceCode: profile.residenceIso2,
          residencePermit: profile.residencePermit ?? null,
          additionalDocuments: profile.additionalDocuments ?? [],
          purposeOfTravel:
            profile.purposeOfTravel ?? 'short_term_tourism_visitor',
          plannedStayDays: profile.plannedStayDays ?? null,
          destinationCodes,
          phaseMode,
        });
        if (!cancelled && seq === evalSeqRef.current) {
          const snapshot = hydrateDatasetSnapshot(response);
          setDatasetSnapshot(snapshot);
          setEvaluationSummary(snapshot.summary);
        }
      } catch (err) {
        if (!cancelled && seq === evalSeqRef.current) {
          setEvaluationSummary(null);
          setDatasetSnapshot(null);
          setRuleError(
            err instanceof Error
              ? err.message
              : 'Failed to load or validate visa rules.'
          );
        }
      } finally {
        if (!cancelled && seq === evalSeqRef.current) {
          setIsEvaluatingRules(false);
        }
      }
    };
    void execute();
    return () => {
      cancelled = true;
    };
  }, [
    geoData,
    apiClient,
    destinationCodes,
    phaseMode,
    governanceRevision,
    profile.citizenshipIso2,
    profile.passportValidity,
    profile.residenceIso2,
    profile.residencePermit,
    profile.additionalDocuments,
    profile.purposeOfTravel,
    profile.plannedStayDays,
  ]);

  // Compute map visual states independently of projection mode
  const visualStates = useMemo(() => {
    if (!geoData) return new Map<string, CountryVisualState>();
    if (enableVisualTestMode && overlayMode === 'visual_test_sample') {
      return buildSyntheticTestVisualStates(
        geoData.catalog,
        profile.citizenshipIso2 ?? 'TEST'
      );
    }
    if (evaluationSummary && profile.citizenshipIso2) {
      const states = new Map<string, CountryVisualState>();
      for (const country of geoData.catalog) {
        const res = evaluationSummary.results.get(country.countryCode);
        states.set(country.countryCode, {
          countryCode: country.countryCode,
          category: res ? res.category : 'unknown',
          confidenceStatus: res?.confidenceStatus ?? 'unverified',
          maxStayDays: res?.maxStayDays ?? null,
          isTestSample: false,
        });
      }
      return states;
    }
    return buildNeutralVisualStates(geoData.catalog);
  }, [
    geoData,
    enableVisualTestMode,
    overlayMode,
    evaluationSummary,
    profile.citizenshipIso2,
  ]);

  const categoryCounts = useMemo(() => {
    if (
      evaluationSummary &&
      profile.citizenshipIso2 &&
      !(enableVisualTestMode && overlayMode === 'visual_test_sample')
    ) {
      return evaluationSummary.counts;
    }
    if (!geoData) {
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
    return computeCategoryCounts(geoData.catalog, visualStates);
  }, [
    evaluationSummary,
    profile.citizenshipIso2,
    enableVisualTestMode,
    overlayMode,
    geoData,
    visualStates,
  ]);

  const selectedCitizenshipName = useMemo(() => {
    if (!geoData || !profile.citizenshipIso2) return null;
    return geoData.catalogByCode.get(profile.citizenshipIso2)?.name ?? null;
  }, [geoData, profile.citizenshipIso2]);

  const selectedResidenceName = useMemo(() => {
    if (!geoData || !profile.residenceIso2) return null;
    return geoData.catalogByCode.get(profile.residenceIso2)?.name ?? null;
  }, [geoData, profile.residenceIso2]);

  const handleToggleFilterCategory = useCallback((category: EligibilityCategory) => {
    setActiveFilterCategory((prev) => (prev === category ? null : category));
  }, []);

  const handleSelectSearchCountry = useCallback(
    (country: NormalizedCountryProperties) => {
      setSelectedCountry(country);
      mapHandleRef.current?.flyToCountry(country);
    },
    []
  );

  const handleChangeCitizenship = useCallback((iso2: string | null) => {
    setEvaluationSummary(null);
    setDatasetSnapshot(null);
    setRuleError(null);
    setIsEvaluatingRules(Boolean(iso2));
    setProfile((prev) => ({
      ...prev,
      citizenshipIso2: iso2,
      passportValidity: prev.passportValidity
        ? {
            documentValidityMode: prev.passportValidity.documentValidityMode,
            expiryDate: prev.passportValidity.expiryDate,
          }
        : null,
    }));
    setOverlayMode(iso2 ? 'engine' : 'neutral');
    setActiveFilterCategory(null);
  }, []);

  const handleChangePassportValidity = useCallback(
    (passportValidity: PassportValidityProfile | null) => {
      const nextValidityMode =
        passportValidity?.documentValidityMode ?? 'assume_6_months';
      setProfile((prev) => ({
        ...prev,
        passportValidity,
        residencePermit: prev.residencePermit
          ? {
              ...prev.residencePermit,
              documentValidityMode: nextValidityMode,
            }
          : null,
        additionalDocuments: (prev.additionalDocuments ?? []).map((doc) => ({
          ...doc,
          documentValidityMode: nextValidityMode,
        })),
      }));
    },
    []
  );

  const handleChangeResidence = useCallback((iso2: string | null) => {
    setProfile((prev) => ({
      ...prev,
      residenceIso2: iso2,
      residencePermit: iso2
        ? {
            issuingJurisdiction: iso2,
            permitType: null,
            statusCategory: null,
            expiryDate: null,
            documentValidityMode:
              prev.passportValidity?.documentValidityMode ?? 'assume_6_months',
            confirmedValidityDays: null,
            maxRemainingValidityDays: null,
            progressiveMode: true,
          }
        : null,
    }));
  }, []);

  const handleChangeResidencePermit = useCallback(
    (permit: ResidencePermitProfile | null) => {
      setProfile((prev) => ({
        ...prev,
        residenceIso2: permit?.issuingJurisdiction ?? prev.residenceIso2,
        residencePermit: permit,
      }));
    },
    []
  );

  const handleAddAdditionalDocument = useCallback(
    (doc: AdditionalTravelDocument) => {
      setProfile((prev) => ({
        ...prev,
        additionalDocuments: [
          ...(prev.additionalDocuments ?? []),
          {
            ...doc,
            documentValidityMode:
              doc.documentValidityMode ??
              prev.passportValidity?.documentValidityMode ??
              'assume_6_months',
          },
        ],
      }));
    },
    []
  );

  const handleUpdateAdditionalDocument = useCallback(
    (updated: AdditionalTravelDocument) => {
      setProfile((prev) => ({
        ...prev,
        additionalDocuments: (prev.additionalDocuments ?? []).map((doc) =>
          doc.documentId === updated.documentId ? updated : doc
        ),
      }));
    },
    []
  );

  const handleRemoveAdditionalDocument = useCallback((documentId: string) => {
    setProfile((prev) => ({
      ...prev,
      additionalDocuments: (prev.additionalDocuments ?? []).filter(
        (doc) => doc.documentId !== documentId
      ),
    }));
  }, []);

  const handleClearAdditionalDocuments = useCallback(() => {
    setProfile((prev) => ({
      ...prev,
      additionalDocuments: [],
    }));
  }, []);

  const handleChangePurposeOfTravel = useCallback(
    (purposeOfTravel: TravelPurposeScope) => {
      setProfile((prev) => ({
        ...prev,
        purposeOfTravel,
      }));
    },
    []
  );

  const handleChangePlannedStayDays = useCallback((plannedStayDays: number | null) => {
    setProfile((prev) => ({
      ...prev,
      plannedStayDays,
    }));
  }, []);

  const handleRefreshDestination = useCallback(
    async (destinationCode: string) => {
      if (!profile.citizenshipIso2) return;
      const passportCode = profile.citizenshipIso2.toUpperCase();
      const destCode = destinationCode.toUpperCase();
      const pairKey = `${passportCode}:${destCode}`;

      setIsRefreshingDest(true);
      try {
        let outcome: RefreshResult;
        try {
          outcome = await apiClient.refreshDestination(passportCode, destCode);
        } catch (err) {
          outcome = {
            passportCode,
            destinationCode: destCode,
            status: 'source_unavailable',
            checkedAt: new Date().toISOString().slice(0, 10),
            freshnessStatus: 'source_unavailable',
            message:
              err instanceof Error
                ? err.message
                : 'Official source check failed; previous record retained.',
          };
        }
        if (citizenshipRef.current?.toUpperCase() !== passportCode) {
          return;
        }
        setRefreshOutcomeByPair((prev) => ({
          ...prev,
          [pairKey]: outcome,
        }));
        if (geoData) {
          const response = await apiClient.evaluateEligibility({
            citizenshipCode: passportCode,
            passportValidity: profile.passportValidity ?? null,
            residenceCode: profile.residenceIso2,
            residencePermit: profile.residencePermit ?? null,
            additionalDocuments: profile.additionalDocuments ?? [],
            purposeOfTravel:
              profile.purposeOfTravel ?? 'short_term_tourism_visitor',
            plannedStayDays: profile.plannedStayDays ?? null,
            destinationCodes,
            phaseMode,
          });
          if (citizenshipRef.current?.toUpperCase() !== passportCode) {
            return;
          }
          const updatedSnapshot = hydrateDatasetSnapshot(response);
          setDatasetSnapshot(updatedSnapshot);
          setEvaluationSummary(updatedSnapshot.summary);
        }
      } finally {
        if (citizenshipRef.current?.toUpperCase() === passportCode) {
          setIsRefreshingDest(false);
        }
      }
    },
    [
      profile.citizenshipIso2,
      profile.passportValidity,
      profile.residenceIso2,
      profile.residencePermit,
      profile.additionalDocuments,
      profile.purposeOfTravel,
      profile.plannedStayDays,
      apiClient,
      geoData,
      destinationCodes,
      phaseMode,
    ]
  );

  // Trigger non-blocking background staleness refresh when user inspects a stale/verification_due destination
  useEffect(() => {
    if (!selectedCountry || !profile.citizenshipIso2 || !evaluationSummary) return;
    const res = evaluationSummary.results.get(selectedCountry.countryCode);
    if (
      res &&
      (res.freshnessStatus === 'stale' || res.freshnessStatus === 'verification_due')
    ) {
      const pairKey = `${profile.citizenshipIso2.toUpperCase()}:${selectedCountry.countryCode}`;
      if (!refreshOutcomeByPair[pairKey]) {
        void handleRefreshDestination(selectedCountry.countryCode);
      }
    }
  }, [
    selectedCountry,
    profile.citizenshipIso2,
    evaluationSummary,
    refreshOutcomeByPair,
    handleRefreshDestination,
  ]);

  const handleGovernanceMutation = useCallback(() => {
    setGovernanceRevision((v) => v + 1);
  }, []);

  const handleApplyTravellerToMap = useCallback((traveller: TravellerProfileRecord) => {
    setProfile({
      citizenshipIso2: traveller.citizenshipCode,
      passportValidity: traveller.passportValidity ?? null,
      residenceIso2: traveller.residenceCode ?? null,
      residencePermit: traveller.residencePermit ?? null,
      additionalDocuments: traveller.additionalDocuments ?? [],
      purposeOfTravel: traveller.purposeOfTravel ?? 'short_term_tourism_visitor',
      plannedStayDays: traveller.defaultPreferences?.defaultStayDays ?? null,
    });
    setOverlayMode('engine');
    setActiveFilterCategory(null);
  }, []);

  const handleOpenAccount = useCallback((tab: AccountWorkspaceTab = 'account') => {
    setAccountInitialTab(tab);
    setAccountOpen(true);
  }, []);

  const handleSelectDestinationFromNotification = useCallback(
    (destinationCode: string) => {
      if (!geoData) return;
      const normalized = destinationCode.trim().toUpperCase();
      const target = geoData.catalogByCode.get(normalized);
      if (target) {
        setSelectedCountry(target);
        mapHandleRef.current?.flyToCountry(target);
      }
      setAccountOpen(false);
    },
    [geoData]
  );

  const handleResetProfile = useCallback(() => {
    setProfile({
      citizenshipIso2: null,
      passportValidity: null,
      residenceIso2: null,
      residencePermit: null,
      additionalDocuments: [],
      purposeOfTravel: 'short_term_tourism_visitor',
      plannedStayDays: null,
    });
    setEvaluationSummary(null);
    setDatasetSnapshot(null);
    setRuleError(null);
    setOverlayMode('neutral');
    setActiveFilterCategory(null);
  }, []);

  if (isLoading) {
    return (
      <main className="flex h-dvh w-screen items-center justify-center bg-[#0B1220] text-slate-100">
        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/90 px-5 py-4 shadow-xl">
          <Loader2 className="h-5 w-5 animate-spin text-blue-400" aria-hidden="true" />
          <span className="text-sm font-medium">Loading world boundaries...</span>
        </div>
      </main>
    );
  }

  if (loadError || !geoData) {
    return (
      <main className="flex h-dvh w-screen items-center justify-center bg-[#0B1220] p-6 text-slate-100">
        <div
          role="alert"
          className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl"
        >
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-400" aria-hidden="true" />
          <h1 className="mt-3 text-base font-bold text-white">
            Could not load boundary dataset
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            {loadError ?? 'Geospatial data unavailable.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchBoundaries()}
            className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </main>
    );
  }

  const selectedVisualState = selectedCountry
    ? (visualStates.get(selectedCountry.countryCode) ?? null)
    : null;
  const selectedEligibilityResult =
    selectedCountry && evaluationSummary
      ? (evaluationSummary.results.get(selectedCountry.countryCode) ?? null)
      : null;

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#0B1220]">
      {/* Full-Screen Interactive World Map */}
      <WorldMap
        ref={mapHandleRef}
        geoData={geoData}
        projection={projection}
        visualStates={visualStates}
        eligibilityResults={evaluationSummary?.results ?? null}
        selectedCode={selectedCountry?.countryCode ?? null}
        activeFilterCategory={activeFilterCategory}
        onSelectCountry={setSelectedCountry}
        onHoverChange={setHoverInfo}
        onBenchmarkSample={setLastBenchmark}
      />

      {/* Rule Loading / Validation Error Banner */}
      {ruleError && (
        <div
          role="alert"
          className="pointer-events-none fixed top-16 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 md:top-4"
        >
          <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50/95 px-3 py-2 text-xs text-red-950 shadow-md backdrop-blur-md">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{ruleError}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                void runEvaluation(
                  profile.citizenshipIso2,
                  profile.passportValidity ?? null,
                  profile.residenceIso2,
                  profile.residencePermit ?? null,
                  profile.additionalDocuments ?? [],
                  profile.purposeOfTravel ?? 'short_term_tourism_visitor',
                  profile.plannedStayDays ?? null
                )
              }
              className="shrink-0 font-semibold text-red-800 hover:underline"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Isolated Visual Test Mode Banner (only if explicitly enabled in test/dev) */}
      {enableVisualTestMode && overlayMode === 'visual_test_sample' && (
        <div
          role="note"
          className="pointer-events-none fixed top-16 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 md:top-4"
        >
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs text-amber-950 shadow-md backdrop-blur-md">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>
              <strong>Visual Test Mode:</strong> Synthetic colors for rendering verification only — not real visa eligibility.
            </span>
          </div>
        </div>
      )}

      {/* Top Map Toolbar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-end p-3 md:p-4">
        <div
          className={`flex justify-end transition-transform duration-200 ${
            selectedCountry ? 'md:mr-[416px]' : ''
          }`}
        >
          <MapToolbar
            catalog={geoData.catalog}
            projection={projection}
            eligibilityResults={evaluationSummary?.results ?? null}
            sources={sourcesRegistry}
            accountUserLabel={
              accountSession?.user.displayName || accountSession?.user.email || null
            }
            unreadNotificationCount={unreadNotificationCount}
            onChangeProjection={setProjection}
            onSelectSearchCountry={handleSelectSearchCountry}
            onSelectPassportFromSearch={handleChangeCitizenship}
            onOpenAccount={handleOpenAccount}
            onOpenGovernance={() => setGovernanceOpen(true)}
          />
        </div>
      </div>

      {/* Bottom Right Vertical Map Zoom & Reset Controls */}
      <div className="pointer-events-none fixed bottom-6 right-4 z-20 flex items-end">
        <div
          className={`flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 shadow-md shadow-slate-950/15 backdrop-blur-md transition-transform duration-200 pointer-events-auto ${
            selectedCountry ? 'md:mr-[416px]' : ''
          }`}
          role="group"
          aria-label="Map zoom controls"
        >
          <button
            type="button"
            onClick={() => mapHandleRef.current?.zoomIn()}
            aria-label="Zoom in"
            className="flex h-10 w-10 items-center justify-center border-b border-slate-200/80 text-slate-700 hover:bg-slate-100 hover:text-slate-950"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapHandleRef.current?.zoomOut()}
            aria-label="Zoom out"
            className="flex h-10 w-10 items-center justify-center border-b border-slate-200/80 text-slate-700 hover:bg-slate-100 hover:text-slate-950"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapHandleRef.current?.resetView()}
            aria-label="Reset world map view"
            title="Reset world view"
            className="flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Travel Profile Sidebar (Left) */}
      <div className="pointer-events-none fixed top-3 left-3 z-30 flex flex-col gap-3 md:top-4 md:left-4">
        <TravelProfilePanel
          catalog={geoData.catalog}
          profile={profile}
          activePhase={evaluationSummary?.activePhase ?? phaseMode}
          overlayMode={overlayMode}
          isEvaluating={isEvaluatingRules}
          allowVisualTestMode={enableVisualTestMode}
          isMobileOpen={isMobileProfileOpen}
          onSetMobileOpen={setIsMobileProfileOpen}
          onChangeCitizenship={handleChangeCitizenship}
          onChangeResidence={handleChangeResidence}
          onChangeResidencePermit={handleChangeResidencePermit}
          onChangePassportValidity={handleChangePassportValidity}
          onAddAdditionalDocument={handleAddAdditionalDocument}
          onUpdateAdditionalDocument={handleUpdateAdditionalDocument}
          onRemoveAdditionalDocument={handleRemoveAdditionalDocument}
          onClearAdditionalDocuments={handleClearAdditionalDocuments}
          onChangePurposeOfTravel={handleChangePurposeOfTravel}
          onChangePlannedStayDays={handleChangePlannedStayDays}
          onChangeOverlayMode={setOverlayMode}
          onResetProfile={handleResetProfile}
        />
      </div>

      {/* Eligibility Legend: Bottom Bar */}
      <div
        className={`pointer-events-none fixed bottom-3 inset-x-3 z-20 flex justify-center transition-all duration-200 md:bottom-4 md:left-[364px] md:right-4 ${
          selectedCountry ? 'hidden md:flex md:mr-[416px]' : 'flex'
        }`}
      >
        <CategoryLegend
          counts={categoryCounts}
          overlayMode={overlayMode}
          citizenshipIso2={profile.citizenshipIso2}
          residenceIso2={profile.residenceIso2}
          residenceModifiedCount={evaluationSummary?.residenceModifiedCount ?? 0}
          documentModifiedCount={evaluationSummary?.documentModifiedCount ?? 0}
          visaHeldCount={evaluationSummary?.visaHeldCount ?? 0}
          moreInfoRequiredCount={evaluationSummary?.moreInfoRequiredCount ?? 0}
          verifiedCount={evaluationSummary?.confirmedOfficialCount ?? 0}
          datasetVersion={datasetSnapshot?.datasetVersion ?? null}
          lastUpdatedAt={datasetSnapshot?.latestVerifiedAt ?? null}
          activeFilterCategory={activeFilterCategory}
          onToggleFilterCategory={handleToggleFilterCategory}
        />
      </div>

      {/* Hover Tooltip */}
      <CountryTooltip
        hoverInfo={hoverInfo}
        isTestSample={enableVisualTestMode && overlayMode === 'visual_test_sample'}
      />

      {/* Country Detail Panel */}
      <CountryDetailPanel
        country={selectedCountry}
        visualState={selectedVisualState}
        eligibilityResult={selectedEligibilityResult}
        citizenshipName={selectedCitizenshipName}
        residenceName={selectedResidenceName}
        passportValidity={profile.passportValidity ?? null}
        residencePermit={profile.residencePermit ?? null}
        additionalDocuments={profile.additionalDocuments ?? []}
        isRefreshingDestination={isRefreshingDest}
        apiClient={apiClient}
        lastRefreshOutcome={
          selectedCountry && profile.citizenshipIso2
            ? (refreshOutcomeByPair[
                `${profile.citizenshipIso2.toUpperCase()}:${selectedCountry.countryCode}`
              ] ?? null)
            : null
        }
        onRefreshDestination={
          selectedCountry && profile.citizenshipIso2
            ? () => void handleRefreshDestination(selectedCountry.countryCode)
            : undefined
        }
        onChangePassportValidity={handleChangePassportValidity}
        onChangeResidencePermit={handleChangeResidencePermit}
        onUpdateAdditionalDocument={handleUpdateAdditionalDocument}
        onClose={() => setSelectedCountry(null)}
      />

      {/* Internal Governance & Review Modal */}
      <AdminGovernanceModal
        isOpen={governanceOpen}
        catalog={geoData.catalog}
        activePassportCode={profile.citizenshipIso2}
        activeDestinationCode={selectedCountry?.countryCode ?? null}
        apiClient={apiClient}
        onClose={() => setGovernanceOpen(false)}
        onGovernanceMutation={handleGovernanceMutation}
      />

      {/* User Accounts, Traveller Profiles & Saved Trips Modal */}
      <AccountModal
        isOpen={accountOpen}
        catalog={geoData.catalog}
        currentMapProfile={profile}
        selectedMapDestinationCode={selectedCountry?.countryCode ?? null}
        apiClient={apiClient}
        initialTab={accountInitialTab}
        sessionToken={accountSession?.token ?? null}
        sessionUser={accountSession?.user ?? null}
        sessionEntitlements={accountSession?.entitlements ?? null}
        onSessionChange={setAccountSession}
        onUserUpdated={(updatedUser) =>
          setAccountSession((prev) => (prev ? { ...prev, user: updatedUser } : prev))
        }
        onApplyTravellerToMap={handleApplyTravellerToMap}
        onSelectDestinationFromNotification={handleSelectDestinationFromNotification}
        onNotificationsChanged={() => {
          void refreshUnreadNotificationCount();
        }}
        onClose={() => setAccountOpen(false)}
      />
    </main>
  );
}
