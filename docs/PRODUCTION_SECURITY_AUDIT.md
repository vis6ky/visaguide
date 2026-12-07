# Production Security Audit — Global Visa Map

**Audit Date:** 2026-12-07  
**Scope:** Static code inspection, live isolated security probes (SSRF, path traversal, auth/RBAC, brute-force behavior), dependency vulnerability scan, and persistence review across `server.ts`, `server/governanceStore.ts`, `server/sourceMonitor.ts`, and `src/`.

---

## 1. Executive Summary

Public read-only access, RBAC boundary checks on admin endpoints, cryptographic secret hashing, input schema validation, path traversal defenses, and third-party dependency hygiene are solid. However, **two `High`-severity vulnerabilities** (SSRF validation bypasses in URL fetching/monitoring and unthrottled admin login/first-run claim endpoints) and **two `Medium`-severity operational weaknesses** (in-memory non-revocable sessions and non-atomic single-file state persistence) require remediation prior to General Production deployment.

---

## 2. Verified Security Controls (Working as Intended)

| Control Area | Implementation / Location | Observed Verification | Status |
| --- | --- | --- | --- |
| **RBAC Enforcement on Admin APIs** | `requireAdmin` middleware in `server.ts` protecting all `/api/admin/*` routes (except `/auth/status`, `/auth/claim`, `/auth/login`) | Unauthenticated requests to `/api/admin/governance`, `/coverage`, `/alerts`, `/sources`, `/pending`, etc. consistently returned **`401`** | **PASS** |
| **Password / Token Cryptography** | `server/governanceStore.ts` (`scryptSync` + per-record salt + `crypto.timingSafeEqual`) | Passcodes and tokens verified via constant-time comparison; plaintext passcodes not stored | **PASS** |
| **Token Storage on Client** | `src/components/AdminGovernanceModal.tsx` | Admin bearer token kept strictly in ephemeral React state; never written to `localStorage`, `sessionStorage`, or `document.cookie` | **PASS** |
| **Path Traversal Protection** | `server.ts` `/api/passports/:code` | Strict ISO2 uppercase allowlist validation; tested `/api/passports/..%2F..%2Fpackage` returned **`400`** | **PASS** |
| **Request Input Validation** | `Zod` schemas (`RefreshBodySchema`, `AuthBodySchema`, `SourceRegisterBodySchema`, governance schemas) in `server.ts` | Malformed bodies rejected with `400` prior to store execution | **PASS** |
| **Public Read-Only Surface** | `/api/passports/:code`, `/api/visa/refresh`, static `/data/*` | Unauthenticated visitors can evaluate eligibility across all 199 passports without accessing governance mutations or secrets | **PASS** |
| **XSS & Outbound Link Safety** | React JSX bindings + `src.url.startsWith('https://')` & `rel="noopener noreferrer"` | No raw HTML injection sinks (`dangerouslySetInnerHTML`) used for untrusted source text; non-HTTPS URLs rejected before rendering clickable links | **PASS** |
| **Dependency Supply Chain** | `bun audit` (`bun audit v1.4.5`) | **`0` vulnerabilities** found across all **`353` packages** | **PASS** |

---

## 3. Vulnerabilities & Hardening Gaps

### Finding SEC-01 — SSRF Hostname & Redirect Bypasses (`High`)
- **Location:** `server/governanceStore.ts:84–107` (`isSafeOfficialHttpsUrl`) and `server/governanceStore.ts:2142` (`fetchSourceWithRetry`).
- **Observed Defects (Confirmed via Live Probe):**
  1. `isSafeOfficialHttpsUrl` checks `host === '::1'` (without brackets), whereas WHATWG `new URL()` preserves square brackets on IPv6 literal hosts (`hostname === '[::1]'`). Live verification confirmed `isSafeOfficialHttpsUrl` returned **`true`** for:
     - `https://[::1]/`
     - `https://[::ffff:127.0.0.1]/`
     - `https://[fc00::1]/`
     - `https://[fe80::1]/`
     - `https://0.0.0.0/`
  2. `fetchSourceWithRetry` uses `fetch(url)` with default `redirect: 'follow'`, allowing an approved public HTTPS source to redirect (`301`/`302`) to internal loopback, cloud metadata (`169.254.169.254`), or RFC1918 addresses without re-validating redirect targets.
  3. No pre-connection DNS resolution check (`dns.lookup(..., { all: true })`) prevents DNS rebinding or external A/AAAA records pointing to private CIDRs.
