# Technology Stack Decisions

Every major technology choice below documents the **Decision**, **Reason**, **Alternatives Considered**, **Trade-offs**, and **Future Implications**.

---

## 1. Map Rendering Engine: MapLibre GL JS

- **Decision:** Use **MapLibre GL JS** (v5.x, BSD-3-Clause open-source license) as the core map rendering engine, paired with `pmtiles` or pre-processed GeoJSON country boundary data.
- **Reason:**
  - Hardware-accelerated WebGL rendering handles 200+ complex multi-polygon country geometries (e.g., Indonesia, Canada, Norway, Russia, Chile) smoothly at 60fps during continuous zoom/pan.
  - Native `promoteId` + `map.setFeatureState()` updates polygon fill colors directly on the GPU in < 5ms when the user modifies their travel profile—without re-uploading GeoJSON geometries or recreating DOM/SVG elements.
  - Supports both **Mercator** and **3D Globe** projections (`setProjection({ type: 'globe' })`) natively.
  - 100% open-source (BSD-3-Clause), zero per-map-load fees, zero vendor lock-in, and no mandatory API keys or telemetry.
- **Alternatives Considered:**
  1. **Leaflet (BSD-2-Clause):** Tiny footprint (~40 KB gzipped) and simple API, but renders vectors via DOM SVG or 2D Canvas. Multi-polygon world boundaries at medium-to-high detail (Natural Earth 1:50m or 1:10m) cause noticeable lag during rapid zooming/panning and require re-styling every layer on data change. No native globe projection.
  2. **Mapbox GL JS (v2/v3+ Proprietary):** Nearly identical API and GPU performance to MapLibre, but shifted to a proprietary license requiring a Mapbox Access Token and metered per-map-load billing (~50,000 free loads/month, then paid). Unnecessary lock-in for a standalone open-data map.
  3. **Google Maps Platform (Dynamic Maps + Cloud Data-Driven Styling):** Excellent for street navigation, Places POI search, and routing, but overkill for pure administrative country polygon choropleths. Charges per dynamic map load (~$7/1,000 loads after monthly credit) and ties polygon styling to Google Cloud Console / API keys rather than pure open data pipelines.
