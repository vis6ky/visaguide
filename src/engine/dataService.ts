import type { CombinedEligibilityResolver } from './combinedEligibilityResolver';
import type { EligibilityEngine } from './engine';
import { getTodayIsoDate } from './engine';
import { classifyRecordFreshness } from './freshness';
import type {
  DataFreshnessStatus,
  EligibilityEvaluationSummary,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PendingRuleUpdate,
  SourceRegistryBundle,
  SourceRegistryRecord,
  TravelProfile,
  VisaCategory,
} from './types';

export interface RefreshResult {
  passportCode: string;
  destinationCode: string;
  status:
    | 'unchanged_current'
    | 'update_detected_pending_validation'
    | 'source_unavailable'
    | 'rate_limited'
    | 'no_rule_available';
  checkedAt: string;
  freshnessStatus: DataFreshnessStatus;
  httpStatus?: number | null;
  message: string;
  pendingUpdate?: PendingRuleUpdate | null;
}

export interface GlobalSearchCatalogItem {
  countryCode: string;
  iso3: string;
  name: string;
  officialName: string;
  flag: string;
  isSelectablePassport: boolean;
}

export interface GlobalSearchMatch {
  kind: 'destination' | 'passport' | 'eligibility' | 'source';
  id: string;
  title: string;
  subtitle: string;
  countryCode?: string;
  passportCode?: string;
  category?: VisaCategory;
  freshnessStatus?: DataFreshnessStatus;
  sourceUrl?: string;
}

export interface GlobalDatasetSnapshot {
  summary: EligibilityEvaluationSummary;
  bundle: PassportRuleBundle | null;
  sourcesById: Map<string, SourceRegistryRecord>;
  pendingByPair: Map<string, PendingRuleUpdate>;
  freshnessCounts: Record<DataFreshnessStatus, number>;
  latestVerifiedAt: string | null;
  datasetVersion: string;
  staleCount: number;
}

export interface GlobalVisaDataServiceOptions {
  engine?: EligibilityEngine;
  resolver?: CombinedEligibilityResolver;
  fetchImpl?: typeof fetch;
  sourcesUrl?: string;
  refreshApiUrl?: string;
  minRefreshCooldownMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  nowMs?: () => number;
}

const DEFAULT_COOLDOWN_MS = 30_000;

export class GlobalVisaDataService {
  private readonly engine?: EligibilityEngine;
  private readonly resolver?: CombinedEligibilityResolver;
  private readonly fetchImpl?: typeof fetch;
  private readonly sourcesUrl: string;
  private readonly refreshApiUrl: string;
  private readonly minRefreshCooldownMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly nowMs: () => number;

  private sourceRegistryCache: SourceRegistryBundle | null = null;
  private pendingUpdatesCache = new Map<string, PendingRuleUpdate>();
  private lastRefreshTimestamp = new Map<string, number>();
  private inFlightRefreshes = new Map<string, Promise<RefreshResult>>();

