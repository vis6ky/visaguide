# Architecture Decision Log (ADR)

This document consolidates all significant architectural decisions made during Phase 0, following the required structure: **Decision**, **Reason**, **Alternatives Considered**, **Trade-offs**, and **Future Implications**.

---

## ADR-001: MapLibre GL JS as Primary Map Engine
- **Decision:** Adopt **MapLibre GL JS (v5.x)** with `promoteId` + `setFeatureState` GPU styling.
- **Reason:** Purpose-built for high-performance WebGL choropleth polygon rendering, dynamic instant recoloring without geometry reload, Mercator + 3D Globe projection support, and BSD-3-Clause open-source licensing with zero usage fees or vendor telemetry.
- **Alternatives Considered:** Leaflet (DOM/SVG bottleneck on detailed multi-polygons; no native globe), Mapbox GL JS v2/v3+ (proprietary license + token + metered billing), Google Maps Platform (optimized for navigation/POIs; metered dynamic map loads + Google Cloud dataset coupling).
- **Trade-offs:** Slightly larger initial JS bundle (~220–260 KB gzipped vs. ~40 KB for Leaflet) and WebGL browser requirement.
- **Future Implications:** Supports drop-in migration from GeoJSON to self-hosted `PMTiles` vector tiles at any point with zero changes to the eligibility engine or UI contracts.

---

## ADR-002: Decoupled Pure TypeScript Eligibility Engine
- **Decision:** Isolate all visa calculation logic in a pure, side-effect-free TypeScript module (`@engine/evaluate`) completely independent of MapLibre GL JS and React.
- **Reason:** Enables deterministic unit testing across all edge cases, guarantees identical behavior across client and potential future Node.js backends, and ensures the map remains a pure visualization layer.
- **Alternatives Considered:** Embedding rule checks inside React hooks or MapLibre filter expressions. Rejected because MapLibre style expressions cannot express complex date-diff, prior-use, or conflict-precedence logic cleanly and cannot be unit-tested in isolation.
- **Trade-offs:** Requires an explicit mapping step (`EligibilityResult` -> `map.setFeatureState`), which takes < 5ms for ~210 countries.
- **Future Implications:** Can be extracted into an npm package, Web Worker, or Express API endpoint without rewriting business logic.

---

## ADR-003: Static Sharded JSON + CDN for MVP (API-Ready Interface)
- **Decision:** Serve passport-sharded JSON bundles (`rules/passports/{ISO2}.json`) and shared exemption datasets (`residence_exemptions.json`, `document_exemptions.json`) from static/CDN storage behind an async `RuleRepository` interface for Phases 1–5.
- **Reason:** Keeps MVP lightweight, eliminates database operational overhead, avoids network round-trips on every profile toggle, and enables < 50ms client-side recalculations.
- **Alternatives Considered:** Immediate Express + PostgreSQL deployment (unnecessary latency/infra for MVP read-only reference data) or a single monolithic 10+ MB JSON file (slow initial load).
- **Trade-offs:** Editorial rule updates require a build/deploy or CDN invalidation rather than live admin database writes.
- **Future Implications:** Introducing PostgreSQL + Express `/api/rules` in Phase 6+ only requires implementing a new `ApiRuleRepository` adapter.

---

## ADR-004: Four-Dataset Separation & Strict Provenance Over Single-Matrix Aggregation
- **Decision:** Separate datasets into `passport_rules`, `residence_exemptions`, `document_exemptions`, and `conditional_overrides`, backed by mandatory `RuleSource` + `SourceVerification` records.
- **Reason:** Open passport matrices do not cover residence permits or third-country visa exemptions, and blindly merging third-party aggregators introduces silent errors.
- **Alternatives Considered:** Relying solely on a third-party open CSV matrix or scraping consumer visa sites. Rejected due to lack of condition granularity, missing provenance, and legal/licensing risks.
- **Trade-offs:** Curating official government exemptions requires structured manual/editorial verification rather than instant 100% global coverage on Day 1.
- **Future Implications:** Establishes a high-trust compliance foundation capable of integrating commercial feeds (e.g., Sherpa/Timatic) later if licensed.

