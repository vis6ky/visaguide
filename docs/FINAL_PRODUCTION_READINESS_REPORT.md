# Global Visa Map — Final Production Readiness Report

**Assessment Date:** 2026-12-07  
**Assessment Scope:** Strictly read-only, full-system audit across Phases 1–5 (Passport Eligibility, Residence Eligibility, Third-Country Visa Eligibility, Combined Eligibility Resolver, Automated Data Refresh & Governance, Security, UX, and Build/Performance)  
**Assessed Build / Dataset Manifest:** `v2.6.0` (Vite + React 19 + TypeScript + Tailwind CSS v4 + MapLibre GL JS v5 + Node.js `v22.23.5` Express server)

---

## 1. Executive Verdict

**Release Decision:** **`READY FOR LIMITED BETA`**

### Rationale
The five-phase Global Visa Map platform is architecturally sound, deterministic across all three eligibility layers and the centralized `CombinedEligibilityResolver`, and backed by complete passing automated validation (`15/15` Vitest test files, `130/130` tests passing; `tsc --noEmit` `0` errors; `vite build` succeeding in `2.21s`; `bun audit` reporting `0` known vulnerabilities across `353` packages).

However, **General Production release (`READY FOR PRODUCTION`) is blocked** until four `High`-severity operational and security gaps are remediated:
1. **Unscheduled Automated Monitoring & Missing Content Baselines:** `sourceMonitor.ts` and `scripts/verify-sources.ts` implement hash-based diff detection, retry backoff, and duplicate suppression, yet `schedulerRuntimeStatus` is `manual_or_external_cron_required` (no automatic in-process or cron scheduler is running) and `0` of `476` monitored sources currently hold baseline `contentHash` / `normalizedContentHash` values.
2. **SSRF Validation Bypasses (`isSafeOfficialHttpsUrl` & Redirects):** Literal IPv6 loopback/private hosts (`https://[::1]/`, `https://[::ffff:127.0.0.1]/`, `https://[fc00::1]/`, `https://[fe80::1]/`) and `https://0.0.0.0/` bypass host validation, while `fetchSourceWithRetry` follows redirects without re-validating hop targets and performs no DNS resolution IP filtering.
3. **Unthrottled Admin Authentication & Open First-Run Claim:** `POST /api/admin/auth/login` and `POST /api/admin/auth/claim` lack IP/account rate limiting or lockout, and deployments that leave `VISA_ADMIN_TOKEN` unset expose `/api/admin/auth/claim` to the first unauthenticated caller.
4. **Multi-Layer Governance Publication & Runtime Routing Gap:** Although `submitCandidateUpdate()` accepts `'passport' | 'residence' | 'third_country_visa'`, `executePublish()` writes approved records solely into `state.ruleOverrides` (passport layer) with `layer: 'passport'`, and `server.ts` lacks `/api/visa/residence` and `/api/visa/documents` routes so frontend Layer 2/3 repositories always serve static JSON files.

Because all public-facing eligibility evaluation flows, 199 selectable passports, 241 canonical map destinations, adversarial precedence invariants, and read-only governance disclosures operate accurately, **`READY FOR LIMITED BETA`** is warranted under controlled operator administration and explicit monitoring disclosures.

---

## 2. Automated Verification Summary (Observed This Audit)

| Check | Command / Tool | Result | Notes |
| --- | --- | --- | --- |
| TypeScript Type Check | `npm run lint` (`tsc --noEmit`) | **PASS** (`0` errors) | Strictly typed across frontend, engine, and server |
| Automated Test Suite | `npm test` (`vitest run`) | **PASS** (`15/15` files, `130/130` tests, `46.95s`) | Covers all 5 phases, map state, UX, governance, edge cases |
| Production Build | `npm run build` (`vite build`) | **PASS** (`2.21s`, `62 MB` `dist/`) | Triggers Vite >500 kB chunk warning (`1,907.69 kB` main JS) |
| Node 22 Production Entry | `node -e "import('./server.ts')..."` | **PASS** (`Node v22.23.5`) | Native TypeScript strip-types loads `"start": "node server.ts"` |
| Dependency Vulnerability Audit | `bun audit` | **PASS** (`0` vulnerabilities / `353` packages) | Clean lockfile audit across direct & transitive dependencies |

---

## 3. Five-Phase System Integration Validation

