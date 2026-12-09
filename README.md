# Global Visa Eligibility Map (Visaguide)

An interactive, map-first geospatial platform for evaluating international visa requirements and travel eligibility across **199 ordinary-passport nationalities** and **241 global destinations**, separated into independent frontend and backend applications.

---

## Architecture Overview

| Package | Stack | Hosting Target | Path |
| :--- | :--- | :--- | :--- |
| **`frontend/`** | React 19, Vite 8, TypeScript, Tailwind CSS v4, MapLibre GL JS | `https://visaguide.vis6ky.com` (Static hosting) | `/frontend` |
| **`backend/`** | Node.js 22, Express 4, TypeScript, Zod | `https://api.visaguide.vis6ky.com` (Node.js server) | `/backend` |
| **`shared/types/`** | TypeScript (`@visaguide/shared-types`) | Compile-time API & domain types | `/shared/types` |

- The **frontend** renders the MapLibre vector & microstate map, collects travel profile inputs, and communicates exclusively via HTTPS JSON API calls through `frontend/src/services/apiClient.ts` (`VITE_API_BASE_URL`).
- The **backend** runs all three eligibility evaluation engines (`PassportEligibilityEngine`, `ResidenceEligibilityEngine`, `ThirdCountryVisaEligibilityEngine`) and `CombinedEligibilityResolver` server-side via `POST /api/eligibility/evaluate`, persists governance rules/snapshots, and monitors official government immigration portals.

---

## Key Features

- **Three-Layer Eligibility & Combined Resolver:** Evaluates citizenship/passport baseline (Layer 1), legal residence exemptions (Layer 2), and qualifying third-country visas/permits (Layer 3) with progressive clarification prompts and six-month validity disclosure.
- **Authoritative Provenance & Anti-Hallucination:** Verified Tier 1/2 official sources govern confirmed classifications; unverified or conflicting corridors explicitly remain **Unknown / Grey** rather than guessing Visa Required or Visa Free.
- **Enterprise Governance & Security:** Immutable rule version history, pre-approval impact preview, snapshot rollback, SSRF DNS-pinning guard, strict CORS origin allowlisting, rate-limited admin auth, and atomic `monitor.lock` source scheduling.
- **Interactive Vector Map:** Mercator & Globe projections, microstate markers, country search with fly-to navigation, Travel Profile sidebar, single-line bottom Eligibility Legend bar, and Country Detail drawer.

---

## Repository Structure

```text
visaguide/
├── shared/types/               # @visaguide/shared-types package
├── backend/                    # Standalone Express 4 REST API & datasets
│   ├── src/                    # server.ts, app.ts, routes, middleware, engine, governance, monitoring
│   ├── data/                   # Rule datasets, official source registry & governance DB
│   ├── scripts/                # Geo normalization, rule ingestion & source verification CLIs
│   └── tests/                  # 13 Vitest suites (110 tests)
├── frontend/                   # Standalone React 19 + Vite 8 static SPA
│   ├── src/                    # App, services/apiClient.ts, components, geo & map utilities
│   ├── public/data/            # Static GeoJSON boundaries & destination catalog only
│   └── tests/                  # 5 Vitest suites (22 tests)
├── docs/                       # Architecture specs, API docs, deployment guides & reports
├── dev.mjs                     # Concurrent local dev runner (frontend :3000 + backend :3001)
└── .github/workflows/deploy.yml # Builds & deploys frontend/dist to Hostinger
```

---

## Local Development

### Prerequisites
- **Node.js** v22.x (or v20+)
- **npm** v10+

### Install Dependencies

```bash
npm run install:all
```

### Run Frontend & Backend Together Locally

```bash
npm run dev
```

- Frontend runs at `http://localhost:3000` (proxies `/api` to `http://127.0.0.1:3001`).
- Backend runs independently at `http://127.0.0.1:3001`.

### Run Independently

```bash
# Terminal 1 — Backend API
npm --prefix shared/types run build
npm --prefix backend run dev

# Terminal 2 — Frontend SPA
npm --prefix frontend run dev
```

---

## Build, Lint & Test

```bash
# Build shared types, backend bundle, and frontend static dist
npm run build

# Type-check all packages
npm run lint

# Run all 132 automated tests (110 backend + 22 frontend)
npm test
```

---

## Documentation

- [Separated Frontend & Backend Architecture](docs/FRONTEND_BACKEND_ARCHITECTURE.md)
- [Backend REST API Reference](docs/API_REFERENCE.md)
- [Independent Deployment Guide (Hostinger + Node.js API)](docs/INDEPENDENT_DEPLOYMENT_GUIDE.md)
- [Environment Configuration Reference](docs/ENVIRONMENT_CONFIGURATION.md)
- [Data Persistence & Official Source Monitoring](docs/DATA_PERSISTENCE_AND_MONITORING.md)
- [Migration & Regression Report](docs/MIGRATION_REGRESSION_REPORT.md)
