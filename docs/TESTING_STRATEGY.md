# Testing Strategy

## 1. Testing Pyramid & Tooling

| Layer | Tooling | Scope | Target Speed |
|---|---|---|---|
| **Unit Tests** | Vitest | Pure Eligibility Engine, condition evaluators, temporal filters, conflict resolution, ISO canonicalizer | < 2s |
| **Data Integrity Tests** | Vitest + Zod | Schema validation of all JSON datasets, source URL checks, GeoJSON <-> `countries.json` parity | < 3s |
| **Integration Tests** | Vitest + React Testing Library | Profile selector -> Engine recalculation -> Legend counter updates -> Country Details panel rendering | < 5s |
| **End-to-End (E2E) Tests** | Playwright (headless Chromium with WebGL/SwiftShader) | Full-screen map mount, polygon click/hover, profile switching, search fly-to, mobile viewport layout | < 45s |

---

## 2. Mandatory Eligibility Engine Test Matrix

All 13 critical test scenarios must be automated in the unit test suite using synthetic, explicitly labeled test fixtures (never confused with production visa data):

| # | Scenario | Input Profile & Fixture Setup | Expected Engine Output |
|---|---|---|---|
| 1 | **Passport-only eligibility** | Passport `A` -> Dest `X` has baseline `visa_free` (90 days); no residence/docs. | `category: 'visa_free'`, `basis: 'passport_only'`, `maxStayDays: 90`. |
| 2 | **Residence-based exemption** | Passport `A` (baseline `visa_required`) + Residence `R`; Dest `X` grants `visa_on_arrival` to legal residents of `R`. | `category: 'visa_on_arrival'`, `basis: 'residence_based'`, `baselinePassportCategory: 'visa_required'`. |
| 3 | **Additional visa-based exemption** | Passport `A` (baseline `visa_required`) + Valid Multiple-Entry US Visa; Dest `X` grants `evisa` to US visa holders. | `category: 'evisa'`, `basis: 'additional_document_based'`. |
| 4 | **Combined eligibility** | Rule requires **both** Passport `A` AND Residence `R` (or Passport `A` + Document `D`) together. Test both matching and partial-match rejection. | Passes only when both match -> `basis: 'combined'`; rejected if either missing. |
| 5 | **Expired documents** | US Visa with `validUntil = '2025-01-01'`, `evaluationDate = '2026-11-26'`. | Exemption **not** granted; falls back to baseline; `warnings` includes expiration message. |
| 6 | **Invalid / not-yet-valid documents** | Document with `validFrom` in the future or mismatched `issuingAuthority` / insufficient remaining validity days (`min_doc_remaining_days: 180` vs `45` days left). | Exemption rejected with explicit remaining-days failure reason. |
| 7 | **Single-entry vs. multiple-entry restrictions** | Rule requires `requires_multiple_entry: true`. Test with `entryAllowance: 'single'`, `'unknown'`, and `'multiple'`. | `'single'` and `'unknown'` **rejected** with reason; `'multiple'` passes. |
| 8 | **Prior-use condition (`requires_prior_use`)** | Rule requires visa to have been previously used (`hasBeenUsed: true`). Test `false`, `null`, and `true`. | `false` and `null` **rejected**; `true` passes. |
| 9 | **Conflicting rules** | Dest `X` has an explicit nationality exclusion (`excludedPassports: ['A']`) alongside a general US visa exemption, OR two active rules marked `conflicting`. | Explicit exclusion blocks exemption; `conflicting` status picks more restrictive category + emits conflict warning. |
| 10 | **Unknown eligibility** | Passport `A` -> Dest `Z` has no rule record in repository. | `category: 'unknown'`, `basis: 'unknown'`, `confidenceStatus: 'unverified'`. Never defaults to `visa_free`. |
| 11 | **Outdated / stale data** | Rule `lastCheckedAt` is 300 days prior to `evaluationDate` (exceeding 180-day TTL). | Rule still surfaces category if active, OR flags `confidenceStatus: 'stale'` with prominent staleness warning. |
| 12 | **Missing sources** | Build/CI schema validator test given a rule with `sources: []` or invalid `http://` / non-URL string. | **Validation throws fatal build error**; dataset rejected before runtime. |
| 13 | **Special territories & Country-code mismatches** | Verify `FR` (Metropolitan France), `GF` (French Guiana), `NO` (Norway), `SJ` (Svalbard), `XK` (Kosovo), `HK` (Hong Kong), `TW` (Taiwan) map 1:1 between GeoJSON `countryCode` and `countries.json` without `-99` collisions. | 100% GeoJSON polygon IDs resolve to valid `Country` records; zero `-99` IDs remain. |

---

## 3. Integration & E2E Testing Strategy

### Integration Tests
- Verify that selecting a passport triggers `RuleDataSource.fetchPassportBundle`, updates `EligibilityResultMap`, recalculates all 6 category counters (`sum(counters) === totalRenderableDestinations`), and updates the Country Details drawer when a destination is selected.
- Verify that clicking "Clear Residence" or toggling a visa off immediately restores baseline passport eligibility.

### E2E Tests (Playwright)
1. **Map Boot & Viewport Dominance:** Assert `<canvas>` renders with non-zero bounding box occupying `> 85%` of viewport area and zero console/WebGL errors.
2. **Destination Search & Selection:** Type `"Japan"`, click result, assert Country Details panel opens with name, flag, category badge, source URL, and disclaimer.
3. **Profile Change Recoloring:** Change citizenship dropdown, assert category counters update dynamically without page reload (`navigationCount === 1`).
4. **Mobile Responsiveness (`390×844`):** Assert controls collapse cleanly without overlapping the map or causing horizontal page overflow.

---

## 4. Phase 2 Implemented Test Coverage (Vitest)

All Phase 2 unit, validation, repository, and UI integration checks are automated and passing (`26 / 26` tests across 4 files):

- **`src/test/engine.test.ts` (10 tests):**
  - Verifies zero imports or references to `react`, `maplibre-gl`, `window`, or `document` inside `src/engine/`.
  - Evaluates all 5 colored categories (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`) when `confidenceStatus === 'verified_official'`.
  - Enforces Grey (`unknown`) on missing destinations, `partially_verified` MIT records (preserving internal `researchRecord`), `unverified`, `expired`, past `effectiveUntil`, future `effectiveFrom`, and `conflicting` statuses.
  - Validates Zod rejection of `-99`, unsupported ISO codes, duplicate `(passportCode, destinationCode)` pairs, empty `sources`, invalid calendar dates (`2026-02-30`), and inverted date ranges.
  - Verifies `PassportRuleRepository` + `EligibilityEngine` caching (`fromCache`) and validates real ingested bundles (`US`, `IN`, `GB`, `JP`, `SG`).
- **`src/test/appInteraction.test.tsx` (6 tests):**
  - Verifies neutral Grey landing state with no preselected passport and Visual Test Overlay hidden in default production mode (`enableVisualTestMode = false`).
  - Tests selecting `US` passport -> updating polygons + microstate `SG` -> keeping `partially_verified` `BR` Grey -> matching 6-category legend sums -> clicking `IN` for official source provenance -> switching Mercator/Globe without changing eligibility -> switching passport to `IN` and confirming immediate recoloring.
  - Tests error banner rendering on malformed rule schema (`Invalid passport rule bundle`) and MapLibre WebGL errors.

