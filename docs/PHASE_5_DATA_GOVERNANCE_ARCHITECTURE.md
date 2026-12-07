# Phase 5: Data Governance & Automated Monitoring Architecture

## 1. Purpose & Design Principles

Phase 5 establishes a local-first, auditable, and strictly controlled data maintenance architecture across all three independent visa eligibility layers:

1. **Layer 1 — Ordinary Passport Eligibility (`v2.6.0`)**
2. **Layer 2 — Legal Residence Exemption (`res-v2.0.0`)**
3. **Layer 3 — Third-Country Visa & Permit Recognition (`doc-v2.0.0`)**

And ensures the **Combined Eligibility Resolver (`combined-v1.0.0`)** automatically invalidates stale caches and recalculates final travel outcomes once approved rule updates are published.

### Core Governance Guarantees

- **Official Government Sources Remain Authoritative:** Only Tier 1 (primary government portals, immigration ministries, official gazettes) and Tier 2 (embassies, intergovernmental bodies, designated providers) sources can approve `verified_official` rule publications. Tier 3 secondary/seed sources are blocked with HTTP `400` and recorded as `publication_failure` audit events.
- **Unreviewed Changes Never Affect Live Map Eligibility:** Automated source checks queue updates into `pending_validation` / `pending_review` without mutating active `/api/passports/:code` bundles or live UI eligibility states.
- **Unknown Remains Distinct from Visa Required:** Retrieval outages (`503`, timeouts), `robots.txt` restrictions, CAPTCHA challenges, and contradictory official circulars never coerce a destination into `visa_required` or `unknown` silently; prior verified rules remain intact on transient failures while contradictions are surfaced as `critical` alerts.
- **Local-First, Zero-Cost Infrastructure:** Governance state (`data/db/visa-governance.json`), hashed admin credentials (`data/db/admin-auth.json`), immutable rule history, and CLI verification scripts (`scripts/verify-sources.ts`) operate purely on local Node.js + Express + JSON storage without paid SaaS dependencies.

---

## 2. System Components

| Module / File | Responsibility |
| :--- | :--- |
| `src/engine/types.ts` & `src/engine/index.ts` | Canonical Phase 5 TypeScript contracts (`SourceRegistryRecord`, `PendingRuleUpdate`, `ImmutableRuleVersionRecord`, `RuleVersionComparison`, `UpdateImpactAnalysis`, `GlobalCoverageDashboard`, `MonitoringAlert`, `ScheduledMonitoringJobReport`). |
| `server/sourceMonitor.ts` | HTML/JSON normalization (`normalizeSourcePayload`), CAPTCHA/bot/superseded detection, normalized diff classifier (`classifyContentDiff`), robots path check, and exponential backoff calculation. |
| `server/governanceStore.ts` | Stateful `VisaGovernanceStore` implementing source registration, rate-limited & backoff-aware monitoring, full approval workflow state machine, pre-approval impact computation, immutable rule versioning, layer-separated coverage dashboard, health alerts, and safe snapshot rollbacks. |
| `server.ts` | Express middleware exposing read-only public endpoints (`/api/visa/coverage`, `/api/visa/alerts`, `/api/visa/sources`, `/api/visa/rule-state/:p/:d`, `/api/passports/:code`) and RBAC-protected `/api/admin/*` endpoints with Zod validation. |
| `scripts/verify-sources.ts` | Portable CLI entrypoint (`npm run verify:sources -- --cadence=daily --limit=15`) designed for external OS `cron` or CI scheduling. |
| `src/components/AdminGovernanceModal.tsx` | 5-tab governance console (`Coverage & Alerts`, `Rule Inspector & Submit`, `Review Queue`, `Sources`, `Versions, Diff & Audit`) storing bearer tokens strictly in React component state memory. |
| `src/App.tsx` & `src/engine/dataService.ts` | Post-publication invalidation clearing `GlobalVisaDataService`, `CombinedEligibilityResolver`, and underlying passport bundle caches so map colors & detail panels refresh cleanly. |

---

## 3. Honest Scheduling Model

In an interactive Node/Vite web runtime without guaranteed long-running background daemon guarantees across restarts, automated continuous cron execution is **not simulated or falsely reported as active**. Both `GET /api/health` and `GlobalCoverageDashboard` explicitly report:

```json
"schedulerRuntimeStatus": "manual_or_external_cron_required"
```

Operators run checks via:
1. On-demand admin console batch trigger (`POST /api/admin/monitor/run` / **Run Daily Source Check** button), or
2. External scheduler / OS cron / CI workflow invoking `npx tsx scripts/verify-sources.ts --cadence=daily --limit=15`.
