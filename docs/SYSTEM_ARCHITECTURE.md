# System Architecture

## 1. Architectural Philosophy

The system follows a **Clean Decoupled Geospatial Architecture** with three strict separation boundaries:

1. **Presentation & Map Rendering Layer (UI + MapLibre GL JS):** Responsible solely for viewport layout, user input, map camera control, and binding normalized `EligibilityResult` objects to GPU polygon styles. Contains **zero** immigration rule logic.
2. **Deterministic Eligibility Engine (Pure TypeScript Domain Core):** Pure, side-effect-free calculation module taking `(TravelProfile, RuleIndexes, EvaluationDate)` and returning `Map<DestinationISO, EligibilityResult>`. Runs identically in browser, Node.js CLI/tests, or backend APIs.
3. **Data & Verification Pipeline (Curated Datasets + Provenance Validator):** Offline/CI ingestion and verification workflow that normalizes official government sources and vetted open datasets into versioned, schema-validated JSON artifacts with provenance hashes and staleness checks.

---

## 2. Architecture Diagram

```
+-----------------------------------------------------------------------------------+
|                                CLIENT APPLICATION (SPA)                           |
|                                                                                   |
|  +---------------------------+      +------------------------------------------+  |
|  | Floating UI Controls      |      | Full-Screen Map Canvas (MapLibre GL JS)  |  |
|  | - Citizenship Selector    |      | - Vector/GeoJSON Country Polygons        |  |
|  | - Residence Selector      |      | - GPU Feature-State Coloring (6 states)  |  |
|  | - Additional Docs Drawer  |      | - Hover Tooltip & Click Selection        |  |
|  | - Country Search          |      | - Globe / Mercator Toggle                |  |
|  | - Legend & Live Counters  |      +--------------------+---------------------+  |
|  +-------------+-------------+                           ^                        |
|                | TravelProfile                           | Normalized             |
|                v                                         | EligibilityResult Map  |
|  +-------------------------------------------------------+---------------------+  |
|  |              DETERMINISTIC ELIGIBILITY ENGINE (Pure TS Module)              |  |
|  |  1. Lookup Baseline Passport Rule    2. Lookup Residence Exemptions          |  |
|  |  3. Lookup Additional Doc Exemptions 4. Evaluate Conditions & Validity      |  |
|  |  5. Resolve Precedence / Conflicts   6. Emit Traceable EligibilityResult    |  |
|  +-------------------------------------------------------+---------------------+  |
|                                                          ^                        |
|                                                          | Indexed Rule Bundles   |
|  +-------------------------------------------------------+---------------------+  |
|  |               STATIC / CDN DATA STORE (Phase 1–5 MVP)                       |  |
|  |  - countries.json (ISO-2, territories, flags, centroids)                    |  |
|  |  - ne_50m_countries.geojson / pmtiles (normalized ISO_A2_EH geometries)     |  |
|  |  - passport_rules.{passport}.json (sharded or compact binary/JSON index)    |  |
|  |  - residence_exemptions.json & document_exemptions.json                     |  |
|  |  - sources.json (official URLs, verification dates, confidence statuses)    |  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
                                           ^
                                           | Build-time / Scheduled Sync
+-----------------------------------------------------------------------------------+
|                        DATA INGESTION & VERIFICATION PIPELINE (CI / Scripts)      |
|  - Schema Validator (Zod / JSON Schema)                                           |
|  - Cross-Source Conflict Detector & Staleness Auditor                             |
|  - Official Source Link Checker & Country-Code Canonicalizer                      |
+-----------------------------------------------------------------------------------+
```

---

## 3. MVP vs. Scale-Out Backend Strategy

### Decision: Static-First CDN Architecture for MVP, Optional Thin API for Scale

- **Decision:** Start with static, pre-indexed, build-verified JSON/GeoJSON/PMTiles bundles served via CDN (no mandatory database server in Phases 1–4), while keeping the Eligibility Engine behind an abstract `RuleRepository` interface so a PostgreSQL-backed API (`/api/eligibility`) can be swapped in seamlessly if dataset size or dynamic admin curation grows.
- **Reason:**
  - The bilateral passport matrix (~200 passports × ~210 destinations = ~42,000 base pairs) plus ~1,000–3,000 residence/visa exemption rules is small enough when **sharded by passport ISO code** (~15–30 KB gzipped per passport file!) to load instantaneously in the browser.
  - Eliminates server cold starts, database hosting overhead, and API latency during profile updates.
  - Allows instant client-side recalculation (< 10ms) whenever the user toggles a held visa or changes its entry count/expiration date.
- **Alternatives Considered:**
  1. *Full-stack Express + PostgreSQL from Day 1:* Rejected for MVP because every slider/dropdown toggle would require a network round-trip, adding latency and operational complexity for read-heavy, slowly changing reference data.
  2. *Monolithic single JSON file containing all 42,000+ rules with full descriptions:* Rejected because downloading all 200 passports' metadata (~8–15 MB uncompressed) wastes bandwidth when a user only inspects 1–2 passports per session.
- **Trade-offs:**
  - *Pros:* Zero backend scaling bottleneck, sub-50ms interactive updates, offline-friendly caching, easy deployment on static/edge hosting.
  - *Cons:* Adding an admin editorial UI or real-time rule overrides later requires introducing a backend database/API (Phase 6+ extension).
- **Future Implications:**
  - By defining `RuleDataSource` as an async provider (`fetchPassportBundle(iso2)` + `fetchExemptionRules()`), migrating to an Express/Cloud SQL API or edge worker in the future requires zero changes to the Eligibility Engine or Map Renderer.

---

## 4. Data Sharding & Runtime Memory Architecture

To handle hundreds of thousands of historical/conditional rule records without slowing down the browser:

1. **Passport Sharding:** Base passport rules are split into per-passport chunks (`rules/passports/{ISO2}.json`, ~10–25 KB gzipped each) fetched on demand and cached in an in-memory `Map` + browser Cache/HTTP cache.
2. **Shared Exemption Index:** Residence-based exemptions (`rules/residence-exemptions.json`) and additional-document exemptions (`rules/document-exemptions.json`) are much sparser (~500–3,000 active rules globally) and are loaded once and indexed in memory by `destinationIso` and `qualifyingAuthority`.
3. **Source Dictionary Deduplication:** Official source metadata (`sources.json`) is stored once by `sourceId` rather than repeated inline across 42,000 rule records, cutting payload size by >60%.
4. **O(1) Lookup Indexing:** On load, rules are indexed into `Map<DestinationISO, Rule[]>` so evaluating all ~210 destinations takes O(D) (~210 iterations, < 5ms).