| Phase | Core Component(s) | Status | Verified Integration Evidence |
| --- | --- | --- | --- |
| **Phase 1: Passport Eligibility** | `src/engine/passportEngine.ts`, `src/engine/repository.ts` | **PASS** | Evaluates `199` selectable ordinary passports across `241` canonical map destinations (`40,990` stored rules). Distinguishes `unknown` (`1,290` stored + `6,969` missing cross-border pairs) from `visa_required`. Enforces stay duration limits and validity assumptions (`assume_6_months`, `custom_expiry`). |
| **Phase 2: Residence Eligibility** | `src/engine/residenceEngine.ts`, `src/engine/residenceRepository.ts` | **PASS** | Independently evaluates `1,357` official rules across `41` issuing residence jurisdictions and `54` destinations without altering Phase 1 outputs. Respects permit validity, expiry, and purpose scope. |
| **Phase 3: Third-Country Visa Eligibility** | `src/engine/thirdCountryVisaEngine.ts`, `src/engine/documentRepository.ts` | **PASS** | Independently evaluates `58` official document-recognition rules across `47` destination jurisdictions and `47` accepted issuing jurisdictions. Correctly filters expired, unverified, or secondary-source documents. |
| **Phase 4: Combined Eligibility Resolver** | `src/engine/combinedEligibilityResolver.ts` | **PASS** | Wraps Phases 1–3 cleanly without mutating internal engine outputs. Preserves `citizenshipResult`, `residenceResult`, `documentResult`, `appliedBenefitLayer`, `alternativeQualifyingPathways`, and `fallbackCategory`. All 9 adversarial test cases verified live. |
| **Phase 5: Automated Monitoring & Governance** | `server/governanceStore.ts`, `server/sourceMonitor.ts`, `server.ts`, `scripts/verify-sources.ts`, `src/components/AdminGovernanceModal.tsx` | **PARTIAL / ACTION REQUIRED** | RBAC authentication, approval queue, conflict resolution, and rollback work for Layer 1 (`passport`). Gaps remain in automated scheduler execution (`manual_or_external_cron_required`), missing initial HTTP hashes (`0/476`), Layer 2/3 publish persistence, and SSRF hardening. |

### Architectural Inconsistency Found Across Phase 5 & Client Repositories
- **Layer 2/3 Publish Mismatch (`High`):** `server/governanceStore.ts` stores `residenceOverrides` and `documentOverrides` and exposes `getResidenceBundleWithOverrides()` / `getDocumentBundleWithOverrides()`, but `executePublish()` (`server/governanceStore.ts:1310–1439`) writes exclusively to `state.ruleOverrides[pairKey]` with `layer: 'passport'`. Even when `submitCandidateUpdate()` is called with `layer: 'residence'` (verified in a live isolated probe for `IN:EE`), the published rule is written to `ruleOverrides['IN:EE']` while `residenceOverrides` remains `{}`. Additionally, `server.ts` serves `/api/passports/:code` but exposes no `/api/visa/residence` or `/api/visa/documents` endpoints; `src/App.tsx:141–152` binds `StaticResidenceRuleRepository` and `StaticDocumentRuleRepository` to static `/data/rules/{residence,documents}/index.json`.

---

## 4. Eligibility Engine Adversarial Verification (All 9 Cases Passed)

All 9 required adversarial scenarios were executed directly against `CombinedEligibilityResolver` with synthetic and live rule bundles:

| # | Scenario | Observed Outcome | Assessment |
| --- | --- | --- | --- |
| 1 | Unverified Layer 2 / Layer 3 rule over `visa_required` passport | Final stayed `visa_required` (`appliedBenefitLayer: 'passport_only'`); secondary/unverified benefits ignored | **PASS** |
| 2 | Expired third-country visa | Document marked `expired`; zero benefit granted; stayed `visa_required` | **PASS** |
| 3 | Expired residence permit | Residence permit marked `expired`; zero benefit granted; stayed `visa_required` | **PASS** |
| 4 | `unknown` (`secondary_source_only`) vs `visa_required` | Preserved as `unknown`; never coerced to `visa_required` | **PASS** |
| 5 | Conditional benefit with verified passport fallback | Verified `visa_free` passport rule stayed `visa_free` (`0` unnecessary follow-ups); verified `visa_required` passport rule preserved `fallbackCategory: 'visa_required'` when conditional Layer 2 permits lacked confirmation | **PASS** (Note: `progressiveMode: true` is supplied by `App.tsx:457` in UI so missing `permitType`/`statusCategory` triggers `more_information_required`; raw engine calls with `progressiveMode` unset default conservatively to fallback) |
| 6 | Conflicting official sources | Evaluated strictly as `unknown` with `confidenceStatus: 'conflicting'` | **PASS** |
| 7 | `plannedStayDays > maxStayDays` (30d > 15d cap) | Passport exemption downgraded to `visa_required` (`PASSPORT_PLANNED_STAY_EXCEEDED`) | **PASS** |
| 8 | Passport validity `assume_6_months` vs `<180d` vs `null` custom date | `assume_6_months` qualified with explicit disclosure; `<180d` custom expiry downgraded to `visa_required`; `null` custom date triggered `more_information_required` | **PASS** |
| 9 | Combined 3-layer positive interaction | Final `visa_free` via `third_country_visa`, while preserving `citizenshipResult: visa_required`, `residenceResult: qualified:visa_on_arrival`, and `alternativeQualifyingPathways: ['third_country_visa:visa_free', 'residence:visa_on_arrival']` | **PASS** |