- **Remediation:**
  - Strip brackets (`host.replace(/^\[|\]$/g, '')`) and normalize IPv4-mapped IPv6 addresses (`::ffff:...`).
  - Explicitly block `0.0.0.0/8`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, `::`, `::1`, `fc00::/7`, and `fe80::/10`.
  - Resolve DNS records and validate all resolved IP addresses before opening the request; set `redirect: 'manual'` and validate every redirect `Location` URL through the same filter (capped at max 3 hops).

---

### Finding SEC-02 — Unthrottled Admin Login & Open First-Run Claim (`High`)
- **Location:** `server.ts:269–305`, `.env.example` (`VISA_ADMIN_TOKEN=`).
- **Observed Defects:**
  1. Unlike `POST /api/visa/refresh` (which enforces an in-memory 20 requests/minute per-IP limiter), `POST /api/admin/auth/login` and `POST /api/admin/auth/claim` have **zero rate limiting or account lockout**. Live verification confirmed `25` consecutive invalid login attempts all processed and returned `401` without throttling.
  2. `.env.example` leaves `VISA_ADMIN_TOKEN=` empty and `data/db/admin-auth.json` does not exist on disk (`authExists: false`). If deployed to production without setting `VISA_ADMIN_TOKEN` or pre-claiming admin credentials, **`POST /api/admin/auth/claim` can be claimed by the first unauthenticated internet visitor**.
- **Remediation:**
  - Add sliding-window rate limiting + temporary lockout/backoff to `/api/admin/auth/login` and `/api/admin/auth/claim`.
  - In production (`NODE_ENV === 'production'`), refuse `/api/admin/auth/claim` unless explicitly enabled via a one-time bootstrap token (`VISA_ADMIN_TOKEN`), and log a startup warning or fail fast if admin credentials are unconfigured.

---

### Finding SEC-03 — Ephemeral In-Memory Sessions & Missing Server Revocation (`Medium`)
- **Location:** `server/governanceStore.ts:138, 217–220`, `src/components/AdminGovernanceModal.tsx`.
- **Observed Defects:**
  - Admin bearer tokens are stored solely in an in-memory `Map` with an 8-hour TTL (`28,800,000 ms`). Server restarts invalidate active admin sessions, and multi-instance/horizontal scaling is unsupported without sticky sessions or shared storage.
  - Clicking Sign Out in `AdminGovernanceModal.tsx` discards the token in client state only; there is no `POST /api/admin/auth/logout` endpoint to revoke an issued token server-side prior to expiry.
- **Remediation:**
  - Add `POST /api/admin/auth/logout` calling `store.revokeSession(token)` and bind session storage to an external/shared store or signed stateless tokens with a server revocation list for horizontal deployments.

---

### Finding SEC-04 — Non-Atomic Persistence & Bounded Audit Retention (`Medium`)
- **Location:** `server/governanceStore.ts:278–298` and state mutation methods (`auditHistory` capped at `500`, `changeDetections` capped at `200`).
- **Observed Defects:**
  - `saveState()` performs direct synchronous `fs.writeFileSync(stateFilePath, ...)` without temp-file atomic rename or concurrency locking; a mid-write crash or concurrent async refresh + governance publish can risk partial writes or lost updates.
  - `auditHistory` (`slice(0, 500)`) and `changeDetections` (`slice(0, 200)`) truncate older entries in JSON memory, which is insufficient for long-horizon compliance auditing in high-activity deployments.
- **Remediation:**
  - Serialize state writes through an async write queue + atomic write (`writeFile` temp + `fsync` + `renameSync`) or migrate governance state and append-only audit logs to a transactional database (e.g., PostgreSQL / SQLite WAL).

---

### Finding SEC-05 — Defensive HTTP Security Headers & Unused Metadata Flag (`Low`)
- **Location:** `server.ts`, `metadata.json`.
- **Observed Defects:**
  - Express responses do not emit standard hardening headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cache-Control: no-store` on `/api/admin/*` responses).
  - `metadata.json` declares `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` even though the codebase contains zero LLM/Gemini API calls or client keys (benign runtime footprint, minor configuration hygiene).
- **Remediation:**
  - Add lightweight Express response headers middleware (preserving iframe compatibility cleanly) and `Cache-Control: no-store` on authenticated `/api/admin/*` routes.

---

## 4. Security Release Gate Recommendation

- **Limited Beta:** Acceptable **only** when deployed behind TLS with `VISA_ADMIN_TOKEN` explicitly provisioned in server environment variables and public source registration restricted to verified HTTPS government domains.
- **General Production Blockers:** Fix **SEC-01** (SSRF IPv6/redirect/DNS checks) and **SEC-02** (login rate limiting + production claim lock) before opening general availability.