  constructor(options: GlobalVisaDataServiceOptions) {
    if (!options.resolver && !options.engine) {
      throw new Error('GlobalVisaDataService requires either a CombinedEligibilityResolver or EligibilityEngine.');
    }
    this.engine = options.engine;
    this.resolver = options.resolver;
    this.fetchImpl =
      options.fetchImpl ??
      (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
    this.sourcesUrl = options.sourcesUrl ?? '/data/rules/sources.json';
    this.refreshApiUrl = options.refreshApiUrl ?? '/api/visa/refresh';
    this.minRefreshCooldownMs = options.minRefreshCooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 150;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  public clearCache(): void {
    this.sourceRegistryCache = null;
    this.pendingUpdatesCache.clear();
    this.lastRefreshTimestamp.clear();
    this.inFlightRefreshes.clear();
    this.engine?.clearCache();
    this.resolver?.invalidatePassport();
    this.resolver?.clearCache();
  }

  public seedPendingUpdate(update: PendingRuleUpdate): void {
    this.pendingUpdatesCache.set(`${update.passportCode}:${update.destinationCode}`, update);
  }

  public async getSourceRegistry(force = false): Promise<SourceRegistryBundle | null> {
    if (this.sourceRegistryCache && !force) {
      return this.sourceRegistryCache;
    }
    if (!this.fetchImpl) {
      return null;
    }

    // Prefer live governance API when running with backend server; fall back cleanly to static JSON
    const candidates = ['/api/visa/sources', this.sourcesUrl];
    for (const url of candidates) {
      try {
        const res = await this.fetchImpl(url);
        if (!res.ok) continue;
        const payload = (await res.json()) as SourceRegistryBundle;
        if (payload && Array.isArray(payload.sources)) {
          this.sourceRegistryCache = payload;
          return payload;
        }
      } catch {
        // Ignore and try next source registry candidate
      }
    }
    return this.sourceRegistryCache;
  }

  public async loadCitizenshipDataset(
    profile: TravelProfile,
    destinationCodes: readonly string[],
    bundle: PassportRuleBundle | null,
    evaluationDate: string = getTodayIsoDate()
  ): Promise<GlobalDatasetSnapshot> {
    const evaluatePromise = this.resolver
      ? this.resolver.evaluateProfile(profile, destinationCodes, evaluationDate)
      : this.engine!.evaluateProfile(profile, destinationCodes, evaluationDate);
    const [summary, sourceBundle] = await Promise.all([
      evaluatePromise,
      this.getSourceRegistry(),
    ]);

    const sourcesById = new Map<string, SourceRegistryRecord>(
      (sourceBundle?.sources ?? []).map((s) => [s.sourceId, s])
    );
    const rulesByDest = new Map<string, PassportRuleRecord>(
      (bundle?.rules ?? []).map((r) => [r.destinationCode, r])
    );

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
    const passportCode = profile.citizenshipCode?.trim().toUpperCase() ?? null;

    for (const [destCode, result] of summary.results.entries()) {
      const rule = rulesByDest.get(destCode);
      const primarySource = result.sources[0] ?? rule?.sources[0];
      const sourceRecord = primarySource ? sourcesById.get(primarySource.sourceId) : undefined;
      const pendingUpdate = passportCode
        ? this.pendingUpdatesCache.get(`${passportCode}:${destCode}`)
        : undefined;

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
    }

    return {
      summary,
      bundle,
      sourcesById,
      pendingByPair: new Map(this.pendingUpdatesCache),
      freshnessCounts,
      latestVerifiedAt,
      datasetVersion:
        bundle?.datasetVersion ??
        summary.ruleVersions?.passportDatasetVersion ??
        'v2.6.0',
      staleCount: freshnessCounts.stale + freshnessCounts.verification_due,
    };
  }

  public async refreshDestinationRule(params: {
    passportCode: string;
    destinationCode: string;
    rule?: PassportRuleRecord | null;
    force?: boolean;
    evaluationDate?: string;
  }): Promise<RefreshResult> {
    const passportCode = params.passportCode.trim().toUpperCase();
    const destinationCode = params.destinationCode.trim().toUpperCase();
    const pairKey = `${passportCode}:${destinationCode}`;
    const evaluationDate = params.evaluationDate ?? getTodayIsoDate();

    const inFlight = this.inFlightRefreshes.get(pairKey);
    if (inFlight) {
      return inFlight;
    }

    const lastRun = this.lastRefreshTimestamp.get(pairKey);
    const now = this.nowMs();
    if (!params.force && lastRun !== undefined && now - lastRun < this.minRefreshCooldownMs) {
      return {
        passportCode,
        destinationCode,
        status: 'rate_limited',
        checkedAt: evaluationDate,
        freshnessStatus: classifyRecordFreshness({
          rule: params.rule,
          evaluationDate,
          pendingUpdate: this.pendingUpdatesCache.get(pairKey),
        }),
        message: 'Check was run recently; using cached verification state to protect official portals.',
      };
    }

    const task = this.executeRefreshWithRetry(passportCode, destinationCode, params.rule, evaluationDate);
    this.inFlightRefreshes.set(pairKey, task);
    try {
      const result = await task;
      this.lastRefreshTimestamp.set(pairKey, this.nowMs());
      return result;
    } finally {
      this.inFlightRefreshes.delete(pairKey);
    }
  }

  private async executeRefreshWithRetry(
    passportCode: string,
    destinationCode: string,
    rule: PassportRuleRecord | null | undefined,
    evaluationDate: string
  ): Promise<RefreshResult> {
    const pairKey = `${passportCode}:${destinationCode}`;
    if (!rule && !this.fetchImpl) {
      return {
        passportCode,
        destinationCode,
        status: 'no_rule_available',
        checkedAt: evaluationDate,
        freshnessStatus: 'no_data_available',
        message: 'No rule record exists for this territory.',
      };
    }

    if (!this.fetchImpl) {
      return {
        passportCode,
        destinationCode,
        status: 'source_unavailable',
        checkedAt: evaluationDate,
        freshnessStatus: 'source_unavailable',
        message: 'Live network fetcher is unavailable in this environment.',
      };
    }

    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetchImpl(this.refreshApiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passportCode, destinationCode }),
        });

