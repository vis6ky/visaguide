import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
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
} from '../engine';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';

interface AdminGovernanceModalProps {
  isOpen: boolean;
  catalog: NormalizedCountryProperties[];
  activePassportCode: string | null;
  activeDestinationCode: string | null;
  onClose: () => void;
  onGovernanceMutation: (passportCode?: string, layer?: GovernanceLayer) => void;
}

type AdminTab = 'overview' | 'inspect' | 'pending' | 'sources' | 'versions';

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
      const res = await fetch('/api/admin/auth/status');
      if (!res.ok) {
        throw new Error('Governance backend API unavailable in static preview mode.');
      }
      const data = (await res.json()) as {
        configured: boolean;
        requiresFirstRunClaim: boolean;
        adminSetupDisabled?: boolean;
      };
      setRequiresFirstRunClaim(data.requiresFirstRunClaim);
      setAdminSetupDisabled(Boolean(data.adminSetupDisabled));
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to reach governance authentication service.'
      );
    } finally {
      setAuthStatusLoading(false);
    }
  }, []);

  const fetchGovernance = useCallback(async (token: string) => {
    setLoadingGov(true);
    setActionError(null);
    try {
      const res = await fetch('/api/admin/governance', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setAdminToken(null);
        setAdminActor(null);
        setAuthError('Administrator session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Failed to load governance state.');
      }
      const data = (await res.json()) as GovernancePayload;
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
      setActionError(err instanceof Error ? err.message : 'Unable to load governance records.');
    } finally {
      setLoadingGov(false);
    }
  }, []);

  const fetchInspectedRule = useCallback(async () => {
    if (!inspectDest) return;
    if (inspectLayer === 'passport' && !inspectPassport) return;
    setLoadingRule(true);
    try {
      const url =
        inspectLayer === 'passport'
          ? `/api/visa/rule-state/${inspectPassport}/${inspectDest}`
          : `/api/visa/rule-inspector?layer=${encodeURIComponent(inspectLayer)}&issuingJurisdiction=${encodeURIComponent(inspectIssuingJurisdiction)}&destinationCode=${encodeURIComponent(inspectDest)}`;
      const res = await fetch(url);
      if (!res.ok) {
        setRuleState(null);
        return;
      }
      const data = (await res.json()) as RuleStatePayload;
      setRuleState(data);
    } catch {
      setRuleState(null);
    } finally {
      setLoadingRule(false);
    }
  }, [inspectLayer, inspectPassport, inspectIssuingJurisdiction, inspectDest]);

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

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const endpoint = requiresFirstRunClaim ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        token?: string;
        actor?: string;
        error?: string;
      };
      if (!res.ok || !payload.token) {
        throw new Error(payload.error ?? 'Authentication failed.');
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
      const res = await fetch('/api/admin/monitor/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ cadence: 'daily', limit: 10 }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        checkedCount?: number;
        meaningfulChangeCount?: number;
        formattingOnlyCount?: number;
        unavailableCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? 'Monitoring run failed.');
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
      const res = await fetch('/api/admin/impact-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          layer: inspectLayer,
          ruleId: inspectLayer !== 'passport' ? (ruleState?.rule?.ruleId ?? null) : null,
          passportCode: inspectLayer === 'passport' ? inspectPassport : null,
          issuingJurisdiction: inspectLayer !== 'passport' ? inspectIssuingJurisdiction : null,
          destinationCode: inspectDest,
          proposedCategory,
          proposedMaxStayDays:
            Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as UpdateImpactAnalysis & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Impact analysis failed.');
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
      const res = await fetch('/api/admin/rules/reverify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          passportCode: inspectPassport,
          destinationCode: inspectDest,
          reason: 'Manual governance inspection triggered re-verification.',
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Failed to request re-verification.');
      }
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
      const payload: Record<string, unknown> = {
        layer: inspectLayer,
        destinationCode: inspectDest,
        sourceId: sourceIdInput,
        proposedCategory,
        proposedMaxStayDays:
          Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
        proposedConditions: conditions,
        proposedNotes: null,
        evidenceSummary: evidenceSummary.trim(),
        initialStatus: 'pending_review',
      };
      if (inspectLayer === 'passport') {
        payload.passportCode = inspectPassport;
      } else {
        payload.passportCode = null;
        payload.ruleId = ruleState?.rule?.ruleId ?? null;
        payload.issuingJurisdiction = inspectIssuingJurisdiction;
        if (inspectLayer === 'residence' && recognizedCategoryInput.trim()) {
          payload.recognizedResidenceCategory = recognizedCategoryInput.trim();
        }
        if (inspectLayer === 'third_country_visa') {
          payload.acceptedIssuingJurisdictions = [inspectIssuingJurisdiction];
          if (recognizedCategoryInput.trim()) {
            payload.recognizedDocumentCategory = recognizedCategoryInput.trim();
          }
        }
      }
      const res = await fetch('/api/admin/updates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? 'Failed to queue candidate update.');
      }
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
      const res = await fetch(`/api/admin/updates/${encodeURIComponent(update.updateId)}/transition`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          notes:
            nextStatus === 'deferred'
              ? 'Deferred pending formal government gazette release.'
              : `Moved to ${nextStatus.replace(/_/g, ' ')}.`,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Transition failed.');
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
      const res = await fetch(`/api/admin/updates/${encodeURIComponent(updateId)}/impact`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as UpdateImpactAnalysis & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Impact analysis failed.');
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
      const res = await fetch(`/api/admin/updates/${encodeURIComponent(update.updateId)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          reviewNotes: 'Approved after Tier 1/2 official verification.',
          publishNow,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        versionId?: string;
        status?: RuleApprovalWorkflowStatus;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error ?? 'Approval rejected.');
      }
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
      const res = await fetch(`/api/admin/updates/${encodeURIComponent(update.updateId)}/publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reviewNotes: 'Published after impact review.' }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        versionId?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? 'Publication failed.');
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
      const res = await fetch(`/api/admin/updates/${encodeURIComponent(update.updateId)}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reviewNotes: 'Rejected during governance review.' }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? 'Rejection failed.');
      }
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
      const res = await fetch('/api/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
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
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; sourceId?: string };
      if (!res.ok) throw new Error(body.error ?? 'Failed to register official source.');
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
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(src.sourceId)}/check`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        status?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? 'Source check failed.');
      setActionNotice(`${src.authorityName}: ${body.message ?? body.status}`);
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
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(src.sourceId)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === 'unavailable'
              ? 'Flagged unavailable during governance review.'
              : 'Restored active after verification.',
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? 'Failed to update source status.');
      }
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
      const res = await fetch(
        `/api/admin/rules/${encodeURIComponent(compareRuleId)}/compare?from=${encodeURIComponent(compareFromVer)}&to=${encodeURIComponent(compareToVer)}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const body = (await res.json().catch(() => ({}))) as RuleVersionComparison & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Version comparison failed.');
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
      const res = await fetch('/api/admin/versions/rollback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ versionId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        versionId?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error ?? 'Rollback failed.');
      }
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
                  void fetch('/api/admin/auth/logout', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${tokenToRevoke}` },
                  }).catch(() => undefined);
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
