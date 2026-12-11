import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  ExternalLink,
  GitCompare,
  History,
  KeyRound,
  Loader2,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminNotificationReportSummary,
  AffiliateCampaignRecord,
  AffiliateCampaignStatus,
  AffiliateLinkRecord,
  AffiliateLinkStatus,
  AffiliatePartnerApprovalStatus,
  AffiliatePartnerCredentialSummary,
  AffiliatePartnerRecord,
  AffiliateProductCategory,
  AffiliateReportingSummary,
  AlertPriority,
  DatasetGovernanceManifest,
  DocumentRuleRecord,
  GlobalCoverageDashboard,
  GovernanceLayer,
  ImmutableRuleVersionRecord,
  MonitoringAlert,
  OfficialSourceCategory,
  PassportRuleRecord,
  PendingRuleUpdate,
  ResidenceRuleRecord,
  RuleApprovalWorkflowStatus,
  RuleChangeAuditEntry,
  RuleSourceType,
  RuleVersionComparison,
  SourceHealthStatus,
  SourceRegistryRecord,
  SourceTier,
  UpdateImpactAnalysis,
  VisaCategory,
} from '@visaguide/shared-types';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import {
  ApiError,
  VisaguideApiClient,
  apiClient as defaultApiClient,
} from '../services/apiClient';

interface AdminGovernanceModalProps {
  isOpen: boolean;
  catalog: NormalizedCountryProperties[];
  activePassportCode: string | null;
  activeDestinationCode: string | null;
  apiClient?: VisaguideApiClient;
  onClose: () => void;
  onGovernanceMutation: (passportCode?: string, layer?: GovernanceLayer) => void;
}

type AdminTab =
  | 'overview'
  | 'inspect'
  | 'pending'
  | 'sources'
  | 'versions'
  | 'affiliates'
  | 'notifications';

const AFFILIATE_CATEGORIES: Array<{ value: AffiliateProductCategory; label: string }> = [
  { value: 'flights', label: 'Flights' },
  { value: 'hotels', label: 'Hotels' },
  { value: 'travel_insurance', label: 'Travel Insurance' },
  { value: 'esim', label: 'eSIM' },
  { value: 'airport_transfer', label: 'Airport Transfers' },
  { value: 'activities', label: 'Activities & Experiences' },
  { value: 'evisa_service', label: 'Visa Assistance' },
];

const AFFILIATE_APPROVAL_STATUSES: AffiliatePartnerApprovalStatus[] = [
  'draft',
  'pending_approval',
  'approved',
  'active',
  'paused',
  'suspended',
  'rejected',
  'terminated',
];

function formatUsdCents(cents: number, currency = 'USD'): string {
  const value = (cents / 100).toFixed(2);
  return `${currency} ${value}`;
}

interface GovernancePayload {
  manifest: DatasetGovernanceManifest;
  sources: SourceRegistryRecord[];
  overrideCount: number;
  overrides: PassportRuleRecord[];
  residenceOverrideCount?: number;
  documentOverrideCount?: number;
  dashboard?: GlobalCoverageDashboard;
  alerts?: MonitoringAlert[];
  ruleVersionHistory?: ImmutableRuleVersionRecord[];
}

interface RuleStatePayload {
  datasetVersion: string;
  layer?: GovernanceLayer;
  rule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord | null;
  matchingRules?: Array<PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord>;
  pendingUpdate: PendingRuleUpdate | null;
  history: RuleChangeAuditEntry[];
  ruleVersions?: ImmutableRuleVersionRecord[];
}

function formatUpdateTarget(upd: PendingRuleUpdate): string {
  const layer = upd.layer ?? 'passport';
  if (layer === 'passport') {
    return `${upd.passportCode ?? 'ALL'} → ${upd.destinationCode}`;
  }
  const layerLabel = layer === 'residence' ? 'Residence' : '3rd-Country Visa';
  const origin = upd.issuingJurisdiction ?? upd.acceptedIssuingJurisdictions?.join('/') ?? upd.ruleId ?? 'Global';
  return `[${layerLabel}] ${origin} → ${upd.destinationCode}`;
}

const PROPOSED_CATEGORIES: Array<Exclude<VisaCategory, 'more_information_required' | 'visa_held'>> = [
  'visa_free',
  'visa_on_arrival',
  'evisa',
  'eta',
  'visa_required',
  'no_admission',
  'unknown',
];

function formatCategoryText(category: string): string {
  return category.replace(/_/g, ' ');
}

function getPriorityTextClass(priority: AlertPriority): string {
  if (priority === 'critical') return 'text-red-700 font-semibold';
  if (priority === 'high') return 'text-amber-700 font-semibold';
  if (priority === 'medium') return 'text-slate-700 font-medium';
  return 'text-slate-500';
}