        if (res.status === 429) {
          return {
            passportCode,
            destinationCode,
            status: 'rate_limited',
            checkedAt: evaluationDate,
            freshnessStatus: classifyRecordFreshness({ rule, evaluationDate }),
            httpStatus: 429,
            message: 'Source refresh rate limit reached; previous verified record remains active.',
          };
        }

        if (res.status >= 500 || res.status === 404) {
          if (attempt < this.maxRetries && res.status >= 500) {
            await delay(this.retryDelayMs * (attempt + 1));
            continue;
          }
          // Retain previous verified rule while flagging source unavailable
          if (this.sourceRegistryCache && rule?.sources[0]) {
            const src = this.sourceRegistryCache.sources.find(
              (s) => s.sourceId === rule.sources[0].sourceId
            );
            if (src) {
              src.status = 'unavailable';
              src.lastCheckedAt = evaluationDate;
              src.httpStatus = res.status;
            }
          }
          return {
            passportCode,
            destinationCode,
            status: 'source_unavailable',
            checkedAt: evaluationDate,
            freshnessStatus: 'source_unavailable',
            httpStatus: res.status,
            message:
              'Official source check failed or portal is temporarily unavailable; existing verified record retained.',
          };
        }

        const payload = (await res.json()) as Partial<RefreshResult>;
        if (payload.pendingUpdate && payload.pendingUpdate.status === 'pending_validation') {
          this.pendingUpdatesCache.set(pairKey, payload.pendingUpdate);
        }

        const freshnessStatus =
          payload.freshnessStatus ??
          classifyRecordFreshness({
            rule,
            evaluationDate,
            pendingUpdate: this.pendingUpdatesCache.get(pairKey),
          });

        return {
          passportCode,
          destinationCode,
          status: payload.status ?? 'unchanged_current',
          checkedAt: payload.checkedAt ?? evaluationDate,
          freshnessStatus,
          httpStatus: payload.httpStatus ?? res.status,
          message:
            payload.message ??
            'Source check completed; record validation status updated.',
          pendingUpdate: payload.pendingUpdate ?? null,
        };
      } catch (err) {
        lastError = err;
        if (attempt < this.maxRetries) {
          await delay(this.retryDelayMs * (attempt + 1));
          continue;
        }
      }
    }

    return {
      passportCode,
      destinationCode,
      status: 'source_unavailable',
      checkedAt: evaluationDate,
      freshnessStatus: 'source_unavailable',
      message:
        lastError instanceof Error
          ? `Official source unavailable (${lastError.message}); previous record retained.`
          : 'Official source check timed out; previous record retained.',
    };
  }
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const ELIGIBILITY_KEYWORDS: Array<{ category: VisaCategory; keywords: string[]; label: string }> = [
  { category: 'visa_free', keywords: ['visa free', 'visa-free', 'exempt'], label: 'Visa-free' },
  { category: 'visa_held', keywords: ['visa held', 'held visa'], label: 'Visa held' },
  { category: 'visa_on_arrival', keywords: ['visa on arrival', 'voa', 'on arrival'], label: 'Visa on arrival' },
  { category: 'evisa', keywords: ['evisa', 'e-visa', 'electronic visa'], label: 'eVisa' },
  { category: 'eta', keywords: ['eta', 'e-ta', 'travel auth', 'par'], label: 'eTA / Pre-arrival auth' },
  {
    category: 'more_information_required',
    keywords: ['more info', 'more information', 'pending', 'need info'],
    label: 'More information required',
  },
  { category: 'visa_required', keywords: ['visa required', 'embassy visa', 'consular'], label: 'Visa required' },
  { category: 'no_admission', keywords: ['no admission', 'banned', 'entry prohibited', 'no entry'], label: 'No admission' },
  { category: 'unknown', keywords: ['unknown', 'unverified', 'grey'], label: 'Unknown / Unverified' },
];

