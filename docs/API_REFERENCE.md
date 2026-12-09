# Visaguide Backend REST API Reference

Base URL (Production): `https://api.visaguide.vis6ky.com`
Base URL (Local Dev): `http://127.0.0.1:3001` (proxied from `http://localhost:3000/api`)

All responses use `application/json`. Requests outside `/api/*` return `404`.

---

## Public Endpoints

### `GET /api/health`
Returns server liveness, active dataset version, source baseline counts, and monitoring scheduler telemetry.

**Response (`200 OK`):**
```json
{
  "status": "ok",
  "uptimeSeconds": 42,
  "timestamp": "2026-12-09T09:00:00.000Z",
  "datasetVersion": "v2.6.0",
  "sourceCount": 476,
  "sourcesBaselined": 0,
  "lastScheduledCheckAt": null,
  "nextScheduledCheckAt": null,
  "lastSuccessfulRefreshAt": null,
  "schedulerRuntimeStatus": "manual_or_external_cron_required",
  "lastMonitorReport": null
}
```

### `GET /api/destinations`
Returns the canonical destination catalog (241 non-`AQ` destinations, 199 selectable ordinary passports) and current dataset version.

**Response (`200 OK`):**
```json
{
  "totalDestinations": 241,
  "supportedPassports": 199,
  "datasetVersion": "v2.6.0",
  "catalog": [ ... ]
}
```

### `POST /api/eligibility/evaluate`
Evaluates travel eligibility server-side across all 3 layers (Layer 1 Passport, Layer 2 Legal Residence, Layer 3 Third-Country Visas/Permits) and resolves the final eligibility via `CombinedEligibilityResolver`.

**Request Body:**
```json
{
  "citizenshipCode": "IN",
  "passportValidity": { "documentValidityMode": "assume_6_months", "progressiveMode": true },
  "residenceCode": "AE",
  "residencePermit": { "issuingJurisdiction": "AE", "progressiveMode": true },
  "additionalDocuments": [],
  "purposeOfTravel": "short_term_tourism_visitor",
  "plannedStayDays": 14,
  "destinationCodes": ["GE", "SA"],
  "phaseMode": "combined"
}
```

**Validation & Edge Cases:**
- `citizenshipCode` must match `^[A-Za-z]{2}$` (`400 Bad Request` otherwise).
- Unmapped ISO-2 codes (e.g. `ZZ`) return `200 OK` with all 241 destinations marked `unknown` and `confirmedOfficialCount: 0` (never falls back to another passport).
- `phaseMode` supports `"phase1_passport_only" | "phase2_passport_and_residence" | "phase3_third_country_visas" | "combined"`.

### `GET /api/passports/:code`
Returns the verified passport rule bundle (including published governance overrides) for a 2-letter ISO code. Returns `400` on invalid code format or `404` if not found.

### `GET /api/visa/residence`
Returns the active Layer 2 legal residence exemption rule bundle (with published overrides).

### `GET /api/visa/documents`
Returns the active Layer 3 third-country visa & residence permit rule bundle (with published overrides).

### `GET /api/visa/coverage`
Returns layer-separated global coverage counts and verification breakdown across all 3 layers.

### `GET /api/visa/sources`
Returns the official source registry bundle (`sources.json`) and health status metadata.

### `GET /api/visa/alerts`
Returns prioritized monitoring alerts (up to 100 items) across official sources and rules.

### `GET /api/visa/rule-inspector?layer=...&destinationCode=...&passportCode=...&issuingJurisdiction=...`
Inspects the active rule record, pending updates, audit trail, and immutable version history across Layer 1, Layer 2, or Layer 3.

### `GET /api/visa/rule-state/:passportCode/:destinationCode`
Inspects Layer 1 passport rule state, pending candidate updates, and version history for a specific passport-destination corridor.

### `POST /api/visa/refresh`
Rate-limited on-demand live official source verification (`20 req/min` per IP). Fetch requests pass through the SSRF DNS-pinning guard (`backend/src/monitoring/ssrfGuard.ts`).

**Request Body:** `{ "passportCode": "IN", "destinationCode": "TH" }`

---

## Governance & Admin Endpoints (`/api/admin/*`)

All mutating and governance endpoints (except `GET /api/admin/auth/status`, `POST /api/admin/auth/claim`, `POST /api/admin/auth/login`) require:
```http
Authorization: Bearer <session-token>
```

### Authentication
- `GET /api/admin/auth/status` — Returns `{ configured, requiresFirstRunClaim, productionMode, adminSetupDisabled }`.
- `POST /api/admin/auth/claim` — First-run setup (disabled in `NODE_ENV=production` unless `VISA_BOOTSTRAP_SECRET` is configured and matched; rate-limited).
- `POST /api/admin/auth/login` — Exchanges admin passcode / `VISA_ADMIN_TOKEN` for an in-memory session token (rate-limited with exponential backoff & lockout).
- `POST /api/admin/auth/logout` — Revokes the active bearer session token (`200 OK`).

### Governance Workflows (Authenticated)
- `GET /api/admin/governance` — Full governance manifest, official sources, overrides, coverage dashboard, alerts, and rule version history.
- `GET /api/admin/coverage` — Global multi-layer coverage dashboard.
- `GET /api/admin/alerts` — Full prioritized monitoring alerts list.
- `POST /api/admin/sources` — Register a new official source (`201 Created`).
- `POST /api/admin/sources/:sourceId/check` — Run immediate normalized source check (`ssrfGuard` protected).
- `POST /api/admin/sources/:sourceId/status` — Toggle source health status (`active | unavailable | rate_limited`).
- `POST /api/admin/monitor/run` — Execute a batch source monitoring run (`{ cadence, limit }`, respects `monitor.lock`).
- `POST /api/admin/impact-preview` — Compute pre-submission impact across passports, residence profiles, and third-country pathways.
- `GET /api/admin/updates/:id/impact` — Compute impact analysis for a queued pending update.
- `POST /api/admin/updates` — Submit a candidate rule update (`201 Created`).
- `POST /api/admin/updates/:id/transition` — Move update between `pending_review`, `under_verification`, or `deferred`.
- `POST /api/admin/updates/:id/approve` — Approve pending update (requires Tier 1 or Tier 2 source; optional `{ publishNow: false }` stages as `approved`).
- `POST /api/admin/updates/:id/publish` — Publish an `approved` update live, creating a new snapshot & immutable rule version.
- `POST /api/admin/updates/:id/reject` — Reject a pending update with review notes.
- `POST /api/admin/rules/reverify` — Log an audit re-verification request (`201 Created`).
- `GET /api/admin/rules/:ruleId/versions` — Retrieve immutable rule version history for `ruleId`.
- `GET /api/admin/rules/:ruleId/compare?from=...&to=...` — Field-level diff between two immutable rule versions.
- `POST /api/admin/versions/rollback` — Roll back active dataset overrides to a prior snapshot `{ versionId }`.

---

## CORS & Security Controls

- **Allowed Origins:** Controlled via `CORS_ALLOWED_ORIGINS`. In production (`NODE_ENV=production`), defaults strictly to `https://visaguide.vis6ky.com`. Wildcard `*` is rejected.
- **Disallowed Origins:** Pre-flight `OPTIONS` requests and `/api/admin/*` requests from disallowed origins receive `403 Forbidden`.
- **Security Headers:** Every response includes `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Vary: Origin`.
