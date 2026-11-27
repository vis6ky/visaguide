# Phase 2 Completion Report — Citizenship-Based Visa Eligibility

**Status:** Complete (Pending User Review)  
**Scope Executed:** Phase 2 ONLY (`EligibilityEngine`, verified MIT open dataset ingestion into passport-sharded JSON, Zod validation, strict `verified_official` vs `partially_verified` Grey policy, live MapLibre integration, unit & integration tests). Phase 3 (residence-based exemptions) and Phase 4 (additional documents) were intentionally not started.

---

## 1. Implemented Capabilities

1. **Pure TypeScript Eligibility Engine (`src/engine/`):**
   - Zero dependencies on React, MapLibre GL JS, or browser DOM APIs (`window`/`document`).
   - Implements `EligibilityEngine`, `evaluateEligibility()`, `evaluateDestination()`, `RuleRepository`, `PassportRuleRepository`, `EligibilityResult`, `VisaCategory`, `ConfidenceStatus`, and `RuleValidationError`.
   - Includes in-memory bundle caching, concurrent fetch deduplication, and memoized evaluation keyed by `(citizenshipCode, evaluationDate, destinationCodes)`.
2. **Strict Data Confidence & Temporal Policy:**
   - **Only `verified_official` rules** within active `[effectiveFrom, effectiveUntil]` bounds produce colored categories (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`).
   - **`partially_verified`** (MIT open baseline without official government confirmation), **`unverified`**, **`expired`**, **`conflicting`**, future-dated, and missing records **always resolve to Grey / `unknown`** publicly.
   - `partially_verified` entries preserve `researchRecord` metadata internally (`rawRequirement`, `proposedCategory`, `sourceName`, `sourceUrl`) without surfacing unverified requirements as confirmed eligibility.
3. **Zod Schema Validation (`src/engine/validation.ts`):**
   - Validates schema version (`'1.0'`), ISO-2 / territory codes against `countries.catalog.json` (rejecting `-99` and unknown identifiers), Visa categories, Confidence statuses, non-empty `https://` source metadata, strict calendar-valid `YYYY-MM-DD` dates (`effectiveUntil >= effectiveFrom`), official source requirements for `verified_official` rules, and uniqueness of `(passportCode, destinationCode)` pairs.
4. **Verified MIT Dataset Ingestion & Official Government Overlay:**
   - Verified upstream repository: `https://github.com/ilyankou/passport-index-dataset` (`MIT License`, commit `e111423a6e7d39823dccfabf0c1801a725b82f6b`, `2026-02-18T12:25:25Z`).
   - Ingestion script `scripts/ingest-passport-rules.ts` (`npm run ingest:passports`) validated `39,601` rows (`199` passports × `199` destinations, `0` duplicates, `0` unmapped codes) and generated `199` sharded JSON files under `public/data/rules/passports/{ISO2}.json` + `public/data/rules/index.json`.
   - Curated `342` `verified_official` rules across 9 priority passports (`AU`, `CA`, `DE`, `FR`, `GB`, `IN`, `JP`, `SG`, `US` × `38` corridors each) backed by 10 Tier-1 government portals (`travel.state.gov`, `gov.uk/check-uk-visa`, `mofa.go.jp`, `indianvisaonline.gov.in`, `canada.ca`, `ica.gov.sg`, `evisa.imigrasi.go.id`, `immi.homeaffairs.gov.au`, `home-affairs.ec.europa.eu`, `mfa.go.th`).
5. **World Map, Legend, Tooltip & Detail Panel Integration:**
   - `src/App.tsx` runs `EligibilityEngine.evaluateProfile()` on citizenship selection, displays loading/error states with Retry, and passes evaluated visual states + results to `WorldMap`, `CategoryLegend`, `CountryTooltip`, and `CountryDetailPanel`.
   - `Visual Test Overlay` is disabled by default in production (`enableVisualTestMode = false`) and isolated solely for optional dev/test usage.
   - Projection toggles (`mercator` <-> `globe`) preserve evaluated eligibility without triggering recalculation.

---

## 2. Data Coverage & Confidence Distribution

| Metric | Count | Public Map Presentation |
|---|---|---|
| Passport bundles generated | `199` | Loaded on demand per selected citizenship |
| Total ingested `(passport, destination)` pairs | `39,601` | Evaluated deterministically |
| `verified_official` rules | `342` (`9` priority passports × `38` corridors) | Colored (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`) |
| `partially_verified` rules (MIT baseline only) | `39,259` | **Grey / `unknown`** (public safety enforcement; `researchRecord` kept internally) |
| Non-passport-issuing / remaining catalog territories | `43` per evaluated passport (`242` total catalog entries) | **Grey / `unknown`** (`unverified` / missing rule notice) |

---

## 3. Files Created & Modified

### Created
- `src/engine/types.ts`
- `src/engine/validation.ts`
- `src/engine/repository.ts`
- `src/engine/engine.ts`
- `src/engine/index.ts`
- `scripts/data/verified-official-rules.ts`
- `scripts/ingest-passport-rules.ts`
- `scripts/raw/passport-index/LICENSE`
- `scripts/raw/passport-index/passport-index-tidy-iso2.csv`
- `public/data/rules/index.json` + `public/data/rules/passports/*.json` (`199` files)
- `src/test/engine.test.ts`
- `docs/PHASE_2_COMPLETION_REPORT.md`

### Modified
- `package.json` (installed `zod`; added `"ingest:passports"` script)
- `src/types/map.ts`
- `src/App.tsx`
- `src/components/WorldMap.tsx`
- `src/components/TravelProfilePanel.tsx`
- `src/components/CategoryLegend.tsx`
- `src/components/CountryTooltip.tsx`
- `src/components/CountryDetailPanel.tsx`
- `src/test/appInteraction.test.tsx`
- `docs/DATA_MODEL.md`, `docs/ELIGIBILITY_ENGINE_SPEC.md`, `docs/VISA_DATA_SOURCES.md`, `docs/DATA_VERIFICATION_STRATEGY.md`, `docs/TESTING_STRATEGY.md`, `docs/IMPLEMENTATION_ROADMAP.md`, `docs/DECISIONS.md`

---

## 4. Verification Results

- **TypeScript Lint (`npm run lint` / `tsc --noEmit`):** Passed with `0` errors.
- **Vitest (`npm test`):** `4 / 4` test files passed, `26 / 26` tests passed:
  - `src/test/engine.test.ts`: `10 / 10` passed
  - `src/test/appInteraction.test.tsx`: `6 / 6` passed
  - `src/test/geodata.test.ts`: `7 / 7` passed
  - `src/test/mapEngine.test.ts`: `3 / 3` passed
- **Production Build (`npm run build`):** Succeeded in `1.37s`:
  - `dist/index.html`: `1.41 kB`
  - `dist/assets/maplibre-gl-worker-BZdkatZW.mjs`: `550.75 kB`
  - `dist/assets/index-B_-c6USa.css`: `102.10 kB` (`16.54 kB` gzip)
  - `dist/assets/index-Evgs9ueL.js`: `1,646.27 kB` (`462.75 kB` gzip)

---

## 5. Known Limitations & Next Steps

- **Current Official Coverage:** `342` of `39,601` pairs carry `verified_official` status across `AU`, `CA`, `DE`, `FR`, `GB`, `IN`, `JP`, `SG`, and `US`. Selecting other passports currently displays all destinations in Grey (`unknown`) with clear `"Partially verified (shown as Unknown)"` notices until their corridors are officially verified.
- **Residence & Additional Visas:** Legal Residence and Additional Visas/Permits remain UI shells pending **Phase 3** and **Phase 4** authorization.
- **Bundle Size Optimization:** Single JS chunk warning (> 500 kB due to MapLibre GL JS) is scheduled for code-splitting optimization in **Phase 6**.
