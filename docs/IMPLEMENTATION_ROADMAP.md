# Phased Implementation Roadmap

Each phase is strictly independent with explicit exit criteria. **Do not begin Phase 1 until Phase 0 is reviewed and approved.**

---

## Phase 0: Research & Architecture *(Approved & Complete)*
- **Scope:** Technology evaluation, visa data source research, normalized schema design, eligibility engine specification, map rendering spec, verification strategy, testing strategy, and open decisions.
- **Exit Criteria:** All 14 architecture documents approved; open decisions resolved.

---

## Phase 1: Interactive World Map & Country Boundaries *(Complete — Pending Review)*
- **Scope:**
  - Pre-process Natural Earth `ne_50m_admin_0_countries` into canonicalized GeoJSON (`ISO_A2_EH` fix, territory splits, microstate centroids).
  - Build `countries.json` catalog (ISO-2, names, flags, centroids, bounding boxes, EU/GCC/Schengen flags).
  - Mount full-screen MapLibre GL JS canvas (`100vw × 100dvh`) with Mercator / 3D Globe toggle, zoom/pan controls, hover tooltips, click selection, and destination search fly-to.
  - Display neutral/unloaded baseline map + 6-color legend + empty Country Details shell.
- **Exit Criteria:** 100% polygon-to-`countries.json` ID parity; 60fps pan/zoom; desktop & mobile responsive shell; zero visa data fabricated. (See `PHASE_1_COMPLETION_REPORT.md`.)

---

## Phase 2: Citizenship-Based Visa Eligibility *(Complete — Pending Review)*
- **Scope:**
  - Implemented core pure TypeScript `EligibilityEngine` under `src/engine/` (`types.ts`, `validation.ts`, `repository.ts`, `engine.ts`), zero React/MapLibre/DOM dependencies.
  - Implemented Passport Selector combobox, loading/error states, and live Legend Category Counters (`{N} official`).
  - Verified MIT-licensed `ilyankou/passport-index-dataset` (`e111423a6e7d39823dccfabf0c1801a725b82f6b`), built `scripts/ingest-passport-rules.ts` with strict Zod validation, and generated 199 sharded JSON bundles (`39,601` rules: `342 verified_official` + `39,259 partially_verified` forced to Grey/`unknown`).
  - Wired `map.setFeatureState()` batch coloring across polygons and microstate markers on citizenship change, invariant across Mercator and 3D Globe projections.
- **Exit Criteria:** Instant map recoloring on citizenship change; 26/26 Vitest unit & integration tests passing (`src/test/engine.test.ts`, `src/test/appInteraction.test.tsx`); production build green. (See `PHASE_2_COMPLETION_REPORT.md`.)

---

## Phase 3: Residence-Based Exemptions
- **Scope:**
  - Add optional Legal Residence country selector (plus residency status attributes) to the floating Travel Profile panel.
  - Extend `EligibilityEngine` with `residence_exemptions` evaluation, `includedPassports` / `excludedPassports` guards, and `residence_based` / `combined` basis attribution.
  - Curate and verify an initial high-impact set of official government-sourced residence exemptions (e.g., UAE/GCC residents, EU/Schengen residents, US LPR/Green Card).
- **Exit Criteria:** Unit & integration tests pass for residence exemptions, nationality exclusions, and conflict precedence.

---

## Phase 4: Additional Visa & Residence Document Rules
- **Scope:**
  - Build expandable "Additional Visas & Permits" profile builder supporting US, UK, Schengen, Canadian, Australian visas and EU/GCC/other residence permits with full attributes (issuing authority, entry allowance, expiration date, prior-use flag).
  - Extend `EligibilityEngine` to evaluate all structured `EligibilityCondition` predicates (`requires_multiple_entry`, `requires_prior_use`, `min_doc_remaining_days`, `requires_physical_sticker`, expiry warnings).
  - Curate verified official `document_exemptions` rules.
  - Surface `rejectedExemptions` explanations in the UI when a held visa fails a destination's specific condition.
- **Exit Criteria:** Complete test matrix (expired, single-entry, prior-use, combined, conflicting) green in Vitest.

---

## Phase 5: Country Details, Official Sources & Verification Pipeline
- **Scope:**
  - Complete the Country Details drawer/sheet with full rule attribution, baseline vs. exemption breakdown, required documents checklist, conditions list, official source links, `lastCheckedAt`, confidence badges, and staleness/conflict banners.
  - Implement CI verification pipeline (link health checker, staleness auditor, conflict detector).
  - Add explicit special territory notices and legal informational disclaimer.
- **Exit Criteria:** Zero sourceless active rules; 100% HTTPS source links; CI verification gate operational.

---

## Phase 6: Performance, Mobile Experience & Production Readiness
- **Scope:**
  - Optimize bundle splitting, GeoJSON/PMTiles compression, microstate point markers, and URL/localStorage profile persistence (with privacy-safe defaults).
  - Harden mobile bottom-sheet gestures, keyboard accessibility (WCAG 2.1 AA), and Playwright E2E test suite across desktop & mobile viewports.
  - Evaluate optional backend API + PostgreSQL migration path if editorial CMS or >100k historical rule queries are needed.
- **Exit Criteria:** Lighthouse performance & accessibility targets met; full Playwright E2E suite passing; production build clean.
