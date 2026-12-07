# Release Readiness Checklist — Global Visa Map

**Target Version:** `v2.6.0`  
**Audit Date:** 2026-12-07  
**Current Gate Status:** **PASS FOR LIMITED BETA** | **HOLD FOR GENERAL PRODUCTION (4 High-Priority Remediations Required)**

---

## 1. Core Build, Type Safety & Automated Testing

| Check | Requirement | Measured Result | Gate Status |
| --- | --- | --- | --- |
| TypeScript Verification | `npm run lint` (`tsc --noEmit`) passes with 0 errors | `0` errors | **PASS** |
| Automated Test Suite | `npm test` (`vitest run`) passes all unit, integration, UX, governance tests | `15/15` files, `130/130` tests (`46.95s`) | **PASS** |
| Production Bundle Build | `npm run build` (`vite build`) succeeds cleanly | Built in `2.21s` (`dist/` `62 MB`) | **PASS** |
| Node.js Production Runtime | `node server.ts` runs natively on Node 22 without build-step mismatch | Verified on `Node v22.23.5` | **PASS** |
| Bundle Chunk Hygiene | Single JS bundle should stay below Vite `500 kB` threshold | `1,907.69 kB` (`512.75 kB` gzip) — chunk warning emitted | **ACTION ADVISED (`Medium`)** |

---

## 2. Data Foundation & Provenance (Phases 1–3)

| Check | Requirement | Observed Status | Gate Status |
| --- | --- | --- | --- |
| Destination & Passport Scope | Consistent canonical map destinations (`241`, excl. `AQ`) and `199` selectable passports | `241` map destinations / `199` passports verified | **PASS** |
| Rule vs. Route Distinction | Layer 1 (`40,990` rules vs. `47,760` cross-border pairs), Layer 2 (`1,357`), Layer 3 (`58`) cleanly audited | Exact counts verified without synthetic inflation | **PASS** |
| Unknown vs. Visa Required Separation | `unknown` (`1,290` stored + `6,969` missing cross-border pairs) never coerced to `visa_required` | Verified across engine + UI | **PASS** |
| Expired Rule Integrity | Active production dataset contains zero silently expired rules | `0` expired across Layers 1–3 (`IN→MY` expires `2026-12-31`, alert active) | **PASS** |
| Global Coverage Completeness | Critical unverified gaps identified (`9` zero-rule territories; `SY`/`PS` 1/199 verified; `12` unavailable sources) | Documented transparently; ongoing verification needed | **WARN (`Medium`)** |
| Dashboard Conditional Metric | Distinctly track validity-conditional rules (`5,224`) vs. generic condition strings (`40,978`) | Minor dashboard reporting inflation (`40,978` vs. `5,224`) | **WARN (`Low`)** |

---

## 3. Eligibility Engines & Adversarial Guarantees (Phase 4)

| Adversarial Test Case | Requirement | Result | Gate Status |
| --- | --- | --- | --- |
| 1. Unverified Layer 2/3 Benefit | Must never override verified `visa_required` passport rule | `passport_only` (`visa_required`) retained | **PASS** |
| 2. Expired Third-Country Visa | Expired visa produces zero entry benefit | Disqualified (`visa_required`) | **PASS** |
| 3. Expired Residence Permit | Expired permit produces zero entry benefit | Disqualified (`visa_required`) | **PASS** |
| 4. `unknown` vs. `visa_required` | Secondary-source-only rule preserves `unknown` | `unknown` preserved | **PASS** |
| 5. Conditional Rule Fallback | Unanswered conditions retain verified fallback category (`visa_free` / `visa_required`) | Verified fallback preserved (`progressiveMode: true` in UI) | **PASS** |
| 6. Conflicting Official Sources | Contradictory Tier 1 sources resolve to `unknown` (`conflicting`) | All 6 conflict pairs safely resolve to `unknown` | **PASS** |
| 7. Planned Stay > Max Stay | Exceeding permitted stay days downgrades exemption to `visa_required` | `30d > 15d` downgraded (`PASSPORT_PLANNED_STAY_EXCEEDED`) | **PASS** |
| 8. Passport Validity Rules | `assume_6_months` discloses assumption; `<180d` disqualifies; `null` custom prompts user | All 3 sub-cases verified | **PASS** |
| 9. Combined 3-Layer Traceability | Highest valid tier wins while preserving all 3 layer outcomes & alternatives | Precedence + full explanation verified | **PASS** |

---

## 4. Automated Monitoring & Governance (Phase 5)

