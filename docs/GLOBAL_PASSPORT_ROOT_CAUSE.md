# Global Passport Functionality Fix — Root-Cause Investigation Report

## Executive Summary

When selecting any non-India passport (for example **UAE `AE`**, **Brazil `BR`**, **China `CN`**, or **United States `US`**) in the Global Visa Eligibility Map (`v2.3.0`), the map failed to render comprehensive passport-specific colors—displaying either an entirely Grey (`241 unknown`) map for **190 of 199 passports** or only `9–38` colored countries for `8` Western/APAC passports.

Full end-to-end investigation of all 10 checkpoints proved that **neither the frontend UI, nor the Express/API layer, nor the eligibility engine hardcoded India (`IN`)**. The root cause was a **severe data verification skew inside the passport dataset ingestion layer** combined with **minor frontend transition/disclosure gaps**.

---

## End-to-End Trace (10 Checkpoints)

| # | Stage | Component / File | Finding | Root-Cause Status |
|---|---|---|---|---|
| 1 | Passport selection | `src/components/TravelProfilePanel.tsx` | Emits selected canonical `country.countryCode` from the 199-item `catalog` (`isSelectablePassport === true`). | Clean |
| 2 | Passport identifier | `src/App.tsx` | `profile.citizenshipIso2` holds selected uppercase ISO-2 code; triggers `useEffect` and `dataService.loadCitizenshipDataset(...)`. **Gap found:** `handleChangeCitizenship` did not synchronously clear prior `evaluationSummary`/`datasetSnapshot`, allowing brief transient stale display while loading. | Fixed in `src/App.tsx` |
| 3 | Global passport dataset | `scripts/ingest-passport-rules.ts` | Generated all 199 bundles (`39,634` rules), **but `CURATED_OFFICIAL_RULES` only verified `IN` (`225` rules) + `8` peer passports (`38` rules each), leaving 190 passports with `0` `verified_official` rules (100% `partially_verified`).** | **Primary Root Cause** (Fixed in `v2.4.0`) |
| 4 | Database / API retrieval | `src/engine/repository.ts`, `server.ts`, `server/governanceStore.ts` | Dynamically resolves `/data/rules/passports/${CODE}.json` and `/api/passports/${CODE}` with zero India bias or fallback. | Clean |
| 5 | Eligibility rule matching | `src/engine/engine.ts` | Deterministically grades `verified_official` rules and holds `partially_verified` Tier-3 baseline records strictly as `unknown` (`Grey`) per the zero-fabrication confidence policy. | Working as designed |
| 6 | Residence & Visa layers | `public/data/rules/residence/index.json` (`1,357`), `documents/index.json` (`58`) | Scoped via `all_except_excluded` and `listed_only` across all nationalities (`evaluateResidenceEligibility` & `evaluateAdditionalDocuments`). Not India-only. | Clean |
| 7 | Final eligibility resolver | `src/engine/engine.ts` (`evaluateEligibility`) | Combines Passport + Residence + Additional Visas identically for every passport code across 241 deduplicated destination codes (excluding `AQ`). | Clean |
| 8 | Map feature-state updates | `src/components/WorldMap.tsx`, `src/lib/map/featureStateSync.ts` | Syncs all 241 polygons + microstate circle layers via `setFeatureState` (`visualStates` memoized on `evaluationSummary` and `citizenshipIso2`). | Clean |
| 9 | Legend counters | `src/components/CategoryLegend.tsx` | Dynamically renders `counts`, `verifiedCount`, `moreInfoRequiredCount`, `unknown`. **Gap found:** Lacked a clear partial-coverage disclosure explaining why non-India Grey counts remained high where bilateral Tier-1 checks are still pending. | Fixed in `src/components/CategoryLegend.tsx` |
| 10 | Country detail panel | `src/components/CountryDetailPanel.tsx` | **Gap found:** `eligibilityResult.researchRecord` was populated by `engine.ts` for `partially_verified` rules, but the UI omitted it instead of transparently displaying it as an unverified Tier-3 research candidate. | Fixed in `src/components/CountryDetailPanel.tsx` |

---

## Quantified Evidence of the Root Cause (`v2.3.0` Baseline)

Out of `39,634` total stored rules across `199` passport bundles in `v2.3.0`:
- **India (`IN`):** `225` `verified_official` + `4` `conflicting` + `3` `unverified` (`9` territory codes absent) -> `219 official`, `6 need info`, `16 unknown`.
- **8 Peer Passports (`US, GB, DE, FR, JP, SG, CA, AU`):** `38` `verified_official` each (`29` Schengen states + `9` multilateral/Asian rules) and `161` `partially_verified` Tier-3 baseline rows -> evaluated to only `9 official` + `29 need info` + `203 unknown` (or `38 official` + `203 unknown` for `DE`/`FR`).
- **Remaining 190 Passports (including `AE, BR, CN, KR, RU, ZA, CU`):** **`0` `verified_official` rules**—even self-entry into the passport holder's own home country (`AE -> AE`) was left `partially_verified` (`Tier 3`). Under strict confidence enforcement, every single one of these `190` passports painted all `241` map destinations **Grey (`0 official`, `241 unknown`)**.

---

## Architectural Verification Confirming No India Hardcoding

- `PassportRuleRepository.loadPassportRules(passportCode)` loads `${basePath}/${normalized}.json` using canonical ISO-2 codes (`^[A-Z]{2}$`). Invalid or missing codes reject or return `null` without any fallback to `IN`.
- `GlobalVisaDataService.loadCitizenshipDataset(...)` computes snapshots identically for any citizenship.
- `residence/index.json` (`1,357` rules) and `documents/index.json` (`58` rules) evaluate dynamically against `profile.citizenshipCode`.

---

## Resolution Summary (`v2.4.0`)

1. **Global Tier-1/Tier-2 Rule Expansion (`scripts/data/global-official-rules.ts`):** Added authoritative multilateral and verified bilateral rules across **all 199 passports** (eliminating `0-verified` bundles globally—minimum verified rules per passport raised from `0` to `32`, total `verified_official` rules increased from `529` to `7,209`), while keeping every unverified Tier-3 baseline and unverified territory strictly `unknown` / Grey.
2. **UI State & Transparency Fixes:** Synchronously cleared prior passport state in `src/App.tsx` on switch + guarded async destination refresh against passport race conditions; surfaced unverified Tier-3 candidate details safely in `src/components/CountryDetailPanel.tsx`; and added partial-coverage transparency copy in `src/components/CategoryLegend.tsx`.
