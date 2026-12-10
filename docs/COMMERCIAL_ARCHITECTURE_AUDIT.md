# Commercial Architecture Audit (Phase 0)

**Date:** 2026-12-10  
**Scope:** Existing Visaguide platform (`shared/types`, `backend`, `frontend`, `.github/workflows`)  
**Status:** Phase 0 Audit — Read-Only Inspection Completed

---

## 1. Executive Summary

Visaguide is currently structured as a cleanly separated three-package TypeScript monorepo:
- **`shared/types/`** (`@visaguide/shared-types`): Compile-time contracts for eligibility engines, governance workflows, source registries, and API payloads.
- **`backend/`** (`@visaguide/backend`): Standalone Node.js 22 + Express 4 REST API serving eligibility evaluations, rule bundles, official source monitoring, and admin governance workflows.
- **`frontend/`** (`@visaguide/frontend`): Standalone React 19 + Vite 8 + MapLibre GL JS + Tailwind CSS v4 static SPA deployed independently (Hostinger static hosting via `.github/workflows/deploy.yml`).

No user accounts, commercial billing, subscription entitlements, affiliate tracking, or B2B API key metering currently exist in the codebase. All existing endpoints serve either anonymous public visa eligibility queries or single-tenant administrator governance actions.

---

## 2. Actual Build, Script, and Deployment Architecture

### 2.1 Root Workspace (`package.json`, `dev.mjs`, `server.ts`)
- **Scripts:** `dev` (`node dev.mjs`), `start` (`node backend/dist/server.js`), `postinstall` (`npm run install:all && npm run build:shared`), `build`, `lint`, `test`, `clean`, and data/source CLIs (`normalize:geo`, `ingest:passports`, `ingest:residence`, `ingest:documents`, `verify:sources`).
- **`dev.mjs`:** Launches `backend` on `BACKEND_PORT` (default `3001`) and `frontend` on port `3000`, forwarding `VITE_DEV_PROXY_TARGET=http://127.0.0.1:3001`.
- **Production bundling:** `npm run build` compiles `shared/types`, bundles `backend/src/server.ts` via `esbuild` into `backend/dist/server.js` (ESM, `--packages=external`), builds `frontend/dist` via Vite, and copies static assets to root `dist/` for full-stack single-host fallback while preserving independent deployment.

### 2.2 Shared Types (`shared/types/package.json`, `shared/types/src/*`)
- Zero runtime dependencies; TypeScript `tsc -p tsconfig.json` emits `.d.ts` and `.js` into `shared/types/dist/`.
- Files: `eligibility.ts`, `governance.ts`, `api.ts`, `index.ts`.

### 2.3 Backend (`backend/package.json`, `backend/src/*`)
- **Runtime Dependencies:** `@visaguide/shared-types`, `dotenv`, `express` (`^4.21.2`), `zod` (`^4.6.7`).
- **Entry Points:** `backend/src/server.ts` (HTTP server + monitoring scheduler + optional static `dist/` mount) and `backend/src/app.ts` (`createGovernanceApp`).
- **Eligibility Engines (`backend/src/engine/`):**
  - Layer 1: `passportEngine.ts` (`PassportEligibilityEngine`)
  - Layer 2: `residenceEngine.ts` + `residence.ts` (`ResidenceEligibilityEngine`)
  - Layer 3: `thirdCountryVisaEngine.ts` + `documents.ts` (`ThirdCountryVisaEligibilityEngine`)
  - Combined: `combinedEligibilityResolver.ts` (`CombinedEligibilityResolver`)
  - Validity & Freshness: `validity.ts`, `freshness.ts`, `eligibilityState.ts`
  - Service wrapper: `backend/src/services/eligibilityService.ts` (`ServerEligibilityService`)
- **Governance & Monitoring:**
  - `backend/src/governance/governanceStore.ts` (`VisaGovernanceStore`): Single-file atomic JSON persistence (`backend/data/db/visa-governance.json` and `backend/data/db/admin-auth.json`), in-memory admin session map (`Map`), scrypt password hashing, snapshot rollback, and immutable rule version history.
  - `backend/src/monitoring/scheduler.ts`, `sourceMonitor.ts`, `ssrfGuard.ts`: Background 15-minute scheduler with `monitor.lock` file locking and DNS-pinned SSRF guard.

### 2.4 Frontend (`frontend/package.json`, `frontend/src/*`, `.github/workflows/deploy.yml`)
- **Dependencies:** `@visaguide/shared-types`, `lucide-react`, `maplibre-gl`, `motion`, `react` (`^19.0.1`), `react-dom`.
- **API Client:** `frontend/src/services/apiClient.ts` (`VisaguideApiClient`) communicates with the backend via `VITE_API_BASE_URL` (or `/api` in local dev proxy).
- **State Persistence:** Profile choices (citizenship, residence, held visas) are held strictly in React component state (`App.tsx`). No user login, cookies, or localStorage token persistence exist.
- **CI/CD (`.github/workflows/deploy.yml`):** Tests both backend and frontend on Node 22, builds `frontend/dist` with `VITE_API_BASE_URL`, checks that `frontend/dist` contains no secrets/rules/localhost URLs, and deploys static assets to Hostinger via `lftp`.

---

## 3. Persistence Layer Assessment for Commercialization

| Store | Current Mechanism | Suitability for Visa Rules & Governance | Suitability for Commercial SaaS Data |
| :--- | :--- | :--- | :--- |
| Static Rule Bundles (`backend/data/rules/**`) | Immutable baseline JSON files | **High** — Read-only, cached in memory, version-controlled | **Unsuitable** — Static files cannot store dynamic multi-user data |
| Governance DB (`backend/data/db/visa-governance.json`) | Single JSON file rewrite (`fs.renameSync`) | **Adequate** — Low write frequency (admin updates & monitor logs) | **Unsuitable** — Full-file rewrite locks, no ACID transactions, no relational foreign keys, no row-level concurrency for user accounts, webhooks, or API usage metering |
| Sessions (`VisaGovernanceStore.sessions`) | Process-local `Map` | **Adequate** — Single admin process | **Unsuitable** — Lost on restart; cannot scale across multi-user or multi-instance deployments |

**Architectural Conclusion:** Keep existing static JSON rule files (`backend/data/rules/`) and `VisaGovernanceStore` completely intact for visa data & governance. Introduce **PostgreSQL** exclusively for the new commercial domain (`users`, `traveller_profiles`, `saved_trips`, `subscriptions`, `webhook_events`, `affiliate_partners`, `affiliate_clicks`, `b2b_clients`, `b2b_api_keys`, `b2b_usage_logs`, `commercial_audit_logs`), keeping commercial persistence strictly isolated from eligibility tables.