---

## ADR-005: Natural Earth `ne_50m` Pre-Processed Boundaries with `ISO_A2_EH` Normalization
- **Decision:** Pre-process Natural Earth `ne_50m_admin_0_countries` at build time to normalize `-99` ISO codes (France `FR`, Norway `NO`, Kosovo `XK`), separate key immigration territories (`HK`, `MO`, `TW`, overseas territories), and provide microstate point markers.
- **Reason:** Natural Earth is public domain, crisp at global/regional zoom, and avoids recurring tile licensing fees—while build-time normalization eliminates runtime country-code mismatches.
- **Alternatives Considered:** Unprocessed Natural Earth GeoJSON at runtime (breaks France/Norway/Kosovo lookups), `world-atlas` 110m (too coarse, missing microstates).
- **Trade-offs:** Requires maintaining an explicit `territory_mapping.json` override file for disputed regions and overseas territories.
- **Future Implications:** Can later generate multi-zoom `PMTiles` directly from the same canonicalized boundary pipeline.

---

## ADR-006: Strict Precedence & "Never Optimistic" Conflict Resolution
- **Decision:** The Eligibility Engine enforces deterministic rule precedence (explicit prohibitions -> verified condition checks -> verified exemption tiers) and defaults unresolved/missing data to `unknown` (Grey) and conflicting data to the more restrictive verified rule.
- **Reason:** False-positive "Visa-free" indicators pose severe real-world risks to travelers (denied boarding, deportation). Accuracy and explicit uncertainty outweigh completeness.
- **Alternatives Considered:** "Pick the best/greenest category among matching rules." Rejected explicitly as unsafe.
- **Trade-offs:** Users may see more Grey (`Unknown`) or `Visa required` (when visa attributes are incomplete) than on optimistic travel blogs, requiring clear UI explanations (`rejectedExemptions`).
- **Future Implications:** Builds strong user trust and prepares the engine for strict compliance auditing.

---

## ADR-007: Client-Only Travel Profile Storage (Privacy-First)
- **Decision:** Keep user travel profiles (citizenship, residence, held visas, expiry dates) strictly in browser memory / opt-in localStorage for MVP with zero mandatory accounts or backend profile tracking.
- **Reason:** Protects sensitive traveler immigration metadata, minimizes compliance scope, and keeps the UX frictionless.
- **Alternatives Considered:** Mandatory user authentication with cloud-saved profiles. Rejected per product simplicity and privacy goals.
- **Trade-offs:** No automatic cross-device sync in MVP.
- **Future Implications:** Any future optional backend API must enforce strict data minimization (no passport numbers, names, or PII).

---

## ADR-008: Partially Verified Open Baseline Policy (Approved)
- **Decision:** Use the MIT-licensed open passport dataset (`ilyankou/passport-index-dataset`) strictly as a `partially_verified` research baseline in Phase 2, while requiring official government immigration/MFA sources to upgrade any rule to `verified_official`. Unknown or insufficiently verified destinations remain Grey (`unknown`).
- **Reason:** Provides broad initial visual baseline without ever misrepresenting aggregator data as confirmed official law, and prevents silent optimism.
- **Alternatives Considered:** Strict official-only blank map (95%+ Grey initially) vs. unflagged aggregator display (unsafe).
- **Trade-offs:** Requires clear UI distinction between `partially_verified` and `verified_official` rules.
- **Future Implications:** Every corridor can be incrementally promoted to `verified_official` without schema changes.

---

## ADR-009: Zero-Cost MVP Data Strategy with Commercial Provider Readiness (Approved)
- **Decision:** Use a zero-cost data strategy for MVP prioritizing official government immigration and foreign affairs sources, while keeping the `RuleRepository` abstraction ready for future commercial visa APIs.
- **Reason:** Eliminates recurring API fees during MVP while guaranteeing future extensibility.
- **Alternatives Considered:** Immediate commercial API dependency (Sherpa, Visafar, IATA Timatic).
- **Trade-offs:** Manual/scripted curation needed for residence and third-country visa exemptions.
- **Future Implications:** Commercial data adapters can be plugged behind `RuleRepository` without touching the Eligibility Engine or Map Renderer.

