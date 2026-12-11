import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdditionalDocumentCategory,
  AlertPriorityConfig,
  ChangeClassification,
  DatasetGovernanceManifest,
  DestinationCatalogItem,
  DocumentEntryAllowance,
  DocumentRuleBundle,
  DocumentRuleRecord,
  GlobalCoverageDashboard,
  GovernanceLayer,
  ImmutableRuleVersionRecord,
  LayerCoverageMetrics,
  MonitoringAlert,
  OfficialSourceCategory,
  PassportRuleBundle,
  PassportRuleRecord,
  PendingRuleUpdate,
  ResidencePermitType,
  ResidenceRuleBundle,
  ResidenceRuleRecord,
  ResidenceStatusCategory,
  RuleApprovalWorkflowStatus,
  RuleChangeAuditEntry,
  RuleSourceType,
  RuleVersionComparison,
  RuleVersionDiffField,
  RuleVersionSnapshot,
  ScheduledMonitoringJobReport,
  SchedulerRuntimeStatus,
  SourceChangeDetectionRecord,
  SourceHealthStatus,
  SourceRegistryBundle,
  SourceRegistryRecord,
  SourceTier,
  UpdateCadence,
  UpdateImpactAnalysis,
  VisaCategory,
} from '@visaguide/shared-types';
import {
  resolveAuthDbPath,
  resolveBackendDataDir,
  resolveBackendRootDir,
  resolveGovernanceDbPath,
} from '../config/paths.ts';
import { validateDocumentRuleRecord } from '../engine/documentValidation.ts';
import { validateResidenceRuleRecord } from '../engine/residenceValidation.ts';
import {
  classifyContentDiff,
  computeExponentialBackoffMs,
  inferSourceMetadata,
  isPathDisallowedByRobots,
  normalizeSourcePayload,
} from '../monitoring/sourceMonitor.ts';
import {
  defaultDnsLookup,
  isPublicIpAddress,
  isRelatedOfficialRedirectHost,
  isSafeOfficialHttpsUrl,
  normalizeHostname,
  safeFetchOfficialUrl,
  type DnsLookupFn,
} from '../monitoring/ssrfGuard.ts';

export {
  defaultDnsLookup,
  isPublicIpAddress,
  isRelatedOfficialRedirectHost,
  isSafeOfficialHttpsUrl,
  type DnsLookupFn,
};

export interface GovernanceState {
  manifest: DatasetGovernanceManifest;
  sources: SourceRegistryRecord[];
  ruleOverrides: Record<string, PassportRuleRecord>;
  residenceOverrides?: Record<string, ResidenceRuleRecord>;
  documentOverrides?: Record<string, DocumentRuleRecord>;
}

export interface AdminAuthRecord {
  saltHex: string;
  hashHex: string;
  claimedAt: string;
}

