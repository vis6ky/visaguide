# Existing API Route Inventory

**Verified Directly Against Source Files:**
- `backend/src/app.ts`
- `backend/src/routes/healthRoutes.ts`
- `backend/src/routes/destinationRoutes.ts`
- `backend/src/routes/eligibilityRoutes.ts`
- `backend/src/routes/visaRoutes.ts`
- `backend/src/routes/adminRoutes.ts`

All API routes are mounted under `/api` inside `createGovernanceApp()`. Requests to unmatched `/api/*` paths return `404 { "error": "API endpoint not found." }`.

---

## 1. Public Eligibility & Metadata Routes

| Method | Path | Source File | Auth | Rate Limiter | Purpose & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | `healthRoutes.ts` | None | None | Returns service liveness, uptime, dataset version, source counts, and last monitoring report. |
| `GET` | `/api/destinations` | `destinationRoutes.ts` | None | None | Returns `totalDestinations` (`241`), `supportedPassports` (`199`), `datasetVersion`, and full catalog. |
| `POST` | `/api/eligibility/evaluate` | `eligibilityRoutes.ts` | None | None | Zod-validated 3-layer + combined eligibility evaluation (`citizenshipCode`, `passportValidity`, `residenceCode`, `residencePermit`, `additionalDocuments`, `plannedStayDays`, `destinationCodes`, `phaseMode`). |
| `GET` | `/api/passports/:code` | `visaRoutes.ts` | None | None | Returns passport rule bundle with active governance overrides (`400` invalid ISO-2, `404` unknown). |
| `GET` | `/api/visa/residence` | `visaRoutes.ts` | None | None | Returns active Layer 2 residence exemption bundle with overrides. |
| `GET` | `/api/visa/documents` | `visaRoutes.ts` | None | None | Returns active Layer 3 third-country visa/permit rule bundle with overrides. |
| `GET` | `/api/visa/coverage` | `visaRoutes.ts` | None | None | Returns global coverage summary and dashboard across all 3 layers. |
| `GET` | `/api/visa/sources` | `visaRoutes.ts` | None | None | Returns official source registry (`sources.json` + monitoring status). |
| `GET` | `/api/visa/alerts` | `visaRoutes.ts` | None | None | Returns up to 100 prioritized monitoring alerts. |
| `GET` | `/api/visa/rule-inspector` | `visaRoutes.ts` | None | None | Inspects active rule, pending update, audit log, and version history by `layer`, `destinationCode`, `passportCode`, `issuingJurisdiction`, `ruleId`. |
| `GET` | `/api/visa/rule-state/:passportCode/:destinationCode` | `visaRoutes.ts` | None | None | Returns Layer 1 corridor rule, pending update, audit trail, and version history. |
| `POST` | `/api/visa/refresh` | `visaRoutes.ts` | None | `IpRateLimiter` (`20 req / 60s` per IP) | Triggers live SSRF-guarded official source check for a passport-destination pair. |

---

## 2. Administrator & Governance Routes (`/api/admin/*`)

Authentication enforced via `requireAdmin` middleware calling `store.verifySessionToken(req.headers.authorization)`.

| Method | Path | Source File | Auth | Rate Limiter | Purpose & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/auth/status` | `adminRoutes.ts` | Public | None | Reports `configured`, `requiresFirstRunClaim`, `productionMode`, `adminSetupDisabled`. |
| `POST` | `/api/admin/auth/claim` | `adminRoutes.ts` | Bootstrap secret in prod | `AdminAuthRateLimiter.checkClaimAllowed` (5 / 15m per IP) | One-time first-run passcode claim (`scrypt`). |
| `POST` | `/api/admin/auth/login` | `adminRoutes.ts` | Passcode / `VISA_ADMIN_TOKEN` | `AdminAuthRateLimiter` (IP + identity exponential lockout) | Issues 8h in-memory bearer session token. |
| `POST` | `/api/admin/auth/logout` | `adminRoutes.ts` | `requireAdmin` | None | Revokes bearer token from `sessions` Map. |
| `GET` | `/api/admin/governance` | `adminRoutes.ts` | `requireAdmin` | None | Full manifest, sources, overrides, dashboard, alerts, version history. |
| `GET` | `/api/admin/coverage` | `adminRoutes.ts` | `requireAdmin` | None | Multi-layer coverage metrics. |
| `GET` | `/api/admin/alerts` | `adminRoutes.ts` | `requireAdmin` | None | Complete alerts list. |
| `POST` | `/api/admin/sources` | `adminRoutes.ts` | `requireAdmin` | None | Registers new official source in registry. |
| `POST` | `/api/admin/sources/:sourceId/check` | `adminRoutes.ts` | `requireAdmin` | None | Runs immediate SSRF-guarded check on a source. |
| `POST` | `/api/admin/sources/:sourceId/status` | `adminRoutes.ts` | `requireAdmin` | None | Sets `active`, `unavailable`, or `rate_limited`. |
| `POST` | `/api/admin/monitor/run` | `adminRoutes.ts` | `requireAdmin` | None | Triggers scheduled batch monitor run (`cadence`, `limit`). |
| `POST` | `/api/admin/impact-preview` | `adminRoutes.ts` | `requireAdmin` | None | Calculates affected passports/destinations before update submission. |
| `GET` | `/api/admin/updates/:id/impact` | `adminRoutes.ts` | `requireAdmin` | None | Returns impact analysis for queued update `:id`. |
| `POST` | `/api/admin/updates` | `adminRoutes.ts` | `requireAdmin` | None | Submits candidate rule update (`detected`, `pending_validation`, or `pending_review`). |
| `POST` | `/api/admin/updates/:id/transition` | `adminRoutes.ts` | `requireAdmin` | None | Moves update between workflow review statuses. |
| `POST` | `/api/admin/updates/:id/approve` | `adminRoutes.ts` | `requireAdmin` | None | Approves candidate update (requires Tier 1/2 official source). |
| `POST` | `/api/admin/updates/:id/publish` | `adminRoutes.ts` | `requireAdmin` | None | Publishes approved rule and snapshots immutable version. |
| `POST` | `/api/admin/updates/:id/reject` | `adminRoutes.ts` | `requireAdmin` | None | Rejects candidate update with audit notes. |
| `POST` | `/api/admin/rules/reverify` | `adminRoutes.ts` | `requireAdmin` | None | Queues manual re-verification audit entry. |
| `GET` | `/api/admin/rules/:ruleId/versions` | `adminRoutes.ts` | `requireAdmin` | None | Lists immutable rule version records for `ruleId`. |
| `GET` | `/api/admin/rules/:ruleId/compare` | `adminRoutes.ts` | `requireAdmin` | None | Diffs `from` and `to` immutable rule version IDs. |
| `POST` | `/api/admin/versions/rollback` | `adminRoutes.ts` | `requireAdmin` | None | Rolls back active overrides to target `versionId` snapshot. |

---

## 3. Observations for Commercial Integration

- Zero commercial, user, billing, affiliate, or B2B endpoints currently exist.
- All new commercial routes should live in isolated Express routers (`/api/v1/...`, `/api/account/...`, `/api/billing/...`, `/api/affiliates/...`, `/api/b2b/...`) with independent middleware so existing `/api/eligibility/evaluate` and `/api/admin/*` behavior remains unaffected.
- `GET /api/visa/*` and `POST /api/eligibility/evaluate` currently have no global rate limit (only `POST /api/visa/refresh` uses `IpRateLimiter`). Commercial Phase 1+ must apply public tier IP rate limiting without paywalling the free map.