---

## ADR-010: Independent Territory Granularity (Approved)
- **Decision:** Represent separate immigration jurisdictions independently on the map and in the data model—including Hong Kong (`HK`), Macau (`MO`), Taiwan (`TW`), Kosovo (`XK`), and relevant overseas territories where immigration rules differ—and handle microstates and disputed territories explicitly.
- **Reason:** Autonomous regions and overseas territories frequently enforce independent visa policies distinct from sovereign parent states.
- **Alternatives Considered:** Flattening territories into parent sovereign states.
- **Trade-offs:** Requires canonical ISO-2 + territory override mapping (`AU-IOA`, `AU-ATC`, `XS-SOL`, `XC-NCY`, `XI-KAS`) to eliminate Natural Earth `-99` and duplicate-code collisions.
- **Future Implications:** Supports territory-level rules seamlessly in Phases 2–5.

---

## ADR-011: Neutral Grey Initial Landing State & Mercator Default (Approved)
- **Decision:** Launch on a neutral Grey (`unselected`) world map with no preselected passport, prompting the user to select citizenship, using **Mercator** as the default projection with an optional **3D Globe** toggle. Changing projections must never mutate or recalculate eligibility results.
- **Reason:** Prevents false assumptions about user nationality and allows full global comparison at a glance in Mercator while supporting distortion-free polar/regional viewing in Globe mode.
- **Alternatives Considered:** Locale-guessed passport or 3D Globe default.
- **Trade-offs:** Initial screen relies on clear floating prompt to invite first passport selection.
- **Future Implications:** Decoupled projection state ensures MapLibre style/projection transitions preserve active `EligibilityResult` state cleanly.

---

## ADR-012: Free Public Utility Release Intent & Runtime Rule Independence (Approved)
- **Decision:** Launch as a free public utility with no authentication, subscriptions, or payments in the MVP, while preserving future commercial flexibility and ensuring visa rule datasets can be updated independently without rebuilding the frontend bundle.
- **Reason:** Maximizes accessibility and trust while keeping deployment decoupled via static/CDN JSON rule endpoints.
- **Alternatives Considered:** Gated accounts or hardcoded rules compiled directly into JS bundles.
- **Trade-offs:** Rule updates require dataset deployment/CDN refresh, cleanly separated from UI builds.
- **Future Implications:** Enables independent data-verification CI cycles and optional future SaaS/B2B tiers.

---

## ADR-013: Strict Public Grey Gating for `partially_verified` Baseline & Curated Official Overlay (Phase 2)
- **Decision:** Enforce at the pure `EligibilityEngine` boundary that **only** `verified_official` rules within an active effective date window (`effectiveFrom <= evaluationDate <= effectiveUntil`) produce colored public visa categories (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`). All `partially_verified` records from `ilyankou/passport-index-dataset` emit `category: 'unknown'` (Grey) publicly while preserving `researchRecord` metadata internally, and confirmed colors come exclusively from the verified government overlay (`scripts/data/verified-official-rules.ts`).
- **Reason:** Prevents unverified aggregator data from being misread as legally confirmed entry status while retaining structured baseline coverage in `public/data/rules/passports/{ISO2}.json` for incremental official verification.
- **Alternatives Considered:** Coloring the map directly from the MIT CSV with a disclaimer badge. Rejected per Phase 2 strict confidence policy.
- **Trade-offs:** Passports without official overlay coverage show 100% Grey (`unknown`) on the public map until their corridors are verified against official immigration/MFA sources.
- **Future Implications:** Promoting any corridor to colored eligibility requires only adding its verified official rule + HTTPS source in data files and re-running `npm run ingest:passports`, with zero frontend rebuilds.