export function AdminGovernanceModal({
  isOpen,
  catalog,
  activePassportCode,
  activeDestinationCode,
  apiClient = defaultApiClient,
  onClose,
  onGovernanceMutation,
}: AdminGovernanceModalProps) {
  // Token kept strictly in React component state memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminActor, setAdminActor] = useState<string | null>(null);
  const [authStatusLoading, setAuthStatusLoading] = useState(false);
  const [requiresFirstRunClaim, setRequiresFirstRunClaim] = useState(false);
  const [adminSetupDisabled, setAdminSetupDisabled] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [governance, setGovernance] = useState<GovernancePayload | null>(null);
  const [loadingGov, setLoadingGov] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Overview & Alerts filter state
  const [alertFilterPriority, setAlertFilterPriority] = useState<'all' | AlertPriority>('all');

  // Rule Inspector, Impact Preview & Candidate Submission state
  const selectablePassports = useMemo(
    () =>
      catalog
        .filter((c) => c.isSelectablePassport)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );
  const destinations = useMemo(
    () =>
      catalog
        .filter((c) => c.countryCode !== 'AQ')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );

  const [inspectLayer, setInspectLayer] = useState<GovernanceLayer>('passport');
  const [inspectPassport, setInspectPassport] = useState<string>(activePassportCode ?? 'IN');
  const [inspectIssuingJurisdiction, setInspectIssuingJurisdiction] = useState<string>('AE');
  const [inspectDest, setInspectDest] = useState<string>(activeDestinationCode ?? 'US');
  const [ruleState, setRuleState] = useState<RuleStatePayload | null>(null);
  const [loadingRule, setLoadingRule] = useState(false);

  const [sourceIdInput, setSourceIdInput] = useState<string>('');
  const [proposedCategory, setProposedCategory] =
    useState<Exclude<VisaCategory, 'more_information_required' | 'visa_held'>>('visa_required');
  const [proposedMaxStayInput, setProposedMaxStayInput] = useState<string>('');
  const [proposedConditionsInput, setProposedConditionsInput] = useState<string>('');
  const [recognizedCategoryInput, setRecognizedCategoryInput] = useState<string>('');
  const [evidenceSummary, setEvidenceSummary] = useState<string>('');
  const [draftImpact, setDraftImpact] = useState<UpdateImpactAnalysis | null>(null);

  // Queue filter & expanded impact state
  const [queueFilter, setQueueFilter] = useState<'open' | 'approved' | 'deferred' | 'history'>('open');
  const [impactByUpdateId, setImpactByUpdateId] = useState<Record<string, UpdateImpactAnalysis>>({});

  // Source registry filter & register form state
  const [sourceQuery, setSourceQuery] = useState<string>('');
  const [showRegisterSource, setShowRegisterSource] = useState(false);
  const [newSrcId, setNewSrcId] = useState('');
  const [newSrcAuth, setNewSrcAuth] = useState('');
  const [newSrcCountry, setNewSrcCountry] = useState('');
  const [newSrcCategory, setNewSrcCategory] =
    useState<OfficialSourceCategory>('immigration_authority');
  const [newSrcTier, setNewSrcTier] = useState<SourceTier>(1);
  const [newSrcType, setNewSrcType] = useState<RuleSourceType>('official_gov');
  const [newSrcUrl, setNewSrcUrl] = useState('');
  const [newSrcLang, setNewSrcLang] = useState('en');
  const [newSrcLayers, setNewSrcLayers] = useState<GovernanceLayer[]>(['passport']);

  // Version diff comparison state
  const [compareRuleId, setCompareRuleId] = useState<string>('');
  const [compareFromVer, setCompareFromVer] = useState<string>('');
  const [compareToVer, setCompareToVer] = useState<string>('');
  const [comparisonResult, setComparisonResult] = useState<RuleVersionComparison | null>(null);

  // Phase 4 Affiliate Registry & Revenue Reporting state
  const [affiliateReport, setAffiliateReport] = useState<AffiliateReportingSummary | null>(null);
  const [affiliatePartners, setAffiliatePartners] = useState<AffiliatePartnerRecord[]>([]);
  const [affiliateCredentials, setAffiliateCredentials] = useState<
    AffiliatePartnerCredentialSummary[]
  >([]);
  const [affiliateCampaigns, setAffiliateCampaigns] = useState<AffiliateCampaignRecord[]>([]);
  const [affiliateLinks, setAffiliateLinks] = useState<AffiliateLinkRecord[]>([]);
  const [loadingAffiliates, setLoadingAffiliates] = useState(false);
  const [affiliateDateFrom, setAffiliateDateFrom] = useState('');
  const [affiliateDateTo, setAffiliateDateTo] = useState('');
  const [affiliateBreakdownTab, setAffiliateBreakdownTab] = useState<
    'partners' | 'categories' | 'destinations' | 'conversions'
  >('partners');

  // Phase 5 Notifications & Delivery Queue Reporting state
  const [notifReport, setNotifReport] = useState<AdminNotificationReportSummary | null>(null);
  const [loadingNotifReport, setLoadingNotifReport] = useState(false);

  // New Partner form state
  const [showAddPartnerForm, setShowAddPartnerForm] = useState(false);
  const [newPartnerId, setNewPartnerId] = useState('');
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerCategory, setNewPartnerCategory] =
    useState<AffiliateProductCategory>('travel_insurance');
  const [newPartnerNetwork, setNewPartnerNetwork] = useState('');
  const [newPartnerStatus, setNewPartnerStatus] =
    useState<AffiliatePartnerApprovalStatus>('draft');
  const [newPartnerUrl, setNewPartnerUrl] = useState('');
  const [newPartnerDisclosure, setNewPartnerDisclosure] = useState(
    'Optional third-party travel service. Visaguide may earn a commission on qualifying referrals.'
  );
  const [newPartnerMarkets, setNewPartnerMarkets] = useState('');
  const [newPartnerCommissionModel, setNewPartnerCommissionModel] = useState('');
  const [newPartnerAttributionDays, setNewPartnerAttributionDays] = useState('');
  const [newPartnerIsTest, setNewPartnerIsTest] = useState(false);

  // Write-only Credentials modal/drawer inline state per partner
  const [credPartnerId, setCredPartnerId] = useState<string | null>(null);
  const [credKeyLabel, setCredKeyLabel] = useState('default');
  const [credWebhookSecret, setCredWebhookSecret] = useState('');
  const [credApiKey, setCredApiKey] = useState('');

  // New Campaign form state
  const [showAddCampaignForm, setShowAddCampaignForm] = useState(false);
  const [newCampaignPartnerId, setNewCampaignPartnerId] = useState('');
  const [newCampaignName, setNewCampaignName] = useState('');
  const [newCampaignCategory, setNewCampaignCategory] =
    useState<AffiliateProductCategory>('flights');
  const [newCampaignMarkets, setNewCampaignMarkets] = useState('');
  const [newCampaignStatus, setNewCampaignStatus] = useState<AffiliateCampaignStatus>('active');

  // New Link form state
  const [showAddLinkForm, setShowAddLinkForm] = useState(false);
  const [newLinkPartnerId, setNewLinkPartnerId] = useState('');
  const [newLinkCampaignId, setNewLinkCampaignId] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkCategory, setNewLinkCategory] =
    useState<AffiliateProductCategory>('flights');
  const [newLinkUrlTemplate, setNewLinkUrlTemplate] = useState('');
  const [newLinkDestinations, setNewLinkDestinations] = useState('');
  const [newLinkStatus, setNewLinkStatus] = useState<AffiliateLinkStatus>('active');

  useEffect(() => {
    if (activePassportCode) setInspectPassport(activePassportCode);
  }, [activePassportCode]);

  useEffect(() => {
    if (activeDestinationCode && activeDestinationCode !== 'AQ') {
      setInspectDest(activeDestinationCode);
    }
  }, [activeDestinationCode]);

  const fetchAuthStatus = useCallback(async () => {
    setAuthStatusLoading(true);
    setAuthError(null);
    try {
      const data = await apiClient.getAdminAuthStatus();
      setRequiresFirstRunClaim(data.requiresFirstRunClaim);
      setAdminSetupDisabled(Boolean(data.adminSetupDisabled));
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to reach governance authentication service.'
      );
    } finally {
      setAuthStatusLoading(false);
    }
  }, [apiClient]);

  const fetchGovernance = useCallback(async (token: string) => {
    setLoadingGov(true);
    setActionError(null);
    try {
      const data = await apiClient.getGovernanceDashboard(token);
      setGovernance(data);
      if (data.sources.length > 0) {
        const firstOfficial = data.sources.find((s) => s.tier <= 2) ?? data.sources[0];
        if (firstOfficial) {
          setSourceIdInput((prev) => prev || firstOfficial.sourceId);
        }
      }
      const firstVer = data.ruleVersionHistory?.[0];
      if (firstVer) {
        setCompareRuleId((prev) => prev || firstVer.ruleId);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAdminToken(null);
        setAdminActor(null);
        setAuthError('Administrator session expired. Please sign in again.');
        return;
      }
      setActionError(err instanceof Error ? err.message : 'Unable to load governance records.');
    } finally {
      setLoadingGov(false);
    }
  }, [apiClient]);

  const fetchInspectedRule = useCallback(async () => {
    if (!inspectDest) return;
    if (inspectLayer === 'passport' && !inspectPassport) return;
    setLoadingRule(true);
    try {
      const data = await apiClient.inspectRule({
        layer: inspectLayer,
        destinationCode: inspectDest,
        passportCode: inspectLayer === 'passport' ? inspectPassport : null,
        issuingJurisdiction:
          inspectLayer !== 'passport' ? inspectIssuingJurisdiction : null,
      });
      setRuleState(data);
    } catch {
      setRuleState(null);
    } finally {
      setLoadingRule(false);
    }
  }, [apiClient, inspectLayer, inspectPassport, inspectIssuingJurisdiction, inspectDest]);

  const fetchAffiliateWorkspace = useCallback(
    async (token: string, opts?: { dateFrom?: string; dateTo?: string }) => {
      if (typeof apiClient?.getAdminAffiliateReports !== 'function') return;
      setLoadingAffiliates(true);
      try {
        const [partnersRes, campaignsRes, linksRes, reportRes] = await Promise.all([
          apiClient.listAdminAffiliatePartners(token),
          apiClient.listAdminAffiliateCampaigns(token),
          apiClient.listAdminAffiliateLinks(token),
          apiClient.getAdminAffiliateReports(token, {
            dateFrom: (opts?.dateFrom ?? affiliateDateFrom) || null,
            dateTo: (opts?.dateTo ?? affiliateDateTo) || null,
          }),
        ]);
        setAffiliatePartners(partnersRes.partners);
        setAffiliateCredentials(partnersRes.credentialSummaries);
        setAffiliateCampaigns(campaignsRes.campaigns);
        setAffiliateLinks(linksRes.links);
        setAffiliateReport(reportRes);
        if (partnersRes.partners.length > 0) {
          const firstPid = partnersRes.partners[0].partnerId;
          setNewCampaignPartnerId((prev) => prev || firstPid);
          setNewLinkPartnerId((prev) => prev || firstPid);
        }
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Unable to load affiliate operations data.'
        );
      } finally {
        setLoadingAffiliates(false);
      }
    },
    [apiClient, affiliateDateFrom, affiliateDateTo]
  );

  const fetchNotificationReport = useCallback(
    async (token: string) => {
      if (typeof apiClient?.getAdminNotificationReports !== 'function') return;
      setLoadingNotifReport(true);
      try {
        const report = await apiClient.getAdminNotificationReports(token);
        setNotifReport(report);
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Unable to load notification reporting.'
        );
      } finally {
        setLoadingNotifReport(false);
      }
    },
    [apiClient]
  );

  useEffect(() => {
    if (!isOpen) return;
    void fetchAuthStatus();
  }, [isOpen, fetchAuthStatus]);

  useEffect(() => {
    if (!isOpen || !adminToken) return;
    void fetchGovernance(adminToken);
  }, [isOpen, adminToken, fetchGovernance]);

  useEffect(() => {
    if (!isOpen || !adminToken || activeTab !== 'inspect') return;
    void fetchInspectedRule();
  }, [isOpen, adminToken, activeTab, fetchInspectedRule]);

  useEffect(() => {
    if (!isOpen || !adminToken || activeTab !== 'affiliates') return;
    void fetchAffiliateWorkspace(adminToken);
  }, [isOpen, adminToken, activeTab, fetchAffiliateWorkspace]);

  useEffect(() => {
    if (!isOpen || !adminToken || activeTab !== 'notifications') return;
    void fetchNotificationReport(adminToken);
  }, [isOpen, adminToken, activeTab, fetchNotificationReport]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const payload = requiresFirstRunClaim
        ? await apiClient.claimAdminPasscode(passcodeInput.trim())
        : await apiClient.loginAdmin(passcodeInput.trim());
      if (!payload.token) {
        throw new Error('Authentication failed.');
      }
      setAdminToken(payload.token);
      setAdminActor(payload.actor ?? 'admin');
      setPasscodeInput('');
      setRequiresFirstRunClaim(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRunMonitoringBatch = async () => {
    if (!adminToken) return;
    setBusyActionId('run-monitor');
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.runMonitorBatch(adminToken, {
        cadence: 'daily',
        limit: 10,
      });
      setActionNotice(
        `Checked ${body.checkedCount ?? 0} sources: ${body.meaningfulChangeCount ?? 0} meaningful changes, ${body.formattingOnlyCount ?? 0} formatting-only, ${body.unavailableCount ?? 0} unavailable.`
      );
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Monitoring run failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handlePreviewDraftImpact = async () => {
    if (!adminToken) return;
    setBusyActionId('preview-impact');
    setActionError(null);
    try {
      const parsedDays = proposedMaxStayInput.trim() ? Number(proposedMaxStayInput.trim()) : null;
      const body = await apiClient.previewImpact(adminToken, {
        layer: inspectLayer,
        ruleId: inspectLayer !== 'passport' ? (ruleState?.rule?.ruleId ?? null) : null,
        passportCode: inspectLayer === 'passport' ? inspectPassport : null,
        issuingJurisdiction: inspectLayer !== 'passport' ? inspectIssuingJurisdiction : null,
        destinationCode: inspectDest,
        proposedCategory,
        proposedMaxStayDays:
          Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
      });
      setDraftImpact(body);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impact analysis failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRequestReverify = async () => {
    if (!adminToken) return;
    setBusyActionId('reverify');
    setActionError(null);
    setActionNotice(null);
    try {
      await apiClient.requestReverification(adminToken, {
        passportCode: inspectPassport,
        destinationCode: inspectDest,
        reason: 'Manual governance inspection triggered re-verification.',
      });
      setActionNotice(`Re-verification logged for ${inspectPassport} → ${inspectDest}.`);
      await Promise.all([fetchGovernance(adminToken), fetchInspectedRule()]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSubmitCandidateUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !sourceIdInput || !evidenceSummary.trim()) return;
    setBusyActionId('submit-update');
    setActionError(null);
    setActionNotice(null);
    try {
      const parsedDays = proposedMaxStayInput.trim() ? Number(proposedMaxStayInput.trim()) : null;
      const conditions = proposedConditionsInput
        .split(';')
        .map((c) => c.trim())
        .filter(Boolean);
      const basePayload = {
        layer: inspectLayer,
        destinationCode: inspectDest,
        sourceId: sourceIdInput,
        proposedCategory,
        proposedMaxStayDays:
          Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
        proposedConditions: conditions,
        proposedNotes: null,
        evidenceSummary: evidenceSummary.trim(),
        initialStatus: 'pending_review' as const,
        ...(inspectLayer === 'passport'
          ? { passportCode: inspectPassport }
          : {
              passportCode: null,
              ruleId: ruleState?.rule?.ruleId ?? null,
              issuingJurisdiction: inspectIssuingJurisdiction,
              ...(inspectLayer === 'residence' && recognizedCategoryInput.trim()
                ? { recognizedResidenceCategory: recognizedCategoryInput.trim() }
                : {}),
              ...(inspectLayer === 'third_country_visa'
                ? {
                    acceptedIssuingJurisdictions: [inspectIssuingJurisdiction],
                    ...(recognizedCategoryInput.trim()
                      ? { recognizedDocumentCategory: recognizedCategoryInput.trim() }
                      : {}),
                  }
                : {}),
            }),
      };
      await apiClient.submitUpdate(adminToken, basePayload);
      setEvidenceSummary('');
      setProposedConditionsInput('');
      setProposedMaxStayInput('');
      setRecognizedCategoryInput('');
      setDraftImpact(null);
      setActionNotice(
        `Queued candidate ${inspectLayer} update for ${inspectLayer === 'passport' ? inspectPassport : inspectIssuingJurisdiction} → ${inspectDest}.`
      );
      setActiveTab('pending');
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to queue update.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleTransitionUpdate = async (
    update: PendingRuleUpdate,
    nextStatus: 'pending_review' | 'under_verification' | 'deferred'
  ) => {
    if (!adminToken) return;
    setBusyActionId(update.updateId);
    setActionError(null);
    setActionNotice(null);
    try {
      await apiClient.transitionUpdate(
        adminToken,
        update.updateId,
        nextStatus,
        nextStatus === 'deferred'
          ? 'Deferred pending formal government gazette release.'
          : `Moved to ${nextStatus.replace(/_/g, ' ')}.`
      );
      setActionNotice(
        `${formatUpdateTarget(update)} moved to ${formatCategoryText(nextStatus)}.`
      );
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Transition failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleComputeUpdateImpact = async (updateId: string) => {
    if (!adminToken) return;
    setBusyActionId(`impact-${updateId}`);
    setActionError(null);
    try {
      const body = await apiClient.getUpdateImpact(adminToken, updateId);
      setImpactByUpdateId((prev) => ({ ...prev, [updateId]: body }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impact analysis failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleApproveUpdate = async (update: PendingRuleUpdate, publishNow: boolean) => {
    if (!adminToken) return;
    setBusyActionId(update.updateId);
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.approveUpdate(adminToken, update.updateId, {
        reviewNotes: 'Approved after Tier 1/2 official verification.',
        publishNow,
      });
      const targetLabel = formatUpdateTarget(update);
      setActionNotice(
        publishNow
          ? `Approved and published ${targetLabel} (${body.versionId ?? 'updated'}).`
          : `Approved ${targetLabel} (staged for publication).`
      );
      await fetchGovernance(adminToken);
      if (publishNow) {
        const layer = update.layer ?? 'passport';
        if (layer === 'passport') {
          onGovernanceMutation(update.passportCode ?? undefined);
        } else {
          onGovernanceMutation(undefined, layer);
        }
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handlePublishUpdate = async (update: PendingRuleUpdate) => {
    if (!adminToken) return;
    setBusyActionId(update.updateId);
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.publishUpdate(
        adminToken,
        update.updateId,
        'Published after impact review.'
      );
      setActionNotice(
        `Published ${formatUpdateTarget(update)} (${body.versionId ?? 'live'}).`
      );
      await fetchGovernance(adminToken);
      const layer = update.layer ?? 'passport';
      if (layer === 'passport') {
        onGovernanceMutation(update.passportCode ?? undefined);
      } else {
        onGovernanceMutation(undefined, layer);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Publication failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRejectUpdate = async (update: PendingRuleUpdate) => {
    if (!adminToken) return;
    setBusyActionId(update.updateId);
    setActionError(null);
    setActionNotice(null);
    try {
      await apiClient.rejectUpdate(
        adminToken,
        update.updateId,
        'Rejected during governance review.'
      );
      setActionNotice(`Rejected update ${formatUpdateTarget(update)}.`);
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRegisterSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBusyActionId('register-source');
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.registerSource(adminToken, {
        sourceId: newSrcId.trim(),
        authorityName: newSrcAuth.trim(),
        countryOrJurisdiction: newSrcCountry.trim().toUpperCase(),
        sourceCategory: newSrcCategory,
        tier: newSrcTier,
        sourceType: newSrcType,
        url: newSrcUrl.trim(),
        sourceLanguage: newSrcLang.trim() || 'en',
        supportedLayers: newSrcLayers,
        updateFrequency: 'weekly',
      });
      setActionNotice(`Registered source ${body.sourceId ?? newSrcId}.`);
      setNewSrcId('');
      setNewSrcAuth('');
      setNewSrcUrl('');
      setShowRegisterSource(false);
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to register source.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCheckSingleSource = async (src: SourceRegistryRecord) => {
    if (!adminToken) return;
    setBusyActionId(`chk-${src.sourceId}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.checkSource(adminToken, src.sourceId);
      setActionNotice(
        `${src.authorityName}: ${String(body.message ?? body.status ?? 'checked')}`
      );
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Source check failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleSourceStatus = async (src: SourceRegistryRecord, nextStatus: SourceHealthStatus) => {
    if (!adminToken) return;
    setBusyActionId(src.sourceId);
    setActionError(null);
    setActionNotice(null);
    try {
      await apiClient.setSourceStatus(adminToken, src.sourceId, {
        status: nextStatus,
        reason:
          nextStatus === 'unavailable'
            ? 'Flagged unavailable during governance review.'
            : 'Restored active after verification.',
      });
      setActionNotice(`Source ${src.authorityName} marked ${nextStatus}.`);
      await fetchGovernance(adminToken);
      onGovernanceMutation();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update source status.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCompareRuleVersions = async () => {
    if (!adminToken || !compareRuleId || !compareFromVer || !compareToVer) return;
    setBusyActionId('compare-versions');
    setActionError(null);
    try {
      const body = await apiClient.compareRuleVersions(
        adminToken,
        compareRuleId,
        compareFromVer,
        compareToVer
      );
      setComparisonResult(body);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Version comparison failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRollback = async (versionId: string) => {
    if (!adminToken) return;
    setBusyActionId(versionId);
    setActionError(null);
    setActionNotice(null);
    try {
      const body = await apiClient.rollbackVersion(adminToken, versionId);
      setActionNotice(
        `Rolled back to ${versionId}; active dataset snapshot is now ${body.versionId ?? versionId}.`
      );
      await fetchGovernance(adminToken);
      onGovernanceMutation();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCreateAffiliatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBusyActionId('aff-create-partner');
    setActionError(null);
    setActionNotice(null);
    try {
      const markets = newPartnerMarkets
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      const attrDays = newPartnerAttributionDays.trim()
        ? Number.parseInt(newPartnerAttributionDays.trim(), 10)
        : null;
      const res = await apiClient.createAdminAffiliatePartner(adminToken, {
        partnerId: newPartnerId.trim(),
        partnerName: newPartnerName.trim(),
        productCategory: newPartnerCategory,
        approvalStatus: newPartnerStatus,
        affiliateNetwork: newPartnerNetwork.trim() || null,
        affiliateUrlTemplate: newPartnerUrl.trim(),
        disclosureText: newPartnerDisclosure.trim(),
        geoAvailability: markets,
        approvedDestinationMarkets: markets,
        commissionModel: newPartnerCommissionModel.trim() || null,
        attributionWindowDays: Number.isFinite(attrDays) ? attrDays : null,
        isActive: newPartnerStatus === 'approved' || newPartnerStatus === 'active',
        isTestPartner: newPartnerIsTest,
      });
      setActionNotice(`Affiliate partner "${res.partner.partnerName}" saved.`);
      setNewPartnerId('');
      setNewPartnerName('');
      setNewPartnerUrl('');
      setNewPartnerMarkets('');
      setNewPartnerCommissionModel('');
      setNewPartnerAttributionDays('');
      setNewPartnerIsTest(false);
      setShowAddPartnerForm(false);
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save affiliate partner.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleUpdateAffiliatePartner = async (
    partnerId: string,
    updates: { approvalStatus?: AffiliatePartnerApprovalStatus; isActive?: boolean }
  ) => {
    if (!adminToken) return;
    setBusyActionId(`aff-p-${partnerId}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiClient.updateAdminAffiliatePartner(adminToken, partnerId, updates);
      setActionNotice(
        `Updated partner ${res.partner.partnerName} (${res.partner.approvalStatus}, ${res.partner.isActive ? 'active' : 'inactive'}).`
      );
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update partner.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSavePartnerCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !credPartnerId) return;
    setBusyActionId(`aff-cred-${credPartnerId}`);
    setActionError(null);
    setActionNotice(null);
    try {
      await apiClient.saveAdminAffiliateCredentials(adminToken, credPartnerId, {
        keyLabel: credKeyLabel.trim() || 'default',
        webhookSecret: credWebhookSecret.trim() || undefined,
        apiKey: credApiKey.trim() || undefined,
      });
      setActionNotice(
        `Encrypted credentials updated for partner ${credPartnerId}. Plaintext secrets are write-only and never returned.`
      );
      setCredWebhookSecret('');
      setCredApiKey('');
      setCredPartnerId(null);
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to encrypt credentials.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCreateAffiliateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBusyActionId('aff-create-campaign');
    setActionError(null);
    setActionNotice(null);
    try {
      const markets = newCampaignMarkets
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      const res = await apiClient.createAdminAffiliateCampaign(adminToken, {
        partnerId: newCampaignPartnerId,
        campaignName: newCampaignName.trim(),
        productCategory: newCampaignCategory,
        destinationMarkets: markets,
        status: newCampaignStatus,
      });
      setActionNotice(`Campaign "${res.campaign.campaignName}" created.`);
      setNewCampaignName('');
      setNewCampaignMarkets('');
      setShowAddCampaignForm(false);
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create campaign.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleCampaignStatus = async (campaign: AffiliateCampaignRecord) => {
    if (!adminToken) return;
    setBusyActionId(`aff-c-${campaign.campaignId}`);
    setActionError(null);
    try {
      const nextStatus: AffiliateCampaignStatus =
        campaign.status === 'active' ? 'paused' : 'active';
      await apiClient.updateAdminAffiliateCampaign(adminToken, campaign.campaignId, {
        status: nextStatus,
      });
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update campaign.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCreateAffiliateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBusyActionId('aff-create-link');
    setActionError(null);
    setActionNotice(null);
    try {
      const destCodes = newLinkDestinations
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      const res = await apiClient.createAdminAffiliateLink(adminToken, {
        partnerId: newLinkPartnerId,
        campaignId: newLinkCampaignId || null,
        linkLabel: newLinkLabel.trim(),
        productCategory: newLinkCategory,
        targetUrlTemplate: newLinkUrlTemplate.trim(),
        destinationCodes: destCodes,
        status: newLinkStatus,
      });
      setActionNotice(`Affiliate link "${res.link.linkLabel}" created.`);
      setNewLinkLabel('');
      setNewLinkUrlTemplate('');
      setNewLinkDestinations('');
      setShowAddLinkForm(false);
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create affiliate link.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleLinkStatus = async (link: AffiliateLinkRecord, nextStatus: AffiliateLinkStatus) => {
    if (!adminToken) return;
    setBusyActionId(`aff-l-${link.linkId}`);
    setActionError(null);
    try {
      await apiClient.updateAdminAffiliateLink(adminToken, link.linkId, {
        status: nextStatus,
      });
      await fetchAffiliateWorkspace(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update affiliate link.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRunNotificationJob = async () => {
    if (!adminToken) return;
    setBusyActionId('run-notif-job');
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiClient.runAdminNotificationJob(adminToken);
      setActionNotice(
        `Notification cycle complete (${res.evaluationDate}): ${res.ruleNotificationsCreated} rule alert(s), ${res.tripRemindersCreated} trip reminder(s), ${res.expiryRemindersCreated} expiry reminder(s); ${res.deliveriesSent} email(s) sent, ${res.deliveriesDeferredQuietHours} deferred, ${res.deliveriesFailed} failed.`
      );
      await fetchNotificationReport(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Notification cycle failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRetryNotificationDelivery = async (deliveryId: string) => {
    if (!adminToken) return;
    setBusyActionId(`retry-del-${deliveryId}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiClient.retryAdminNotificationDelivery(adminToken, deliveryId);
      setActionNotice(
        `Delivery ${res.delivery.deliveryId} updated to ${res.delivery.status} (attempt ${res.delivery.attemptCount}/${res.delivery.maxAttempts}).`
      );
      await fetchNotificationReport(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delivery retry failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const filteredSources = useMemo(() => {
    const all = governance?.sources ?? [];
    const q = sourceQuery.trim().toLowerCase();
    if (!q) return all.slice(0, 60);
    return all
      .filter(
        (s) =>
          s.authorityName.toLowerCase().includes(q) ||
          s.sourceId.toLowerCase().includes(q) ||
          s.url.toLowerCase().includes(q) ||
          (s.countryOrJurisdiction ?? '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [governance, sourceQuery]);

  const openUpdatesCount = useMemo(
    () =>
      (governance?.manifest.pendingUpdates ?? []).filter((u) =>
        ['detected', 'pending_validation', 'pending_review', 'under_verification', 'approved', 'deferred'].includes(
          u.status
        )
      ).length,
    [governance]
  );

  const visibleQueueUpdates = useMemo(() => {
    const all = governance?.manifest.pendingUpdates ?? [];
    if (queueFilter === 'open') {
      return all.filter((u) =>
        ['detected', 'pending_validation', 'pending_review', 'under_verification'].includes(u.status)
      );
    }
    if (queueFilter === 'approved') {
      return all.filter((u) => u.status === 'approved');
    }
    if (queueFilter === 'deferred') {
      return all.filter((u) => u.status === 'deferred');
    }
    return all.filter((u) => ['published', 'rejected', 'superseded'].includes(u.status));
  }, [governance, queueFilter]);

  const filteredAlerts = useMemo(() => {
    const alerts = governance?.alerts ?? [];
    if (alertFilterPriority === 'all') return alerts;
    return alerts.filter((a) => a.priority === alertFilterPriority);
  }, [governance, alertFilterPriority]);

  const ruleHistoryIds = useMemo(() => {
    const hist = governance?.ruleVersionHistory ?? [];
    return Array.from(new Set(hist.map((h) => h.ruleId)));
  }, [governance]);

  const selectedRuleVersions = useMemo(() => {
    const hist = governance?.ruleVersionHistory ?? [];
    return hist
      .filter((h) => h.ruleId === compareRuleId)
      .sort((a, b) => b.versionNumber - a.versionNumber);
  }, [governance, compareRuleId]);

  useEffect(() => {
    if (selectedRuleVersions.length >= 2) {
      setCompareToVer(selectedRuleVersions[0].ruleVersionId);
      setCompareFromVer(selectedRuleVersions[selectedRuleVersions.length - 1].ruleVersionId);
    } else if (selectedRuleVersions.length === 1) {
      setCompareToVer(selectedRuleVersions[0].ruleVersionId);
      setCompareFromVer(selectedRuleVersions[0].ruleVersionId);
    } else {
      setCompareToVer('');
      setCompareFromVer('');
    }
    setComparisonResult(null);
  }, [selectedRuleVersions]);

  if (!isOpen) return null;

  const dash = governance?.dashboard;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Visa Data Governance and Review"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm md:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">
                Global Visa Data Governance &amp; Monitoring
              </h2>
              <p className="truncate text-xs tabular-nums text-slate-500">
                {governance
                  ? `${governance.manifest.currentVersion} · ${governance.sources.length} sources · ${openUpdatesCount} open reviews · ${governance.alerts?.length ?? 0} alerts`
                  : 'Authenticated source monitoring, workflow approval & immutable rule history'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {adminToken && (
              <button
                type="button"
                onClick={() => {
                  const tokenToRevoke = adminToken;
                  void apiClient.logoutAdmin(tokenToRevoke).catch(() => undefined);
                  setAdminToken(null);
                  setAdminActor(null);
                  setGovernance(null);
                }}
                className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Sign out ({adminActor})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close governance modal"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!adminToken ? (
            <div className="mx-auto max-w-md py-6">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <KeyRound className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  {adminSetupDisabled
                    ? 'Administrator Setup Required on Server'
                    : requiresFirstRunClaim
                      ? 'Initialize Administrator Passcode'
                      : 'Administrator Sign-In Required'}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {adminSetupDisabled
                    ? 'Public first-run setup is disabled in production mode. Set VISA_ADMIN_TOKEN on the server and restart to unlock governance.'
                    : requiresFirstRunClaim
                      ? 'Set an administrator passcode (minimum 8 characters) to protect rule approvals, source flags, and dataset rollbacks. Public users remain read-only.'
                      : 'Enter the server administrator passcode or VISA_ADMIN_TOKEN to inspect coverage metrics, verify changes, approve updates, or roll back snapshots.'}
                </p>

                {authStatusLoading ? (
                  <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Checking governance authentication status...
                  </div>
                ) : adminSetupDisabled ? null : (
                  <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
                    <div>
                      <label
                        htmlFor="gov-admin-passcode"
                        className="block text-xs font-medium text-slate-700"
                      >
                        {requiresFirstRunClaim ? 'New Administrator Passcode' : 'Administrator Passcode / Token'}
                      </label>
                      <input
                        id="gov-admin-passcode"
                        type="password"
                        value={passcodeInput}
                        onChange={(e) => setPasscodeInput(e.target.value)}
                        placeholder={requiresFirstRunClaim ? 'Minimum 8 characters' : 'Enter administrator credentials'}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        required
                      />
                    </div>
                    {authError && (
                      <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                        <span>{authError}</span>
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={authSubmitting || !passcodeInput.trim()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {authSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      {requiresFirstRunClaim ? 'Claim Admin Access & Continue' : 'Unlock Governance Console'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Navigation Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
                {(
                  [
                    { id: 'overview', label: `Coverage & Alerts (${governance?.alerts?.length ?? 0})` },
                    { id: 'inspect', label: 'Rule Inspector & Submit' },
                    { id: 'pending', label: `Review Queue (${openUpdatesCount})` },
                    { id: 'sources', label: `Sources (${governance?.sources.length ?? 0})` },
                    { id: 'versions', label: `Versions, Diff & Audit (${governance?.manifest.snapshots.length ?? 0})` },
                    { id: 'affiliates', label: `Affiliates & Revenue (${affiliatePartners.length})` },
                    { id: 'notifications', label: 'Notifications & Delivery' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      activeTab === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {actionError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}
              {actionNotice && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>{actionNotice}</span>
                </div>
              )}

              {loadingGov && !governance ? (
                <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Loading governance manifest...
                </div>
              ) : null}

              {/* TAB 1: Global Coverage Dashboard & Monitoring Health Alerts */}
              {activeTab === 'overview' && dash && (
                <div className="space-y-6">
                  {/* Top Summary Strip */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Supported Passports</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                        {dash.totalSupportedPassports}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {dash.totalDestinations} destinations (excl. AQ)
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Rules Pending Review</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                        {dash.rulesPendingReview}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Unreviewed edits remain staged
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Sources Healthy / Attention</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                        {dash.sourcesSuccessfullyMonitored} / {dash.sourcesRequiringAttention}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {dash.sourcesBaselined ?? 0} baselined · {dash.sourcesTotal} registered
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500">Last Data Refresh</div>
                      <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {dash.lastSuccessfulDataRefresh ? dash.lastSuccessfulDataRefresh.slice(0, 16).replace('T', ' ') : 'Not yet executed'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {dash.schedulerRuntimeStatus === 'in_process_scheduler_active'
                          ? 'In-process scheduler active'
                          : dash.schedulerRuntimeStatus === 'external_cron_attached'
                            ? 'External cron active'
                            : 'Manual / CLI job'}
                        {dash.nextScheduledCheckAt ? ` · Next ${dash.nextScheduledCheckAt.slice(11, 16)} UTC` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Layer-Separated Coverage Table (Never Blended) */}
                  <div className="rounded-lg border border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <BarChart3 className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        Layer-Separated Rule Coverage &amp; Verification Audit
                      </div>
                      <button
                        type="button"
                        disabled={busyActionId === 'run-monitor'}
                        onClick={() => void handleRunMonitoringBatch()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {busyActionId === 'run-monitor' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Run Daily Source Check (Batch 10)
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50/50 text-[11px] text-slate-500">
                          <tr>
                            <th className="px-4 py-2 font-medium">Eligibility Layer</th>
                            <th className="px-3 py-2 text-right font-medium">Total Rules</th>
                            <th className="px-3 py-2 text-right font-medium">Official Verified</th>
                            <th className="px-3 py-2 text-right font-medium">Secondary Only</th>
                            <th className="px-3 py-2 text-right font-medium">Unknown</th>
                            <th className="px-3 py-2 text-right font-medium">Conditional</th>
                            <th className="px-3 py-2 text-right font-medium">Expired / Conflict</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {[dash.passportLayer, dash.residenceLayer, dash.thirdCountryVisaLayer].map((layer) => (
                            <tr key={layer.layer} className="hover:bg-slate-50/60">
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-slate-900">{layer.layerLabel}</div>
                                <div className="mt-0.5 text-[11px] text-slate-500">{layer.denominatorExplanation}</div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                                {layer.totalRules.toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                                {layer.officiallyVerifiedRules.toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                                {layer.secondarySourceOnlyRules.toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                                {layer.unknownRules.toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                                {layer.conditionalRules.toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">
                                {layer.expiredRules} exp / {layer.conflictingRules} conf
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Monitoring Health & Alerts */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Monitoring Health &amp; Prioritized Alerts ({filteredAlerts.length})
                      </h3>
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        {(['all', 'critical', 'high', 'medium', 'low'] as const).map((prio) => (
                          <button
                            key={prio}
                            type="button"
                            onClick={() => setAlertFilterPriority(prio)}
                            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                              alertFilterPriority === prio
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {prio}
                          </button>
                        ))}
                      </div>
                    </div>

                    {filteredAlerts.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                        No monitoring alerts matching this priority filter.
                      </div>
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                        {filteredAlerts.slice(0, 50).map((alert) => (
                          <div
                            key={alert.alertId}
                            className="rounded-lg border border-slate-200 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">{alert.title}</span>
                              <span className={`font-mono text-[11px] uppercase ${getPriorityTextClass(alert.priority)}`}>
                                Priority: {alert.priority}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-700">{alert.message}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              <span>{alert.actionRequired}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{alert.detectedAt.slice(0, 10)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: Rule Inspector, Draft Impact Analysis & Submit */}
              {activeTab === 'inspect' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Inspect Multi-Layer Rule
                    </h3>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Eligibility Layer
                      </label>
                      <select
                        value={inspectLayer}
                        onChange={(e) => {
                          setInspectLayer(e.target.value as GovernanceLayer);
                          setDraftImpact(null);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="passport">Layer 1 — Ordinary Passport</option>
                        <option value="residence">Layer 2 — Legal Residence Exemption</option>
                        <option value="third_country_visa">Layer 3 — Third-Country Visa Recognition</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {inspectLayer === 'passport' ? (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            Passport
                          </label>
                          <select
                            value={inspectPassport}
                            onChange={(e) => setInspectPassport(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {selectablePassports.map((p) => (
                              <option key={p.countryCode} value={p.countryCode}>
                                {p.flag} {p.name} ({p.countryCode})
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            {inspectLayer === 'residence'
                              ? 'Residence Jurisdiction'
                              : 'Issuing Visa Jurisdiction'}
                          </label>
                          <select
                            value={inspectIssuingJurisdiction}
                            onChange={(e) => setInspectIssuingJurisdiction(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {selectablePassports.map((p) => (
                              <option key={p.countryCode} value={p.countryCode}>
                                {p.flag} {p.name} ({p.countryCode})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          Destination
                        </label>
                        <select
                          value={inspectDest}
                          onChange={(e) => setInspectDest(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {destinations.map((d) => (
                            <option key={d.countryCode} value={d.countryCode}>
                              {d.flag} {d.name} ({d.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {loadingRule ? (
                      <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Loading rule record...
                      </div>
                    ) : ruleState?.rule ? (
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {inspectLayer === 'passport'
                              ? `${(ruleState.rule as PassportRuleRecord).passportCode} → ${ruleState.rule.destinationCode}`
                              : inspectLayer === 'residence'
                                ? `${(ruleState.rule as ResidenceRuleRecord).issuingJurisdiction} Residence → ${ruleState.rule.destinationCode}`
                                : `${(ruleState.rule as DocumentRuleRecord).acceptedIssuingJurisdictions.join('/')} Visa → ${ruleState.rule.destinationCode}`}
                          </span>
                          <span className="font-mono text-[11px] text-slate-700">
                            {ruleState.rule.category} · {ruleState.rule.confidenceStatus}
                          </span>
                        </div>
                        <div className="text-slate-600 tabular-nums">
                          Rule ID: <span className="font-mono">{ruleState.rule.ruleId}</span> · Max stay:{' '}
                          {ruleState.rule.maxStayDays ?? 'Unspecified'} · Verified:{' '}
                          {ruleState.rule.lastVerifiedAt ?? 'Never'} · Tier{' '}
                          {ruleState.rule.provenance?.tier ?? 3}
                        </div>
                        {ruleState.rule.sources[0]?.url?.startsWith('https://') && (
                          <a
                            href={ruleState.rule.sources[0].url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                          >
                            {ruleState.rule.sources[0].authorityName}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {inspectLayer === 'passport' && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => void handleRequestReverify()}
                              disabled={busyActionId === 'reverify'}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              Request Re-verification
                            </button>
                          </div>
                        )}
                        {(ruleState.ruleVersions?.length ?? 0) > 0 && (
                          <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                            Immutable rule versions recorded: <span className="font-mono font-semibold">{ruleState.ruleVersions?.length}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                        No {inspectLayer.replace(/_/g, ' ')} rule record currently stored for{' '}
                        {inspectLayer === 'passport' ? inspectPassport : inspectIssuingJurisdiction} → {inspectDest}. Submitting a verified update will create one upon publication.
                      </div>
                    )}
                  </div>

                  {/* Submit candidate rule update with pre-approval impact preview */}
                  <form
                    onSubmit={handleSubmitCandidateUpdate}
                    className="space-y-2.5 rounded-lg border border-slate-200 p-4"
                  >
                    <h3 className="text-xs font-semibold text-slate-900">
                      Queue Verified Candidate Update ({inspectLayer.replace(/_/g, ' ')})
                    </h3>
                    {inspectLayer !== 'passport' && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          {inspectLayer === 'residence'
                            ? 'Recognized Residence Category Label'
                            : 'Recognized Visa / Permit Category Label'}
                        </label>
                        <input
                          type="text"
                          value={recognizedCategoryInput}
                          onChange={(e) => setRecognizedCategoryInput(e.target.value)}
                          placeholder={
                            inspectLayer === 'residence'
                              ? `e.g. ${inspectIssuingJurisdiction} Residence Permit`
                              : `e.g. Valid ${inspectIssuingJurisdiction} Multiple-Entry Visa`
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Supporting Official Source (Tier 1 / 2 required to approve)
                      </label>
                      <select
                        value={sourceIdInput}
                        onChange={(e) => setSourceIdInput(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        required
                      >
                        {(governance?.sources ?? [])
                          .filter((s) => s.tier <= 2)
                          .slice(0, 120)
                          .map((s) => (
                            <option key={s.sourceId} value={s.sourceId}>
                              [Tier {s.tier}] {s.authorityName}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          Proposed Category
                        </label>
                        <select
                          value={proposedCategory}
                          onChange={(e) =>
                            setProposedCategory(
                              e.target.value as Exclude<
                                VisaCategory,
                                'more_information_required' | 'visa_held'
                              >
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {PROPOSED_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          Max Stay Days
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={proposedMaxStayInput}
                          onChange={(e) => setProposedMaxStayInput(e.target.value)}
                          placeholder="Optional"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Conditions (semicolon-separated)
                      </label>
                      <input
                        type="text"
                        value={proposedConditionsInput}
                        onChange={(e) => setProposedConditionsInput(e.target.value)}
                        placeholder="Return ticket; 6 months passport validity"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Official Evidence Summary
                      </label>
                      <textarea
                        rows={2}
                        value={evidenceSummary}
                        onChange={(e) => setEvidenceSummary(e.target.value)}
                        placeholder="Summarize circular / gazette / official embassy update..."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        required
                      />
                    </div>

                    {draftImpact && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                        <div className="font-semibold text-slate-900">
                          Pre-Submission Impact Preview ({draftImpact.destinationCode})
                        </div>
                        <div className="mt-0.5 tabular-nums">
                          Change: {draftImpact.oldClassification} → {draftImpact.proposedClassification} · Affected passports: {draftImpact.affectedPassportCount} · Pathways: {draftImpact.affectedEligibilityPathways.join(', ')}
                        </div>
                        {draftImpact.notes.map((n: string, i: number) => (
                          <div key={i} className="mt-0.5 text-slate-600">{n}</div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePreviewDraftImpact()}
                        disabled={busyActionId === 'preview-impact'}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Calculate Impact
                      </button>
                      <button
                        type="submit"
                        disabled={busyActionId === 'submit-update' || !evidenceSummary.trim()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
                      >
                        Queue Update for Review
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 3: Controlled Approval Workflow Queue */}
              {activeTab === 'pending' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                      {(
                        [
                          { id: 'open', label: 'Detected & Under Review' },
                          { id: 'approved', label: 'Approved (Ready to Publish)' },
                          { id: 'deferred', label: 'Deferred' },
                          { id: 'history', label: 'Published / Rejected / Superseded' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setQueueFilter(f.id)}
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            queueFilter === f.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {visibleQueueUpdates.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      No rule updates in this workflow stage.
                    </div>
                  ) : (
                    visibleQueueUpdates.map((upd) => {
                      const impact = impactByUpdateId[upd.updateId] ?? upd.impactSummary;
                      const isFinalized = ['published', 'rejected', 'superseded'].includes(upd.status);
                      return (
                        <div
                          key={upd.updateId}
                          className="space-y-2.5 rounded-lg border border-slate-200 p-3.5 text-xs"
                        >
                          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                <span>{formatUpdateTarget(upd)}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[11px] text-slate-700">
                                  {upd.previousCategory} → {upd.proposedCategory}
                                </span>
                                {upd.proposedMaxStayDays && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-slate-600">
                                      {upd.proposedMaxStayDays}d
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[11px] text-amber-800">
                                  Status: {upd.status}
                                </span>
                              </div>
                              <p className="text-slate-700">{upd.evidenceSummary}</p>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                Source: {upd.sourceId} · Classification: {upd.classification ?? 'manual_submission'} · Detected {upd.detectedAt.slice(0, 10)}
                              </div>
                            </div>

                            {!isFinalized && (
                              <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                                {upd.status !== 'approved' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleComputeUpdateImpact(upd.updateId)}
                                      disabled={busyActionId === `impact-${upd.updateId}`}
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                    >
                                      Impact
                                    </button>
                                    {upd.status !== 'under_verification' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleTransitionUpdate(upd, 'under_verification')}
                                        disabled={busyActionId === upd.updateId}
                                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                      >
                                        Verify
                                      </button>
                                    )}
                                    {upd.status !== 'deferred' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleTransitionUpdate(upd, 'deferred')}
                                        disabled={busyActionId === upd.updateId}
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                      >
                                        <PauseCircle className="h-3 w-3" aria-hidden="true" />
                                        Defer
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => void handleApproveUpdate(upd, false)}
                                      disabled={busyActionId === upd.updateId}
                                      className="rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                                    >
                                      Stage Approval
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleApproveUpdate(upd, true)}
                                      disabled={busyActionId === upd.updateId}
                                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      Approve &amp; Publish
                                    </button>
                                  </>
                                )}
                                {upd.status === 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePublishUpdate(upd)}
                                    disabled={busyActionId === upd.updateId}
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                                  >
                                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                    Publish Live
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleRejectUpdate(upd)}
                                  disabled={busyActionId === upd.updateId}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>

                          {impact && (
                            <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                              <span className="font-semibold text-slate-800">Impact Analysis:</span>{' '}
                              {impact.affectedPassportCount} passport(s) ·{' '}
                              {impact.affectedResidenceProfiles.length} residence profile(s) ·{' '}
                              {impact.affectedThirdCountryVisaProfiles.length} third-country visa rule(s) ·{' '}
                              {(Object.entries(impact.estimatedCounterDeltas) as Array<[string, number | undefined]>)
                                .map(([k, v]) => `${k}: ${(v ?? 0) > 0 ? `+${v}` : (v ?? 0)}`)
                                .join(', ') || 'No category counter shift'}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 4: Official Source Registry */}
              {activeTab === 'sources' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1">
                      <Search
                        className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={sourceQuery}
                        onChange={(e) => setSourceQuery(e.target.value)}
                        placeholder="Filter registered authorities, jurisdictions, or URLs..."
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRegisterSource((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Register Official Source
                    </button>
                  </div>

                  {showRegisterSource && (
                    <form
                      onSubmit={handleRegisterSource}
                      className="grid gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3"
                    >
                      <input
                        type="text"
                        value={newSrcId}
                        onChange={(e) => setNewSrcId(e.target.value)}
                        placeholder="Source ID (e.g. src_jp_mofa)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        required
                      />
                      <input
                        type="text"
                        value={newSrcAuth}
                        onChange={(e) => setNewSrcAuth(e.target.value)}
                        placeholder="Authority Name"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        required
                      />
                      <input
                        type="text"
                        value={newSrcCountry}
                        onChange={(e) => setNewSrcCountry(e.target.value)}
                        placeholder="Jurisdiction ISO (e.g. JP)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        required
                      />
                      <select
                        value={newSrcCategory}
                        onChange={(e) => setNewSrcCategory(e.target.value as OfficialSourceCategory)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="immigration_authority">Immigration Authority</option>
                        <option value="foreign_ministry">Foreign Ministry</option>
                        <option value="embassy_consulate">Embassy / Consulate</option>
                        <option value="border_authority">Border Authority</option>
                        <option value="intergovernmental">Intergovernmental</option>
                        <option value="designated_portal">Designated Portal</option>
                      </select>
                      <select
                        value={newSrcTier}
                        onChange={(e) => setNewSrcTier(Number(e.target.value) as SourceTier)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value={1}>Tier 1 — Primary Gov</option>
                        <option value={2}>Tier 2 — Official Designated</option>
                        <option value={3}>Tier 3 — Secondary Reference</option>
                      </select>
                      <select
                        value={newSrcType}
                        onChange={(e) => setNewSrcType(e.target.value as RuleSourceType)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="official_gov">Official Government</option>
                        <option value="official_embassy">Official Embassy</option>
                        <option value="intergovernmental">Intergovernmental</option>
                        <option value="designated_provider">Designated Provider</option>
                      </select>
                      <input
                        type="url"
                        value={newSrcUrl}
                        onChange={(e) => setNewSrcUrl(e.target.value)}
                        placeholder="https://official-portal.gov/..."
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
                        required
                      />
                      <input
                        type="text"
                        value={newSrcLang}
                        onChange={(e) => setNewSrcLang(e.target.value)}
                        placeholder="Language (en)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                      <div className="flex items-center justify-between gap-2 sm:col-span-3">
                        <label className="flex items-center gap-2 text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={newSrcLayers.includes('residence')}
                            onChange={(e) =>
                              setNewSrcLayers(
                                e.target.checked ? ['passport', 'residence'] : ['passport']
                              )
                            }
                          />
                          Also covers Legal Residence exemptions
                        </label>
                        <button
                          type="submit"
                          disabled={busyActionId === 'register-source'}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Save Source Record
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                    {filteredSources.map((src) => (
                      <div
                        key={src.sourceId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                            <span className="truncate">{src.authorityName}</span>
                            <span className="font-mono text-[11px] font-normal text-slate-600">
                              {src.countryOrJurisdiction ?? 'GLOBAL'} · Tier {src.tier} ·{' '}
                              {src.sourceCategory?.replace(/_/g, ' ') ?? src.sourceType} ·{' '}
                              {src.status}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-500">
                            {src.url} · Checked {src.lastCheckedAt ?? 'never'} ·{' '}
                            {src.monitoringStatus ?? 'scheduled_active'} ·{' '}
                            {src.normalizedContentHash
                              ? `hash ${src.normalizedContentHash.slice(0, 10)}`
                              : 'no hash yet'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyActionId === `chk-${src.sourceId}`}
                            onClick={() => void handleCheckSingleSource(src)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Check Now
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === src.sourceId}
                            onClick={() =>
                              void handleToggleSourceStatus(
                                src,
                                src.status === 'active' ? 'unavailable' : 'active'
                              )
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {src.status === 'active' ? 'Mark Unavailable' : 'Mark Active'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 5: Immutable Versions, Historical Diff & Audit */}
              {activeTab === 'versions' && (
                <div className="space-y-5">
                  {/* Immutable Rule Version Comparison */}
                  <div className="rounded-lg border border-slate-200 p-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <GitCompare className="h-4 w-4 text-slate-600" aria-hidden="true" />
                      Immutable Rule Version Comparison
                    </h3>
                    {ruleHistoryIds.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        No rule edits recorded yet. Publishing a rule update preserves both the original v1 baseline and subsequent immutable versions here.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3">
                        <div className="grid gap-2 sm:grid-cols-4">
                          <select
                            value={compareRuleId}
                            onChange={(e) => setCompareRuleId(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {ruleHistoryIds.map((id) => (
                              <option key={id} value={id}>
                                {id}
                              </option>
                            ))}
                          </select>
                          <select
                            value={compareFromVer}
                            onChange={(e) => setCompareFromVer(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          >
                            {selectedRuleVersions.map((v) => (
                              <option key={v.ruleVersionId} value={v.ruleVersionId}>
                                v{v.versionNumber} ({v.approvalStatus})
                              </option>
                            ))}
                          </select>
                          <select
                            value={compareToVer}
                            onChange={(e) => setCompareToVer(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          >
                            {selectedRuleVersions.map((v) => (
                              <option key={v.ruleVersionId} value={v.ruleVersionId}>
                                v{v.versionNumber} ({v.approvalStatus})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleCompareRuleVersions()}
                            disabled={busyActionId === 'compare-versions'}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                          >
                            Compare Versions
                          </button>
                        </div>

                        {comparisonResult && (
                          <div className="overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                                <tr>
                                  <th className="px-3 py-1.5 font-medium">Field</th>
                                  <th className="px-3 py-1.5 font-medium">
                                    v{comparisonResult.fromVersion.versionNumber} ({comparisonResult.fromVersion.approvalStatus})
                                  </th>
                                  <th className="px-3 py-1.5 font-medium">
                                    v{comparisonResult.toVersion.versionNumber} ({comparisonResult.toVersion.approvalStatus})
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {comparisonResult.fields.map((f) => (
                                  <tr key={f.field} className={f.changed ? 'bg-amber-50/60' : ''}>
                                    <td className="px-3 py-1.5 font-mono text-[11px] text-slate-700">{f.field}</td>
                                    <td className="px-3 py-1.5 text-slate-600">{f.before}</td>
                                    <td className="px-3 py-1.5 font-medium text-slate-900">{f.after}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Dataset Snapshots &amp; Safe Rollback
                      </h3>
                      <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                        {[...(governance?.manifest.snapshots ?? [])].reverse().map((snap) => (
                          <div
                            key={snap.versionId}
                            className="rounded-lg border border-slate-200 p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {snap.versionId}
                                {snap.versionId === governance?.manifest.currentVersion ? ' · Active' : ''}
                              </span>
                              {snap.versionId !== governance?.manifest.currentVersion && (
                                <button
                                  type="button"
                                  disabled={busyActionId === snap.versionId}
                                  onClick={() => void handleRollback(snap.versionId)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                  Rollback
                                </button>
                              )}
                            </div>
                            <p className="mt-1 text-slate-700">{snap.summary}</p>
                            <div className="mt-1 text-[11px] tabular-nums text-slate-500">
                              {snap.createdAt.slice(0, 10)} · {snap.author} · {snap.verifiedCount} verified
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Immutable Audit Trail
                      </h3>
                      <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                        {(governance?.manifest.auditHistory ?? []).slice(0, 60).map((entry) => (
                          <div
                            key={entry.auditId}
                            className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span className="font-mono font-semibold text-slate-700">
                                {entry.action} · {entry.actor}
                              </span>
                              <span className="font-mono tabular-nums">{entry.timestamp.slice(0, 10)}</span>
                            </div>
                            <p className="mt-1 text-slate-800">{entry.summary}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: Affiliate Partners, Campaigns, Links & Revenue Reporting */}
              {activeTab === 'affiliates' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">
                        Affiliate Program Operations &amp; Commission Ledger
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Approved-partner gating, HTTPS domain enforcement, HMAC postbacks, and separated commission lifecycle states.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                        <span>From</span>
                        <input
                          type="date"
                          aria-label="Affiliate report from date"
                          value={affiliateDateFrom}
                          onChange={(e) => setAffiliateDateFrom(e.target.value)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                        <span>To</span>
                        <input
                          type="date"
                          aria-label="Affiliate report to date"
                          value={affiliateDateTo}
                          onChange={(e) => setAffiliateDateTo(e.target.value)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={loadingAffiliates}
                        onClick={() => adminToken && void fetchAffiliateWorkspace(adminToken)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${loadingAffiliates ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        Refresh Report
                      </button>
                    </div>
                  </div>

                  {/* Commission Lifecycle KPI Strip */}
                  {affiliateReport && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border border-slate-200 p-3">
                        <div className="text-[11px] text-slate-500">Approved Active Partners</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                          {affiliateReport.totals.activeApprovedPartners} / {affiliateReport.totals.totalPartners}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                          {affiliateReport.totals.totalCampaigns} campaigns · {affiliateReport.totals.totalLinks} links
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3">
                        <div className="text-[11px] text-slate-500">Tracked Clicks / Conversions</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                          {affiliateReport.totals.totalClicks} / {affiliateReport.totals.totalConversions}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                          {affiliateReport.totals.totalReversals} reversals
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3">
                        <div className="text-[11px] text-slate-500">Estimated &amp; Pending</div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                          Est: {formatUsdCents(affiliateReport.totals.estimatedCommissionCents, affiliateReport.currency)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-amber-700">
                          Pending: {formatUsdCents(affiliateReport.totals.pendingCommissionCents, affiliateReport.currency)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3">
                        <div className="text-[11px] text-slate-500">Confirmed, Paid &amp; Reversed</div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                          Conf: {formatUsdCents(affiliateReport.totals.confirmedCommissionCents, affiliateReport.currency)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
                          Paid: {formatUsdCents(affiliateReport.totals.paidCommissionCents, affiliateReport.currency)} · Rev: {formatUsdCents(affiliateReport.totals.reversedCommissionCents, affiliateReport.currency)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Breakdown Switcher & Tables */}
                  {affiliateReport && (
                    <div className="rounded-lg border border-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                        <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 text-[11px]">
                          {(
                            [
                              { id: 'partners', label: 'By Partner' },
                              { id: 'categories', label: 'By Category' },
                              { id: 'destinations', label: 'By Destination' },
                              { id: 'conversions', label: `Recent Conversions (${affiliateReport.recentConversions.length})` },
                            ] as const
                          ).map((sub) => (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => setAffiliateBreakdownTab(sub.id)}
                              className={`whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors ${
                                affiliateBreakdownTab === sub.id
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {sub.label}
                            </button>
                          ))}
                        </div>
                        <span className="text-[11px] text-slate-500">
                          Real tracked events only — zero fabricated projections
                        </span>
                      </div>

                      {affiliateBreakdownTab !== 'conversions' ? (
                        (() => {
                          const rows =
                            affiliateBreakdownTab === 'partners'
                              ? affiliateReport.byPartner
                              : affiliateBreakdownTab === 'categories'
                                ? affiliateReport.byCategory
                                : affiliateReport.byDestination;
                          if (rows.length === 0) {
                            return (
                              <p className="px-4 py-4 text-xs text-slate-500">
                                No affiliate clicks or conversion postbacks recorded in this reporting window.
                              </p>
                            );
                          }
                          return (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead className="border-b border-slate-200 bg-slate-50/50 text-[11px] text-slate-500">
                                  <tr>
                                    <th className="px-3 py-2 font-medium">Segment</th>
                                    <th className="px-3 py-2 text-right font-medium">Clicks</th>
                                    <th className="px-3 py-2 text-right font-medium">Conv.</th>
                                    <th className="px-3 py-2 text-right font-medium">Estimated</th>
                                    <th className="px-3 py-2 text-right font-medium">Pending</th>
                                    <th className="px-3 py-2 text-right font-medium">Confirmed</th>
                                    <th className="px-3 py-2 text-right font-medium">Reversed</th>
                                    <th className="px-3 py-2 text-right font-medium">Paid</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {rows.map((row) => (
                                    <tr key={row.key} className="hover:bg-slate-50/60">
                                      <td className="px-3 py-2 font-medium text-slate-900">
                                        {row.label}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                                        {row.clickCount}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                                        {row.conversionCount}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                                        {formatUsdCents(row.estimatedCommissionCents)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                                        {formatUsdCents(row.pendingCommissionCents)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                                        {formatUsdCents(row.confirmedCommissionCents)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700">
                                        {formatUsdCents(row.reversedCommissionCents)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">
                                        {formatUsdCents(row.paidCommissionCents)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          );
                        })()
                      ) : affiliateReport.recentConversions.length === 0 ? (
                        <p className="px-4 py-4 text-xs text-slate-500">
                          No conversion postbacks ingested yet.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 bg-slate-50/50 text-[11px] text-slate-500">
                              <tr>
                                <th className="px-3 py-2 font-medium">Partner</th>
                                <th className="px-3 py-2 font-medium">External Event</th>
                                <th className="px-3 py-2 font-medium">Type / Status</th>
                                <th className="px-3 py-2 font-medium">Dest</th>
                                <th className="px-3 py-2 text-right font-medium">Commission</th>
                                <th className="px-3 py-2 text-right font-medium">Occurred</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {affiliateReport.recentConversions.map((conv) => (
                                <tr key={conv.conversionId}>
                                  <td className="px-3 py-2 font-mono text-[11px] text-slate-900">
                                    {conv.partnerId}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                                    {conv.externalEventId}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">
                                    {conv.eventType} · {conv.commissionStatus}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                                    {conv.destinationCode ?? '—'}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">
                                    {formatUsdCents(conv.commissionAmountCents, conv.currency)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-slate-500">
                                    {conv.occurredAt.slice(0, 10)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Partner Registry & Lifecycle Manager */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-slate-900">
                        Affiliate Partner Registry ({affiliatePartners.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowAddPartnerForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Register Partner
                      </button>
                    </div>

                    {showAddPartnerForm && (
                      <form
                        onSubmit={handleCreateAffiliatePartner}
                        className="grid gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3"
                      >
                        <input
                          type="text"
                          value={newPartnerId}
                          onChange={(e) => setNewPartnerId(e.target.value)}
                          placeholder="Partner ID (e.g. partner_insure_demo)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                          required
                        />
                        <input
                          type="text"
                          value={newPartnerName}
                          onChange={(e) => setNewPartnerName(e.target.value)}
                          placeholder="Partner Display Name"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                          required
                        />
                        <select
                          aria-label="Partner category"
                          value={newPartnerCategory}
                          onChange={(e) =>
                            setNewPartnerCategory(e.target.value as AffiliateProductCategory)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          {AFFILIATE_CATEGORIES.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newPartnerNetwork}
                          onChange={(e) => setNewPartnerNetwork(e.target.value)}
                          placeholder="Affiliate Network (e.g. Direct / Impact)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <select
                          aria-label="Partner approval status"
                          value={newPartnerStatus}
                          onChange={(e) =>
                            setNewPartnerStatus(e.target.value as AffiliatePartnerApprovalStatus)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          {AFFILIATE_APPROVAL_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newPartnerMarkets}
                          onChange={(e) => setNewPartnerMarkets(e.target.value)}
                          placeholder="Destination ISO codes (e.g. JP, TH)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          type="url"
                          value={newPartnerUrl}
                          onChange={(e) => setNewPartnerUrl(e.target.value)}
                          placeholder="https://partner.example.com/offer?dest={destinationCode}"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
                          required
                        />
                        <input
                          type="text"
                          value={newPartnerCommissionModel}
                          onChange={(e) => setNewPartnerCommissionModel(e.target.value)}
                          placeholder="Commission model (if verified)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          value={newPartnerDisclosure}
                          onChange={(e) => setNewPartnerDisclosure(e.target.value)}
                          placeholder="Required referral disclosure text"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
                          required
                        />
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={newPartnerAttributionDays}
                          onChange={(e) => setNewPartnerAttributionDays(e.target.value)}
                          placeholder="Attribution days (e.g. 30)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <div className="flex items-center justify-between gap-2 sm:col-span-3">
                          <label className="inline-flex items-center gap-2 text-[11px] text-slate-600">
                            <input
                              type="checkbox"
                              checked={newPartnerIsTest}
                              onChange={(e) => setNewPartnerIsTest(e.target.checked)}
                            />
                            Sandbox / Test Partner (explicitly labeled in UI)
                          </label>
                          <button
                            type="submit"
                            disabled={busyActionId === 'aff-create-partner'}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            Save Partner
                          </button>
                        </div>
                      </form>
                    )}

                    {affiliatePartners.length === 0 ? (
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                        No affiliate partners registered yet. Register partners in draft or pending_approval until program agreements are finalized.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {affiliatePartners.map((partner) => {
                          const cred = affiliateCredentials.find(
                            (c) => c.partnerId === partner.partnerId
                          );
                          return (
                            <div
                              key={partner.partnerId}
                              className="rounded-lg border border-slate-200 p-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900">
                                    {partner.partnerName}{' '}
                                    <span className="font-mono text-[11px] font-normal text-slate-500">
                                      ({partner.partnerId})
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">
                                    {partner.productCategory.replace(/_/g, ' ')}
                                    {partner.affiliateNetwork ? ` · ${partner.affiliateNetwork}` : ''}
                                    {partner.isTestPartner ? ' · Test Partner' : ''}
                                    {cred
                                      ? ` · Webhook secret: ${cred.hasWebhookSecret ? 'set' : 'unset'}`
                                      : ' · Credentials unset'}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <select
                                    aria-label={`Approval status for ${partner.partnerName}`}
                                    value={partner.approvalStatus}
                                    disabled={busyActionId === `aff-p-${partner.partnerId}`}
                                    onChange={(e) =>
                                      void handleUpdateAffiliatePartner(partner.partnerId, {
                                        approvalStatus: e.target
                                          .value as AffiliatePartnerApprovalStatus,
                                      })
                                    }
                                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  >
                                    {AFFILIATE_APPROVAL_STATUSES.map((s) => (
                                      <option key={s} value={s}>
                                        {s.replace(/_/g, ' ')}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busyActionId === `aff-p-${partner.partnerId}`}
                                    onClick={() =>
                                      void handleUpdateAffiliatePartner(partner.partnerId, {
                                        isActive: !partner.isActive,
                                      })
                                    }
                                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    {partner.isActive ? 'Pause' : 'Enable'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCredPartnerId(
                                        credPartnerId === partner.partnerId
                                          ? null
                                          : partner.partnerId
                                      )
                                    }
                                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    Credentials
                                  </button>
                                </div>
                              </div>

                              {credPartnerId === partner.partnerId && (
                                <form
                                  onSubmit={handleSavePartnerCredentials}
                                  className="mt-3 grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-4"
                                >
                                  <input
                                    type="text"
                                    value={credKeyLabel}
                                    onChange={(e) => setCredKeyLabel(e.target.value)}
                                    placeholder="Key label (default)"
                                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <input
                                    type="password"
                                    value={credWebhookSecret}
                                    onChange={(e) => setCredWebhookSecret(e.target.value)}
                                    placeholder="New HMAC webhook secret (write-only)"
                                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <input
                                    type="password"
                                    value={credApiKey}
                                    onChange={(e) => setCredApiKey(e.target.value)}
                                    placeholder="New API key (optional, write-only)"
                                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <button
                                    type="submit"
                                    disabled={busyActionId === `aff-cred-${partner.partnerId}`}
                                    className="rounded-md bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                                  >
                                    Save Encrypted Secret
                                  </button>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Campaigns & Links */}
                  <div className="grid gap-4 md:grid-cols-2">
                    {/* Campaigns */}
                    <div className="space-y-2.5 rounded-lg border border-slate-200 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Campaigns ({affiliateCampaigns.length})
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowAddCampaignForm((v) => !v)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Add Campaign
                        </button>
                      </div>

                      {showAddCampaignForm && (
                        <form onSubmit={handleCreateAffiliateCampaign} className="space-y-2 border-b border-slate-200 pb-3 text-xs">
                          <select
                            aria-label="Campaign partner"
                            value={newCampaignPartnerId}
                            onChange={(e) => setNewCampaignPartnerId(e.target.value)}
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            required
                          >
                            <option value="">Select partner...</option>
                            {affiliatePartners.map((p) => (
                              <option key={p.partnerId} value={p.partnerId}>
                                {p.partnerName} ({p.partnerId})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={newCampaignName}
                            onChange={(e) => setNewCampaignName(e.target.value)}
                            placeholder="Campaign name"
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            required
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              aria-label="Campaign category"
                              value={newCampaignCategory}
                              onChange={(e) =>
                                setNewCampaignCategory(e.target.value as AffiliateProductCategory)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            >
                              {AFFILIATE_CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Campaign status"
                              value={newCampaignStatus}
                              onChange={(e) =>
                                setNewCampaignStatus(e.target.value as AffiliateCampaignStatus)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            >
                              <option value="draft">draft</option>
                              <option value="active">active</option>
                              <option value="paused">paused</option>
                              <option value="archived">archived</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            value={newCampaignMarkets}
                            onChange={(e) => setNewCampaignMarkets(e.target.value)}
                            placeholder="Target markets (e.g. JP, SG)"
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                          />
                          <button
                            type="submit"
                            disabled={busyActionId === 'aff-create-campaign'}
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Save Campaign
                          </button>
                        </form>
                      )}

                      {affiliateCampaigns.length === 0 ? (
                        <p className="text-[11px] text-slate-500">No campaigns created yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {affiliateCampaigns.map((camp) => (
                            <div
                              key={camp.campaignId}
                              className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[11px]"
                            >
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {camp.campaignName}
                                </div>
                                <div className="text-slate-500">
                                  {camp.partnerId} · {camp.status}
                                  {camp.destinationMarkets.length > 0
                                    ? ` · ${camp.destinationMarkets.join(', ')}`
                                    : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={busyActionId === `aff-c-${camp.campaignId}`}
                                onClick={() => void handleToggleCampaignStatus(camp)}
                                className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                              >
                                {camp.status === 'active' ? 'Pause' : 'Activate'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Links */}
                    <div className="space-y-2.5 rounded-lg border border-slate-200 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-slate-900">
                          HTTPS Partner Links ({affiliateLinks.length})
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowAddLinkForm((v) => !v)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Add Link
                        </button>
                      </div>

                      {showAddLinkForm && (
                        <form onSubmit={handleCreateAffiliateLink} className="space-y-2 border-b border-slate-200 pb-3 text-xs">
                          <select
                            aria-label="Link partner"
                            value={newLinkPartnerId}
                            onChange={(e) => setNewLinkPartnerId(e.target.value)}
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            required
                          >
                            <option value="">Select partner...</option>
                            {affiliatePartners.map((p) => (
                              <option key={p.partnerId} value={p.partnerId}>
                                {p.partnerName} ({p.partnerId})
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="Link campaign"
                            value={newLinkCampaignId}
                            onChange={(e) => setNewLinkCampaignId(e.target.value)}
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                          >
                            <option value="">No specific campaign</option>
                            {affiliateCampaigns
                              .filter((c) => !newLinkPartnerId || c.partnerId === newLinkPartnerId)
                              .map((c) => (
                                <option key={c.campaignId} value={c.campaignId}>
                                  {c.campaignName}
                                </option>
                              ))}
                          </select>
                          <input
                            type="text"
                            value={newLinkLabel}
                            onChange={(e) => setNewLinkLabel(e.target.value)}
                            placeholder="Link label (e.g. Japan Insurance Referral)"
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            required
                          />
                          <input
                            type="url"
                            value={newLinkUrlTemplate}
                            onChange={(e) => setNewLinkUrlTemplate(e.target.value)}
                            placeholder="https://approved-partner.example.com/go?dest={destinationCode}"
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            required
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              aria-label="Link category"
                              value={newLinkCategory}
                              onChange={(e) =>
                                setNewLinkCategory(e.target.value as AffiliateProductCategory)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            >
                              {AFFILIATE_CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Link status"
                              value={newLinkStatus}
                              onChange={(e) =>
                                setNewLinkStatus(e.target.value as AffiliateLinkStatus)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                            >
                              <option value="active">active</option>
                              <option value="paused">paused</option>
                              <option value="expired">expired</option>
                              <option value="revoked">revoked</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            value={newLinkDestinations}
                            onChange={(e) => setNewLinkDestinations(e.target.value)}
                            placeholder="Destination ISO codes (optional, e.g. JP, TH)"
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                          />
                          <button
                            type="submit"
                            disabled={busyActionId === 'aff-create-link'}
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Save Link
                          </button>
                        </form>
                      )}

                      {affiliateLinks.length === 0 ? (
                        <p className="text-[11px] text-slate-500">No affiliate links created yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {affiliateLinks.map((lnk) => (
                            <div
                              key={lnk.linkId}
                              className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900">
                                  {lnk.linkLabel}
                                </div>
                                <div className="truncate text-slate-500">
                                  {lnk.partnerId} · {lnk.status} · {lnk.targetUrlTemplate}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={busyActionId === `aff-l-${lnk.linkId}`}
                                onClick={() =>
                                  void handleToggleLinkStatus(
                                    lnk,
                                    lnk.status === 'active' ? 'paused' : 'active'
                                  )
                                }
                                className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                              >
                                {lnk.status === 'active' ? 'Pause' : 'Activate'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 7: Phase 5 Notification Reporting, Delivery Retries & Scheduler */}
              {activeTab === 'notifications' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="flex items-start gap-2.5">
                      <Bell className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">
                          Travel Intelligence &amp; Notification Delivery Operations
                        </h3>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {notifReport
                            ? `Email gateway (${notifReport.emailProviderStatus.providerName}): ${notifReport.emailProviderStatus.detail}`
                            : 'Verified visa-rule change notifications, upcoming trip reminders, and email delivery retries.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loadingNotifReport}
                        onClick={() => adminToken && void fetchNotificationReport(adminToken)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${loadingNotifReport ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        Refresh
                      </button>
                      <button
                        type="button"
                        disabled={busyActionId === 'run-notif-job'}
                        onClick={() => void handleRunNotificationJob()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {busyActionId === 'run-notif-job' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Run Reminders &amp; Delivery Cycle
                      </button>
                    </div>
                  </div>

                  {loadingNotifReport && !notifReport ? (
                    <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Loading notification operations metrics...
                    </div>
                  ) : notifReport ? (
                    <>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">Notifications Generated</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {notifReport.totals.totalNotifications}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                            {notifReport.totals.unreadNotifications} unread · {notifReport.totals.inAppSent} in-app
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">Email Deliveries Sent</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {notifReport.totals.emailSent}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                            {notifReport.totals.emailSkippedUnconfigured} unconfigured
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">Pending / Failed Emails</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {notifReport.totals.emailPending + notifReport.totals.emailDeferredQuietHours} / {notifReport.totals.emailFailed}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                            {notifReport.totals.totalRetryAttempts} total attempts
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">Verified Rule Events</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {notifReport.totals.verifiedRuleEventsCount}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                            {notifReport.totals.activeExpiryRemindersCount} expiry reminders
                          </div>
                        </div>
                      </div>

                      {/* Category Breakdown */}
                      <div className="rounded-lg border border-slate-200 p-4">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Notification Volume by Category
                        </h4>
                        <div className="mt-2.5 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                          {notifReport.byCategory.map((row) => (
                            <div
                              key={row.category}
                              className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                            >
                              <div className="truncate font-medium text-slate-800">
                                {row.category.replace(/_/g, ' ')}
                              </div>
                              <div className="mt-1 font-mono text-xs tabular-nums text-slate-900">
                                {row.total} total · {row.unread} unread
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Recent Verified Rule-Change Events */}
                      <div className="rounded-lg border border-slate-200 p-4">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Recent Verified Rule-Change Events ({notifReport.recentRuleEvents.length})
                        </h4>
                        {notifReport.recentRuleEvents.length === 0 ? (
                          <p className="mt-2 text-xs text-slate-500">
                            No published governance rule-change events recorded yet. Alerts are strictly created after admin publication.
                          </p>
                        ) : (
                          <div className="mt-2.5 divide-y divide-slate-100">
                            {notifReport.recentRuleEvents.map((ev) => (
                              <div
                                key={ev.eventId}
                                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900">
                                    [{ev.layer}] {ev.passportCode ?? ev.issuingJurisdiction ?? 'Global'} → {ev.destinationCode}:{' '}
                                    <span className="font-mono">
                                      {ev.previousCategory ?? 'none'} → {ev.newCategory}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {ev.sourceAuthority} · Dataset {ev.datasetVersionId} · Published{' '}
                                    <span className="font-mono tabular-nums">
                                      {ev.publishedAt.slice(0, 16).replace('T', ' ')}
                                    </span>
                                  </div>
                                </div>
                                {ev.sourceUrl.startsWith('https://') && (
                                  <a
                                    href={ev.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                                  >
                                    Source
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Recent Delivery Queue & Retries */}
                      <div className="rounded-lg border border-slate-200 p-4">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Delivery Queue &amp; Retry History ({notifReport.recentDeliveries.length})
                        </h4>
                        {notifReport.recentDeliveries.length === 0 ? (
                          <p className="mt-2 text-xs text-slate-500">
                            No delivery records logged yet.
                          </p>
                        ) : (
                          <div className="mt-2.5 divide-y divide-slate-100">
                            {notifReport.recentDeliveries.map((del) => (
                              <div
                                key={del.deliveryId}
                                className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-slate-900">
                                      {del.title}
                                    </span>
                                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-700">
                                      {del.channel} · {del.status}
                                    </span>
                                    {del.destinationCode && (
                                      <span className="font-mono text-[11px] text-slate-500">
                                        {del.destinationCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                                    Attempts {del.attemptCount}/{del.maxAttempts}
                                    {del.providerName ? ` · ${del.providerName}` : ''}
                                    {del.lastError ? ` · Error: ${del.lastError}` : ''}
                                  </div>
                                </div>
                                {del.channel === 'email' &&
                                  (del.status === 'failed' ||
                                    del.status === 'pending' ||
                                    del.status === 'deferred_quiet_hours') && (
                                    <button
                                      type="button"
                                      disabled={busyActionId === `retry-del-${del.deliveryId}`}
                                      onClick={() =>
                                        void handleRetryNotificationDelivery(del.deliveryId)
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                      Retry
                                    </button>
                                  )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