| Check | Requirement | Observed Status | Gate Status |
| --- | --- | --- | --- |
| Scheduled Cron / Worker Running | Automated source checks execute on daily/weekly/monthly schedule in production | **`manual_or_external_cron_required`** — not running automatically | **BLOCKER FOR GA (`High`)** |
| Initial Source Baseline Hashes | Active sources (`464`) have initial SHA-256 / normalized hashes captured | **`0/476`** sources have captured hashes | **BLOCKER FOR GA (`High`)** |
| Duplicate Alert Suppression | Identical consecutive polls suppress duplicate change detections | Implemented & verified | **PASS** |
| No Auto-Publication / Tier Promotion | Source diffs queue review; Tier 3 cannot auto-become `verified_official` | Enforced in store workflow | **PASS** |
| Multi-Layer Publish & Live Delivery | Layer 2 (`residence`) & Layer 3 (`third_country_visa`) publish to independent overrides & `/api/visa/*` routes | `executePublish` routes all layers to `ruleOverrides` (`passport`); no live L2/L3 API routes | **BLOCKER FOR GA (`High`)** |
| Rollback & Version History | Approved Layer 1 updates log history and support rollback | Verified (`rollbackPairRule`) | **PASS** |

---

## 5. Security & Infrastructure Readiness

| Check | Requirement | Observed Status | Gate Status |
| --- | --- | --- | --- |
| RBAC on Admin Routes | Unauthenticated `/api/admin/*` calls fail with `401` | Verified across endpoints | **PASS** |
| Secret & Token Hygiene | `scrypt` + `timingSafeEqual`; admin tokens never stored in `localStorage` | Verified | **PASS** |
| Path Traversal & Input Validation | `/api/passports/:code` rejects traversal (`400`); `Zod` validates request bodies | Verified | **PASS** |
| Dependency Vulnerability Scan | `bun audit` clean | `0` vulnerabilities across `353` packages | **PASS** |
| SSRF Protection Hardening | Block bracketed IPv6 (`[::1]`, `[::ffff:127.0.0.1]`, `[fc00::1]`, `[fe80::1]`), `0.0.0.0`, HTTP redirects, DNS rebinding | **Bypassed in current `isSafeOfficialHttpsUrl` + `redirect: 'follow'`** | **BLOCKER FOR GA (`High`)** |
| Admin Auth Throttling & Setup Lock | Rate limit `/api/admin/auth/login` & `/claim`; disallow unauthenticated `/claim` without `VISA_ADMIN_TOKEN` | **Unthrottled** (`25/25` failures processed); `/claim` open if env unset | **BLOCKER FOR GA (`High`)** |
| Session Durability & Atomic Storage | Shared/revocable sessions (`POST /logout`), atomic file/DB writes, unbounded audit log retention | In-memory `Map`, no logout API, synchronous `writeFileSync`, `500`-entry audit cap | **ACTION ADVISED (`Medium`)** |
| HTTP Security Headers | `nosniff`, `Referrer-Policy`, `Cache-Control: no-store` on admin APIs | Missing explicit header middleware | **ACTION ADVISED (`Low`)** |

---

## 6. User Experience & Performance

| Check | Requirement | Measured Status | Gate Status |
| --- | --- | --- | --- |
| Map–Legend–Filter Parity | Legend sums, map colors, and category filters agree across `241` destinations | Verified (`App.tsx` + `counterConsistency.test.tsx`) | **PASS** |
| Rapid Switch / Race Protection | Switching passports/profiles never leaves stale overlays (`evalSeqRef` + `citizenshipRef`) | Verified (`18.68 ms` switch, `0` cross-bleed under `Promise.all`) | **PASS** |
| Cold & Warm Engine Latency | Sub-second 241-destination evaluation | `139.41 ms` cold, `0.34 ms` warm | **PASS** |
| Mobile & Desktop Layout | Responsive drawers (`mobileProfileOpen`, `md:mr-[416px]`, legend hiding on mobile selection) | Verified | **PASS** |

---

## 7. Promotion Path: Limited Beta → General Production

To promote this release from **`READY FOR LIMITED BETA`** to **`READY FOR PRODUCTION`**, complete the following 4 mandatory gates:
1. Harden `isSafeOfficialHttpsUrl` and `fetchSourceWithRetry` against bracketed IPv6, `0.0.0.0`, redirect SSRF, and DNS rebinding (`High`).
2. Enforce rate limiting / lockout on `/api/admin/auth/login` & `/claim`, and mandate `VISA_ADMIN_TOKEN` in production (`High`).
3. Activate scheduled cron execution for `scripts/verify-sources.ts`, capture initial baseline hashes across the `464` active sources, and replace/remediate the `12` unavailable source URLs (`High`).
4. Update `executePublish()` and `server.ts` so Layer 2 (`residence`) and Layer 3 (`third_country_visa`) governance overrides publish independently and serve live to client repositories (`High`).
