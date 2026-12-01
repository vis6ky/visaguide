import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DatasetGovernanceManifest,
  PassportRuleBundle,
  PassportRuleRecord,
  PendingRuleUpdate,
  RuleChangeAuditEntry,
  RuleVersionSnapshot,
  SourceHealthStatus,
  SourceRegistryBundle,
  SourceRegistryRecord,
  UpdateCadence,
  VisaCategory,
} from '../src/engine/types.ts';

export interface GovernanceState {
  manifest: DatasetGovernanceManifest;
  sources: SourceRegistryRecord[];
  ruleOverrides: Record<string, PassportRuleRecord>;
}

export interface AdminAuthRecord {
  saltHex: string;
  hashHex: string;
  claimedAt: string;
}

export interface GovernanceStoreOptions {
  rootDir?: string;
  governanceFilePath?: string;
  authFilePath?: string;
  fetcher?: typeof fetch;
}

const VALID_PASSPORT_CODE_RE = /^[A-Z]{2}$/;
const VALID_DEST_CODE_RE = /^[A-Z]{2}(-[A-Z0-9]{2,4})?$/;

export function isSafeOfficialHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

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

export class VisaGovernanceStore {
  private readonly rootDir: string;
  private readonly passportsDir: string;
  private readonly baselineVersionsPath: string;
  private readonly baselineSourcesPath: string;
  private readonly governanceFilePath: string;
  private readonly authFilePath: string;
  private readonly fetcher: typeof fetch;
  private readonly sessions = new Map<string, { expiresAt: number; actor: string }>();
  private readonly sourceRefreshTimestamps = new Map<string, number>();

  constructor(options: GovernanceStoreOptions = {}) {
    this.rootDir = path.resolve(options.rootDir ?? process.cwd());
    this.passportsDir = path.resolve(this.rootDir, 'public', 'data', 'rules', 'passports');
    this.baselineVersionsPath = path.resolve(this.rootDir, 'public', 'data', 'rules', 'versions.json');
    this.baselineSourcesPath = path.resolve(this.rootDir, 'public', 'data', 'rules', 'sources.json');
    this.governanceFilePath = path.resolve(
      options.governanceFilePath ?? path.join(this.rootDir, 'data', 'db', 'visa-governance.json')
    );
    this.authFilePath = path.resolve(
      options.authFilePath ?? path.join(this.rootDir, 'data', 'db', 'admin-auth.json')
    );
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
  }

  private ensureDbDir(): void {
    fs.mkdirSync(path.dirname(this.governanceFilePath), { recursive: true });
    fs.mkdirSync(path.dirname(this.authFilePath), { recursive: true });
  }

  public loadState(): GovernanceState {
    if (fs.existsSync(this.governanceFilePath)) {
      return JSON.parse(fs.readFileSync(this.governanceFilePath, 'utf8')) as GovernanceState;
    }

    const versionsRaw: DatasetGovernanceManifest = fs.existsSync(this.baselineVersionsPath)
      ? (JSON.parse(fs.readFileSync(this.baselineVersionsPath, 'utf8')) as DatasetGovernanceManifest)
      : {
          schemaVersion: '1.0',
          currentVersion: 'v2.3.0',
          lastScheduledCheckAt: null,
          snapshots: [],
          pendingUpdates: [],
          auditHistory: [],
        };

    const sourcesRaw: SourceRegistryBundle = fs.existsSync(this.baselineSourcesPath)
      ? (JSON.parse(fs.readFileSync(this.baselineSourcesPath, 'utf8')) as SourceRegistryBundle)
      : { schemaVersion: '1.0', generatedAt: new Date().toISOString(), sources: [] };

    const initial: GovernanceState = {
      manifest: versionsRaw,
      sources: sourcesRaw.sources,
      ruleOverrides: {},
    };
    this.saveState(initial);
    return initial;
  }

  private saveState(state: GovernanceState): void {
    this.ensureDbDir();
    fs.writeFileSync(this.governanceFilePath, JSON.stringify(state, null, 2));
  }

