import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DatasetGovernanceManifest,
  PassportRuleRecord,
  PendingRuleUpdate,
  RuleChangeAuditEntry,
  SourceHealthStatus,
  SourceRegistryRecord,
  VisaCategory,
} from '../engine';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';

interface AdminGovernanceModalProps {
  isOpen: boolean;
  catalog: NormalizedCountryProperties[];
  activePassportCode: string | null;
  activeDestinationCode: string | null;
  onClose: () => void;
  onGovernanceMutation: (passportCode?: string) => void;
}

type AdminTab = 'inspect' | 'pending' | 'sources' | 'versions';

interface GovernancePayload {
  manifest: DatasetGovernanceManifest;
  sources: SourceRegistryRecord[];
  overrideCount: number;
  overrides: PassportRuleRecord[];
}

interface RuleStatePayload {
  datasetVersion: string;
  rule: PassportRuleRecord | null;
  pendingUpdate: PendingRuleUpdate | null;
  history: RuleChangeAuditEntry[];
}

const PROPOSED_CATEGORIES: Array<Exclude<VisaCategory, 'more_information_required' | 'visa_held'>> = [
  'visa_free',
  'visa_on_arrival',
  'evisa',
  'eta',
  'visa_required',
  'unknown',
];

export function AdminGovernanceModal({
  isOpen,
  catalog,
  activePassportCode,
  activeDestinationCode,
  onClose,
  onGovernanceMutation,
}: AdminGovernanceModalProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminActor, setAdminActor] = useState<string | null>(null);
  const [authStatusLoading, setAuthStatusLoading] = useState(false);
  const [requiresFirstRunClaim, setRequiresFirstRunClaim] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('inspect');
  const [governance, setGovernance] = useState<GovernancePayload | null>(null);
  const [loadingGov, setLoadingGov] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Rule Inspector & Candidate Submission state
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

  const [inspectPassport, setInspectPassport] = useState<string>(activePassportCode ?? 'IN');
  const [inspectDest, setInspectDest] = useState<string>(activeDestinationCode ?? 'US');
  const [ruleState, setRuleState] = useState<RuleStatePayload | null>(null);
  const [loadingRule, setLoadingRule] = useState(false);

  const [sourceIdInput, setSourceIdInput] = useState<string>('');
  const [proposedCategory, setProposedCategory] =
    useState<Exclude<VisaCategory, 'more_information_required' | 'visa_held'>>('visa_required');
  const [proposedMaxStayInput, setProposedMaxStayInput] = useState<string>('');
  const [proposedConditionsInput, setProposedConditionsInput] = useState<string>('');
  const [evidenceSummary, setEvidenceSummary] = useState<string>('');
  const [sourceQuery, setSourceQuery] = useState<string>('');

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
      };
      setRequiresFirstRunClaim(data.requiresFirstRunClaim);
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
      if (data.sources.length > 0 && !sourceIdInput) {
        const firstOfficial = data.sources.find((s) => s.tier <= 2) ?? data.sources[0];
        if (firstOfficial) setSourceIdInput(firstOfficial.sourceId);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load governance records.');
    } finally {
      setLoadingGov(false);
    }
  }, [sourceIdInput]);

  const fetchInspectedRule = useCallback(async () => {
    if (!inspectPassport || !inspectDest) return;
    setLoadingRule(true);
    try {
      const res = await fetch(`/api/visa/rule-state/${inspectPassport}/${inspectDest}`);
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
  }, [inspectPassport, inspectDest]);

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
      const res = await fetch('/api/admin/updates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          passportCode: inspectPassport,
          destinationCode: inspectDest,
          sourceId: sourceIdInput,
          proposedCategory,
          proposedMaxStayDays: Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
          proposedConditions: conditions,
          proposedNotes: null,
          evidenceSummary: evidenceSummary.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? 'Failed to queue candidate update.');
      }
      setEvidenceSummary('');
      setProposedConditionsInput('');
      setProposedMaxStayInput('');
      setActionNotice(`Queued candidate update for ${inspectPassport} → ${inspectDest}.`);
      setActiveTab('pending');
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to queue update.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleApproveUpdate = async (update: PendingRuleUpdate) => {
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
        body: JSON.stringify({ reviewNotes: 'Approved after Tier 1/2 official verification.' }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        versionId?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error ?? 'Approval rejected.');
      }
      setActionNotice(
        `Approved ${update.passportCode} → ${update.destinationCode} (${body.versionId ?? 'updated'}).`
      );
      await fetchGovernance(adminToken);
      onGovernanceMutation(update.passportCode);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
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
      setActionNotice(`Rejected update ${update.passportCode} → ${update.destinationCode}.`);
      await fetchGovernance(adminToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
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
          s.url.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [governance, sourceQuery]);

  const pendingUpdates = useMemo(
    () =>
      (governance?.manifest.pendingUpdates ?? []).filter(
        (u) => u.status === 'pending_validation'
      ),
    [governance]
  );

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Visa Data Governance and Review"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm md:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Global Visa Data Governance &amp; Review
              </h2>
              <p className="text-xs text-slate-500">
                {governance
                  ? `Dataset ${governance.manifest.currentVersion} · ${governance.sources.length} registered sources · ${pendingUpdates.length} pending validation`
                  : 'Authenticated rule verification, source health & version rollback'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {adminToken && (
              <button
                type="button"
                onClick={() => {
                  setAdminToken(null);
                  setAdminActor(null);
                  setGovernance(null);
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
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
                  {requiresFirstRunClaim
                    ? 'Initialize Administrator Passcode'
                    : 'Administrator Sign-In Required'}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {requiresFirstRunClaim
                    ? 'Set an administrator passcode (minimum 8 characters) to protect rule approvals, source flags, and dataset rollbacks. Alternatively set VISA_ADMIN_TOKEN on the server.'
                    : 'Enter the server administrator passcode or VISA_ADMIN_TOKEN to inspect pending updates, approve Tier 1/2 evidence, or roll back snapshots.'}
                </p>

                {authStatusLoading ? (
                  <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Checking governance authentication status...
                  </div>
                ) : (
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
            <div className="space-y-4">
              {/* Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
                {(
                  [
                    { id: 'inspect', label: 'Rule Inspector & Submit' },
                    { id: 'pending', label: `Pending Validation (${pendingUpdates.length})` },
                    { id: 'sources', label: `Sources (${governance?.sources.length ?? 0})` },
                    { id: 'versions', label: `Versions & Audit (${governance?.manifest.snapshots.length ?? 0})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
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

              {/* TAB 1: Rule Inspector & Submit */}
              {activeTab === 'inspect' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Inspect Passport-to-Destination Rule
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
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
                      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">
                            {ruleState.rule.passportCode} → {ruleState.rule.destinationCode}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                            {ruleState.rule.category} · {ruleState.rule.confidenceStatus}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          Max stay: {ruleState.rule.maxStayDays ?? 'Unspecified'} · Verified:{' '}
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
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => void handleRequestReverify()}
                            disabled={busyActionId === 'reverify'}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Request Re-verification
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                        No rule record currently stored for {inspectPassport} → {inspectDest}.
                      </div>
                    )}
                  </div>

                  {/* Submit candidate rule update */}
                  <form
                    onSubmit={handleSubmitCandidateUpdate}
                    className="space-y-2.5 rounded-xl border border-slate-200 p-4"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Queue Verified Candidate Update
                    </h3>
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
                    <button
                      type="submit"
                      disabled={busyActionId === 'submit-update' || !evidenceSummary.trim()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
                    >
                      Queue Update for Validation
                    </button>
                  </form>
                </div>
              )}

              {/* TAB 2: Pending Validation */}
              {activeTab === 'pending' && (
                <div className="space-y-2.5">
                  {pendingUpdates.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      No pending rule updates awaiting validation.
                    </div>
                  ) : (
                    pendingUpdates.map((upd) => (
                      <div
                        key={upd.updateId}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 sm:flex-row sm:items-center"
                      >
                        <div className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                            <span>
                              {upd.passportCode} → {upd.destinationCode}
                            </span>
                            <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-amber-200">
                              {upd.previousCategory} → {upd.proposedCategory}
                            </span>
                            {upd.proposedMaxStayDays && (
                              <span className="text-slate-600">{upd.proposedMaxStayDays}d</span>
                            )}
                          </div>
                          <p className="text-slate-700">{upd.evidenceSummary}</p>
                          <div className="text-[11px] text-slate-500">
                            Source: {upd.sourceId} · Detected {upd.detectedAt.slice(0, 10)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleApproveUpdate(upd)}
                            disabled={busyActionId === upd.updateId}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRejectUpdate(upd)}
                            disabled={busyActionId === upd.updateId}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Reject
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 3: Sources */}
              {activeTab === 'sources' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={sourceQuery}
                      onChange={(e) => setSourceQuery(e.target.value)}
                      placeholder="Filter registered authorities or URLs..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs"
                    />
                  </div>
                  <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                    {filteredSources.map((src) => (
                      <div
                        key={src.sourceId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <span className="truncate">{src.authorityName}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                              Tier {src.tier}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                src.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {src.status}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                            {src.url} · Checked {src.lastCheckedAt ?? 'never'} · {src.updateFrequency}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyActionId === src.sourceId}
                          onClick={() =>
                            void handleToggleSourceStatus(
                              src,
                              src.status === 'active' ? 'unavailable' : 'active'
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {src.status === 'active' ? 'Mark Unavailable' : 'Mark Active'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: Versions & Audit */}
              {activeTab === 'versions' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Dataset Snapshots
                    </h3>
                    <div className="max-h-[400px] space-y-2 overflow-y-auto pr-1">
                      {[...(governance?.manifest.snapshots ?? [])].reverse().map((snap) => (
                        <div
                          key={snap.versionId}
                          className="rounded-lg border border-slate-200 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-slate-900">
                              {snap.versionId}
                              {snap.versionId === governance?.manifest.currentVersion ? ' (Active)' : ''}
                            </span>
                            {snap.versionId !== governance?.manifest.currentVersion && (
                              <button
                                type="button"
                                disabled={busyActionId === snap.versionId}
                                onClick={() => void handleRollback(snap.versionId)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                Rollback
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-slate-700">{snap.summary}</p>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {snap.createdAt.slice(0, 10)} · {snap.author} · {snap.verifiedCount} verified
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      Audit Trail
                    </h3>
                    <div className="max-h-[400px] space-y-2 overflow-y-auto pr-1">
                      {(governance?.manifest.auditHistory ?? []).slice(0, 40).map((entry) => (
                        <div
                          key={entry.auditId}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="font-mono font-semibold text-slate-700">
                              {entry.action}
                            </span>
                            <span>{entry.timestamp.slice(0, 10)}</span>
                          </div>
                          <p className="mt-1 text-slate-800">{entry.summary}</p>
                        </div>
                      ))}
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