---

## 5. User Experience & Interface Verification

Inspected `src/App.tsx`, `src/components/WorldMap.tsx`, `src/components/TravelProfilePanel.tsx`, `src/components/CategoryLegend.tsx`, `src/components/CountryDetailPanel.tsx`, and Vitest UI interaction tests (`appInteraction.test.tsx`, `counterConsistency.test.tsx`):

- **Canonical Map & Counter Parity (`PASS`):** `countries.catalog.json` defines `242` entries including `AQ` (Antarctica); `computeCategoryCounts` and `CombinedEligibilityResolver` both operate over the `241` non-Antarctica map destinations. `App.tsx:348–377` reads `evaluationSummary.counts` directly for active profiles, maintaining exact 1:1 parity between map colors, filter toggles (`activeFilterCategory`), and `CategoryLegend` totals.
- **No Stale Evaluation State on Rapid Switches (`PASS`):** `App.tsx:104, 196, 401–419` increments `evalSeqRef` on every evaluation pass and synchronously resets `evaluationSummary`, `datasetSnapshot`, and `activeBundle` inside `handleChangeCitizenship`, eliminating stale cross-passport overlays. Stale background refreshes are similarly guarded by `citizenshipRef.current?.toUpperCase() !== passportCode`.
- **Detail Panels & Explanations (`PASS`):** `CountryDetailPanel.tsx` displays overall category, layer attribution badge, citizenship vs. residence vs. document breakdowns, explicit `unknown` / `more_information_required` explanations, inline interactive controls to resolve conditional validity/permit questions, and verifiable `https://` source links (`rel="noopener noreferrer"`).
- **Desktop & Mobile Responsiveness (`PASS`):** Full-viewport `h-dvh w-screen` MapLibre canvas; desktop toolbar gracefully offsets (`md:mr-[416px]`) when `CountryDetailPanel` is open (`App.tsx:789`); mobile view collapses profile controls into a toggleable drawer (`mobileProfileOpen`) and hides the floating legend while a country detail drawer is open (`selectedCountry ? 'hidden md:flex' : 'flex'` at `App.tsx:811`).

---

## 6. Performance, Build Footprint & Reliability

### Measured Benchmarks (Observed Read-Only Runs)
- **Full 242-Catalog Evaluation (`CombinedEligibilityResolver`, profile `IN + AE + US + EU + 14d`):**
  - Cold pass (disk load + Zod validation): **`139.41 ms`**
  - Warm cache hit (identical profile): **`0.34 ms`**
  - Passport switch (`IN` → `US`): **`18.68 ms`**
  - Concurrent mixed-profile execution (`Promise.all` across `IN`, `US`, `CN`, `null`): **`100%` isolated**, returning exact expected citizenship codes (`["IN", "US", "CN", null]`) with zero cache bleed.
- **Server Governance Store (`VisaGovernanceStore`):**
  - `loadState()`: **`17.89 ms`**
  - `computeMonitoringAlerts()`: **`46.54 ms`**
  - `getCoverageDashboard()`: **`997.92 ms`** (reads all `199` passport JSON shards from disk sequentially on call; acceptable for admin route, though memoization with revision invalidation would reduce latency).
- **Client Cache Invalidation (`PASS`):** `handleGovernanceMutation(mutatedPassportCode)` (`App.tsx:624–631`) invalidates the engine passport bundle, clears `dataService` cache, and bumps `governanceRevision` to re-run active profile evaluation immediately.
- **Build & Asset Footprint (`Medium`):**
  - `dist/` total: **`62 MB`** (driven by `public/data/` totaling **`60 MB`**: `countries.geo.json` `1.9 MB`, `rules/residence/index.json` `2.6 MB`, `rules/passports/` 199 shards).
  - Main JS bundle (`dist/assets/index-D3TIqWXO.js`): **`1,907.69 kB`** (`512.75 kB` gzipped), exceeding Vite's `500 kB` chunk warning because MapLibre GL JS, Lucide icons, governance modal, and engine modules share a single bundle (separate MapLibre worker `550.75 kB`; CSS `112.85 kB` / `18.23 kB` gzipped).

---

## 7. Prioritized Findings Register

