import type {
  DataFreshnessStatus,
  PassportRuleRecord,
  PendingRuleUpdate,
  SourceRegistryRecord,
} from './types';
import { diffDaysIso } from './validity';

export interface ClassifyFreshnessInput {
  rule?: PassportRuleRecord | null;
  evaluationDate: string;
  sourceRecord?: SourceRegistryRecord | null;
  pendingUpdate?: PendingRuleUpdate | null;
}

export const FRESHNESS_META: Record<
  DataFreshnessStatus,
  {
    label: string;
    shortLabel: string;
    description: string;
    tone: 'emerald' | 'amber' | 'orange' | 'blue' | 'slate' | 'rose';
  }
> = {
  recently_verified: {
    label: 'Recently verified',
    shortLabel: 'Current',
    description: 'Verified against an authoritative Tier 1 or Tier 2 source within its current verification cycle.',
    tone: 'emerald',
  },
  verification_due: {
    label: 'Verification due',
    shortLabel: 'Due',
    description: 'Verified official rule approaching its scheduled re-verification deadline.',
    tone: 'amber',
  },
  stale: {
    label: 'Stale',
    shortLabel: 'Stale',
    description: 'Official verification date has exceeded its scheduled cycle and needs re-checking.',
    tone: 'orange',
  },
  update_detected_pending_validation: {
    label: 'Update detected — awaiting validation',
    shortLabel: 'Update pending',
    description:
      'A potential change was detected at the official source; the prior verified rule stays active until reviewed.',
    tone: 'blue',
  },
  unverified: {
    label: 'Unverified',
    shortLabel: 'Unverified',
    description:
      'Record comes from a Tier 3 research baseline or awaits official confirmation; freshness check does not verify eligibility.',
    tone: 'slate',
  },
  source_unavailable: {
    label: 'Source unavailable',
    shortLabel: 'Source down',
    description:
      'The referenced official portal or endpoint is currently unavailable, suspended, or unreachable.',
    tone: 'rose',
  },
  no_data_available: {
    label: 'No data available',
    shortLabel: 'No data',
    description: 'No rule record exists for this passport-destination combination.',
    tone: 'slate',
  },
};

export function classifyRecordFreshness({
  rule,
  evaluationDate,
  sourceRecord,
  pendingUpdate,
}: ClassifyFreshnessInput): DataFreshnessStatus {
  if (!rule) {
    return 'no_data_available';
  }

  if (pendingUpdate && pendingUpdate.status === 'pending_validation') {
    return 'update_detected_pending_validation';
  }

  if (
    sourceRecord?.status === 'unavailable' ||
    (rule.confidenceStatus === 'unverified' &&
      /source unavailable/i.test(rule.notes ?? ''))
  ) {
    return 'source_unavailable';
  }

  // Freshness MUST NOT be confused with confidence:
  // non-verified_official rules (Tier 3 MIT baseline, conflicting, or unverified)
  // are ALWAYS classified as `unverified` even if checked today.
  if (rule.confidenceStatus !== 'verified_official') {
    return 'unverified';
  }

  if (rule.effectiveUntil !== null && rule.effectiveUntil < evaluationDate) {
    return 'stale';
  }

  if (!rule.lastVerifiedAt) {
    return 'stale';
  }

  const cycleDays = rule.verificationCycleDays ?? 30;
  const ageDays = diffDaysIso(rule.lastVerifiedAt, evaluationDate);

  if (ageDays > cycleDays) {
    return 'stale';
  }

  const dueThreshold = Math.max(1, Math.floor(cycleDays * 0.75));
  if (ageDays >= dueThreshold) {
    return 'verification_due';
  }

  return 'recently_verified';
}

export function formatFreshnessLabel(status: DataFreshnessStatus): string {
  return FRESHNESS_META[status].label;
}

export function getFreshnessBadgeClasses(status: DataFreshnessStatus): string {
  const tone = FRESHNESS_META[status].tone;
  switch (tone) {
    case 'emerald':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'amber':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'orange':
      return 'border-orange-200 bg-orange-50 text-orange-800';
    case 'blue':
      return 'border-blue-200 bg-blue-50 text-blue-800';
    case 'rose':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'slate':
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

export function computeBundleFreshnessSummary(
  rules: readonly PassportRuleRecord[],
  destinationCodes: readonly string[],
  evaluationDate: string,
  sourcesById?: ReadonlyMap<string, SourceRegistryRecord>,
  pendingByPair?: ReadonlyMap<string, PendingRuleUpdate>
): {
  freshnessByDestination: Map<string, DataFreshnessStatus>;
  counts: Record<DataFreshnessStatus, number>;
  latestVerifiedAt: string | null;
} {
  const ruleMap = new Map(rules.map((r) => [r.destinationCode, r]));
  const freshnessByDestination = new Map<string, DataFreshnessStatus>();
  const counts: Record<DataFreshnessStatus, number> = {
    recently_verified: 0,
    verification_due: 0,
    stale: 0,
    update_detected_pending_validation: 0,
    unverified: 0,
    source_unavailable: 0,
    no_data_available: 0,
  };

  let latestVerifiedAt: string | null = null;
  const seen = new Set<string>();

  for (const rawDest of destinationCodes) {
    const dest = rawDest.trim().toUpperCase();
    if (!dest || dest === 'AQ' || seen.has(dest)) continue;
    seen.add(dest);

    const rule = ruleMap.get(dest);
    const primarySource = rule?.sources[0];
    const sourceRecord = primarySource && sourcesById ? sourcesById.get(primarySource.sourceId) : undefined;
    const pendingUpdate = rule && pendingByPair
      ? pendingByPair.get(`${rule.passportCode}:${rule.destinationCode}`)
      : undefined;

    const status = classifyRecordFreshness({
      rule,
      evaluationDate,
      sourceRecord,
      pendingUpdate,
    });
    freshnessByDestination.set(dest, status);
    counts[status] += 1;

    if (
      rule?.confidenceStatus === 'verified_official' &&
      rule.lastVerifiedAt &&
      (!latestVerifiedAt || rule.lastVerifiedAt > latestVerifiedAt)
    ) {
      latestVerifiedAt = rule.lastVerifiedAt;
    }
  }

  return {
    freshnessByDestination,
    counts,
    latestVerifiedAt,
  };
}