export interface GovernanceStoreOptions {
  rootDir?: string;
  dataDir?: string;
  governanceFilePath?: string;
  authFilePath?: string;
  fetcher?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

const VALID_PASSPORT_CODE_RE = /^[A-Z]{2}$/;
const VALID_DEST_CODE_RE = /^[A-Z]{2}(-[A-Z0-9]{2,4})?$/;

const REVIEWABLE_STATUSES = new Set<RuleApprovalWorkflowStatus>([
  'detected',
  'pending_validation',
  'pending_review',
  'under_verification',
  'deferred',
  'approved',
]);

const DEFAULT_ALERT_CONFIG: AlertPriorityConfig = {
  repeatedFailureThreshold: 2,
  expiryWarningDays: 30,
  significantCoverageDeltaRules: 25,
};

const MONITOR_LOCK_STALE_MS = 10 * 60 * 1000;

function hashPassword(passcode: string, saltHex: string): string {
  return crypto.scryptSync(passcode, saltHex, 64).toString('hex');
}

function constantTimeMatchHex(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function constantTimeMatchText(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export interface PublishedGovernanceRuleEvent {
  sourceVersionRef: string;
  ruleId: string;
  layer: GovernanceLayer;
  passportCode: string | null;
  issuingJurisdiction: string | null;
  destinationCode: string;
  previousCategory: string | null;
  newCategory: string;
  previousMaxStayDays: number | null;
  newMaxStayDays: number | null;
  datasetVersionId: string;
  verificationDate: string;
  effectiveDate: string | null;
  sourceAuthority: string;
  sourceUrl: string;
  changeSummary: string;
  publishedAt: string;
}

export class VisaGovernanceStore {
  private readonly rootDir: string;
  private readonly dataDir: string;
  private readonly rulesDir: string;
  private readonly passportsDir: string;
  private readonly residencePath: string;
  private readonly documentsPath: string;
  private readonly catalogPath: string;
  private readonly baselineVersionsPath: string;
  private readonly baselineSourcesPath: string;
  private readonly governanceFilePath: string;
  private readonly authFilePath: string;
  private readonly fetcher: typeof fetch;
  private readonly customFetcherProvided: boolean;
  private readonly dnsLookup?: DnsLookupFn;
  private readonly sessions = new Map<string, { expiresAt: number; actor: string }>();
  private readonly sourceRefreshTimestamps = new Map<string, number>();
  private readonly baselinePassportCache = new Map<string, PassportRuleBundle>();
  private baselineResidenceCache: ResidenceRuleBundle | null = null;
  private baselineDocumentCache: DocumentRuleBundle | null = null;
  private baselineCatalogCache: Array<{ countryCode: string; isSelectablePassport: boolean }> | null = null;
  private readonly publishListeners = new Set<
    (event: PublishedGovernanceRuleEvent) => void | Promise<void>
  >();
  private readonly pendingPublishPromises = new Set<Promise<void>>();

  public onRulePublished(
    listener: (event: PublishedGovernanceRuleEvent) => void | Promise<void>
  ): () => void {
    this.publishListeners.add(listener);
    return () => {
      this.publishListeners.delete(listener);
    };
  }

  public async waitForPublishListeners(): Promise<void> {
    if (this.pendingPublishPromises.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingPublishPromises));
  }

  constructor(options: GovernanceStoreOptions = {}) {
    this.rootDir = options.rootDir ? path.resolve(options.rootDir) : resolveBackendRootDir();
    if (options.dataDir) {
      this.dataDir = path.resolve(options.dataDir);
    } else if (options.rootDir) {
      const directDataDir = path.join(this.rootDir, 'data');
      const legacyPublicDataDir = path.join(this.rootDir, 'public', 'data');
      this.dataDir =
        fs.existsSync(path.join(directDataDir, 'rules')) || !fs.existsSync(path.join(legacyPublicDataDir, 'rules'))
          ? directDataDir
          : legacyPublicDataDir;
    } else {
      this.dataDir = resolveBackendDataDir();
    }

    this.rulesDir = path.join(this.dataDir, 'rules');
    this.passportsDir = path.join(this.rulesDir, 'passports');
    this.residencePath = path.join(this.rulesDir, 'residence', 'index.json');
    this.documentsPath = path.join(this.rulesDir, 'documents', 'index.json');
    this.catalogPath = path.join(this.dataDir, 'countries.catalog.json');
    this.baselineVersionsPath = path.join(this.rulesDir, 'versions.json');
    this.baselineSourcesPath = path.join(this.rulesDir, 'sources.json');
    this.governanceFilePath = resolveGovernanceDbPath(
      options.governanceFilePath ??
        (options.rootDir ? path.join(this.rootDir, 'data', 'db', 'visa-governance.json') : undefined),
      this.dataDir
    );
    this.authFilePath = resolveAuthDbPath(
      options.authFilePath ??
        (options.rootDir ? path.join(this.rootDir, 'data', 'db', 'admin-auth.json') : undefined),
      this.dataDir
    );
    this.customFetcherProvided = Boolean(options.fetcher);
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.dnsLookup = options.dnsLookup;
  }

  private ensureDbDir(): void {
    fs.mkdirSync(path.dirname(this.governanceFilePath), { recursive: true });
    fs.mkdirSync(path.dirname(this.authFilePath), { recursive: true });
  }

  public getMonitorLockPath(): string {
    return path.join(path.dirname(this.governanceFilePath), 'monitor.lock');
  }

  private acquireMonitorLock(): boolean {
    this.ensureDbDir();
    const lockPath = this.getMonitorLockPath();
    const now = Date.now();
    const payload = JSON.stringify({
      pid: process.pid,
      acquiredAt: new Date(now).toISOString(),
      expiresAt: now + MONITOR_LOCK_STALE_MS,
    });

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = fs.openSync(lockPath, 'wx', 0o600);
        try {
          fs.writeFileSync(fd, payload, 'utf8');
        } finally {
          fs.closeSync(fd);
        }
        return true;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST') {
          throw err;
        }
        // Inspect existing lock to see if expired or owning PID exited
        try {
          const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as {
            pid?: number;
            expiresAt?: number;
          };
          const expired = typeof existing.expiresAt === 'number' && existing.expiresAt <= now;
          let pidDead = false;
          if (typeof existing.pid === 'number' && existing.pid !== process.pid) {
            try {
              process.kill(existing.pid, 0);
            } catch {
              pidDead = true;
            }
          }
          if (expired || pidDead) {
            fs.rmSync(lockPath, { force: true });
            continue;
          }
        } catch {
          // Corrupt lock file or raced removal; if unreadable, don't blindly break active lock
          try {
            const stat = fs.statSync(lockPath);
            if (now - stat.mtimeMs > MONITOR_LOCK_STALE_MS) {
              fs.rmSync(lockPath, { force: true });
              continue;
            }
          } catch {
            continue;
          }
        }
        return false;
      }
    }
    return false;
  }

  private releaseMonitorLock(): void {
    const lockPath = this.getMonitorLockPath();
    try {
      const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as { pid?: number };
      if (!existing.pid || existing.pid === process.pid) {
        fs.rmSync(lockPath, { force: true });
      }
    } catch {
      fs.rmSync(lockPath, { force: true });
    }
  }

  public loadState(): GovernanceState {
    if (fs.existsSync(this.governanceFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(this.governanceFilePath, 'utf8')) as GovernanceState;
      return this.normalizeLoadedState(parsed);
    }

    const versionsRaw: DatasetGovernanceManifest = fs.existsSync(this.baselineVersionsPath)
      ? (JSON.parse(fs.readFileSync(this.baselineVersionsPath, 'utf8')) as DatasetGovernanceManifest)
      : {
          schemaVersion: '1.0',
          currentVersion: 'v2.6.0',
          lastScheduledCheckAt: null,
          snapshots: [],
          pendingUpdates: [],
          auditHistory: [],
        };

    const sourcesRaw: SourceRegistryBundle = fs.existsSync(this.baselineSourcesPath)
      ? (JSON.parse(fs.readFileSync(this.baselineSourcesPath, 'utf8')) as SourceRegistryBundle)
      : { schemaVersion: '1.0', generatedAt: new Date().toISOString(), sources: [] };

    const initial = this.normalizeLoadedState({
      manifest: versionsRaw,
      sources: sourcesRaw.sources,
      ruleOverrides: {},
      residenceOverrides: {},
      documentOverrides: {},
    });
    this.saveState(initial);
    return initial;
  }

  private normalizeLoadedState(state: GovernanceState): GovernanceState {
    if (!state.manifest.ruleVersionHistory) state.manifest.ruleVersionHistory = [];
    if (!state.manifest.changeDetections) state.manifest.changeDetections = [];
    if (!state.manifest.schedulerRuntimeStatus) {
      state.manifest.schedulerRuntimeStatus = 'manual_or_external_cron_required';
    }
    if (state.manifest.nextScheduledCheckAt === undefined) {
      state.manifest.nextScheduledCheckAt = null;
    }
    if (state.manifest.schedulerIntervalMs === undefined) {
      state.manifest.schedulerIntervalMs = null;
    }
    if (typeof state.manifest.failedRefreshCount !== 'number') {
      state.manifest.failedRefreshCount = 0;
    }
    if (typeof state.manifest.failedPublicationCount !== 'number') {
      state.manifest.failedPublicationCount = 0;
    }
    if (!state.residenceOverrides) state.residenceOverrides = {};
    if (!state.documentOverrides) state.documentOverrides = {};
    state.sources = state.sources.map((src) => inferSourceMetadata(src));
    return state;
  }

  private saveState(state: GovernanceState): void {
    this.ensureDbDir();
    const tmpPath = `${this.governanceFilePath}.${process.pid}.${Date.now()}.${Math.random()
      .toString(36)
      .slice(2, 7)}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.governanceFilePath);
  }

  public isProductionMode(): boolean {
    return process.env.NODE_ENV === 'production';
  }

  public getAuthStatus(): {
    envConfigured: boolean;
    claimed: boolean;
    productionMode: boolean;
    requiresFirstRunClaim: boolean;
    adminSetupDisabled: boolean;
  } {
    const envToken = process.env.VISA_ADMIN_TOKEN?.trim() ?? '';
    const claimed = fs.existsSync(this.authFilePath);
    const productionMode = this.isProductionMode();
    const envConfigured = envToken.length > 0;
    return {
      envConfigured,
      claimed,
      productionMode,
      requiresFirstRunClaim: !productionMode && !envConfigured && !claimed,
      adminSetupDisabled: productionMode && !envConfigured && !claimed,
    };
  }

  public claimFirstAdminPasscode(
    passcode: string,
    bootstrapSecret?: string
  ): { token: string; actor: string } {
    const status = this.getAuthStatus();
    if (status.envConfigured) {
      throw new Error('Administrator claiming is disabled when VISA_ADMIN_TOKEN is configured.');
    }
    if (status.claimed) {
      throw new Error('Administrator setup has already been completed.');
    }
    if (status.productionMode) {
      const configuredBootstrap = process.env.VISA_BOOTSTRAP_SECRET?.trim() ?? '';
      if (
        !configuredBootstrap ||
        !bootstrapSecret ||
        !constantTimeMatchText(bootstrapSecret.trim(), configuredBootstrap)
      ) {
        throw new Error(
          'Public first-run administrator claiming is disabled in production. Configure VISA_ADMIN_TOKEN.'
        );
      }
    }
    if (!passcode || passcode.trim().length < 8) {
      throw new Error('Admin passcode must be at least 8 characters.');
    }

    this.ensureDbDir();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPassword(passcode.trim(), saltHex);
    const record: AdminAuthRecord = {
      saltHex,
      hashHex,
      claimedAt: new Date().toISOString(),
    };
    const tmpPath = `${this.authFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.authFilePath);
    return this.createSession('admin');
  }

  public loginAdmin(passcode: string): { token: string; actor: string } | null {
    const trimmed = passcode.trim();
    if (!trimmed) return null;

    const envToken = process.env.VISA_ADMIN_TOKEN?.trim() ?? '';
    if (envToken.length > 0) {
      if (!constantTimeMatchText(trimmed, envToken)) {
        return null;
      }
      return this.createSession('admin-env');
    }

    if (!fs.existsSync(this.authFilePath)) {
      return null;
    }
    const stored = JSON.parse(fs.readFileSync(this.authFilePath, 'utf8')) as AdminAuthRecord;
    const candidateHex = hashPassword(trimmed, stored.saltHex);
    if (!constantTimeMatchHex(candidateHex, stored.hashHex)) {
      return null;
    }
    return this.createSession('admin');
  }

  private createSession(actor: string): { token: string; actor: string; expiresAt: string } {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAtMs = Date.now() + 8 * 60 * 60 * 1000;
    this.sessions.set(token, {
      expiresAt: expiresAtMs,
      actor,
    });
    return { token, actor, expiresAt: new Date(expiresAtMs).toISOString() };
  }

  public verifySessionToken(authHeader: string | undefined): string | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session.actor;
  }

  public revokeSessionToken(authHeader: string | undefined): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return false;
    return this.sessions.delete(token);
  }

  public getPassportBundleWithOverrides(
    passportCode: string,
    preloadedState?: GovernanceState
  ): PassportRuleBundle | null {
    const normalized = passportCode.trim().toUpperCase();
    if (!VALID_PASSPORT_CODE_RE.test(normalized)) {
      throw new Error(`Invalid passport code "${passportCode}"`);
    }
    let baseBundle = this.baselinePassportCache.get(normalized);
    if (!baseBundle) {
      const targetPath = path.resolve(this.passportsDir, `${normalized}.json`);
      if (!targetPath.startsWith(this.passportsDir + path.sep)) {
        throw new Error('Invalid passport bundle path');
      }
      if (!fs.existsSync(targetPath)) {
        return null;
      }
      baseBundle = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as PassportRuleBundle;
      this.baselinePassportCache.set(normalized, baseBundle);
    }

    const state = preloadedState ?? this.loadState();
    const mergedRules = new Map<string, PassportRuleRecord>(
      baseBundle.rules.map((r) => [r.destinationCode, r])
    );

    for (const [pairKey, overrideRule] of Object.entries(state.ruleOverrides)) {
      if (pairKey.startsWith(`${normalized}:`)) {
        mergedRules.set(overrideRule.destinationCode, overrideRule);
      }
    }

    return {
      ...baseBundle,
      datasetVersion: state.manifest.currentVersion,
      rules: [...mergedRules.values()].sort((a, b) =>
        a.destinationCode.localeCompare(b.destinationCode)
      ),
    };
  }

  public getResidenceBundleWithOverrides(preloadedState?: GovernanceState): ResidenceRuleBundle {
    if (!this.baselineResidenceCache) {
      this.baselineResidenceCache = fs.existsSync(this.residencePath)
        ? (JSON.parse(fs.readFileSync(this.residencePath, 'utf8')) as ResidenceRuleBundle)
        : { schemaVersion: '1.0', generatedAt: new Date().toISOString(), datasetVersion: 'res-v2.0.0', rules: [] };
    }
    const base = this.baselineResidenceCache;
    const state = preloadedState ?? this.loadState();
    const byId = new Map<string, ResidenceRuleRecord>(base.rules.map((r) => [r.ruleId, r]));
    for (const r of Object.values(state.residenceOverrides ?? {})) {
      byId.set(r.ruleId, r);
    }
    return {
      ...base,
      datasetVersion: state.manifest.currentVersion,
      rules: [...byId.values()],
    };
  }

  public getDocumentBundleWithOverrides(preloadedState?: GovernanceState): DocumentRuleBundle {
    if (!this.baselineDocumentCache) {
      this.baselineDocumentCache = fs.existsSync(this.documentsPath)
        ? (JSON.parse(fs.readFileSync(this.documentsPath, 'utf8')) as DocumentRuleBundle)
        : { schemaVersion: '1.0', generatedAt: new Date().toISOString(), datasetVersion: 'doc-v2.0.0', rules: [] };
    }
    const base = this.baselineDocumentCache;
    const state = preloadedState ?? this.loadState();
    const byId = new Map<string, DocumentRuleRecord>(base.rules.map((r) => [r.ruleId, r]));
    for (const r of Object.values(state.documentOverrides ?? {})) {
      byId.set(r.ruleId, r);
    }
    return {
      ...base,
      datasetVersion: state.manifest.currentVersion,
      rules: [...byId.values()],
    };
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  public getDestinationCatalog(): DestinationCatalogItem[] {
    if (!fs.existsSync(this.catalogPath)) {
      return [];
    }
    return JSON.parse(fs.readFileSync(this.catalogPath, 'utf8')) as DestinationCatalogItem[];
  }

  public getIndexSummary(): Record<string, unknown> {
    const idxPath = path.join(this.rulesDir, 'index.json');
    if (!fs.existsSync(idxPath)) {
      return { datasetVersion: this.loadState().manifest.currentVersion ?? '1.0.0', datasets: [] };
    }
    return JSON.parse(fs.readFileSync(idxPath, 'utf8')) as Record<string, unknown>;
  }

  public registerOfficialSource(
    actor: string,
    input: {
      sourceId: string;
      authorityName: string;
      countryOrJurisdiction: string;
      sourceCategory: OfficialSourceCategory;
      tier: SourceTier;
      sourceType: RuleSourceType;
      url: string;
      sourceLanguage?: string;
      supportedLayers?: GovernanceLayer[];
      associatedDestinations?: string[];
      license?: string;
      updateFrequency?: UpdateCadence;
      knownAccessRestrictions?: string | null;
      verificationNotes?: string | null;
    }
  ): SourceRegistryRecord {
    if (!isSafeOfficialHttpsUrl(input.url)) {
      throw new Error('Official source URL must be a valid public HTTPS endpoint.');
    }
    const state = this.loadState();
    const cleanId = input.sourceId.trim();
    if (state.sources.some((s) => s.sourceId === cleanId)) {
      throw new Error(`Source "${cleanId}" already exists.`);
    }

    const record = inferSourceMetadata({
      sourceId: cleanId,
      authorityName: input.authorityName.trim(),
      tier: input.tier,
      sourceType: input.sourceType,
      url: input.url.trim(),
      license: input.license?.trim() || 'Public Official Government Publication',
      updateFrequency: input.updateFrequency ?? 'weekly',
      status: 'active',
      lastCheckedAt: null,
      contentHash: null,
      normalizedContentHash: null,
      etag: null,
      httpStatus: null,
      failureCount: 0,
      lastError: null,
      countryOrJurisdiction: input.countryOrJurisdiction.trim().toUpperCase(),
      sourceCategory: input.sourceCategory,
      sourceLanguage: input.sourceLanguage?.trim() || 'en',
      supportedLayers:
        input.supportedLayers && input.supportedLayers.length > 0
          ? input.supportedLayers
          : ['passport'],
      associatedDestinations: (input.associatedDestinations ?? []).map((d) => d.trim().toUpperCase()),
      knownAccessRestrictions: input.knownAccessRestrictions ?? null,
      verificationNotes: input.verificationNotes ?? null,
      notes: input.verificationNotes ?? null,
    });

    state.sources.unshift(record);
    this.appendAudit(state, {
      action: 'source_register',
      actor,
      sourceId: record.sourceId,
      summary: `Registered official source ${record.authorityName} (${record.countryOrJurisdiction}, Tier ${record.tier}).`,
    });
    this.saveState(state);
    return record;
  }

  public async monitorSourceById(params: {
    sourceId: string;
    cooldownMs?: number;
    respectBackoff?: boolean;
    affectedContext?: {
      passportCode?: string;
      destinationCode?: string;
      rule?: PassportRuleRecord | null;
    };
  }): Promise<{
    status:
      | 'unchanged_current'
      | 'formatting_only_no_change'
      | 'update_detected_pending_validation'
      | 'source_unavailable'
      | 'robots_restricted'
      | 'rate_limited';
    checkedAt: string;
    httpStatus: number | null;
    classification: ChangeClassification;
    message: string;
    detection: SourceChangeDetectionRecord | null;
    pendingUpdate: PendingRuleUpdate | null;
  }> {
    const state = this.loadState();
    const src = state.sources.find((s) => s.sourceId === params.sourceId);
    const today = new Date().toISOString().slice(0, 10);

    if (!src || !isSafeOfficialHttpsUrl(src.url)) {
      return {
        status: 'source_unavailable',
        checkedAt: today,
        httpStatus: null,
        classification: 'source_unavailable',
        message: 'No valid official HTTPS source is registered for automated checks.',
        detection: null,
        pendingUpdate: null,
      };
    }

    if (isPathDisallowedByRobots(src.url, src.robotsDisallowedPaths)) {
      src.monitoringStatus = 'robots_restricted';
      src.knownAccessRestrictions = src.knownAccessRestrictions ?? 'robots_txt_disallow';
      src.lastCheckedAt = today;
      this.appendAudit(state, {
        action: 'monitor_failure',
        actor: 'source-monitor',
        sourceId: src.sourceId,
        summary: `Skipped ${src.authorityName} per robots.txt disallow directive; prior approved rules retained.`,
      });
      this.saveState(state);
      return {
        status: 'robots_restricted',
        checkedAt: today,
        httpStatus: null,
        classification: 'source_unavailable',
        message: 'Source path is restricted by robots.txt policy; manual review flagged and prior rules preserved.',
        detection: null,
        pendingUpdate: null,
      };
    }

    if (
      params.respectBackoff &&
      src.nextEligibleCheckAt &&
      Date.parse(src.nextEligibleCheckAt) > Date.now()
    ) {
      return {
        status: 'rate_limited',
        checkedAt: today,
        httpStatus: 429,
        classification: 'no_meaningful_change',
        message: 'Source is within exponential backoff window; prior approved rules retained.',
        detection: null,
        pendingUpdate: null,
      };
    }

    const rateKey = params.affectedContext?.passportCode && params.affectedContext?.destinationCode
      ? `${params.affectedContext.passportCode}:${params.affectedContext.destinationCode}`
      : src.sourceId;
    const cooldownMs = params.cooldownMs ?? 30_000;
    const lastCheck = this.sourceRefreshTimestamps.get(rateKey);
    if (lastCheck !== undefined && Date.now() - lastCheck < cooldownMs) {
      return {
        status: 'rate_limited',
        checkedAt: today,
        httpStatus: 429,
        classification: 'no_meaningful_change',
        message: 'Recently checked; rate limiter prevented duplicate outbound portal fetch.',
        detection: null,
        pendingUpdate: null,
      };
    }

    this.sourceRefreshTimestamps.set(rateKey, Date.now());
    const outcome = await this.fetchSourceWithRetry(src.url, 2, state);

    if (!outcome.ok || outcome.rawBody === null) {
      src.status = outcome.httpStatus === 429 ? 'rate_limited' : 'unavailable';
      src.lastCheckedAt = today;
      src.httpStatus = outcome.httpStatus;
      src.failureCount += 1;
      src.lastError = outcome.error;
      src.monitoringStatus =
        outcome.httpStatus === 401 || outcome.httpStatus === 403
          ? 'robots_restricted'
          : outcome.httpStatus === 429
            ? 'rate_limited_backoff'
            : 'unavailable_backoff';
      if (outcome.httpStatus === 401 || outcome.httpStatus === 403) {
        src.knownAccessRestrictions = `http_${outcome.httpStatus}_access_control`;
      }
      const backoffMs = computeExponentialBackoffMs(src.failureCount);
      src.nextEligibleCheckAt = new Date(Date.now() + backoffMs).toISOString();
      state.manifest.failedRefreshCount = (state.manifest.failedRefreshCount ?? 0) + 1;

      const detection: SourceChangeDetectionRecord = {
        detectionId: `det_${src.sourceId}_${Date.now()}`,
        sourceId: src.sourceId,
        sourceUrl: src.url,
        authorityName: src.authorityName,
        detectedAt: new Date().toISOString(),
        classification: outcome.httpStatus === 410 ? 'source_superseded' : 'source_unavailable',
        previousRawHash: src.contentHash,
        newRawHash: null,
        previousNormalizedHash: src.normalizedContentHash ?? null,
        newNormalizedHash: null,
        affectedDestinations:
          params.affectedContext?.destinationCode
            ? [params.affectedContext.destinationCode]
            : src.associatedDestinations ?? [],
        affectedRuleIds: params.affectedContext?.rule ? [params.affectedContext.rule.ruleId] : [],
        affectedLayers: src.supportedLayers ?? ['passport'],
        httpStatus: outcome.httpStatus,
        summary: `Source retrieval failed (${outcome.httpStatus ?? outcome.error}); previous approved rules preserved.`,
      };
      this.recordChangeDetection(state, detection);
      this.appendAudit(state, {
        action: 'monitor_failure',
        actor: 'runtime-refresh',
        passportCode: params.affectedContext?.passportCode ?? null,
        destinationCode: params.affectedContext?.destinationCode ?? null,
        sourceId: src.sourceId,
        summary: `Source check failed (${outcome.httpStatus ?? 'network error'}) for ${src.authorityName}; previous verified rule retained.`,
      });
      this.saveState(state);

      return {
        status: 'source_unavailable',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        classification: detection.classification,
        message: 'Official source could not be reached right now; previously stored rule remains intact.',
        detection,
        pendingUpdate: null,
      };
    }

    const normalized = normalizeSourcePayload(outcome.rawBody, outcome.contentType);
    if (normalized.accessRestrictionDetected) {
      src.status = 'unavailable';
      src.monitoringStatus = 'robots_restricted';
      src.knownAccessRestrictions = normalized.accessRestrictionDetected;
      src.lastCheckedAt = today;
      src.httpStatus = outcome.httpStatus;
      src.failureCount += 1;
      src.lastError = `Access challenge detected (${normalized.accessRestrictionDetected}); automated bypass prohibited.`;
      this.appendAudit(state, {
        action: 'monitor_failure',
        actor: 'source-monitor',
        sourceId: src.sourceId,
        summary: `Access restriction (${normalized.accessRestrictionDetected}) encountered on ${src.authorityName}; manual verification required.`,
      });
      this.saveState(state);
      return {
        status: 'robots_restricted',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        classification: 'source_unavailable',
        message: 'Portal presented a bot/CAPTCHA challenge; automated bypass is disabled and prior rules remain intact.',
        detection: null,
        pendingUpdate: null,
      };
    }

    const prevRawHash = src.contentHash;
    const prevNormHash = src.normalizedContentHash ?? null;
    const prevExcerpt = src.lastNormalizedSnapshot ?? null;

    const diff = classifyContentDiff({
      previousRawHash: prevRawHash,
      newRawHash: normalized.rawHash,
      previousNormalizedHash: prevNormHash,
      newNormalizedHash: normalized.normalizedHash,
      previousExcerpt: prevExcerpt,
      newText: normalized.normalizedText,
      supersededDetected: normalized.supersededNoticeDetected,
      httpStatus: outcome.httpStatus,
      supportedLayers: src.supportedLayers,
    });

    src.status = 'active';
    src.monitoringStatus = 'scheduled_active';
    src.lastCheckedAt = today;
    src.lastSuccessfulRetrieval = new Date().toISOString();
    src.httpStatus = outcome.httpStatus;
    src.failureCount = 0;
    src.lastError = null;
    src.nextEligibleCheckAt = null;
    src.contentHash = normalized.rawHash;
    src.normalizedContentHash = normalized.normalizedHash;
    if (prevExcerpt && prevExcerpt !== normalized.excerpt) {
      src.previousNormalizedSnapshot = prevExcerpt;
    }
    src.lastNormalizedSnapshot = normalized.excerpt;
    state.manifest.lastSuccessfulRefreshAt = src.lastSuccessfulRetrieval;

    // Formatting-only change or completely unchanged -> do NOT queue false update
    if (!diff.meaningful) {
      const formattingOnly = Boolean(prevRawHash && prevRawHash !== normalized.rawHash);
      this.appendAudit(state, {
        action: 'scheduled_check',
        actor: 'runtime-refresh',
        passportCode: params.affectedContext?.passportCode ?? null,
        destinationCode: params.affectedContext?.destinationCode ?? null,
        sourceId: src.sourceId,
        summary: formattingOnly
          ? `Checked ${src.authorityName} (HTTP ${outcome.httpStatus}); formatting-only HTML delta ignored (normalized content unchanged).`
          : `Checked ${src.authorityName} (HTTP ${outcome.httpStatus}); normalized hash confirmed unchanged.`,
      });
      this.saveState(state);
      return {
        status: formattingOnly ? 'formatting_only_no_change' : 'unchanged_current',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        classification: 'no_meaningful_change',
        message: formattingOnly
          ? 'Minor HTML/formatting update ignored; official policy text is unchanged.'
          : 'Official source reachable and unchanged.',
        detection: null,
        pendingUpdate: null,
      };
    }

    // Meaningful normalized change detected! Check duplicate pending queue guard first.
    const ctxRule = params.affectedContext?.rule ?? null;
    const pCode = params.affectedContext?.passportCode ?? ctxRule?.passportCode ?? 'IN';
    const dCode =
      params.affectedContext?.destinationCode ??
      ctxRule?.destinationCode ??
      src.associatedDestinations?.[0] ??
      'TH';

    const duplicatePending =
      state.manifest.pendingUpdates.find(
        (u) =>
          REVIEWABLE_STATUSES.has(u.status) &&
          ((u.sourceId === src.sourceId &&
            u.normalizedContentHash === normalized.normalizedHash) ||
            (u.passportCode === pCode &&
              u.destinationCode === dCode &&
              u.status === 'pending_validation'))
      ) ?? null;

    if (duplicatePending) {
      this.saveState(state);
      return {
        status: 'update_detected_pending_validation',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        classification: diff.classification,
        message: 'Change matches an already queued review item; duplicate suppressed and verified record retained.',
        detection: null,
        pendingUpdate: duplicatePending,
      };
    }

    const detectionId = `det_${src.sourceId}_${Date.now()}`;
    const updateId = `upd_${pCode}_${dCode}_${Date.now()}`;

    const detection: SourceChangeDetectionRecord = {
      detectionId,
      sourceId: src.sourceId,
      sourceUrl: src.url,
      authorityName: src.authorityName,
      detectedAt: new Date().toISOString(),
      classification: diff.classification,
      previousRawHash: prevRawHash,
      newRawHash: normalized.rawHash,
      previousNormalizedHash: prevNormHash,
      newNormalizedHash: normalized.normalizedHash,
      previousSnapshotExcerpt: prevExcerpt,
      newSnapshotExcerpt: normalized.excerpt,
      affectedDestinations:
        params.affectedContext?.destinationCode
          ? [params.affectedContext.destinationCode]
          : src.associatedDestinations ?? [dCode],
      affectedRuleIds: ctxRule ? [ctxRule.ruleId] : [],
      affectedLayers: src.supportedLayers ?? ['passport'],
      httpStatus: outcome.httpStatus,
      summary: diff.summary,
      linkedUpdateId: updateId,
    };
    this.recordChangeDetection(state, detection);

    const pending: PendingRuleUpdate = {
      updateId,
      layer: 'passport',
      ruleId: ctxRule?.ruleId ?? null,
      passportCode: pCode,
      destinationCode: dCode,
      detectedAt: new Date().toISOString(),
      sourceId: src.sourceId,
      sourceUrl: src.url,
      classification: diff.classification,
      previousCategory: ctxRule?.category ?? 'unknown',
      proposedCategory:
        ctxRule?.proposedCategory && ctxRule.proposedCategory !== 'unknown'
          ? (ctxRule.proposedCategory as Exclude<VisaCategory, 'more_information_required' | 'visa_held'>)
          : ctxRule?.category &&
              ctxRule.category !== 'more_information_required' &&
              ctxRule.category !== 'visa_held'
            ? ctxRule.category
            : 'visa_required',
      proposedMaxStayDays: ctxRule?.maxStayDays ?? null,
      proposedConditions: ctxRule?.conditions ?? [],
      proposedNotes: `${diff.summary} Awaiting human verification.`,
      evidenceSummary: `${diff.summary} (${(prevNormHash ?? 'initial').slice(0, 10)} -> ${normalized.normalizedHash.slice(0, 10)}).`,
      contentHash: normalized.rawHash,
      normalizedContentHash: normalized.normalizedHash,
      detectionId,
      status: 'pending_validation',
    };

    pending.impactSummary = this.computeImpactWithState(state, pending);
    state.manifest.pendingUpdates.unshift(pending);

    this.appendAudit(state, {
      action: 'scheduled_check',
      actor: 'runtime-refresh',
      passportCode: pCode,
      destinationCode: dCode,
      sourceId: src.sourceId,
      ruleId: ctxRule?.ruleId ?? null,
      summary: `Detected ${diff.classification} on ${src.authorityName} (${pCode}->${dCode}); queued for verification without changing live rules.`,
    });
    this.saveState(state);

    return {
      status: 'update_detected_pending_validation',
      checkedAt: today,
      httpStatus: outcome.httpStatus,
      classification: diff.classification,
      message: 'Source change detected and queued for validation; previous verified record remains active.',
      detection,
      pendingUpdate: pending,
    };
  }

  public async checkAndQueueSourceRefresh(params: {
    passportCode: string;
    destinationCode: string;
    cooldownMs?: number;
  }): Promise<{
    status:
      | 'unchanged_current'
      | 'update_detected_pending_validation'
      | 'source_unavailable'
      | 'rate_limited'
      | 'no_rule_available';
    checkedAt: string;
    httpStatus: number | null;
    message: string;
    classification?: ChangeClassification;
    pendingUpdate: PendingRuleUpdate | null;
  }> {
    const passportCode = params.passportCode.trim().toUpperCase();
    const destinationCode = params.destinationCode.trim().toUpperCase();
    if (!VALID_PASSPORT_CODE_RE.test(passportCode) || !VALID_DEST_CODE_RE.test(destinationCode)) {
      throw new Error('Invalid passport or destination code');
    }

    const bundle = this.getPassportBundleWithOverrides(passportCode);
    const rule = bundle?.rules.find((r) => r.destinationCode === destinationCode) ?? null;
    const today = new Date().toISOString().slice(0, 10);

    if (!rule) {
      return {
        status: 'no_rule_available',
        checkedAt: today,
        httpStatus: null,
        message: 'No rule record exists for this territory or destination.',
        pendingUpdate: null,
      };
    }

    const primarySourceRef = rule.sources[0];
    if (!primarySourceRef) {
      return {
        status: 'source_unavailable',
        checkedAt: today,
        httpStatus: null,
        message: 'No registered source linked to this rule.',
        pendingUpdate: null,
      };
    }

    const out = await this.monitorSourceById({
      sourceId: primarySourceRef.sourceId,
      cooldownMs: params.cooldownMs,
      affectedContext: { passportCode, destinationCode, rule },
    });

    const mappedStatus =
      out.status === 'formatting_only_no_change'
        ? 'unchanged_current'
        : out.status === 'robots_restricted'
          ? 'source_unavailable'
          : out.status;

    return {
      status: mappedStatus,
      checkedAt: out.checkedAt,
      httpStatus: out.httpStatus,
      classification: out.classification,
      message: out.message,
      pendingUpdate: out.pendingUpdate,
    };
  }

  public markSchedulerRuntime(
    runtimeStatus: SchedulerRuntimeStatus,
    intervalMs?: number | null
  ): void {
    const state = this.loadState();
    state.manifest.schedulerRuntimeStatus = runtimeStatus;
    if (intervalMs !== undefined) {
      state.manifest.schedulerIntervalMs = intervalMs;
      state.manifest.nextScheduledCheckAt =
        intervalMs && intervalMs > 0 ? new Date(Date.now() + intervalMs).toISOString() : null;
    }
    this.saveState(state);
  }

  public async runScheduledBatch(
    cadence: UpdateCadence | 'all' = 'daily',
    limit = 10,
    options: {
      respectBackoff?: boolean;
      cooldownMs?: number;
      schedulerIntervalMs?: number | null;
      runtimeStatus?: SchedulerRuntimeStatus;
      interRequestDelayMs?: number;
    } = {}
  ): Promise<ScheduledMonitoringJobReport> {
    const startedAt = new Date().toISOString();
    const state = this.loadState();
    const effectiveRuntimeStatus =
      options.runtimeStatus ??
      state.manifest.schedulerRuntimeStatus ??
      'manual_or_external_cron_required';

    if (!this.acquireMonitorLock()) {
      return {
        jobId: `job_${cadence}_locked_${Date.now()}`,
        cadence,
        startedAt,
        completedAt: new Date().toISOString(),
        runtimeStatus: effectiveRuntimeStatus,
        lockAcquired: false,
        checkedCount: 0,
        unchangedCount: 0,
        formattingOnlyCount: 0,
        meaningfulChangeCount: 0,
        unavailableCount: 0,
        rateLimitedCount: 0,
        robotsRestrictedCount: 0,
        results: [],
      };
    }

    try {
      const candidates = state.sources
        .filter((s) => s.tier <= 2 && (cadence === 'all' || s.updateFrequency === cadence))
        .slice(0, limit);

      let baselinedCount = 0;
      let unchangedCount = 0;
      let formattingOnlyCount = 0;
      let meaningfulChangeCount = 0;
      let unavailableCount = 0;
      let rateLimitedCount = 0;
      let robotsRestrictedCount = 0;
      const results: ScheduledMonitoringJobReport['results'] = [];

      for (let i = 0; i < candidates.length; i++) {
        const src = candidates[i];
        const hadBaselineBefore = Boolean(src.contentHash && src.normalizedContentHash);
        const out = await this.monitorSourceById({
          sourceId: src.sourceId,
          cooldownMs: options.cooldownMs ?? 0,
          respectBackoff: options.respectBackoff ?? false,
        });
        if (out.status === 'unchanged_current') {
          unchangedCount += 1;
          if (!hadBaselineBefore) baselinedCount += 1;
        } else if (out.status === 'formatting_only_no_change') formattingOnlyCount += 1;
        else if (out.status === 'update_detected_pending_validation') meaningfulChangeCount += 1;
        else if (out.status === 'rate_limited') rateLimitedCount += 1;
        else if (out.status === 'robots_restricted') robotsRestrictedCount += 1;
        else unavailableCount += 1;

        results.push({
          sourceId: src.sourceId,
          status:
            out.status === 'update_detected_pending_validation'
              ? 'change_detected'
              : out.status === 'unchanged_current'
                ? hadBaselineBefore
                  ? 'unchanged'
                  : 'baselined'
                : out.status,
          classification: out.classification,
          httpStatus: out.httpStatus,
        });

        if (
          options.interRequestDelayMs &&
          options.interRequestDelayMs > 0 &&
          i < candidates.length - 1
        ) {
          await sleepMs(options.interRequestDelayMs);
        }
      }

      const updatedState = this.loadState();
      const completedAt = new Date().toISOString();
      updatedState.manifest.lastScheduledCheckAt = completedAt;
      if (options.runtimeStatus) {
        updatedState.manifest.schedulerRuntimeStatus = options.runtimeStatus;
      }
      const intervalMs =
        options.schedulerIntervalMs !== undefined
          ? options.schedulerIntervalMs
          : updatedState.manifest.schedulerIntervalMs ?? null;
      updatedState.manifest.schedulerIntervalMs = intervalMs;
      updatedState.manifest.nextScheduledCheckAt =
        intervalMs && intervalMs > 0 ? new Date(Date.now() + intervalMs).toISOString() : null;

      const report: ScheduledMonitoringJobReport = {
        jobId: `job_${cadence}_${Date.now()}`,
        cadence,
        startedAt,
        completedAt,
        runtimeStatus:
          updatedState.manifest.schedulerRuntimeStatus ?? 'manual_or_external_cron_required',
        lockAcquired: true,
        checkedCount: candidates.length,
        baselinedCount,
        unchangedCount,
        formattingOnlyCount,
        meaningfulChangeCount,
        unavailableCount,
        rateLimitedCount,
        robotsRestrictedCount,
        results,
      };

      updatedState.manifest.lastMonitorReport = {
        ...report,
        results: report.results.slice(0, 60),
      };

      this.appendAudit(updatedState, {
        action: 'scheduled_check',
        actor: 'scheduled-verifier',
        summary: `Scheduled ${cadence} check inspected ${candidates.length} Tier 1/2 sources (${baselinedCount} baselined, ${meaningfulChangeCount} meaningful changes, ${formattingOnlyCount} formatting-only, ${unavailableCount} unavailable, ${robotsRestrictedCount} robots-restricted).`,
      });
      this.saveState(updatedState);
      return report;
    } finally {
      this.releaseMonitorLock();
    }
  }

  public async runBaselineCollection(
    options: {
      cadence?: UpdateCadence | 'all';
      limit?: number;
      onlyUnbaselined?: boolean;
      interRequestDelayMs?: number;
      checkRobots?: boolean;
      respectBackoff?: boolean;
      runtimeStatus?: SchedulerRuntimeStatus;
    } = {}
  ): Promise<ScheduledMonitoringJobReport> {
    const startedAt = new Date().toISOString();
    const state = this.loadState();
    const effectiveRuntimeStatus =
      options.runtimeStatus ??
      state.manifest.schedulerRuntimeStatus ??
      'manual_or_external_cron_required';

    if (!this.acquireMonitorLock()) {
      return {
        jobId: `job_baseline_locked_${Date.now()}`,
        cadence: 'baseline',
        startedAt,
        completedAt: new Date().toISOString(),
        runtimeStatus: effectiveRuntimeStatus,
        lockAcquired: false,
        checkedCount: 0,
        baselinedCount: 0,
        unchangedCount: 0,
        formattingOnlyCount: 0,
        meaningfulChangeCount: 0,
        unavailableCount: 0,
        rateLimitedCount: 0,
        robotsRestrictedCount: 0,
        results: [],
      };
    }

    try {
      const cadence = options.cadence ?? 'all';
      const onlyUnbaselined = options.onlyUnbaselined ?? true;
      const limit = options.limit ?? 50;
      const interRequestDelayMs = options.interRequestDelayMs ?? 250;

      const filtered = state.sources.filter((s) => {
        if (s.tier > 2) return false;
        if (cadence !== 'all' && s.updateFrequency !== cadence) return false;
        if (onlyUnbaselined && s.contentHash && s.normalizedContentHash) {
          return false;
        }
        if (onlyUnbaselined && s.monitoringStatus === 'robots_restricted') {
          return false;
        }
        if (
          options.respectBackoff &&
          s.nextEligibleCheckAt &&
          Date.parse(s.nextEligibleCheckAt) > Date.now()
        ) {
          return false;
        }
        return true;
      });
      const candidates = filtered.slice(0, limit);

      const robotsOriginCache = new Map<
        string,
        { disallowedPaths: string[]; crawlDelayMs: number }
      >();

      let baselinedCount = 0;
      let unchangedCount = 0;
      let formattingOnlyCount = 0;
      let meaningfulChangeCount = 0;
      let unavailableCount = 0;
      let rateLimitedCount = 0;
      let robotsRestrictedCount = 0;
      const results: ScheduledMonitoringJobReport['results'] = [];

      for (let i = 0; i < candidates.length; i++) {
        const src = candidates[i];
        let crawlDelayMs = interRequestDelayMs;

        if (options.checkRobots && isSafeOfficialHttpsUrl(src.url)) {
          try {
            const parsedUrl = new URL(src.url);
            const origin = parsedUrl.origin;
            let cachedRobots = robotsOriginCache.get(origin);
            if (!cachedRobots) {
              const robotsOutcome = await safeFetchOfficialUrl(`${origin}/robots.txt`, {
                timeoutMs: 3000,
                maxRedirects: 2,
                maxResponseBytes: 256 * 1024,
                approvedHosts: this.buildApprovedHostsSet(state),
                customFetcher: this.customFetcherProvided ? this.fetcher : undefined,
                dnsLookup: this.dnsLookup,
              });
              cachedRobots =
                robotsOutcome.ok && robotsOutcome.rawBody !== null
                  ? parseRobotsTxtPolicy(robotsOutcome.rawBody)
                  : { disallowedPaths: [], crawlDelayMs: 0 };
              robotsOriginCache.set(origin, cachedRobots);
            }
            if (cachedRobots.disallowedPaths.length > 0) {
              const liveState = this.loadState();
              const liveSrc = liveState.sources.find((s) => s.sourceId === src.sourceId);
              if (liveSrc) {
                liveSrc.robotsDisallowedPaths = Array.from(
                  new Set([
                    ...(liveSrc.robotsDisallowedPaths ?? []),
                    ...cachedRobots.disallowedPaths,
                  ])
                );
                this.saveState(liveState);
              }
            }
            if (cachedRobots.crawlDelayMs > crawlDelayMs) {
              crawlDelayMs = Math.min(cachedRobots.crawlDelayMs, 5000);
            }
          } catch {
            // robots.txt check failure does not halt monitoring
          }
        }

        const hadBaselineBefore = Boolean(src.contentHash && src.normalizedContentHash);
        const out = await this.monitorSourceById({
          sourceId: src.sourceId,
          cooldownMs: 0,
          respectBackoff: options.respectBackoff ?? true,
        });

        if (out.status === 'unchanged_current') {
          unchangedCount += 1;
          if (!hadBaselineBefore) baselinedCount += 1;
        } else if (out.status === 'formatting_only_no_change') formattingOnlyCount += 1;
        else if (out.status === 'update_detected_pending_validation') meaningfulChangeCount += 1;
        else if (out.status === 'rate_limited') rateLimitedCount += 1;
        else if (out.status === 'robots_restricted') robotsRestrictedCount += 1;
        else unavailableCount += 1;

        results.push({
          sourceId: src.sourceId,
          status:
            out.status === 'update_detected_pending_validation'
              ? 'change_detected'
              : out.status === 'unchanged_current'
                ? hadBaselineBefore
                  ? 'unchanged'
                  : 'baselined'
                : out.status,
          classification: out.classification,
          httpStatus: out.httpStatus,
        });

        if (crawlDelayMs > 0 && i < candidates.length - 1) {
          await sleepMs(crawlDelayMs);
        }
      }

      const updatedState = this.loadState();
      const completedAt = new Date().toISOString();
      updatedState.manifest.lastScheduledCheckAt = completedAt;
      if (options.runtimeStatus) {
        updatedState.manifest.schedulerRuntimeStatus = options.runtimeStatus;
      }

      const report: ScheduledMonitoringJobReport = {
        jobId: `job_baseline_${Date.now()}`,
        cadence: 'baseline',
        startedAt,
        completedAt,
        runtimeStatus:
          updatedState.manifest.schedulerRuntimeStatus ?? 'manual_or_external_cron_required',
        lockAcquired: true,
        checkedCount: candidates.length,
        baselinedCount,
        unchangedCount,
        formattingOnlyCount,
        meaningfulChangeCount,
        unavailableCount,
        rateLimitedCount,
        robotsRestrictedCount,
        results,
      };
      updatedState.manifest.lastMonitorReport = {
        ...report,
        results: report.results.slice(0, 60),
      };

      this.appendAudit(updatedState, {
        action: 'scheduled_check',
        actor: 'baseline-collector',
        summary: `Baseline check crawled ${candidates.length} Tier 1/2 sources (${baselinedCount} baselined, ${unavailableCount} unavailable, ${robotsRestrictedCount} robots-restricted).`,
      });
      this.saveState(updatedState);
      return report;
    } finally {
      this.releaseMonitorLock();
    }
  }

  public getRuleStateForInspector(params: {
    layer: GovernanceLayer;
    passportCode?: string | null;
    issuingJurisdiction?: string | null;
    destinationCode: string;
    ruleId?: string | null;
  }): {
    datasetVersion: string;
    layer: GovernanceLayer;
    rule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord | null;
    matchingRules: Array<PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord>;
    pendingUpdate: PendingRuleUpdate | null;
    history: RuleChangeAuditEntry[];
    ruleVersions: ImmutableRuleVersionRecord[];
  } {
    const state = this.loadState();
    const dest = params.destinationCode.trim().toUpperCase();
    const passportCode = params.passportCode?.trim().toUpperCase() || null;
    const issuingJurisdiction = params.issuingJurisdiction?.trim().toUpperCase() || null;
    const ruleId = params.ruleId?.trim() || null;

    let matchingRules: Array<PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord> = [];
    if (params.layer === 'passport') {
      if (!passportCode || !VALID_PASSPORT_CODE_RE.test(passportCode)) {
        throw new Error('Valid passportCode is required to inspect Layer 1 passport rules.');
      }
      const bundle = this.getPassportBundleWithOverrides(passportCode, state);
      const found = bundle?.rules.find((r) => r.destinationCode === dest) ?? null;
      if (found) matchingRules = [found];
    } else if (params.layer === 'residence') {
      const bundle = this.getResidenceBundleWithOverrides(state);
      matchingRules = bundle.rules.filter(
        (r) =>
          (ruleId ? r.ruleId === ruleId : r.destinationCode === dest) &&
          (!issuingJurisdiction || r.issuingJurisdiction === issuingJurisdiction)
      );
    } else {
      const bundle = this.getDocumentBundleWithOverrides(state);
      matchingRules = bundle.rules.filter(
        (r) =>
          (ruleId ? r.ruleId === ruleId : r.destinationCode === dest) &&
          (!issuingJurisdiction || r.acceptedIssuingJurisdictions.includes(issuingJurisdiction))
      );
    }

    const rule =
      (ruleId ? matchingRules.find((r) => r.ruleId === ruleId) : undefined) ??
      matchingRules[0] ??
      null;

    const pendingUpdate =
      state.manifest.pendingUpdates.find(
        (u) =>
          (u.layer ?? 'passport') === params.layer &&
          REVIEWABLE_STATUSES.has(u.status) &&
          (rule
            ? u.ruleId === rule.ruleId ||
              (params.layer === 'passport' &&
                u.passportCode === passportCode &&
                u.destinationCode === dest) ||
              (params.layer !== 'passport' &&
                u.destinationCode === dest &&
                (!issuingJurisdiction || u.issuingJurisdiction === issuingJurisdiction))
            : u.destinationCode === dest &&
              (params.layer === 'passport'
                ? u.passportCode === passportCode
                : !issuingJurisdiction || u.issuingJurisdiction === issuingJurisdiction))
      ) ?? null;

    const history = state.manifest.auditHistory
      .filter(
        (h) =>
          (rule && h.ruleId === rule.ruleId) ||
          (params.layer === 'passport' &&
            h.passportCode === passportCode &&
            h.destinationCode === dest) ||
          (!h.passportCode && !h.destinationCode)
      )
      .slice(0, 20);

    const ruleVersions = rule ? this.getRuleVersionHistory(rule.ruleId) : [];

    return {
      datasetVersion: state.manifest.currentVersion,
      layer: params.layer,
      rule,
      matchingRules,
      pendingUpdate,
      history,
      ruleVersions,
    };
  }

  public submitCandidateUpdate(
    actor: string,
    input: {
      layer?: GovernanceLayer;
      ruleId?: string | null;
      passportCode?: string | null;
      issuingJurisdiction?: string | null;
      destinationCode: string;
      sourceId: string;
      classification?: ChangeClassification;
      proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
      proposedMaxStayDays: number | null;
      proposedConditions: string[];
      proposedNotes: string | null;
      evidenceSummary: string;
      initialStatus?: 'detected' | 'pending_validation' | 'pending_review';
      acceptedPermitTypes?: ResidencePermitType[];
      requiredStatusCategories?: ResidenceStatusCategory[] | null;
      recognizedResidenceCategory?: string | null;
      minPermitValidityDays?: number | null;
      minPermitValidityNotes?: string | null;
      acceptedDocumentCategories?: AdditionalDocumentCategory[];
      acceptedIssuingJurisdictions?: string[];
      recognizedDocumentCategory?: string | null;
      requiredEntryAllowances?: DocumentEntryAllowance[] | null;
      requiresPreviouslyUsed?: boolean;
      disallowsTransitOnly?: boolean;
      requiresPhysicalDocument?: boolean;
      minDocumentValidityDays?: number | null;
      minDocumentValidityNotes?: string | null;
      requiredResidenceJurisdictions?: string[] | null;
      citizenshipScope?: 'all_except_excluded' | 'listed_only';
      applicableCitizenships?: string[] | null;
      excludedCitizenships?: string[] | null;
    }
  ): PendingRuleUpdate {
    const state = this.loadState();
    const layer: GovernanceLayer = input.layer ?? 'passport';
    const rawPassport = input.passportCode?.trim().toUpperCase() || null;
    const destinationCode = input.destinationCode.trim().toUpperCase();
    const rawIssuing = input.issuingJurisdiction?.trim().toUpperCase() || null;
    const requestedRuleId = input.ruleId?.trim() || null;
    const src = state.sources.find((s) => s.sourceId === input.sourceId);

    if (!VALID_DEST_CODE_RE.test(destinationCode)) {
      throw new Error(`Invalid destination code "${input.destinationCode}".`);
    }

    const resBundle = this.getResidenceBundleWithOverrides(state);
    const docBundle = this.getDocumentBundleWithOverrides(state);

    // Cross-layer ruleId collision guard
    if (requestedRuleId) {
      const inRes = resBundle.rules.some((r) => r.ruleId === requestedRuleId);
      const inDoc = docBundle.rules.some((r) => r.ruleId === requestedRuleId);
      if (layer === 'passport' && (inRes || inDoc)) {
        throw new Error(
          `Rule "${requestedRuleId}" belongs to Layer ${inRes ? '2 (residence)' : '3 (third_country_visa)'}, not Layer 1 (passport).`
        );
      }
      if (layer === 'residence' && inDoc) {
        throw new Error(
          `Rule "${requestedRuleId}" belongs to Layer 3 (third_country_visa), not Layer 2 (residence).`
        );
      }
      if (layer === 'third_country_visa' && inRes) {
        throw new Error(
          `Rule "${requestedRuleId}" belongs to Layer 2 (residence), not Layer 3 (third_country_visa).`
        );
      }
    }

    let resolvedPassportCode: string | null = null;
    let resolvedIssuingJurisdiction: string | null = rawIssuing;
    let resolvedRuleId: string | null = requestedRuleId;
    let existingStatus: VisaCategory = 'unknown';

    if (layer === 'passport') {
      if (!rawPassport || !VALID_PASSPORT_CODE_RE.test(rawPassport)) {
        throw new Error('Layer 1 (passport) updates require a valid 2-letter passportCode.');
      }
      resolvedPassportCode = rawPassport;
      const bundle = this.getPassportBundleWithOverrides(rawPassport, state);
      const existingRule = bundle?.rules.find((r) => r.destinationCode === destinationCode);
      if (requestedRuleId && existingRule && existingRule.ruleId !== requestedRuleId) {
        throw new Error(
          `Rule "${requestedRuleId}" does not match passport corridor ${rawPassport}->${destinationCode} (${existingRule.ruleId}).`
        );
      }
      resolvedRuleId = requestedRuleId ?? existingRule?.ruleId ?? null;
      existingStatus = existingRule?.category ?? 'unknown';
    } else if (layer === 'residence') {
      if (!VALID_PASSPORT_CODE_RE.test(destinationCode)) {
        throw new Error('Layer 2 (residence) destinationCode must be a valid 2-letter territory code.');
      }
      const existingResRule =
        (requestedRuleId
          ? resBundle.rules.find((r) => r.ruleId === requestedRuleId)
          : undefined) ??
        (rawIssuing
          ? resBundle.rules.find(
              (r) =>
                r.issuingJurisdiction === rawIssuing && r.destinationCode === destinationCode
            )
          : undefined);

      if (
        existingResRule &&
        rawIssuing &&
        existingResRule.issuingJurisdiction !== rawIssuing
      ) {
        throw new Error(
          `Residence rule "${existingResRule.ruleId}" belongs to issuing jurisdiction "${existingResRule.issuingJurisdiction}", not "${rawIssuing}".`
        );
      }
      if (existingResRule && existingResRule.destinationCode !== destinationCode) {
        throw new Error(
          `Residence rule "${existingResRule.ruleId}" targets "${existingResRule.destinationCode}", not "${destinationCode}".`
        );
      }

      resolvedIssuingJurisdiction = rawIssuing ?? existingResRule?.issuingJurisdiction ?? null;
      if (!resolvedIssuingJurisdiction || !VALID_PASSPORT_CODE_RE.test(resolvedIssuingJurisdiction)) {
        throw new Error(
          'Layer 2 (residence) updates require a valid 2-letter issuingJurisdiction or existing residence ruleId.'
        );
      }
      resolvedRuleId =
        requestedRuleId ??
        existingResRule?.ruleId ??
        `res_official_${resolvedIssuingJurisdiction}_${destinationCode}`;
      existingStatus = existingResRule?.category ?? 'unknown';
    } else {
      if (!VALID_PASSPORT_CODE_RE.test(destinationCode)) {
        throw new Error(
          'Layer 3 (third_country_visa) destinationCode must be a valid 2-letter territory code.'
        );
      }
      const existingDocRule =
        (requestedRuleId
          ? docBundle.rules.find((r) => r.ruleId === requestedRuleId)
          : undefined) ??
        docBundle.rules.find(
          (r) =>
            r.destinationCode === destinationCode &&
            (!rawIssuing || r.acceptedIssuingJurisdictions.includes(rawIssuing))
        );

      if (existingDocRule && existingDocRule.destinationCode !== destinationCode) {
        throw new Error(
          `Document rule "${existingDocRule.ruleId}" targets "${existingDocRule.destinationCode}", not "${destinationCode}".`
        );
      }

      const normalizedAcceptedIssuers = input.acceptedIssuingJurisdictions
        ?.map((j) => j.trim().toUpperCase())
        .filter((j) => VALID_PASSPORT_CODE_RE.test(j));

      const effectiveIssuingList =
        normalizedAcceptedIssuers && normalizedAcceptedIssuers.length > 0
          ? normalizedAcceptedIssuers
          : rawIssuing && VALID_PASSPORT_CODE_RE.test(rawIssuing)
            ? [rawIssuing]
            : existingDocRule?.acceptedIssuingJurisdictions ?? [];

      if (effectiveIssuingList.length === 0) {
        throw new Error(
          'Layer 3 (third_country_visa) updates require acceptedIssuingJurisdictions, issuingJurisdiction, or an existing document ruleId.'
        );
      }

      resolvedIssuingJurisdiction = rawIssuing ?? effectiveIssuingList[0] ?? null;
      resolvedRuleId =
        requestedRuleId ??
        existingDocRule?.ruleId ??
        `doc_official_${effectiveIssuingList[0]}_${destinationCode}`;
      existingStatus = existingDocRule?.category ?? 'unknown';
    }

    const targetLabel =
      layer === 'passport'
        ? `${resolvedPassportCode}->${destinationCode}`
        : `[${layer}] ${resolvedIssuingJurisdiction ?? resolvedRuleId}->${destinationCode}`;

    const update: PendingRuleUpdate = {
      updateId: `upd_${layer}_${resolvedPassportCode ?? resolvedIssuingJurisdiction ?? 'ALL'}_${destinationCode}_${Date.now()}`,
      layer,
      ruleId: resolvedRuleId,
      passportCode: resolvedPassportCode,
      issuingJurisdiction: resolvedIssuingJurisdiction,
      destinationCode,
      detectedAt: new Date().toISOString(),
      sourceId: input.sourceId,
      sourceUrl: src?.url ?? 'https://www.mea.gov.in/VFFIN.htm',
      classification:
        input.classification ??
        (layer === 'residence'
          ? 'residence_condition_change'
          : layer === 'third_country_visa'
            ? 'third_country_visa_recognition_change'
            : 'possible_eligibility_change'),
      previousCategory: existingStatus,
      proposedCategory: input.proposedCategory,
      proposedMaxStayDays: input.proposedMaxStayDays,
      proposedConditions: input.proposedConditions,
      proposedNotes: input.proposedNotes,
      evidenceSummary: input.evidenceSummary,
      contentHash: src?.contentHash ?? null,
      normalizedContentHash: src?.normalizedContentHash ?? null,
      status: input.initialStatus ?? 'pending_validation',
      ...(input.acceptedPermitTypes ? { acceptedPermitTypes: input.acceptedPermitTypes } : {}),
      ...(input.requiredStatusCategories !== undefined
        ? { requiredStatusCategories: input.requiredStatusCategories }
        : {}),
      ...(input.recognizedResidenceCategory !== undefined
        ? { recognizedResidenceCategory: input.recognizedResidenceCategory }
        : {}),
      ...(input.minPermitValidityDays !== undefined
        ? { minPermitValidityDays: input.minPermitValidityDays }
        : {}),
      ...(input.minPermitValidityNotes !== undefined
        ? { minPermitValidityNotes: input.minPermitValidityNotes }
        : {}),
      ...(input.acceptedDocumentCategories
        ? { acceptedDocumentCategories: input.acceptedDocumentCategories }
        : {}),
      ...(input.acceptedIssuingJurisdictions
        ? {
            acceptedIssuingJurisdictions: input.acceptedIssuingJurisdictions.map((j) =>
              j.trim().toUpperCase()
            ),
          }
        : {}),
      ...(input.recognizedDocumentCategory !== undefined
        ? { recognizedDocumentCategory: input.recognizedDocumentCategory }
        : {}),
      ...(input.requiredEntryAllowances !== undefined
        ? { requiredEntryAllowances: input.requiredEntryAllowances }
        : {}),
      ...(input.requiresPreviouslyUsed !== undefined
        ? { requiresPreviouslyUsed: input.requiresPreviouslyUsed }
        : {}),
      ...(input.disallowsTransitOnly !== undefined
        ? { disallowsTransitOnly: input.disallowsTransitOnly }
        : {}),
      ...(input.requiresPhysicalDocument !== undefined
        ? { requiresPhysicalDocument: input.requiresPhysicalDocument }
        : {}),
      ...(input.minDocumentValidityDays !== undefined
        ? { minDocumentValidityDays: input.minDocumentValidityDays }
        : {}),
      ...(input.minDocumentValidityNotes !== undefined
        ? { minDocumentValidityNotes: input.minDocumentValidityNotes }
        : {}),
      ...(input.requiredResidenceJurisdictions !== undefined
        ? { requiredResidenceJurisdictions: input.requiredResidenceJurisdictions }
        : {}),
      ...(input.citizenshipScope ? { citizenshipScope: input.citizenshipScope } : {}),
      ...(input.applicableCitizenships !== undefined
        ? { applicableCitizenships: input.applicableCitizenships }
        : {}),
      ...(input.excludedCitizenships !== undefined
        ? { excludedCitizenships: input.excludedCitizenships }
        : {}),
    };

    update.impactSummary = this.computeImpactWithState(state, update);
    state.manifest.pendingUpdates.unshift(update);
    this.appendAudit(state, {
      action: 'update',
      actor,
      passportCode: resolvedPassportCode,
      destinationCode,
      sourceId: input.sourceId,
      ruleId: update.ruleId,
      summary: `Queued candidate update ${targetLabel} (${update.previousCategory} -> ${update.proposedCategory}) pending official approval.`,
    });
    this.saveState(state);
    return update;
  }

  public transitionUpdateStatus(
    updateId: string,
    nextStatus: 'pending_review' | 'under_verification' | 'deferred',
    actor: string,
    notes?: string
  ): PendingRuleUpdate {
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    if (
      pending.status === 'published' ||
      pending.status === 'rejected' ||
      pending.status === 'superseded'
    ) {
      throw new Error(`Cannot transition finalized update "${updateId}" (${pending.status}).`);
    }

    const prevStatus = pending.status;
    pending.status = nextStatus;
    pending.reviewedBy = actor;
    pending.reviewedAt = new Date().toISOString();
    if (notes) pending.reviewNotes = notes;
    if (nextStatus === 'deferred') {
      pending.deferReason = notes ?? 'Deferred for additional official confirmation.';
    }

    this.appendAudit(state, {
      action: nextStatus === 'deferred' ? 'defer' : 'transition',
      actor,
      passportCode: pending.passportCode,
      destinationCode: pending.destinationCode,
      sourceId: pending.sourceId,
      ruleId: pending.ruleId ?? null,
      summary: `Transitioned ${pending.passportCode}->${pending.destinationCode} update ${prevStatus} -> ${nextStatus}${notes ? `: ${notes}` : '.'}`,
    });
    this.saveState(state);
    return pending;
  }

  public calculateUpdateImpact(updateId: string): UpdateImpactAnalysis {
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    const impact = this.computeImpactWithState(state, pending);
    pending.impactSummary = impact;
    this.saveState(state);
    return impact;
  }

  public previewDraftImpact(draft: {
    layer?: GovernanceLayer;
    ruleId?: string | null;
    passportCode?: string | null;
    issuingJurisdiction?: string | null;
    destinationCode: string;
    proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
    proposedMaxStayDays: number | null;
  }): UpdateImpactAnalysis {
    const state = this.loadState();
    return this.computeImpactWithState(state, {
      updateId: null,
      layer: draft.layer ?? 'passport',
      ruleId: draft.ruleId ?? null,
      passportCode: draft.passportCode?.trim().toUpperCase() || null,
      issuingJurisdiction: draft.issuingJurisdiction?.trim().toUpperCase() || null,
      destinationCode: draft.destinationCode.trim().toUpperCase(),
      proposedCategory: draft.proposedCategory,
      proposedMaxStayDays: draft.proposedMaxStayDays,
    });
  }

  private computeImpactWithState(
    state: GovernanceState,
    item: {
      updateId?: string | null;
      layer?: GovernanceLayer;
      ruleId?: string | null;
      passportCode: string | null;
      issuingJurisdiction?: string | null;
      destinationCode: string;
      proposedCategory: VisaCategory;
      proposedMaxStayDays: number | null;
    }
  ): UpdateImpactAnalysis {
    const layer: GovernanceLayer = item.layer ?? 'passport';
    const dest = item.destinationCode.trim().toUpperCase();
    const resBundle = this.getResidenceBundleWithOverrides(state);
    const docBundle = this.getDocumentBundleWithOverrides(state);

    const affectedResRules = resBundle.rules.filter((r) => r.destinationCode === dest);
    const affectedDocRules = docBundle.rules.filter((r) => r.destinationCode === dest);

    const affectedResidenceProfiles = Array.from(
      new Set(affectedResRules.map((r) => `${r.issuingJurisdiction}: ${r.recognizedResidenceCategory}`))
    );
    const affectedThirdCountryVisaProfiles = Array.from(
      new Set(affectedDocRules.map((r) => r.recognizedDocumentCategory))
    );

    const affectedPathways = new Set<GovernanceLayer>([layer]);
    if (affectedResidenceProfiles.length > 0) affectedPathways.add('residence');
    if (affectedThirdCountryVisaProfiles.length > 0) affectedPathways.add('third_country_visa');

    let oldClassification: VisaCategory | 'none' = 'none';
    let oldMaxStayDays: number | null = null;
    let oldConfidence: PassportRuleRecord['confidenceStatus'] | 'missing' = 'missing';
    let affectedPassports: string[] = item.passportCode ? [item.passportCode] : [];

    if (layer === 'passport') {
      if (item.passportCode) {
        const bundle = this.getPassportBundleWithOverrides(item.passportCode, state);
        const existing = bundle?.rules.find((r) => r.destinationCode === dest);
        if (existing) {
          oldClassification = existing.category;
          oldMaxStayDays = existing.maxStayDays;
          oldConfidence = existing.confidenceStatus;
        } else {
          oldClassification = 'unknown';
        }
      }
    } else if (layer === 'residence') {
      const existing = affectedResRules.find(
        (r) =>
          (item.ruleId && r.ruleId === item.ruleId) ||
          (item.issuingJurisdiction && r.issuingJurisdiction === item.issuingJurisdiction)
      );
      if (existing) {
        oldClassification = existing.category;
        oldMaxStayDays = existing.maxStayDays;
        oldConfidence = existing.confidenceStatus;
      }
      const catalog = this.loadCatalog().filter((c) => c.isSelectablePassport).map((c) => c.countryCode);
      affectedPassports = existing?.citizenshipScope === 'listed_only' && existing.applicableCitizenships
        ? existing.applicableCitizenships
        : catalog;
    } else {
      const existing = affectedDocRules.find(
        (r) =>
          (item.ruleId && r.ruleId === item.ruleId) ||
          (item.issuingJurisdiction &&
            r.acceptedIssuingJurisdictions.includes(item.issuingJurisdiction))
      );
      if (existing) {
        oldClassification = existing.category;
        oldMaxStayDays = existing.maxStayDays;
        oldConfidence = existing.confidenceStatus;
      }
      const catalog = this.loadCatalog().filter((c) => c.isSelectablePassport).map((c) => c.countryCode);
      affectedPassports = existing?.citizenshipScope === 'listed_only' && existing.applicableCitizenships
        ? existing.applicableCitizenships
        : catalog;
    }

    const deltas: Partial<Record<VisaCategory, number>> = {};
    const proposedConfidence: PassportRuleRecord['confidenceStatus'] =
      item.proposedCategory === 'unknown' ? 'unverified' : 'verified_official';
    if (oldClassification !== 'none' && oldClassification !== item.proposedCategory) {
      deltas[oldClassification] = -affectedPassports.length;
      deltas[item.proposedCategory] = affectedPassports.length;
    }

    const notes: string[] = [];
    if (oldClassification !== item.proposedCategory) {
      notes.push(
        `Changes ${dest} (${layer}) classification from "${oldClassification}" to "${item.proposedCategory}" across ${affectedPassports.length} passport(s).`
      );
    } else {
      notes.push(`Category remains "${item.proposedCategory}"; updates stay duration, conditions, or verification evidence.`);
    }
    if (affectedResidenceProfiles.length > 0 || affectedThirdCountryVisaProfiles.length > 0) {
      notes.push(
        `Destination ${dest} also participates in ${affectedResidenceProfiles.length} residence rule(s) and ${affectedThirdCountryVisaProfiles.length} third-country visa rule(s); CombinedEligibilityResolver will re-evaluate precedence.`
      );
    }
    if (
      Object.keys(state.ruleOverrides).length > 0 ||
      Object.keys(state.residenceOverrides ?? {}).length > 0 ||
      Object.keys(state.documentOverrides ?? {}).length > 0
    ) {
      notes.push('Requires CombinedEligibilityResolver and layer engine cache invalidation upon publication.');
    }

    return {
      updateId: item.updateId ?? null,
      layer,
      destinationCode: dest,
      affectedPassports: affectedPassports.slice(0, 50),
      affectedPassportCount: affectedPassports.length,
      affectedResidenceProfiles,
      affectedThirdCountryVisaProfiles,
      affectedEligibilityPathways: [...affectedPathways],
      oldClassification,
      proposedClassification: item.proposedCategory,
      oldMaxStayDays,
      proposedMaxStayDays: item.proposedMaxStayDays,
      oldConfidenceStatus: oldConfidence,
      proposedConfidenceStatus: proposedConfidence,
      estimatedCounterDeltas: deltas,
      requiresCacheInvalidation: true,
      calculatedAt: new Date().toISOString(),
      notes,
    };
  }

  public approvePendingUpdate(
    updateId: string,
    actor: string,
    reviewNotes?: string,
    options: { publishNow?: boolean } = {}
  ): {
    versionId: string;
    status: RuleApprovalWorkflowStatus;
    rule?: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord;
    update: PendingRuleUpdate;
  } {
    const publishNow = options.publishNow ?? true;
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    if (
      pending.status === 'published' ||
      pending.status === 'rejected' ||
      pending.status === 'superseded'
    ) {
      throw new Error(`Update "${updateId}" is already ${pending.status}.`);
    }

    const source = state.sources.find((s) => s.sourceId === pending.sourceId);
    if (!source || source.tier > 2) {
      state.manifest.failedPublicationCount = (state.manifest.failedPublicationCount ?? 0) + 1;
      this.appendAudit(state, {
        action: 'publication_failure',
        actor,
        passportCode: pending.passportCode,
        destinationCode: pending.destinationCode,
        sourceId: pending.sourceId,
        summary: `Blocked approval of ${pending.passportCode ?? pending.issuingJurisdiction ?? pending.layer}->${pending.destinationCode}: Tier 1/2 authoritative source required.`,
      });
      this.saveState(state);
      throw new Error(
        'Cannot approve update as verified_official without an authoritative Tier 1 or Tier 2 source.'
      );
    }

    const layer: GovernanceLayer = pending.layer ?? 'passport';
    if (
      (layer === 'residence' || layer === 'third_country_visa') &&
      pending.proposedCategory !== 'unknown' &&
      source.sourceType !== 'official_gov' &&
      source.sourceType !== 'official_embassy'
    ) {
      state.manifest.failedPublicationCount = (state.manifest.failedPublicationCount ?? 0) + 1;
      this.appendAudit(state, {
        action: 'publication_failure',
        actor,
        passportCode: pending.passportCode,
        destinationCode: pending.destinationCode,
        sourceId: pending.sourceId,
        summary: `Blocked approval of ${layer} update ${pending.destinationCode}: verified Layer 2/3 rules require official_gov or official_embassy source.`,
      });
      this.saveState(state);
      throw new Error(
        `Cannot approve verified_official ${layer} rule without an official_gov or official_embassy source.`
      );
    }

    pending.impactSummary = this.computeImpactWithState(state, pending);
    pending.approvedBy = actor;
    pending.approvedAt = new Date().toISOString();
    pending.reviewedBy = actor;
    pending.reviewedAt = pending.approvedAt;
    pending.reviewNotes = reviewNotes ?? pending.reviewNotes ?? 'Verified against official source.';

    if (!publishNow) {
      pending.status = 'approved';
      this.appendAudit(state, {
        action: 'approve',
        actor,
        passportCode: pending.passportCode,
        destinationCode: pending.destinationCode,
        sourceId: source.sourceId,
        ruleId: pending.ruleId ?? null,
        summary: `Approved [${layer}] ${pending.passportCode ?? pending.issuingJurisdiction ?? 'ALL'}->${pending.destinationCode} (${pending.previousCategory} -> ${pending.proposedCategory}); staged for publication.`,
      });
      this.saveState(state);
      return {
        versionId: state.manifest.currentVersion,
        status: 'approved',
        update: pending,
      };
    }

    return this.executePublish(state, pending, source, actor, reviewNotes);
  }

  public publishPendingUpdate(
    updateId: string,
    actor: string,
    reviewNotes?: string
  ): {
    versionId: string;
    status: RuleApprovalWorkflowStatus;
    rule?: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord;
    update: PendingRuleUpdate;
  } {
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    if (pending.status !== 'approved') {
      throw new Error(`Update "${updateId}" must be explicitly approved before publication (current status: ${pending.status}).`);
    }
    const source = state.sources.find((s) => s.sourceId === pending.sourceId);
    if (!source || source.tier > 2) {
      throw new Error('Cannot publish without an authoritative Tier 1 or Tier 2 source.');
    }
    return this.executePublish(state, pending, source, actor, reviewNotes);
  }

  private executePublish(
    state: GovernanceState,
    pending: PendingRuleUpdate,
    source: SourceRegistryRecord,
    actor: string,
    reviewNotes?: string
  ): {
    versionId: string;
    status: RuleApprovalWorkflowStatus;
    rule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord;
    update: PendingRuleUpdate;
  } {
    const layer: GovernanceLayer = pending.layer ?? 'passport';
    const today = new Date().toISOString().slice(0, 10);
    const prevVersion = state.manifest.currentVersion;
    const newVersion = bumpPatchVersion(prevVersion);
    const history = (state.manifest.ruleVersionHistory ??= []);

    let ruleId: string;
    let approvedRule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord;
    let existingRuleSnapshot: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord | undefined;
    let targetSummaryLabel: string;
    let passportCodesUpdated: string[] = [];

    if (layer === 'passport') {
      if (!pending.passportCode || !VALID_PASSPORT_CODE_RE.test(pending.passportCode)) {
        throw new Error('Layer 1 passport update requires a valid passportCode.');
      }
      const bundle = this.getPassportBundleWithOverrides(pending.passportCode, state);
      const existingRule = bundle?.rules.find((r) => r.destinationCode === pending.destinationCode);
      existingRuleSnapshot = existingRule;
      const pairKey = `${pending.passportCode}:${pending.destinationCode}`;
      ruleId =
        existingRule?.ruleId ??
        pending.ruleId ??
        `rule_official_${pending.passportCode}_${pending.destinationCode}`;
      targetSummaryLabel = pairKey;
      passportCodesUpdated = [pending.passportCode];

      const publishedPassportRule: PassportRuleRecord = {
        ruleId,
        passportCode: pending.passportCode,
        destinationCode: pending.destinationCode,
        rawRequirement: existingRule?.rawRequirement ?? pending.proposedCategory,
        proposedCategory: pending.proposedCategory,
        category: pending.proposedCategory,
        maxStayDays: pending.proposedMaxStayDays,
        stayPeriodNotes:
          pending.proposedMaxStayDays !== null
            ? `${pending.proposedMaxStayDays} days (admin-verified update)`
            : existingRule?.stayPeriodNotes ?? null,
        confidenceStatus:
          pending.proposedCategory === 'unknown' ? 'unverified' : 'verified_official',
        conditions: pending.proposedConditions,
        sources: [
          {
            sourceId: source.sourceId,
            authorityName: source.authorityName,
            sourceType: source.sourceType,
            url: source.url,
            retrievedAt: today,
          },
          ...(existingRule?.sources.filter((s) => s.sourceId !== source.sourceId) ?? []),
        ],
        effectiveFrom: today,
        effectiveUntil: existingRule?.effectiveUntil ?? null,
        lastVerifiedAt: today,
        lastChangedAt: today,
        datasetVersion: newVersion,
        provenance: {
          tier: source.tier,
          provider: source.authorityName,
          methodology: `Admin-approved update (${actor})`,
          license: source.license,
        },
        verificationCycleDays: existingRule?.verificationCycleDays ?? 7,
        recognizedThirdCountryBenefits: existingRule?.recognizedThirdCountryBenefits ?? [],
        residenceExemptions: existingRule?.residenceExemptions ?? [],
        notes: pending.proposedNotes ?? reviewNotes ?? existingRule?.notes ?? null,
      };
      state.ruleOverrides[pairKey] = publishedPassportRule;
      approvedRule = publishedPassportRule;
    } else if (layer === 'residence') {
      if (
        pending.proposedCategory !== 'unknown' &&
        source.sourceType !== 'official_gov' &&
        source.sourceType !== 'official_embassy'
      ) {
        throw new Error(
          'verified_official residence rules require an official_gov or official_embassy source.'
        );
      }
      const resBundle = this.getResidenceBundleWithOverrides(state);
      const existingRule =
        (pending.ruleId
          ? resBundle.rules.find((r) => r.ruleId === pending.ruleId)
          : undefined) ??
        resBundle.rules.find(
          (r) =>
            r.destinationCode === pending.destinationCode &&
            (!pending.issuingJurisdiction ||
              r.issuingJurisdiction === pending.issuingJurisdiction)
        );
      existingRuleSnapshot = existingRule;

      const issuingJurisdiction =
        pending.issuingJurisdiction ?? existingRule?.issuingJurisdiction ?? null;
      if (!issuingJurisdiction || !VALID_PASSPORT_CODE_RE.test(issuingJurisdiction)) {
        throw new Error('Residence rule publication requires a valid issuingJurisdiction.');
      }
      ruleId =
        existingRule?.ruleId ??
        pending.ruleId ??
        `res_official_${issuingJurisdiction}_${pending.destinationCode}`;
      targetSummaryLabel = `${issuingJurisdiction}->${pending.destinationCode} (${ruleId})`;

      const publishedResRule = validateResidenceRuleRecord({
        ruleId,
        issuingJurisdiction,
        destinationCode: pending.destinationCode,
        acceptedPermitTypes:
          pending.acceptedPermitTypes && pending.acceptedPermitTypes.length > 0
            ? pending.acceptedPermitTypes
            : existingRule?.acceptedPermitTypes ?? [
                'ordinary_residence',
                'permanent_residence',
              ],
        requiredStatusCategories:
          pending.requiredStatusCategories !== undefined
            ? pending.requiredStatusCategories
            : existingRule?.requiredStatusCategories ?? null,
        recognizedResidenceCategory:
          pending.recognizedResidenceCategory ??
          existingRule?.recognizedResidenceCategory ??
          `${issuingJurisdiction} Legal Residence`,
        citizenshipScope:
          pending.citizenshipScope ?? existingRule?.citizenshipScope ?? 'all_except_excluded',
        applicableCitizenships:
          pending.applicableCitizenships !== undefined
            ? pending.applicableCitizenships
            : existingRule?.applicableCitizenships ?? null,
        excludedCitizenships:
          pending.excludedCitizenships !== undefined
            ? pending.excludedCitizenships
            : existingRule?.excludedCitizenships ?? null,
        minPermitValidityDays:
          pending.minPermitValidityDays !== undefined
            ? pending.minPermitValidityDays
            : existingRule?.minPermitValidityDays ?? null,
        minPermitValidityNotes:
          pending.minPermitValidityNotes !== undefined
            ? pending.minPermitValidityNotes
            : existingRule?.minPermitValidityNotes ?? null,
        purposeOfTravel: existingRule?.purposeOfTravel ?? 'short_term_tourism_visitor',
        category: pending.proposedCategory,
        maxStayDays: pending.proposedMaxStayDays,
        stayUnit:
          pending.proposedMaxStayDays !== null
            ? 'days'
            : existingRule?.stayUnit ?? 'unspecified',
        stayPeriodNotes:
          pending.proposedMaxStayDays !== null
            ? `${pending.proposedMaxStayDays} days (admin-verified residence rule)`
            : existingRule?.stayPeriodNotes ?? null,
        confidenceStatus:
          pending.proposedCategory === 'unknown' ? 'unverified' : 'verified_official',
        conditions: pending.proposedConditions,
        sources: [
          {
            sourceId: source.sourceId,
            authorityName: source.authorityName,
            sourceType: source.sourceType,
            url: source.url,
            retrievedAt: today,
          },
          ...(existingRule?.sources.filter((s) => s.sourceId !== source.sourceId) ?? []),
        ],
        effectiveFrom: today,
        effectiveUntil: existingRule?.effectiveUntil ?? null,
        lastVerifiedAt: today,
        lastChangedAt: today,
        datasetVersion: newVersion,
        provenance: {
          tier: source.tier,
          provider: source.authorityName,
          methodology: `Admin-approved residence update (${actor})`,
          license: source.license,
        },
        notes: pending.proposedNotes ?? reviewNotes ?? existingRule?.notes ?? null,
      });

      state.residenceOverrides = {
        ...(state.residenceOverrides ?? {}),
        [ruleId]: publishedResRule,
      };
      approvedRule = publishedResRule;
    } else {
      if (
        pending.proposedCategory !== 'unknown' &&
        source.sourceType !== 'official_gov' &&
        source.sourceType !== 'official_embassy'
      ) {
        throw new Error(
          'verified_official third_country_visa rules require an official_gov or official_embassy source.'
        );
      }
      const docBundle = this.getDocumentBundleWithOverrides(state);
      const existingRule =
        (pending.ruleId
          ? docBundle.rules.find((r) => r.ruleId === pending.ruleId)
          : undefined) ??
        docBundle.rules.find(
          (r) =>
            r.destinationCode === pending.destinationCode &&
            (!pending.issuingJurisdiction ||
              r.acceptedIssuingJurisdictions.includes(pending.issuingJurisdiction))
        );
      existingRuleSnapshot = existingRule;

      const acceptedIssuingJurisdictions =
        pending.acceptedIssuingJurisdictions && pending.acceptedIssuingJurisdictions.length > 0
          ? pending.acceptedIssuingJurisdictions
          : pending.issuingJurisdiction
            ? [pending.issuingJurisdiction]
            : existingRule?.acceptedIssuingJurisdictions ?? [];
      if (acceptedIssuingJurisdictions.length === 0) {
        throw new Error(
          'Third-country visa rule publication requires acceptedIssuingJurisdictions.'
        );
      }

      ruleId =
        existingRule?.ruleId ??
        pending.ruleId ??
        `doc_official_${acceptedIssuingJurisdictions[0]}_${pending.destinationCode}`;
      targetSummaryLabel = `${acceptedIssuingJurisdictions.join('/') }->${pending.destinationCode} (${ruleId})`;

      const acceptedDocumentCategories =
        pending.acceptedDocumentCategories && pending.acceptedDocumentCategories.length > 0
          ? pending.acceptedDocumentCategories
          : existingRule?.acceptedDocumentCategories ??
            inferDocCategoriesFromJurisdictions(acceptedIssuingJurisdictions);

      const publishedDocRule = validateDocumentRuleRecord({
        ruleId,
        destinationCode: pending.destinationCode,
        acceptedDocumentCategories,
        recognizedVisaSubcategories: existingRule?.recognizedVisaSubcategories ?? undefined,
        acceptedIssuingJurisdictions,
        recognizedDocumentCategory:
          pending.recognizedDocumentCategory ??
          existingRule?.recognizedDocumentCategory ??
          `Valid Visa / Permit (${acceptedIssuingJurisdictions.join('/')})`,
        citizenshipScope:
          pending.citizenshipScope ?? existingRule?.citizenshipScope ?? 'all_except_excluded',
        applicableCitizenships:
          pending.applicableCitizenships !== undefined
            ? pending.applicableCitizenships
            : existingRule?.applicableCitizenships ?? null,
        excludedCitizenships:
          pending.excludedCitizenships !== undefined
            ? pending.excludedCitizenships
            : existingRule?.excludedCitizenships ?? null,
        requiredEntryAllowances:
          pending.requiredEntryAllowances !== undefined
            ? pending.requiredEntryAllowances
            : existingRule?.requiredEntryAllowances ?? null,
        requiresPreviouslyUsed:
          pending.requiresPreviouslyUsed ?? existingRule?.requiresPreviouslyUsed ?? false,
        disallowsTransitOnly:
          pending.disallowsTransitOnly ?? existingRule?.disallowsTransitOnly ?? true,
        requiresPhysicalDocument:
          pending.requiresPhysicalDocument ?? existingRule?.requiresPhysicalDocument ?? false,
        requiresValidAtArrival: existingRule?.requiresValidAtArrival ?? true,
        minDocumentValidityDays:
          pending.minDocumentValidityDays !== undefined
            ? pending.minDocumentValidityDays
            : existingRule?.minDocumentValidityDays ?? null,
        minDocumentValidityNotes:
          pending.minDocumentValidityNotes !== undefined
            ? pending.minDocumentValidityNotes
            : existingRule?.minDocumentValidityNotes ?? null,
        requiredResidenceJurisdictions:
          pending.requiredResidenceJurisdictions !== undefined
            ? pending.requiredResidenceJurisdictions
            : existingRule?.requiredResidenceJurisdictions ?? null,
        purposeOfTravel: existingRule?.purposeOfTravel ?? 'short_term_tourism_visitor',
        category: pending.proposedCategory,
        maxStayDays: pending.proposedMaxStayDays,
        stayUnit:
          pending.proposedMaxStayDays !== null
            ? 'days'
            : existingRule?.stayUnit ?? 'unspecified',
        stayPeriodNotes:
          pending.proposedMaxStayDays !== null
            ? `${pending.proposedMaxStayDays} days (admin-verified third-country visa rule)`
            : existingRule?.stayPeriodNotes ?? null,
        confidenceStatus:
          pending.proposedCategory === 'unknown' ? 'unverified' : 'verified_official',
        conditions: pending.proposedConditions,
        sources: [
          {
            sourceId: source.sourceId,
            authorityName: source.authorityName,
            sourceType: source.sourceType,
            url: source.url,
            retrievedAt: today,
          },
          ...(existingRule?.sources.filter((s) => s.sourceId !== source.sourceId) ?? []),
        ],
        effectiveFrom: today,
        effectiveUntil: existingRule?.effectiveUntil ?? null,
        lastVerifiedAt: today,
        lastChangedAt: today,
        datasetVersion: newVersion,
        provenance: {
          tier: source.tier,
          provider: source.authorityName,
          methodology: `Admin-approved third-country visa update (${actor})`,
          license: source.license,
        },
        notes: pending.proposedNotes ?? reviewNotes ?? existingRule?.notes ?? null,
      });

      state.documentOverrides = {
        ...(state.documentOverrides ?? {}),
        [ruleId]: publishedDocRule,
      };
      approvedRule = publishedDocRule;
    }

    // Ensure baseline historical v1 version exists before overwriting with new immutable version
    const existingVersionsForRule = history.filter((v) => v.ruleId === ruleId);
    if (existingVersionsForRule.length === 0 && existingRuleSnapshot) {
      const baseV1Ref = `rv_${ruleId}_v1`;
      history.push({
        ruleVersionId: baseV1Ref,
        ruleId,
        layer,
        passportCode:
          layer === 'passport' ? (existingRuleSnapshot as PassportRuleRecord).passportCode : null,
        issuingJurisdiction:
          layer === 'residence'
            ? (existingRuleSnapshot as ResidenceRuleRecord).issuingJurisdiction
            : layer === 'third_country_visa'
              ? (existingRuleSnapshot as DocumentRuleRecord).acceptedIssuingJurisdictions[0] ?? null
              : null,
        destinationCode: existingRuleSnapshot.destinationCode,
        versionNumber: 1,
        previousVersionRef: null,
        newVersionRef: null,
        datasetVersionId: prevVersion,
        sourceEvidence: existingRuleSnapshot.sources,
        effectiveDate: existingRuleSnapshot.effectiveFrom,
        retrievalDate:
          existingRuleSnapshot.sources[0]?.retrievedAt ?? existingRuleSnapshot.effectiveFrom,
        verificationDate: existingRuleSnapshot.lastVerifiedAt,
        changeDescription: `Initial ${layer} baseline snapshot prior to governance update.`,
        approvalStatus: 'superseded',
        approvingAuthority: existingRuleSnapshot.provenance?.provider ?? 'Baseline Pipeline',
        reasonForModification: 'Preserved baseline record prior to update',
        createdAt: new Date().toISOString(),
        ruleSnapshot: existingRuleSnapshot,
      });
    }

    const priorActive = history
      .filter(
        (v) =>
          v.ruleId === ruleId &&
          (v.approvalStatus === 'published' || v.approvalStatus === 'approved')
      )
      .sort((a, b) => b.versionNumber - a.versionNumber)[0];

    const latestVersionNum = history
      .filter((v) => v.ruleId === ruleId)
      .reduce((max, v) => Math.max(max, v.versionNumber), 0);

    const nextVersionNum = latestVersionNum + 1;
    const newRuleVersionRef = `rv_${ruleId}_v${nextVersionNum}`;

    if (priorActive) {
      priorActive.approvalStatus = 'superseded';
      priorActive.newVersionRef = newRuleVersionRef;
    } else if (existingVersionsForRule.length === 1 && existingVersionsForRule[0]) {
      existingVersionsForRule[0].newVersionRef = newRuleVersionRef;
    }

    const newImmutableVersion: ImmutableRuleVersionRecord = {
      ruleVersionId: newRuleVersionRef,
      ruleId,
      layer,
      passportCode: layer === 'passport' ? pending.passportCode : null,
      issuingJurisdiction:
        layer === 'residence'
          ? (approvedRule as ResidenceRuleRecord).issuingJurisdiction
          : layer === 'third_country_visa'
            ? (approvedRule as DocumentRuleRecord).acceptedIssuingJurisdictions[0] ?? null
            : null,
      destinationCode: pending.destinationCode,
      versionNumber: nextVersionNum,
      previousVersionRef:
        priorActive?.ruleVersionId ?? existingVersionsForRule[0]?.ruleVersionId ?? null,
      newVersionRef: null,
      datasetVersionId: newVersion,
      sourceEvidence: approvedRule.sources,
      effectiveDate: today,
      retrievalDate: today,
      verificationDate: today,
      changeDescription: `[${layer}] ${pending.previousCategory} -> ${approvedRule.category}${approvedRule.maxStayDays ? ` (${approvedRule.maxStayDays}d)` : ''}`,
      approvalStatus: 'published',
      approvingAuthority: actor,
      reasonForModification: pending.evidenceSummary,
      createdAt: new Date().toISOString(),
      ruleSnapshot: approvedRule,
    };
    history.push(newImmutableVersion);

    // Supersede only older open updates for the SAME layer and corridor/ruleId
    for (const other of state.manifest.pendingUpdates) {
      if (other.updateId === pending.updateId || !REVIEWABLE_STATUSES.has(other.status)) {
        continue;
      }
      const otherLayer: GovernanceLayer = other.layer ?? 'passport';
      if (otherLayer !== layer) continue;
      const sameTarget =
        layer === 'passport'
          ? other.passportCode === pending.passportCode &&
            other.destinationCode === pending.destinationCode
          : (other.ruleId && other.ruleId === ruleId) ||
            (other.destinationCode === pending.destinationCode &&
              other.issuingJurisdiction === pending.issuingJurisdiction);
      if (sameTarget) {
        other.status = 'superseded';
      }
    }

    pending.ruleId = ruleId;
    pending.status = 'published';
    pending.approvedBy = pending.approvedBy ?? actor;
    pending.approvedAt = pending.approvedAt ?? new Date().toISOString();
    pending.publishedBy = actor;
    pending.publishedAt = new Date().toISOString();
    pending.publishedVersionId = newVersion;
    pending.reviewedBy = actor;
    pending.reviewedAt = pending.publishedAt;
    pending.reviewNotes = reviewNotes ?? pending.reviewNotes ?? 'Verified against official source.';

    const idxSummary = this.getIndexSummary() as {
      totalRules?: number;
      confidenceSummary?: { verified_official?: number };
    };
    const snapshot: RuleVersionSnapshot = {
      versionId: newVersion,
      createdAt: new Date().toISOString(),
      author: actor,
      summary: `Approved & published [${layer}] ${targetSummaryLabel}: ${pending.previousCategory} -> ${approvedRule.category} (${source.authorityName})`,
      totalRules: idxSummary.totalRules ?? 40990,
      verifiedCount:
        (idxSummary.confidenceSummary?.verified_official ?? 39700) +
        Object.keys(state.ruleOverrides).length +
        Object.keys(state.residenceOverrides ?? {}).length +
        Object.keys(state.documentOverrides ?? {}).length,
      passportCodesUpdated,
      ruleOverrides: { ...state.ruleOverrides },
      residenceOverrides: { ...(state.residenceOverrides ?? {}) },
      documentOverrides: { ...(state.documentOverrides ?? {}) },
    };

    state.manifest.snapshots.push(snapshot);
    state.manifest.currentVersion = newVersion;
    this.appendAudit(state, {
      action: 'approve',
      actor,
      passportCode: layer === 'passport' ? pending.passportCode : null,
      destinationCode: pending.destinationCode,
      sourceId: source.sourceId,
      previousVersionId: prevVersion,
      newVersionId: newVersion,
      ruleId,
      summary: snapshot.summary,
    });
    this.appendAudit(state, {
      action: 'publish',
      actor,
      passportCode: layer === 'passport' ? pending.passportCode : null,
      destinationCode: pending.destinationCode,
      sourceId: source.sourceId,
      previousVersionId: prevVersion,
      newVersionId: newVersion,
      ruleId,
      summary: `Published immutable ${layer} rule version ${newRuleVersionRef} under dataset ${newVersion}.`,
    });
    this.saveState(state);

    if (this.publishListeners.size > 0) {
      const eventPayload: PublishedGovernanceRuleEvent = {
        sourceVersionRef: newRuleVersionRef,
        ruleId,
        layer,
        passportCode: newImmutableVersion.passportCode ?? null,
        issuingJurisdiction: newImmutableVersion.issuingJurisdiction ?? null,
        destinationCode: pending.destinationCode,
        previousCategory: pending.previousCategory ?? null,
        newCategory: approvedRule.category,
        previousMaxStayDays: (pending as any).previousMaxStayDays ?? null,
        newMaxStayDays: approvedRule.maxStayDays ?? null,
        datasetVersionId: newVersion,
        verificationDate: today,
        effectiveDate: approvedRule.effectiveFrom ?? today,
        sourceAuthority: source.authorityName,
        sourceUrl: source.url,
        changeSummary: newImmutableVersion.changeDescription,
        publishedAt: newImmutableVersion.createdAt,
      };
      for (const listener of this.publishListeners) {
        try {
          const p = Promise.resolve(listener(eventPayload))
            .catch((err) => {
              console.error('[GovernancePublishListener] Error:', err);
            })
            .finally(() => {
              this.pendingPublishPromises.delete(p);
            });
          this.pendingPublishPromises.add(p);
        } catch (err) {
          console.error('[GovernancePublishListener] Sync error:', err);
        }
      }
    }

    return {
      versionId: newVersion,
      status: 'published',
      rule: approvedRule,
      update: pending,
    };
  }

  public rejectPendingUpdate(updateId: string, actor: string, reviewNotes: string): PendingRuleUpdate {
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    pending.status = 'rejected';
    pending.reviewedBy = actor;
    pending.reviewedAt = new Date().toISOString();
    pending.reviewNotes = reviewNotes || 'Rejected unverified or inaccurate extraction.';
    this.appendAudit(state, {
      action: 'reject',
      actor,
      passportCode: pending.passportCode,
      destinationCode: pending.destinationCode,
      sourceId: pending.sourceId,
      ruleId: pending.ruleId ?? null,
      summary: `Rejected candidate update ${pending.passportCode}->${pending.destinationCode}: ${pending.reviewNotes}`,
    });
    this.saveState(state);
    return pending;
  }

  public setSourceStatus(
    sourceId: string,
    status: SourceHealthStatus,
    actor: string,
    reason?: string
  ): SourceRegistryRecord {
    const state = this.loadState();
    const src = state.sources.find((s) => s.sourceId === sourceId);
    if (!src) {
      throw new Error(`Source "${sourceId}" not found.`);
    }
    const prevStatus = src.status;
    src.status = status;
    src.monitoringStatus =
      status === 'unavailable'
        ? 'unavailable_backoff'
        : status === 'rate_limited'
          ? 'rate_limited_backoff'
          : 'scheduled_active';
    src.lastCheckedAt = new Date().toISOString().slice(0, 10);
    src.lastError = status === 'unavailable' ? (reason ?? 'Marked unavailable by administrator.') : null;
    this.appendAudit(state, {
      action: 'source_status',
      actor,
      sourceId,
      summary: `Source ${src.authorityName} status changed ${prevStatus} -> ${status}${reason ? ` (${reason})` : ''}.`,
    });
    this.saveState(state);
    return src;
  }

  public requestReverification(
    passportCode: string,
    destinationCode: string,
    actor: string,
    reason?: string
  ): RuleChangeAuditEntry {
    const state = this.loadState();
    const p = passportCode.trim().toUpperCase();
    const d = destinationCode.trim().toUpperCase();
    const entry = this.appendAudit(state, {
      action: 'reverify_request',
      actor,
      passportCode: p,
      destinationCode: d,
      summary: `Requested re-verification for ${p}->${d}${reason ? `: ${reason}` : '.'}`,
    });
    this.saveState(state);
    return entry;
  }

  public getRuleVersionHistory(ruleId?: string): ImmutableRuleVersionRecord[] {
    const state = this.loadState();
    const history = state.manifest.ruleVersionHistory ?? [];
    if (!ruleId) return [...history].reverse();
    return history
      .filter((v) => v.ruleId === ruleId)
      .sort((a, b) => b.versionNumber - a.versionNumber);
  }

  public compareRuleVersions(
    ruleId: string,
    fromRuleVersionId: string,
    toRuleVersionId: string
  ): RuleVersionComparison {
    const state = this.loadState();
    const history = state.manifest.ruleVersionHistory ?? [];
    const fromVersion = history.find(
      (v) => v.ruleId === ruleId && v.ruleVersionId === fromRuleVersionId
    );
    const toVersion = history.find(
      (v) => v.ruleId === ruleId && v.ruleVersionId === toRuleVersionId
    );
    if (!fromVersion || !toVersion) {
      throw new Error(`Rule versions not found for ${ruleId}.`);
    }

    const a = fromVersion.ruleSnapshot;
    const b = toVersion.ruleSnapshot;
    const fields: RuleVersionDiffField[] = [
      makeDiffField('category', a.category, b.category),
      makeDiffField('confidenceStatus', a.confidenceStatus, b.confidenceStatus),
      makeDiffField('maxStayDays', a.maxStayDays ?? 'unspecified', b.maxStayDays ?? 'unspecified'),
      makeDiffField('conditions', a.conditions.join('; ') || 'none', b.conditions.join('; ') || 'none'),
      makeDiffField('effectiveFrom', a.effectiveFrom, b.effectiveFrom),
      makeDiffField('effectiveUntil', a.effectiveUntil ?? 'open', b.effectiveUntil ?? 'open'),
      makeDiffField('lastVerifiedAt', a.lastVerifiedAt ?? 'never', b.lastVerifiedAt ?? 'never'),
      makeDiffField('sources', a.sources.map((s) => s.authorityName).join(', '), b.sources.map((s) => s.authorityName).join(', ')),
      makeDiffField('notes', a.notes ?? 'none', b.notes ?? 'none'),
    ];

    return {
      ruleId,
      fromVersion,
      toVersion,
      fields,
    };
  }

  public rollbackToVersion(versionId: string, actor: string): RuleVersionSnapshot {
    const state = this.loadState();
    const target = state.manifest.snapshots.find((s) => s.versionId === versionId);
    if (!target) {
      throw new Error(`Version snapshot "${versionId}" not found.`);
    }
    const prevVersion = state.manifest.currentVersion;
    const prevPassportOverrides = { ...state.ruleOverrides };
    const prevResidenceOverrides = { ...(state.residenceOverrides ?? {}) };
    const prevDocumentOverrides = { ...(state.documentOverrides ?? {}) };

    state.ruleOverrides = target.ruleOverrides ? { ...target.ruleOverrides } : {};
    state.residenceOverrides = target.residenceOverrides ? { ...target.residenceOverrides } : {};
    state.documentOverrides = target.documentOverrides ? { ...target.documentOverrides } : {};

    const rollbackVersion = bumpPatchVersion(prevVersion);
    const history = (state.manifest.ruleVersionHistory ??= []);
    const nowIso = new Date().toISOString();

    for (const v of history) {
      if (v.approvalStatus === 'published') {
        v.approvalStatus = 'superseded';
      }
    }

    const recordRolledBackVersion = (
      layer: GovernanceLayer,
      rolledRule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord,
      reasonNote: string
    ) => {
      const prevMax = history
        .filter((h) => h.ruleId === rolledRule.ruleId)
        .reduce((max, h) => Math.max(max, h.versionNumber), 0);
      history.push({
        ruleVersionId: `rv_${rolledRule.ruleId}_v${prevMax + 1}`,
        ruleId: rolledRule.ruleId,
        layer,
        passportCode:
          layer === 'passport' ? (rolledRule as PassportRuleRecord).passportCode : null,
        issuingJurisdiction:
          layer === 'residence'
            ? (rolledRule as ResidenceRuleRecord).issuingJurisdiction
            : layer === 'third_country_visa'
              ? (rolledRule as DocumentRuleRecord).acceptedIssuingJurisdictions[0] ?? null
              : null,
        destinationCode: rolledRule.destinationCode,
        versionNumber: prevMax + 1,
        previousVersionRef: `dataset:${prevVersion}`,
        newVersionRef: null,
        datasetVersionId: rollbackVersion,
        sourceEvidence: rolledRule.sources,
        effectiveDate: rolledRule.effectiveFrom,
        retrievalDate: nowIso.slice(0, 10),
        verificationDate: rolledRule.lastVerifiedAt,
        changeDescription: reasonNote,
        approvalStatus: 'rolled_back',
        approvingAuthority: actor,
        reasonForModification: `Rollback from ${prevVersion} to ${target.versionId}`,
        createdAt: nowIso,
        ruleSnapshot: rolledRule,
      });
    };

    for (const rolledRule of Object.values(state.ruleOverrides)) {
      recordRolledBackVersion(
        'passport',
        rolledRule,
        `Restored passport override via dataset rollback to ${target.versionId}`
      );
    }
    for (const rolledRes of Object.values(state.residenceOverrides)) {
      recordRolledBackVersion(
        'residence',
        rolledRes,
        `Restored residence override via dataset rollback to ${target.versionId}`
      );
    }
    for (const rolledDoc of Object.values(state.documentOverrides)) {
      recordRolledBackVersion(
        'third_country_visa',
        rolledDoc,
        `Restored third-country visa override via dataset rollback to ${target.versionId}`
      );
    }

    // Record baseline restoration entries for residence/document rules whose overrides were removed by rollback
    const resBaselineBundle = this.getResidenceBundleWithOverrides({
      ...state,
      residenceOverrides: {},
    });
    for (const removedId of Object.keys(prevResidenceOverrides)) {
      if (!state.residenceOverrides[removedId]) {
        const baseline = resBaselineBundle.rules.find((r) => r.ruleId === removedId);
        if (baseline) {
          recordRolledBackVersion(
            'residence',
            baseline,
            `Reverted residence rule to baseline via rollback to ${target.versionId}`
          );
        }
      }
    }
    const docBaselineBundle = this.getDocumentBundleWithOverrides({
      ...state,
      documentOverrides: {},
    });
    for (const removedId of Object.keys(prevDocumentOverrides)) {
      if (!state.documentOverrides[removedId]) {
        const baseline = docBaselineBundle.rules.find((r) => r.ruleId === removedId);
        if (baseline) {
          recordRolledBackVersion(
            'third_country_visa',
            baseline,
            `Reverted third-country visa rule to baseline via rollback to ${target.versionId}`
          );
        }
      }
    }
    for (const [pairKey] of Object.entries(prevPassportOverrides)) {
      if (!state.ruleOverrides[pairKey]) {
        const [pCode, dCode] = pairKey.split(':');
        if (pCode && dCode) {
          const baseBundle = this.getPassportBundleWithOverrides(pCode, {
            ...state,
            ruleOverrides: {},
          });
          const baseline = baseBundle?.rules.find((r) => r.destinationCode === dCode);
          if (baseline) {
            recordRolledBackVersion(
              'passport',
              baseline,
              `Reverted passport rule to baseline via rollback to ${target.versionId}`
            );
          }
        }
      }
    }

    const newSnapshot: RuleVersionSnapshot = {
      versionId: rollbackVersion,
      createdAt: nowIso,
      author: actor,
      summary: `Rolled back rule state from ${prevVersion} to snapshot ${target.versionId}.`,
      totalRules: target.totalRules,
      verifiedCount: target.verifiedCount,
      passportCodesUpdated: target.passportCodesUpdated,
      ruleOverrides: { ...state.ruleOverrides },
      residenceOverrides: { ...state.residenceOverrides },
      documentOverrides: { ...state.documentOverrides },
    };
    state.manifest.snapshots.push(newSnapshot);
    state.manifest.currentVersion = rollbackVersion;
    this.appendAudit(state, {
      action: 'rollback',
      actor,
      previousVersionId: prevVersion,
      newVersionId: rollbackVersion,
      summary: newSnapshot.summary,
    });
    this.saveState(state);
    return newSnapshot;
  }

  public getCoverageDashboard(): GlobalCoverageDashboard {
    const state = this.loadState();
    const catalog = this.loadCatalog();
    const selectablePassports = catalog.filter((c) => c.isSelectablePassport);
    const mapDestinations = catalog.filter((c) => c.countryCode !== 'AQ');
    const today = new Date().toISOString().slice(0, 10);

    // Layer 1 (Passport) metrics — reading baseline bundles + active overrides
    let pTotal = 0;
    let pVerified = 0;
    let pSecondary = 0;
    let pPartial = 0;
    let pUnknown = 0;
    let pConditional = 0;
    let pConflicting = 0;
    let pExpired = 0;
    let pUnverified = 0;
    const pDests = new Set<string>();

    for (const p of selectablePassports) {
      const bundle = this.getPassportBundleWithOverrides(p.countryCode, state);
      if (!bundle) continue;
      for (const r of bundle.rules) {
        pTotal += 1;
        pDests.add(r.destinationCode);
        if (r.confidenceStatus === 'verified_official') pVerified += 1;
        if (r.confidenceStatus === 'secondary_source_only') pSecondary += 1;
        if (r.confidenceStatus === 'partially_verified') pPartial += 1;
        if (r.confidenceStatus === 'conflicting') pConflicting += 1;
        if (r.confidenceStatus === 'unverified') pUnverified += 1;
        if (r.confidenceStatus === 'expired' || (r.effectiveUntil && r.effectiveUntil < today)) {
          pExpired += 1;
        }
        if (r.category === 'unknown' || r.confidenceStatus !== 'verified_official') {
          pUnknown += 1;
        }
        if (r.conditions.length > 0 || Boolean(r.entryConditions)) {
          pConditional += 1;
        }
      }
    }

    const passportLayer: LayerCoverageMetrics = {
      layer: 'passport',
      layerLabel: 'Layer 1 — Passport Eligibility Rules',
      totalRules: pTotal,
      officiallyVerifiedRules: pVerified,
      secondarySourceOnlyRules: pSecondary,
      partiallyVerifiedRules: pPartial,
      unknownRules: pUnknown,
      conditionalRules: pConditional,
      conflictingRules: pConflicting,
      expiredRules: pExpired,
      unverifiedRules: pUnverified,
      jurisdictionsCovered: selectablePassports.length,
      destinationsCovered: pDests.size,
      denominatorCount: selectablePassports.length * (mapDestinations.length - 1),
      denominatorExplanation: `${selectablePassports.length} selectable passports × ${mapDestinations.length - 1} cross-border destinations = ${selectablePassports.length * (mapDestinations.length - 1)} cross-border pairs (+${selectablePassports.length} home corridors).`,
    };

    // Layer 2 (Residence) metrics
    const resBundle = this.getResidenceBundleWithOverrides(state);
    const resIssuers = new Set<string>();
    const resDests = new Set<string>();
    let rVerified = 0;
    let rSecondary = 0;
    let rPartial = 0;
    let rUnknown = 0;
    let rConditional = 0;
    let rConflicting = 0;
    let rExpired = 0;
    let rUnverified = 0;
    for (const r of resBundle.rules) {
      resIssuers.add(r.issuingJurisdiction);
      resDests.add(r.destinationCode);
      if (r.confidenceStatus === 'verified_official') rVerified += 1;
      if (r.confidenceStatus === 'secondary_source_only') rSecondary += 1;
      if (r.confidenceStatus === 'partially_verified') rPartial += 1;
      if (r.confidenceStatus === 'conflicting') rConflicting += 1;
      if (r.confidenceStatus === 'unverified') rUnverified += 1;
      if (r.confidenceStatus === 'expired' || (r.effectiveUntil && r.effectiveUntil < today)) {
        rExpired += 1;
      }
      if (r.category === 'unknown' || r.confidenceStatus !== 'verified_official') {
        rUnknown += 1;
      }
      if (
        r.conditions.length > 0 ||
        (r.minPermitValidityDays ?? 0) > 0 ||
        Boolean(r.requiredStatusCategories)
      ) {
        rConditional += 1;
      }
    }

    const residenceLayer: LayerCoverageMetrics = {
      layer: 'residence',
      layerLabel: 'Layer 2 — Legal Residence Exemption Rules',
      totalRules: resBundle.rules.length,
      officiallyVerifiedRules: rVerified,
      secondarySourceOnlyRules: rSecondary,
      partiallyVerifiedRules: rPartial,
      unknownRules: rUnknown,
      conditionalRules: rConditional,
      conflictingRules: rConflicting,
      expiredRules: rExpired,
      unverifiedRules: rUnverified,
      jurisdictionsCovered: resIssuers.size,
      destinationsCovered: resDests.size,
      denominatorCount: resBundle.rules.length,
      denominatorExplanation: `${resBundle.rules.length} explicit residence-exemption rules covering ${resIssuers.size} issuing jurisdictions and ${resDests.size} destination jurisdictions (not blended into passport coverage).`,
    };

    // Layer 3 (Third-Country Visa) metrics
    const docBundle = this.getDocumentBundleWithOverrides(state);
    const docIssuers = new Set<string>();
    const docDests = new Set<string>();
    let dVerified = 0;
    let dSecondary = 0;
    let dPartial = 0;
    let dUnknown = 0;
    let dConditional = 0;
    let dConflicting = 0;
    let dExpired = 0;
    let dUnverified = 0;
    for (const d of docBundle.rules) {
      for (const iss of d.acceptedIssuingJurisdictions) docIssuers.add(iss);
      docDests.add(d.destinationCode);
      if (d.confidenceStatus === 'verified_official') dVerified += 1;
      if (d.confidenceStatus === 'secondary_source_only') dSecondary += 1;
      if (d.confidenceStatus === 'partially_verified') dPartial += 1;
      if (d.confidenceStatus === 'conflicting') dConflicting += 1;
      if (d.confidenceStatus === 'unverified') dUnverified += 1;
      if (d.confidenceStatus === 'expired' || (d.effectiveUntil && d.effectiveUntil < today)) {
        dExpired += 1;
      }
      if (d.category === 'unknown' || d.confidenceStatus !== 'verified_official') {
        dUnknown += 1;
      }
      if (
        d.conditions.length > 0 ||
        d.requiresPreviouslyUsed ||
        Boolean(d.requiredEntryAllowances) ||
        (d.minDocumentValidityDays ?? 0) > 0
      ) {
        dConditional += 1;
      }
    }

    const thirdCountryVisaLayer: LayerCoverageMetrics = {
      layer: 'third_country_visa',
      layerLabel: 'Layer 3 — Third-Country Visa Recognition Rules',
      totalRules: docBundle.rules.length,
      officiallyVerifiedRules: dVerified,
      secondarySourceOnlyRules: dSecondary,
      partiallyVerifiedRules: dPartial,
      unknownRules: dUnknown,
      conditionalRules: dConditional,
      conflictingRules: dConflicting,
      expiredRules: dExpired,
      unverifiedRules: dUnverified,
      jurisdictionsCovered: docIssuers.size,
      destinationsCovered: docDests.size,
      denominatorCount: docBundle.rules.length,
      denominatorExplanation: `${docBundle.rules.length} verified third-country document rules across ${docDests.size} destination jurisdictions and ${docIssuers.size} accepted issuing jurisdictions.`,
    };

    const rulesPendingReview = state.manifest.pendingUpdates.filter((u) =>
      REVIEWABLE_STATUSES.has(u.status)
    ).length;

    const sourcesSuccessfullyMonitored = state.sources.filter(
      (s) => s.status === 'active' && s.failureCount === 0
    ).length;
    const sourcesBaselined = state.sources.filter(
      (s) => Boolean(s.contentHash && s.normalizedContentHash)
    ).length;
    const sourcesRequiringAttention = state.sources.filter(
      (s) =>
        s.status !== 'active' ||
        s.failureCount > 0 ||
        Boolean(s.knownAccessRestrictions) ||
        s.monitoringStatus === 'robots_restricted'
    ).length;

    return {
      generatedAt: new Date().toISOString(),
      datasetVersion: state.manifest.currentVersion,
      totalSupportedPassports: selectablePassports.length,
      totalDestinations: mapDestinations.length,
      destinationRegistryNote: `${mapDestinations.length} canonical map destinations excluding Antarctica (AQ).`,
      passportLayer,
      residenceLayer,
      thirdCountryVisaLayer,
      rulesPendingReview,
      sourcesTotal: state.sources.length,
      sourcesSuccessfullyMonitored,
      sourcesBaselined,
      sourcesRequiringAttention,
      lastSuccessfulDataRefresh:
        state.manifest.lastSuccessfulRefreshAt ?? state.manifest.lastScheduledCheckAt,
      lastScheduledCheckAt: state.manifest.lastScheduledCheckAt,
      nextScheduledCheckAt: state.manifest.nextScheduledCheckAt ?? null,
      schedulerRuntimeStatus:
        state.manifest.schedulerRuntimeStatus ?? 'manual_or_external_cron_required',
    };
  }

  public computeMonitoringAlerts(
    config: Partial<AlertPriorityConfig> = {},
    evaluationDate: string = new Date().toISOString().slice(0, 10)
  ): MonitoringAlert[] {
    const cfg: AlertPriorityConfig = { ...DEFAULT_ALERT_CONFIG, ...config };
    const state = this.loadState();
    const alerts: MonitoringAlert[] = [];
    const nowIso = new Date().toISOString();

    // 1. Official source changes queued for review
    for (const upd of state.manifest.pendingUpdates) {
      if (REVIEWABLE_STATUSES.has(upd.status)) {
        alerts.push({
          alertId: `alt_chg_${upd.updateId}`,
          type: 'official_source_changed',
          priority: upd.status === 'approved' ? 'high' : 'medium',
          title: `Pending ${upd.passportCode} -> ${upd.destinationCode} (${upd.status})`,
          message: upd.evidenceSummary,
          layer: upd.layer ?? 'passport',
          sourceId: upd.sourceId,
          destinationCode: upd.destinationCode,
          passportCode: upd.passportCode,
          ruleId: upd.ruleId ?? null,
          detectedAt: upd.detectedAt,
          actionRequired: 'Verify evidence and review impact analysis before approval/publication.',
        });
      }
    }

    // 2. Repeated source unavailability or access restriction
    for (const src of state.sources) {
      if (
        src.failureCount >= cfg.repeatedFailureThreshold ||
        src.status === 'unavailable' ||
        src.monitoringStatus === 'robots_restricted'
      ) {
        alerts.push({
          alertId: `alt_src_${src.sourceId}`,
          type: 'source_unavailable_repeated',
          priority: src.failureCount >= cfg.repeatedFailureThreshold ? 'high' : 'medium',
          title: `Source unavailable: ${src.authorityName}`,
          message:
            src.lastError ??
            `Monitoring check reported ${src.status} (${src.failureCount} failures). Existing verified rules remain intact.`,
          sourceId: src.sourceId,
          detectedAt: src.lastCheckedAt ?? nowIso,
          actionRequired: 'Inspect source URL or verify alternate official ministry portal.',
        });
      }
    }

    // 3 & 4 & 5 & 6. Passport rules approaching expiry, expired, conflicting, or missing evidence
    const catalog = this.loadCatalog().filter((c) => c.isSelectablePassport);
    const expiryCutoff = addDaysIso(evaluationDate, cfg.expiryWarningDays);
    for (const c of catalog) {
      const bundle = this.getPassportBundleWithOverrides(c.countryCode, state);
      if (!bundle) continue;
      for (const r of bundle.rules) {
        if (r.confidenceStatus === 'conflicting') {
          alerts.push({
            alertId: `alt_conf_${r.ruleId}`,
            type: 'conflicting_official_sources',
            priority: 'critical',
            title: `Conflicting sources: ${r.passportCode} -> ${r.destinationCode}`,
            message: r.notes ?? 'Conflicting official advisories; destination held as Unknown.',
            layer: 'passport',
            passportCode: r.passportCode,
            destinationCode: r.destinationCode,
            ruleId: r.ruleId,
            detectedAt: r.lastVerifiedAt ?? nowIso,
            actionRequired: 'Reconcile contradictory official citations.',
          });
        } else if (
          r.confidenceStatus === 'expired' ||
          (r.effectiveUntil && r.effectiveUntil < evaluationDate)
        ) {
          alerts.push({
            alertId: `alt_exp_${r.ruleId}`,
            type: 'rule_expired',
            priority: 'high',
            title: `Expired rule: ${r.passportCode} -> ${r.destinationCode}`,
            message: `Rule effectiveUntil (${r.effectiveUntil ?? 'expired'}) has passed.`,
            layer: 'passport',
            passportCode: r.passportCode,
            destinationCode: r.destinationCode,
            ruleId: r.ruleId,
            detectedAt: r.effectiveUntil ?? nowIso,
            actionRequired: 'Re-verify current policy from Tier 1 source.',
          });
        } else if (r.effectiveUntil && r.effectiveUntil <= expiryCutoff) {
          alerts.push({
            alertId: `alt_soon_${r.ruleId}`,
            type: 'rule_approaching_expiry',
            priority: 'medium',
            title: `Approaching expiry: ${r.passportCode} -> ${r.destinationCode}`,
            message: `Rule expires on ${r.effectiveUntil} (within ${cfg.expiryWarningDays} days).`,
            layer: 'passport',
            passportCode: r.passportCode,
            destinationCode: r.destinationCode,
            ruleId: r.ruleId,
            detectedAt: r.effectiveUntil,
            actionRequired: 'Verify renewal or successor circular before expiry.',
          });
        }

        if (r.confidenceStatus === 'verified_official' && r.sources.length === 0) {
          alerts.push({
            alertId: `alt_misev_${r.ruleId}`,
            type: 'rule_missing_evidence',
            priority: 'critical',
            title: `Missing evidence on verified rule: ${r.passportCode} -> ${r.destinationCode}`,
            message: 'Rule is marked verified_official without an attached source reference.',
            layer: 'passport',
            passportCode: r.passportCode,
            destinationCode: r.destinationCode,
            ruleId: r.ruleId,
            detectedAt: nowIso,
            actionRequired: 'Attach authoritative Tier 1/2 evidence or downgrade confidence.',
          });
        }
      }
    }

    // 7. Failed scheduled refresh or failed publication
    if ((state.manifest.failedRefreshCount ?? 0) > 0) {
      alerts.push({
        alertId: 'alt_failed_refresh',
        type: 'failed_scheduled_refresh',
        priority: 'medium',
        title: `Failed source checks recorded (${state.manifest.failedRefreshCount})`,
        message: 'One or more automated source retrieval attempts failed; active rules were preserved.',
        detectedAt: state.manifest.lastScheduledCheckAt ?? nowIso,
        actionRequired: 'Review unavailable sources and retry scheduled verification.',
      });
    }
    if ((state.manifest.failedPublicationCount ?? 0) > 0) {
      alerts.push({
        alertId: 'alt_failed_publication',
        type: 'failed_publication',
        priority: 'high',
        title: `Blocked or failed publication attempts (${state.manifest.failedPublicationCount})`,
        message: 'One or more publication attempts failed validation or source-tier checks.',
        detectedAt: nowIso,
        actionRequired: 'Inspect audit trail for blocked publication reasons.',
      });
    }

    // 8. Significant coverage delta between latest two snapshots
    const snaps = state.manifest.snapshots;
    if (snaps.length >= 2) {
      const prev = snaps[snaps.length - 2];
      const curr = snaps[snaps.length - 1];
      const delta = curr.verifiedCount - prev.verifiedCount;
      if (Math.abs(delta) >= cfg.significantCoverageDeltaRules) {
        alerts.push({
          alertId: `alt_cov_${curr.versionId}`,
          type: 'significant_coverage_change',
          priority: 'low',
          title: `Significant verified coverage shift (${delta >= 0 ? `+${delta}` : delta})`,
          message: `Snapshot ${curr.versionId} changed verified count from ${prev.verifiedCount} to ${curr.verifiedCount}.`,
          detectedAt: curr.createdAt,
          actionRequired: 'Confirm release notes match expected official import scope.',
        });
      }
    }

    const priorityWeight: Record<MonitoringAlert['priority'], number> = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1,
    };
    return alerts.sort((a, b) => priorityWeight[b.priority] - priorityWeight[a.priority]);
  }

  private loadCatalog(): Array<{ countryCode: string; isSelectablePassport: boolean }> {
    if (!this.baselineCatalogCache) {
      this.baselineCatalogCache = fs.existsSync(this.catalogPath)
        ? (JSON.parse(fs.readFileSync(this.catalogPath, 'utf8')) as Array<{
            countryCode: string;
            isSelectablePassport: boolean;
          }>)
        : [];
    }
    return this.baselineCatalogCache;
  }

  private recordChangeDetection(state: GovernanceState, detection: SourceChangeDetectionRecord): void {
    const list = (state.manifest.changeDetections ??= []);
    list.unshift(detection);
    if (list.length > 200) {
      state.manifest.changeDetections = list.slice(0, 200);
    }
  }

  private appendAudit(
    state: GovernanceState,
    partial: Omit<RuleChangeAuditEntry, 'auditId' | 'timestamp'>
  ): RuleChangeAuditEntry {
    const entry: RuleChangeAuditEntry = {
      auditId: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...partial,
    };
    state.manifest.auditHistory.unshift(entry);
    if (state.manifest.auditHistory.length > 500) {
      state.manifest.auditHistory = state.manifest.auditHistory.slice(0, 500);
    }
    return entry;
  }

  private buildApprovedHostsSet(state: GovernanceState): Set<string> {
    const hosts = new Set<string>();
    for (const s of state.sources) {
      if (s.tier <= 2) {
        try {
          hosts.add(normalizeHostname(new URL(s.url).hostname));
        } catch {
          // ignore malformed URL
        }
      }
    }
    return hosts;
  }

  private async fetchSourceWithRetry(
    url: string,
    maxRetries: number,
    state?: GovernanceState
  ): Promise<{
    ok: boolean;
    httpStatus: number | null;
    contentType: string | null;
    rawBody: string | null;
    contentHash: string | null;
    error: string | null;
  }> {
    const approvedHosts = state ? this.buildApprovedHostsSet(state) : undefined;
    let lastHttpStatus: number | null = null;
    let lastError = 'Unknown network failure';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const result = await safeFetchOfficialUrl(url, {
        timeoutMs: 5000,
        maxRedirects: 3,
        maxResponseBytes: 2 * 1024 * 1024,
        approvedHosts,
        customFetcher: this.customFetcherProvided ? this.fetcher : undefined,
        dnsLookup: this.dnsLookup,
      });

      if (result.ok && result.rawBody !== null) {
        const contentHash = crypto.createHash('sha256').update(result.rawBody).digest('hex');
        return {
          ok: true,
          httpStatus: result.httpStatus,
          contentType: result.contentType,
          rawBody: result.rawBody,
          contentHash,
          error: null,
        };
      }

      lastHttpStatus = result.httpStatus;
      lastError = result.error ?? 'Unknown network failure';

      // Never retry SSRF blocks or deterministic 4xx client rejections
      if (lastError.startsWith('SSRF') || (lastHttpStatus !== null && lastHttpStatus >= 400 && lastHttpStatus < 500)) {
        break;
      }

      if (attempt < maxRetries && (lastHttpStatus === null || lastHttpStatus >= 500)) {
        continue;
      }
      break;
    }

    return {
      ok: false,
      httpStatus: lastHttpStatus,
      contentType: null,
      rawBody: null,
      contentHash: null,
      error: lastError,
    };
  }
}