export function searchGlobalVisaRecords(params: {
  query: string;
  catalog: readonly GlobalSearchCatalogItem[];
  resultsByDestination?: ReadonlyMap<string, EligibilityResult> | null;
  sources?: readonly SourceRegistryRecord[];
  limitPerGroup?: number;
}): GlobalSearchMatch[] {
  const trimmed = params.query.trim().toLowerCase();
  if (!trimmed) return [];
  const limit = params.limitPerGroup ?? 6;
  const matches: GlobalSearchMatch[] = [];

  // 1. Destination country/territory matches
  const destMatches: Array<{ item: GlobalSearchCatalogItem; score: number }> = [];
  for (const c of params.catalog) {
    if (c.countryCode === 'AQ') continue;
    const code = c.countryCode.toLowerCase();
    const iso3 = c.iso3.toLowerCase();
    const name = c.name.toLowerCase();
    const official = c.officialName.toLowerCase();
    let score = 0;
    if (code === trimmed || iso3 === trimmed) score = 100;
    else if (name.startsWith(trimmed)) score = 80;
    else if (official.startsWith(trimmed)) score = 65;
    else if (name.includes(trimmed)) score = 50;
    else if (official.includes(trimmed)) score = 30;
    if (score > 0) destMatches.push({ item: c, score });
  }
  destMatches.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  for (const { item } of destMatches.slice(0, limit)) {
    const res = params.resultsByDestination?.get(item.countryCode);
    matches.push({
      kind: 'destination',
      id: `dest:${item.countryCode}`,
      title: `${item.flag} ${item.name}`,
      subtitle: res
        ? `Destination · ${res.category.replace(/_/g, ' ')}${res.lastVerifiedAt ? ` · Verified ${res.lastVerifiedAt}` : ''}`
        : `Destination (${item.countryCode})`,
      countryCode: item.countryCode,
      category: res?.category,
      freshnessStatus: res?.freshnessStatus,
    });
  }

  // 2. Passport nationality matches (only if query matches selectable passports)
  for (const { item } of destMatches.filter((m) => m.item.isSelectablePassport).slice(0, 4)) {
    matches.push({
      kind: 'passport',
      id: `pass:${item.countryCode}`,
      title: `${item.flag} ${item.name} Passport`,
      subtitle: `Switch passport nationality (${item.countryCode})`,
      passportCode: item.countryCode,
    });
  }

  // 3. Visa eligibility category keyword matches (when evaluation results are present)
  if (params.resultsByDestination && params.resultsByDestination.size > 0) {
    const matchedCat = ELIGIBILITY_KEYWORDS.find((entry) =>
      entry.keywords.some((kw) => kw.includes(trimmed) || trimmed.includes(kw))
    );
    if (matchedCat) {
      const catMatches: GlobalSearchCatalogItem[] = [];
      for (const c of params.catalog) {
        if (c.countryCode === 'AQ') continue;
        const r = params.resultsByDestination.get(c.countryCode);
        if (r?.category === matchedCat.category) {
          catMatches.push(c);
        }
      }
      for (const c of catMatches.slice(0, limit)) {
        const r = params.resultsByDestination.get(c.countryCode);
        matches.push({
          kind: 'eligibility',
          id: `elig:${matchedCat.category}:${c.countryCode}`,
          title: `${c.flag} ${c.name}`,
          subtitle: `${matchedCat.label}${r?.maxStayDays ? ` · ${r.maxStayDays}d` : ''}`,
          countryCode: c.countryCode,
          category: matchedCat.category,
          freshnessStatus: r?.freshnessStatus,
        });
      }
    }
  }

  // 4. Source authority / URL matches
  if (params.sources && params.sources.length > 0 && trimmed.length >= 2) {
    const srcMatches = params.sources.filter(
      (s) =>
        s.authorityName.toLowerCase().includes(trimmed) ||
        s.url.toLowerCase().includes(trimmed) ||
        s.sourceId.toLowerCase().includes(trimmed)
    );
    for (const src of srcMatches.slice(0, 4)) {
      matches.push({
        kind: 'source',
        id: `src:${src.sourceId}`,
        title: src.authorityName,
        subtitle: `Tier ${src.tier} source · ${src.status} · ${src.updateFrequency}`,
        sourceUrl: src.url,
      });
    }
  }

  return matches;
}
