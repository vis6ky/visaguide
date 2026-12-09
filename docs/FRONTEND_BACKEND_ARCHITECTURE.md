# Visaguide — Separated Frontend & Backend Architecture

## Overview

Visaguide is split into two independent, separately deployable applications connected strictly over HTTPS JSON APIs and sharing only compile-time TypeScript contracts via `@visaguide/shared-types`:

| Package | Runtime & Stack | Production Target | Artifact |
| :--- | :--- | :--- | :--- |
| `shared/types/` | TypeScript 7 (`@visaguide/shared-types`) | Compile-time shared contracts | `shared/types/dist/` |
| `backend/` | Node.js 22 + Express 4 + TypeScript | `https://api.visaguide.vis6ky.com` | `backend/dist/server.js` |
| `frontend/` | React 19 + Vite 8 + Tailwind CSS v4 + MapLibre GL JS | `https://visaguide.vis6ky.com` | `frontend/dist/` |

## Strict Isolation Boundaries

1. **No Shared Runtime Engine in Frontend:**
   - All three eligibility engines (`PassportEligibilityEngine`, `ResidenceEligibilityEngine`, `ThirdCountryVisaEligibilityEngine`) and `CombinedEligibilityResolver` live exclusively inside `backend/src/engine/`.
   - The frontend communicates exclusively through `frontend/src/services/apiClient.ts` (`VisaguideApiClient`), sending travel profiles to `POST /api/eligibility/evaluate` and rendering the returned state.
2. **No Frontend Static Hosting in Backend:**
   - `backend/src/app.ts` mounts only `/api/*` routers (`healthRoutes`, `destinationRoutes`, `eligibilityRoutes`, `visaRoutes`, `adminRoutes`).
   - Requests outside `/api/*` return `404`; the backend never serves `frontend/dist/`, never imports Vite, and starts cleanly without any `frontend/` directory present.
3. **Static Geospatial Data Only in Frontend:**
   - `frontend/public/data/` contains strictly the 3 non-sensitive geospatial rendering files:
     - `countries.catalog.json` (242 catalog records; 241 non-Antarctica destinations; 199 selectable ordinary passports)
     - `countries.geo.json` (polygon geometries)
     - `microstates.geo.json` (point coordinates for small jurisdictions)
   - All rule datasets (`backend/data/rules/`), governance manifests (`backend/data/db/`), source registry, and verification scripts (`backend/scripts/`) reside exclusively on the backend.
4. **Zero Secrets in Frontend Build:**
   - The frontend reads only `VITE_API_BASE_URL` at build time (or uses `/api` proxy in local dev via `frontend/vite.config.ts`).
   - Admin bearer tokens are held strictly in React component state memory inside `AdminGovernanceModal.tsx` and are never written to `localStorage` or `sessionStorage`.

## Repository Layout

```text
visaguide/
├── shared/types/               # @visaguide/shared-types (API & domain interfaces)
├── backend/
│   ├── src/
│   │   ├── app.ts              # Express app factory (CORS, headers, JSON, routers)
│   │   ├── server.ts           # Standalone HTTP server (0.0.0.0:PORT + graceful shutdown)
│   │   ├── config/paths.ts     # Environment-configurable data & DB paths
│   │   ├── middleware/         # cors.ts, rateLimiter.ts, authRateLimiter.ts, securityHeaders.ts, errorHandler.ts
│   │   ├── routes/             # healthRoutes, destinationRoutes, eligibilityRoutes, visaRoutes, adminRoutes
│   │   ├── services/           # eligibilityService.ts (server-side CombinedEligibilityResolver runner)
│   │   ├── engine/             # 3-layer eligibility engines + CombinedEligibilityResolver + validity checks
│   │   ├── governance/         # governanceStore.ts (multi-layer versioning, rollback, scheduler lock)
│   │   └── monitoring/         # sourceMonitor.ts (HTML normalization, diffing, ssrfGuard.ts)
│   ├── data/                   # Rule datasets (passports/, residence/, documents/, sources.json, index.json)
│   ├── scripts/                # Geo normalization, rule ingestion & automated source verification CLIs
│   └── tests/                  # 13 Vitest integration & engine suites (110 tests)
├── frontend/
│   ├── src/
│   │   ├── App.tsx             # Map-first UI shell & API-driven evaluation state
│   │   ├── services/apiClient.ts # Typed HTTP client (VITE_API_BASE_URL, AbortController, ApiError)
│   │   ├── components/         # WorldMap, TravelProfilePanel, CategoryLegend, CountryDetailPanel, AdminGovernanceModal
│   │   ├── lib/                # Geospatial loaders, MapLibre style builder, featureStateSync
│   │   └── utils/              # UI formatting helpers (zero rule evaluation logic)
│   ├── public/data/            # Static GeoJSON & catalog JSON only
│   └── tests/                  # 5 Vitest + Testing Library suites (22 tests)
├── dev.mjs                     # Concurrent local development runner (frontend :3000 + backend :3001)
└── docs/                       # Platform architecture, governance reports & deployment guides
```

## Request & Data Flows

### Public Travel Eligibility Evaluation
1. User opens `https://visaguide.vis6ky.com` -> static frontend loads `countries.catalog.json`, `countries.geo.json`, and `microstates.geo.json` and renders a neutral grey MapLibre canvas.
2. User selects a passport (e.g. `IN`), optional residence (`AE`), optional third-country visas, travel purpose, or planned stay duration.
3. Frontend calls `POST https://api.visaguide.vis6ky.com/api/eligibility/evaluate` with an `AbortController` to cancel superseded in-flight requests.
4. Backend `ServerEligibilityService` validates the Zod request schema, loads active rules + published overrides from `VisaGovernanceStore`, runs `CombinedEligibilityResolver` across all 241 destinations, and returns serialized results, counts, confidence metrics, freshness badges, and pending conditional questions.
5. Frontend hydrates `Map<string, EligibilityResult>`, synchronizes MapLibre `feature-state` across polygons and microstates, and updates the single-line bottom `CategoryLegend` and `CountryDetailPanel`.

### Governance & Official Source Monitoring
1. Admin authenticates inside `AdminGovernanceModal` via `POST /api/admin/auth/login` (or dev-only `POST /api/admin/auth/claim`).
2. Bearer token is stored only in React memory and sent via `Authorization: Bearer <token>` over CORS-restricted HTTPS to `/api/admin/*`.
3. Published rule changes create immutable rule version records, persist snapshots in `backend/data/db/visa-governance.json`, invalidate cached resolver lookups, and immediately reflect in subsequent `POST /api/eligibility/evaluate` responses.