| ID | Severity | Component | Summary | Recommended Remediation |
| --- | --- | --- | --- | --- |
| **F-01** | **High** | `server/sourceMonitor.ts`, `server.ts`, `public/data/rules/versions.json` | Monitoring scheduler status is `manual_or_external_cron_required`; no automated scheduler runs in production and `0/476` sources have captured HTTP content hashes. | Wire a production cron/worker invoking `scripts/verify-sources.ts` (or in-process guarded interval with leader lock) and run an initial baseline crawl to populate source hashes. |
| **F-02** | **High** | `server/governanceStore.ts:84–107, 2142` | `isSafeOfficialHttpsUrl` fails to block bracketed IPv6 (`[::1]`, `[::ffff:127.0.0.1]`, `[fc00::1]`, `[fe80::1]`) and `0.0.0.0`; `fetchSourceWithRetry` follows redirects without re-validating hop URLs and performs no DNS IP validation. | Strip IPv6 brackets (`hostname.replace(/^\[|\]$/g, '')`), block `0.0.0.0` & all RFC1918/ULA/link-local/loopback/IPv4-mapped IPv6 ranges via `net.isIP`, validate resolved DNS IPs pre-connect, and handle redirects manually (`redirect: 'manual'`). |
| **F-03** | **High** | `server.ts:269–305` | `POST /api/admin/auth/login` and `/claim` have zero brute-force throttling; deployments without `VISA_ADMIN_TOKEN` expose `/claim` to the first unauthenticated caller. | Add per-IP + exponential backoff rate limiting on `/api/admin/auth/*`; require `VISA_ADMIN_TOKEN` or disable public `/claim` in production (`NODE_ENV=production`). |
| **F-04** | **High** | `server/governanceStore.ts:1310–1439`, `server.ts`, `src/App.tsx` | `executePublish()` routes Layer 2/3 candidates into `ruleOverrides` (`passport`); no `/api/visa/residence` or `/api/visa/documents` routes exist for live Layer 2/3 overrides. | Dispatch `executePublish` by `pending.layer` into `residenceOverrides` / `documentOverrides`, add live API endpoints, and update client repositories to read `/api/visa/*` with static fallback. |
| **F-05** | **Medium** | `server/governanceStore.ts`, `server.ts`, `AdminGovernanceModal.tsx` | Admin sessions live only in an in-memory `Map` (lost on restart; breaks horizontal scaling) with no server `/logout` revocation; synchronous non-atomic `writeFileSync` without file locking; `auditHistory` capped at `500` and `changeDetections` at `200`. | Persist sessions/state in transactional storage or atomic temp-file + rename with write queue/mutex; add `POST /api/admin/auth/logout`; stream or archive audit logs. |
| **F-06** | **Medium** | `vite.config.ts`, `src/App.tsx` | Single JS chunk (`1,907.69 kB` / `512.75 kB` gzip) exceeds Vite's `500 kB` threshold; `AdminGovernanceModal` and MapLibre load eagerly. | Configure `manualChunks` in `vite.config.ts` and lazy-load `AdminGovernanceModal` via `React.lazy`. |
| **F-07** | **Medium** | `public/data/rules/` (`SY`, `PS`, 9 zero-rule territories, `TW`, `XK`) | `6,969` theoretical cross-border pairs lack passport shard entries (`9` territories have `0` stored rules; `SY`/`PS` have `198` non-verified rules out of `199`). `12` monitored sources are persistently unavailable. | Document gap priorities transparently in `CategoryLegend`/docs; pursue official source verification for `SY`, `PS`, `TW`, `XK`, and replace the `12` dead source URLs. |
| **F-08** | **Low** | `server.ts`, `metadata.json` | Missing explicit security response headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cache-Control: no-store` on `/api/admin/*`); `getCoverageDashboard()` takes `997.92 ms` uncached; `metadata.json` lists unused Gemini capability. | Add defensive HTTP headers middleware, memoize coverage dashboard metrics per revision, and clean unused capability flags if desired. |

---

## 8. Companion Deliverables

1. `docs/GLOBAL_ELIGIBILITY_DATA_QUALITY_AUDIT.md` — Exact inventory of destinations, passports, Layer 1/2/3 rules vs. theoretical pairs, confidence statuses, conflicting/expiring rules, and coverage gaps.
2. `docs/PRODUCTION_SECURITY_AUDIT.md` — Authentication, session lifecycle, RBAC, input validation, path traversal, SSRF reproduction results, XSS/link safety, persistence, and dependency audit.
3. `docs/MONITORING_OPERATIONAL_STATUS.md` — Operational reality vs. implemented capabilities, source health telemetry, hash baseline audit, failure recovery, and publish/rollback trace.
4. `docs/RELEASE_READINESS_CHECKLIST.md` — Itemized Go / No-Go verification gates for Limited Beta vs. General Production promotion.
