# Automated Data Monitoring & Governance Operational Status

**Audit Date:** 2026-12-07  
**Inspected Components:** `server/sourceMonitor.ts` (`351` lines), `server/governanceStore.ts` (`2,219` lines), `server.ts` (`626` lines), `scripts/verify-sources.ts`, `public/data/rules/sources.json`, `public/data/rules/versions.json`, `data/db/visa-governance.json`

---

## 1. Operational Reality vs. Implemented Capabilities

**Current Runtime Monitoring Verdict:** **IMPLEMENTED, NOT CONTINUOUSLY OPERATIONAL**

While the codebase contains complete source-check, content-normalization, hash-comparison, alert-computation, and review/approval modules, scheduled background monitoring is not executing automatically in production today and initial HTTP baseline hashes have not yet been populated.

| Capability | Code Status | Production Operational Reality | Evidence |
| --- | --- | --- | --- |
| **Scheduled Monitoring Execution** | CLI script (`scripts/verify-sources.ts`) + store batch method exist | **NOT RUNNING AUTOMATICALLY** (`schedulerRuntimeStatus: "manual_or_external_cron_required"`) | `server.ts` starts no `setInterval` or cron scheduler; `versions.json` documents external cron requirement |
| **Last Scheduled Verification Timestamp** | Timestamp field present | **`2026-12-06T23:00:00Z`** (dataset ingestion baseline timestamp, not live automated crawl) | `public/data/rules/versions.json` |
| **HTTP Content Baseline & Change Detection** | SHA-256 raw + normalized whitespace/boilerplate stripping (`sourceMonitor.ts`) | **`0` of `476` sources have populated hashes** (`withHash: 0`) | Live check of `data/db/visa-governance.json` & `sources.json`; first live poll must capture initial baseline before diffs fire |
| **Duplicate Event Suppression** | Cooldown guard + identical normalized hash deduplication + pending queue pair check | **IMPLEMENTED & VERIFIED** | `phase5Governance.test.tsx` + `sourceMonitor.ts` prevent repeated duplicate alerts/candidates |
| **Failure Recovery & Retry Handling** | Exponential backoff retries (`fetchSourceWithRetry`), timeout, repeated-failure counter, health downgrade (`active` → `degraded` → `unavailable`) | **IMPLEMENTED** | `12` sources already marked `unavailable` in baseline alerts (`source_unavailable_repeated`) |
| **Human-in-the-Loop Governance Workflow** | Pending queue (`submitCandidateUpdate`), Approve/Reject (`reviewPendingUpdate`), Official Publication (`executePublish`), Rollback (`rollbackPairRule`) | **WORKING FOR LAYER 1 (`passport`)**; **BUGGY FOR LAYER 2/3** | Live check confirmed Layer 2 (`residence`) updates route incorrectly into `ruleOverrides` (`passport`) |

---

## 2. Registered Source Fleet Telemetry (`sources.json` & `visa-governance.json`)

| Source Metric | Exact Count | Breakdown |
| --- | --- | --- |
| **Total registered sources** | **476** | Stored in `public/data/rules/sources.json` and mirrored in governance state |
| **Authority Tier 1 (Official Government / Immigration)** | **450** | Primary authoritative government portals |
| **Authority Tier 2 (Official Diplomatic / Bilateral / Consortium)** | **10** | Secondary official sources |
| **Authority Tier 3 (Secondary / Seed Reference)** | **16** | Never auto-promoted to `verified_official` |
| **Health Status: `active`** | **464** | Ready for HTTP baseline crawl |
| **Health Status: `unavailable`** | **12** | Persistently unreachable / flagged by `source_unavailable_repeated` alerts |
| **Check Frequency: Daily** | **14** | High-volatility / priority sources |
| **Check Frequency: Weekly** | **445** | Standard sovereign portals |
| **Check Frequency: Monthly** | **17** | Stable territories / Tier 3 references |
| **Sources with captured `contentHash` / `normalizedContentHash`** | **0** | Initial HTTP baseline crawl has not yet run against live URLs |

### Active Monitoring Alerts Computed at Baseline (`20` Total Alerts)
1. **Critical (`6`):** `conflicting_official_sources` (`IN→BI`, `IN→BO`, `IN→GM`, `IN→PS`, `PK→GM`, `PK→PS`).
2. **Medium (`12`):** `source_unavailable_repeated` (`12` unreachable registered sources).
3. **Medium (`1`):** `rule_approaching_expiry` (`IN→MY`, `effectiveUntil: 2026-12-31`).
4. **Low (`1`):** `significant_coverage_change` (baseline coverage threshold telemetry).

*(Note: `data/db/visa-governance.json` currently has `pending: 0`, `overrides: 0`, `manifest.version: "v2.6.0"`.)*

---

## 3. Approval, Publication, Conflict & Rollback Pipeline Audit

### Verified Pipeline Safeguards (Layer 1 Passport Rules)
1. **No Auto-Publication:** Detected source hash changes generate change detections / pending review candidates (`pendingUpdates`) and alerts; they **never** silently alter published eligibility.
2. **No Secondary-Source Elevation:** `submitCandidateUpdate()` and `reviewPendingUpdate()` preserve `sourceTier` constraints so Tier 3 / secondary sources cannot silently become `verified_official`.
3. **Version History & Rollback:** `executePublish()` records historical rule snapshots in `ruleVersionHistory` (`RULE_VERSIONING_AND_HISTORY_POLICY`), and `rollbackPairRule` restores the prior rule revision while updating `dataVersion` and recording an audit trail entry.

### Critical Pipeline Defect Identified (`High`)
- **Layer 2 (`residence`) & Layer 3 (`third_country_visa`) Publication Mismatch:**
  - `server/governanceStore.ts:1310–1439` (`executePublish`) forces `approvedRule` into `PassportRuleRecord` format, updates `state.ruleOverrides[pairKey]`, and appends `layer: 'passport'` to `ruleVersionHistory` regardless of `pending.layer`.
  - Live probe verification confirmed submitting a pending candidate with `layer: 'residence'` and approving it populated `state.ruleOverrides['IN:EE']` while leaving `state.residenceOverrides` empty (`{}`).
  - Furthermore, `server.ts` has no `/api/visa/residence` or `/api/visa/documents` dynamic endpoints, so even if `residenceOverrides` or `documentOverrides` were populated, `StaticResidenceRuleRepository` and `StaticDocumentRuleRepository` on the frontend would continue loading unmodified static bundles from `/data/rules/{residence,documents}/index.json`.

---

## 4. Required Operational Actions Before General Production

1. **Schedule `scripts/verify-sources.ts` in Production:** Run an external cron job (or guarded in-process scheduler with single-runner lock) aligned with daily (`14`), weekly (`445`), and monthly (`17`) cadences, and persist `lastScheduledCheckAt` upon real execution.
2. **Execute Initial Baseline Crawl:** Run the first monitored fetch pass across the `464` active sources to populate `contentHash` and `normalizedContentHash` (fixing SSRF protections in `isSafeOfficialHttpsUrl` first).
3. **Remediate `12` Unavailable Source URLs:** Audit and replace broken/moved government URLs currently triggering `source_unavailable_repeated`.
4. **Fix Multi-Layer Governance Publishing & Routing:** Route `pending.layer === 'residence'` and `'third_country_visa'` to `residenceOverrides` / `documentOverrides` and serve merged bundles via `/api/visa/residence` and `/api/visa/documents`.
