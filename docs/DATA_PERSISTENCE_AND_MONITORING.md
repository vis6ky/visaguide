# Data Persistence & Automated Source Monitoring

## Persistence Architecture (Backend-Owned)

All rule datasets, candidate updates, governance snapshots, and monitoring artifacts reside on the backend (`backend/data/`):

1. **Read-Only Reference Datasets (`backend/data/rules/`):**
   - `passports/*.json` — 199 ordinary passport rule bundles evaluated across 241 destinations.
   - `residence/residence-rules.json` — Layer 2 legal residence exemption rules.
   - `documents/document-rules.json` — Layer 3 third-country visa & permit recognition rules.
   - `sources.json` — Official source registry (476 official portals & tier metadata).
   - `index.json` — Global dataset index, checksums, and dataset version (`v2.6.0`).
2. **Persistent Governance Database (`backend/data/db/visa-governance.json`):**
   - Stores published overrides (`ruleOverrides`, `residenceOverrides`, `documentOverrides`), `pendingUpdates`, `snapshots`, `ruleVersionHistory` (immutable rule versions), `changeDetections`, and `auditHistory`.
   - Written atomically by `VisaGovernanceStore` (`backend/src/governance/governanceStore.ts`).
   - Restarts automatically reload published overrides and manifest state from `VISA_GOVERNANCE_DB_PATH`.
3. **Administrator Credentials (`backend/data/db/admin-auth.json`):**
   - Stores salted `scrypt` hash for claimed passcodes in development. Production deployments should prefer `VISA_ADMIN_TOKEN` env configuration.
   - Active bearer sessions are held in memory with TTL expiry and explicit `/api/admin/auth/logout` revocation.

---

## Automated Official Source Monitoring

`VisaGovernanceStore` coordinates official source checks through `backend/src/monitoring/sourceMonitor.ts` and `backend/src/monitoring/ssrfGuard.ts`:

- **Exclusive Process Lock (`monitor.lock`):** Prevents overlapping scheduled monitoring runs across in-process timers (`VISA_MONITOR_INTERVAL_MS`) and external cron invocations (`npm --prefix backend run verify:sources`). Stale locks are safely reclaimed after timeout.
- **SSRF Protection (`ssrfGuard.ts`):**
  - Blocks non-HTTPS URLs (except explicit test fixtures where configured), localhost, link-local, RFC1918 private ranges, ULA/link-local IPv6, and metadata IPs (`169.254.169.254`).
  - Pre-resolves DNS and pins the validated IP address directly on the outbound TCP/TLS socket to defeat DNS rebinding.
  - Re-validates every HTTP redirect hop through the same guard.
- **HTML Normalization & Change Classification:**
  - Strips dynamic scripts, CSRF tokens, session IDs, nonces, and layout chrome before computing `normalizedContentHash`.
  - Distinguishes `no_meaningful_change` (formatting/timestamp noise) from meaningful rule/stay/condition changes, queuing only meaningful changes into `pendingUpdates` for human Tier 1/2 governance review.
- **CLI Monitoring Commands (via Backend Package):**
  - `npm --prefix backend run verify:sources -- --cadence=daily --limit=15`
  - `npm --prefix backend run verify:sources -- --baseline --all`
  - Or from root: `npm run verify:sources`