- **Trade-offs:**
  - Larger JS bundle (~220–260 KB gzipped vs. Leaflet's ~40 KB) and requires WebGL support in the client browser.
  - Requires supplying our own basemap / boundary tiles (solved cleanly with Natural Earth GeoJSON/PMTiles + minimal offline/self-hosted or open vector style).
- **Future Implications:**
  - If we transition from GeoJSON (`ne_50m` / simplified `ne_10m`) to vector tiles (`PMTiles` via `protomaps`) for ultra-sharp coastline zoom at street level, MapLibre GL JS supports `pmtiles://` protocol seamlessly with minimal code changes.

---

## 2. Geographic Data & Country Boundaries

- **Decision:** Use **Natural Earth (`ne_50m_admin_0_countries` for primary display, optionally paired with `ne_110m` for ultra-fast initial load or `ne_10m` via PMTiles for territories)**, pre-processed at build time into a clean, canonicalized TopoJSON/GeoJSON with repaired `ISO_A2_EH` codes and explicit territory identifiers.
- **Reason:**
  - Public domain licensing (no attribution restrictions or commercial barriers).
  - Separates sovereign states and key territories clearly, and supports pre-simplification (`mapshaper`) to keep payload under ~400–700 KB gzipped while preserving crisp borders.
  - Directly addresses known Natural Earth `-99` ISO quirks (France, Norway, Kosovo, Northern Cyprus, Somaliland) during a build-time normalization step.
- **Alternatives Considered:**
  1. **geoBoundaries:** Very high resolution (ADM0), great academic provenance (CC-BY 4.0), but raw geometries are often tens of megabytes and require heavy simplification for browser delivery.
  2. **world-atlas (`countries-110m.json`):** Ultra-small (~100 KB), but uses numeric ISO 3166-1 IDs, lacks several microstates/territories (e.g., Vatican, Monaco, Singapore island detail, overseas territories), and has coarse coastlines at zoom ≥ 4.
- **Trade-offs:**
  - Natural Earth occasionally groups or separates disputed territories according to its default worldview; we must maintain an explicit `territory_mapping.json` override table.
- **Future Implications:**
  - Pre-processing boundaries via a deterministic build script lets us upgrade to vector PMTiles (`tippecanoe` -> `pmtiles`) later without changing country IDs or eligibility engine contracts.

---

## 3. Frontend Stack: React 19 + TypeScript + Tailwind CSS v4

- **Decision:** React 19 + TypeScript (strict mode) + Vite + Tailwind CSS v4 + Lucide React icons.
- **Reason:**
  - Matches the workspace runtime directly with zero extra framework overhead.
  - Strict TypeScript ensures compile-time safety across complex union types (`EligibilityCategory`, `TravelDocument`, `RuleCondition`, `VerificationStatus`).
  - Tailwind CSS enables a sleek, responsive floating-HUD layout (glassmorphic or crisp high-contrast panels over a full-bleed map) with small CSS bundle output.
- **Alternatives Considered:**
  1. **Next.js App Router:** Adds SSR complexity that provides minimal value for an interactive WebGL map canvas where the primary experience is client-side geospatial state.
  2. **Vanilla TypeScript + Web Components:** Smaller bundle, but slower UI iteration for searchable comboboxes, expandable document modals, and accessible mobile bottom sheets.
- **Trade-offs:**
  - React must **not** wrap MapLibre render frames in React state; `map.setFeatureState()` must be driven imperatively inside a `useEffect` whenever `eligibilityResults` changes.
- **Future Implications:**
  - Easy to extract the Pure TypeScript Eligibility Engine into a standalone `@visa-map/engine` npm package or Node.js microservice later.

---

## 4. State Management & Persistence

- **Decision:** Lightweight React state + URL query parameters (`?p=IN&r=AE&...` for shareable passport/residence views without leaking sensitive document dates/numbers) + optional `localStorage` persistence for the user's local travel profile.
- **Reason:**
  - Avoids Redux/heavy global stores when state consists of: `TravelProfile`, `EligibilityResultMap`, `selectedDestinationIso`, and `searchQuery`.
- **Alternatives Considered:**
  1. **Redux Toolkit / Zustand:** Unnecessary boilerplate for ~4–5 cohesive state slices (Zustand could be added later only if UI complexity grows substantially).
- **Trade-offs:**
  - Must ensure sensitive document details (like exact visa expiration dates) are kept in memory / explicit local storage rather than encoded into shareable URLs by default.

---

## 5. Validation, Testing & Tooling

- **Decision:** **Zod** (for strict runtime validation of JSON rule datasets and user-entered document schemas) + **Vitest** (for unit/integration tests of the deterministic eligibility engine) + **Playwright** (for E2E map rendering & UI flows).
- **Reason:**
  - Visa rules are safety-critical reference data; malformed JSON or missing source URLs must fail CI builds before reaching production.
- **Alternatives Considered:**
  1. **Jest:** Slower ESM/TS setup compared to Vitest on Vite projects.
- **Trade-offs:**
  - Adds small build-time/runtime schema validation overhead (Zod validation on rule ingestion runs primarily at build/CI time to keep client runtime fast).

---

## 6. Recommended Final Technology Stack Summary

| Layer | Choice | License |
|---|---|---|
| **UI Framework** | React 19 + TypeScript | MIT |
| **Build Tool** | Vite | MIT |
| **Styling** | Tailwind CSS v4 + Lucide Icons | MIT / ISC |
| **Map Engine** | MapLibre GL JS (v5) | BSD-3-Clause |
| **Geodata** | Natural Earth (`ne_50m_admin_0_countries`, normalized) | Public Domain |
| **Eligibility Engine** | Pure TypeScript standalone module | Project License |
| **Data Validation** | Zod + Build-time CI Pipeline | MIT |
| **MVP Data Hosting** | Static sharded JSON + CDN (upgradeable to Express + PostgreSQL) | N/A |
| **Testing** | Vitest (unit/integration) + Playwright (E2E) | MIT / Apache-2.0 |