function inferDocCategoriesFromJurisdictions(
  jurisdictions: readonly string[]
): AdditionalDocumentCategory[] {
  const categories = new Set<AdditionalDocumentCategory>();
  for (const j of jurisdictions) {
    if (j === 'US') categories.add('us_visa');
    else if (j === 'GB') categories.add('uk_visa');
    else if (j === 'EU') categories.add('schengen_visa');
    else if (j === 'CA') categories.add('canadian_visa');
    else if (j === 'AU') categories.add('australian_visa');
    else categories.add('national_visa');
  }
  return categories.size > 0 ? [...categories] : ['national_visa'];
}

function parseRobotsTxtPolicy(rawRobots: string): {
  disallowedPaths: string[];
  crawlDelayMs: number;
} {
  const lines = rawRobots.split(/\r?\n/);
  let currentMatch = false;
  const disallowedPaths: string[] = [];
  let crawlDelayMs = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      const ua = value.toLowerCase();
      currentMatch = ua === '*' || ua.includes('globalvisaeligibilitymonitor');
    } else if (currentMatch && directive === 'disallow') {
      if (value && value !== '') {
        disallowedPaths.push(value);
      }
    } else if (currentMatch && directive === 'crawl-delay') {
      const sec = Number(value);
      if (Number.isFinite(sec) && sec > 0) {
        crawlDelayMs = Math.max(crawlDelayMs, Math.round(sec * 1000));
      }
    }
  }

  return {
    disallowedPaths: Array.from(new Set(disallowedPaths)),
    crawlDelayMs,
  };
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bumpPatchVersion(version: string): string {
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) return `v2.6.${Date.now() % 1000}`;
  return `v${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

function makeDiffField(
  field: string,
  beforeVal: string | number,
  afterVal: string | number
): RuleVersionDiffField {
  const before = String(beforeVal);
  const after = String(afterVal);
  return {
    field,
    before,
    after,
    changed: before !== after,
  };
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