  public getAuthStatus(): { envConfigured: boolean; claimed: boolean } {
    const envToken = process.env.VISA_ADMIN_TOKEN?.trim() ?? '';
    const claimed = fs.existsSync(this.authFilePath);
    return {
      envConfigured: envToken.length > 0,
      claimed,
    };
  }

  public claimFirstAdminPasscode(passcode: string): { token: string; actor: string } {
    const status = this.getAuthStatus();
    if (status.envConfigured) {
      throw new Error('Admin token is configured via environment; first-run claim is disabled.');
    }
    if (status.claimed) {
      throw new Error('Admin passcode has already been claimed.');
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
    fs.writeFileSync(this.authFilePath, JSON.stringify(record, null, 2), { mode: 0o600 });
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

  private createSession(actor: string): { token: string; actor: string } {
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, {
      expiresAt: Date.now() + 8 * 60 * 60 * 1000,
      actor,
    });
    return { token, actor };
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

  public getPassportBundleWithOverrides(passportCode: string): PassportRuleBundle | null {
    const normalized = passportCode.trim().toUpperCase();
    if (!VALID_PASSPORT_CODE_RE.test(normalized)) {
      throw new Error(`Invalid passport code "${passportCode}"`);
    }
    const targetPath = path.resolve(this.passportsDir, `${normalized}.json`);
    if (!targetPath.startsWith(this.passportsDir + path.sep)) {
      throw new Error('Invalid passport bundle path');
    }
    if (!fs.existsSync(targetPath)) {
      return null;
    }
    const bundle = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as PassportRuleBundle;
    const state = this.loadState();
    bundle.datasetVersion = state.manifest.currentVersion;

    const mergedRules = new Map<string, PassportRuleRecord>(
      bundle.rules.map((r) => [r.destinationCode, r])
    );

    for (const [pairKey, overrideRule] of Object.entries(state.ruleOverrides)) {
      if (pairKey.startsWith(`${normalized}:`)) {
        mergedRules.set(overrideRule.destinationCode, overrideRule);
      }
    }

    bundle.rules = [...mergedRules.values()].sort((a, b) =>
      a.destinationCode.localeCompare(b.destinationCode)
    );
    return bundle;
  }

  public getIndexSummary(): Record<string, unknown> {
    const idxPath = path.resolve(this.rootDir, 'public', 'data', 'rules', 'index.json');
    return JSON.parse(fs.readFileSync(idxPath, 'utf8')) as Record<string, unknown>;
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

    const state = this.loadState();
    const pairKey = `${passportCode}:${destinationCode}`;
    const existingPending =
      state.manifest.pendingUpdates.find(
        (u) =>
          u.passportCode === passportCode &&
          u.destinationCode === destinationCode &&
          u.status === 'pending_validation'
      ) ?? null;

    const primarySourceRef = rule.sources[0];
    const sourceRec = state.sources.find((s) => s.sourceId === primarySourceRef?.sourceId);
    const cooldownMs = params.cooldownMs ?? 30_000;
    const lastCheck = this.sourceRefreshTimestamps.get(pairKey);

    if (lastCheck !== undefined && Date.now() - lastCheck < cooldownMs) {
      return {
        status: 'rate_limited',
        checkedAt: today,
        httpStatus: 429,
        message: 'Recently checked; rate limiter prevented duplicate outbound portal fetch.',
        pendingUpdate: existingPending,
      };
    }

    if (!sourceRec || !isSafeOfficialHttpsUrl(sourceRec.url)) {
      return {
        status: 'source_unavailable',
        checkedAt: today,
        httpStatus: null,
        message: 'No valid official HTTPS source is registered for automated checks.',
        pendingUpdate: existingPending,
      };
    }

    this.sourceRefreshTimestamps.set(pairKey, Date.now());
    const outcome = await this.fetchSourceWithRetry(sourceRec.url, 2);

    if (!outcome.ok) {
      sourceRec.status = 'unavailable';
      sourceRec.lastCheckedAt = today;
      sourceRec.httpStatus = outcome.httpStatus;
      sourceRec.failureCount += 1;
      sourceRec.lastError = outcome.error;
      this.appendAudit(state, {
        action: 'scheduled_check',
        actor: 'runtime-refresh',
        passportCode,
        destinationCode,
        sourceId: sourceRec.sourceId,
        summary: `Source check failed (${outcome.httpStatus ?? 'network error'}) for ${sourceRec.authorityName}; previous verified rule retained.`,
      });
      this.saveState(state);
      return {
        status: 'source_unavailable',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        message:
          'Official source could not be reached right now; previously stored rule remains intact.',
        pendingUpdate: existingPending,
      };
    }

    const previousHash = sourceRec.contentHash;
    sourceRec.status = 'active';
    sourceRec.lastCheckedAt = today;
    sourceRec.httpStatus = outcome.httpStatus;
    sourceRec.failureCount = 0;
    sourceRec.lastError = null;
    sourceRec.contentHash = outcome.contentHash;

    if (previousHash && outcome.contentHash && previousHash !== outcome.contentHash) {
      const pending: PendingRuleUpdate = existingPending ?? {
        updateId: `upd_${passportCode}_${destinationCode}_${Date.now()}`,
        passportCode,
        destinationCode,
        detectedAt: new Date().toISOString(),
        sourceId: sourceRec.sourceId,
        sourceUrl: sourceRec.url,
        previousCategory: rule.category,
        proposedCategory:
          rule.proposedCategory === 'unknown' ? 'visa_required' : (rule.proposedCategory as Exclude<VisaCategory, 'more_information_required' | 'visa_held'>),
        proposedMaxStayDays: rule.maxStayDays,
        proposedConditions: rule.conditions,
        proposedNotes: 'Content change detected on official source; awaiting human verification.',
        evidenceSummary: `Upstream hash changed (${previousHash.slice(0, 10)} -> ${outcome.contentHash.slice(0, 10)}).`,
        contentHash: outcome.contentHash,
        status: 'pending_validation',
      };
      if (!existingPending) {
        state.manifest.pendingUpdates.unshift(pending);
      }
      this.appendAudit(state, {
        action: 'scheduled_check',
        actor: 'runtime-refresh',
        passportCode,
        destinationCode,
        sourceId: sourceRec.sourceId,
        summary: `Source content change detected for ${pairKey}; queued pending validation without overwriting verified record.`,
      });
      this.saveState(state);
      return {
        status: 'update_detected_pending_validation',
        checkedAt: today,
        httpStatus: outcome.httpStatus,
        message:
          'Source change detected and queued for validation; previous verified record remains active.',
        pendingUpdate: pending,
      };
    }

    this.appendAudit(state, {
      action: 'scheduled_check',
      actor: 'runtime-refresh',
      passportCode,
      destinationCode,
      sourceId: sourceRec.sourceId,
      summary: `Checked ${sourceRec.authorityName} (HTTP ${outcome.httpStatus}); hash recorded and current rule confirmed.`,
    });
    this.saveState(state);

    return {
      status: existingPending ? 'update_detected_pending_validation' : 'unchanged_current',
      checkedAt: today,
      httpStatus: outcome.httpStatus,
      message: existingPending
        ? 'Pending validation update already queued; existing verified record retained.'
        : 'Official source reachable and unchanged.',
      pendingUpdate: existingPending,
    };
  }

  public async runScheduledBatch(cadence: UpdateCadence | 'all' = 'daily', limit = 10): Promise<{
    checkedCount: number;
    changedCount: number;
    unavailableCount: number;
    results: Array<{ sourceId: string; status: string; httpStatus: number | null }>;
  }> {
    const state = this.loadState();
    const candidates = state.sources
      .filter((s) => s.tier <= 2 && (cadence === 'all' || s.updateFrequency === cadence))
      .slice(0, limit);

    let changedCount = 0;
    let unavailableCount = 0;
    const results: Array<{ sourceId: string; status: string; httpStatus: number | null }> = [];
    const today = new Date().toISOString().slice(0, 10);

    for (const src of candidates) {
      if (!isSafeOfficialHttpsUrl(src.url)) continue;
      const out = await this.fetchSourceWithRetry(src.url, 1);
      if (!out.ok) {
        src.status = 'unavailable';
        src.lastCheckedAt = today;
        src.httpStatus = out.httpStatus;
        src.failureCount += 1;
        src.lastError = out.error;
        unavailableCount += 1;
        results.push({ sourceId: src.sourceId, status: 'unavailable', httpStatus: out.httpStatus });
      } else {
        const changed = Boolean(src.contentHash && out.contentHash && src.contentHash !== out.contentHash);
        src.status = 'active';
        src.lastCheckedAt = today;
        src.httpStatus = out.httpStatus;
        src.failureCount = 0;
        src.lastError = null;
        src.contentHash = out.contentHash;
        if (changed) changedCount += 1;
        results.push({
          sourceId: src.sourceId,
          status: changed ? 'change_detected' : 'unchanged',
          httpStatus: out.httpStatus,
        });
      }
    }

    state.manifest.lastScheduledCheckAt = new Date().toISOString();
    this.appendAudit(state, {
      action: 'scheduled_check',
      actor: 'scheduled-verifier',
      summary: `Scheduled ${cadence} check inspected ${candidates.length} Tier 1/2 sources (${changedCount} changed, ${unavailableCount} unavailable).`,
    });
    this.saveState(state);

    return {
      checkedCount: candidates.length,
      changedCount,
      unavailableCount,
      results,
    };
  }

  public submitCandidateUpdate(
    actor: string,
    input: {
      passportCode: string;
      destinationCode: string;
      sourceId: string;
      proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
      proposedMaxStayDays: number | null;
      proposedConditions: string[];
      proposedNotes: string | null;
      evidenceSummary: string;
    }
  ): PendingRuleUpdate {
    const state = this.loadState();
    const passportCode = input.passportCode.trim().toUpperCase();
    const destinationCode = input.destinationCode.trim().toUpperCase();
    const bundle = this.getPassportBundleWithOverrides(passportCode);
    const existingRule = bundle?.rules.find((r) => r.destinationCode === destinationCode);
    const src = state.sources.find((s) => s.sourceId === input.sourceId);

    const update: PendingRuleUpdate = {
      updateId: `upd_${passportCode}_${destinationCode}_${Date.now()}`,
      passportCode,
      destinationCode,
      detectedAt: new Date().toISOString(),
      sourceId: input.sourceId,
      sourceUrl: src?.url ?? 'https://www.mea.gov.in/VFFIN.htm',
      previousCategory: existingRule?.category ?? 'unknown',
      proposedCategory: input.proposedCategory,
      proposedMaxStayDays: input.proposedMaxStayDays,
      proposedConditions: input.proposedConditions,
      proposedNotes: input.proposedNotes,
      evidenceSummary: input.evidenceSummary,
      contentHash: src?.contentHash ?? null,
      status: 'pending_validation',
    };

    state.manifest.pendingUpdates.unshift(update);
    this.appendAudit(state, {
      action: 'update',
      actor,
      passportCode,
      destinationCode,
      sourceId: input.sourceId,
      summary: `Queued candidate update ${passportCode}->${destinationCode} (${update.previousCategory} -> ${update.proposedCategory}) pending official approval.`,
    });
    this.saveState(state);
    return update;
  }

  public approvePendingUpdate(
    updateId: string,
    actor: string,
    reviewNotes?: string
  ): { versionId: string; rule: PassportRuleRecord } {
    const state = this.loadState();
    const pending = state.manifest.pendingUpdates.find((u) => u.updateId === updateId);
    if (!pending) {
      throw new Error(`Pending update "${updateId}" not found.`);
    }
    if (pending.status !== 'pending_validation') {
      throw new Error(`Update "${updateId}" is already ${pending.status}.`);
    }

    const source = state.sources.find((s) => s.sourceId === pending.sourceId);
    if (!source || source.tier > 2) {
      throw new Error(
        'Cannot approve update as verified_official without an authoritative Tier 1 or Tier 2 source.'
      );
    }

    const bundle = this.getPassportBundleWithOverrides(pending.passportCode);
    const existingRule = bundle?.rules.find((r) => r.destinationCode === pending.destinationCode);
    const today = new Date().toISOString().slice(0, 10);
    const pairKey = `${pending.passportCode}:${pending.destinationCode}`;

    const approvedRule: PassportRuleRecord = {
      ruleId: existingRule?.ruleId ?? `rule_official_${pending.passportCode}_${pending.destinationCode}`,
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
      effectiveFrom: existingRule?.effectiveFrom ?? today,
      effectiveUntil: existingRule?.effectiveUntil ?? null,
      lastVerifiedAt: today,
      lastChangedAt: today,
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

    const prevVersion = state.manifest.currentVersion;
    const newVersion = bumpPatchVersion(prevVersion);
    state.ruleOverrides[pairKey] = approvedRule;

    pending.status = 'approved';
    pending.reviewedBy = actor;
    pending.reviewedAt = new Date().toISOString();
    pending.reviewNotes = reviewNotes ?? 'Verified against official source.';

    const idxSummary = this.getIndexSummary() as {
      totalRules?: number;
      confidenceSummary?: { verified_official?: number };
    };
    const snapshot: RuleVersionSnapshot = {
      versionId: newVersion,
      createdAt: new Date().toISOString(),
      author: actor,
      summary: `Approved ${pairKey}: ${pending.previousCategory} -> ${approvedRule.category} (${source.authorityName})`,
      totalRules: idxSummary.totalRules ?? 39634,
      verifiedCount: (idxSummary.confidenceSummary?.verified_official ?? 529) + Object.keys(state.ruleOverrides).length,
      passportCodesUpdated: [pending.passportCode],
      ruleOverrides: { ...state.ruleOverrides },
    };

    state.manifest.snapshots.push(snapshot);
    state.manifest.currentVersion = newVersion;
    this.appendAudit(state, {
      action: 'approve',
      actor,
      passportCode: pending.passportCode,
      destinationCode: pending.destinationCode,
      sourceId: source.sourceId,
      previousVersionId: prevVersion,
      newVersionId: newVersion,
      summary: snapshot.summary,
    });
    this.saveState(state);

    return { versionId: newVersion, rule: approvedRule };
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

  public rollbackToVersion(versionId: string, actor: string): RuleVersionSnapshot {
    const state = this.loadState();
    const target = state.manifest.snapshots.find((s) => s.versionId === versionId);
    if (!target) {
      throw new Error(`Version snapshot "${versionId}" not found.`);
    }
    const prevVersion = state.manifest.currentVersion;
    state.ruleOverrides = target.ruleOverrides ? { ...target.ruleOverrides } : {};
    const rollbackVersion = bumpPatchVersion(prevVersion);
    const newSnapshot: RuleVersionSnapshot = {
      versionId: rollbackVersion,
      createdAt: new Date().toISOString(),
      author: actor,
      summary: `Rolled back rule state from ${prevVersion} to snapshot ${target.versionId}.`,
      totalRules: target.totalRules,
      verifiedCount: target.verifiedCount,
      passportCodesUpdated: target.passportCodesUpdated,
      ruleOverrides: { ...state.ruleOverrides },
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
    if (state.manifest.auditHistory.length > 250) {
      state.manifest.auditHistory = state.manifest.auditHistory.slice(0, 250);
    }
    return entry;
  }

  private async fetchSourceWithRetry(
    url: string,
    maxRetries: number
  ): Promise<{ ok: boolean; httpStatus: number | null; contentHash: string | null; error: string | null }> {
    let lastHttpStatus: number | null = null;
    let lastError = 'Unknown network failure';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await this.fetcher(url, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': 'GlobalVisaEligibilityMonitor/2.3 (read-only verification check)',
          },
        });
        clearTimeout(timer);
        lastHttpStatus = res.status;
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          if (res.status >= 500 && attempt < maxRetries) {
            continue;
          }
          return { ok: false, httpStatus: res.status, contentHash: null, error: lastError };
        }
        const text = await res.text();
        const contentHash = crypto.createHash('sha256').update(text).digest('hex');
        return { ok: true, httpStatus: res.status, contentHash, error: null };
      } catch (err) {
        clearTimeout(timer);
        lastError = err instanceof Error ? err.message : 'Request aborted';
      }
    }
    return { ok: false, httpStatus: lastHttpStatus, contentHash: null, error: lastError };
  }
}

function bumpPatchVersion(version: string): string {
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) return `v2.3.${Date.now() % 1000}`;
  return `v${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}
