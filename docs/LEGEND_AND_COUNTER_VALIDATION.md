# Legend & Header Counter Validation Report

**Audit Date:** `2026-11-30`  
**Components Audited:** `src/engine/engine.ts`, `src/engine/types.ts`, `src/App.tsx`, `src/components/CategoryLegend.tsx`  
**Automated Verification Suite:** `src/test/counterConsistency.test.tsx`  

---

## 1. Root Cause of the Pre-Audit `94 official + 6 need info` Discrepancy

In Phase 2.1, the legend reported:
- `20` Visa-free + `0` Visa held + `12` Visa on arrival + `9` eVisa + `4` eTA + `6` More information required + `43` Visa required + `147` Unknown = **`241`**

However, the header simultaneously displayed **`94 official + 6 need info`**:
- `App.tsx` passed `evaluationSummary.confidenceDistribution.verified_official` (`94`) as `verifiedCount` to `<CategoryLegend />`.
- Because `confidenceDistribution.verified_official` counted **all** rules whose source rule carried `confidenceStatus === 'verified_official'`—including the **`6`** destinations downgraded to `more_information_required` (`CK`, `KI`, `NU`, `PH`, `WS`, `UZ`)—the header **double-counted** those 6 pending destinations (`88 finalized official + 6 pending = 94` alongside `+ 6 need info = 100`, leaving `147` unknowns unshown in the header badge row).

---

## 2. Formal Mutually Exclusive Counter Definitions (`src/engine/`)

Every mapped destination (`241` total, excluding `AQ`) belongs to **exactly one** final map category after single-pass deduplication (`seenDestinations` Set in `evaluateEligibility()`):

| Counter | Engine Field | Exact Formula / Rule | Phase 2.2 India Baseline | Phase 2.2 India Confirmed Validity |
|---|---|---|---:|---:|
| **A. Verified destination results** | `confirmedOfficialCount` | Destinations where `confidenceStatus === 'verified_official'` AND final `category` is one of `{visa_free, visa_held, visa_on_arrival, evisa, eta, visa_required}` | **`219`** | **`225`** |
| **B. More information required** | `moreInfoRequiredCount` (`counts.more_information_required`) | Destinations with an officially verified rule whose user-specific condition (e.g., passport validity, permit type, supporting visa conditions) remains unresolved | **`6`** | **`0`** |
| **C. Unknown** | `counts.unknown` | Destinations where `confidenceStatus` is `partially_verified`, `unverified`, `expired`, `conflicting`, or `missing` (`no_rule_available`) | **`16`** | **`16`** |
| **D. Visa held** | `visaHeldCount` (`counts.visa_held`) | Destinations where the user already holds that destination's own visa (or legal resident re-entry right); subset of **A**, strictly separated from `visa_free` | **`0`** *(e.g. `34` w/ US+Schengen)* | **`0`** *(e.g. `34` w/ US+Schengen)* |
| **Partition Identity** | `A + B + C` | `confirmedOfficialCount + moreInfoRequiredCount + counts.unknown === results.size` | **`219 + 6 + 16 = 241`** | **`225 + 0 + 16 = 241`** |

---

## 3. UI Synchronization (`CategoryLegend.tsx` & `App.tsx`)

- **`src/App.tsx`:** Updated `verifiedCount={evaluationSummary?.confirmedOfficialCount ?? 0}` so `verifiedCount` never includes `more_information_required` or any non-verified status.
- **`src/components/CategoryLegend.tsx`:** Header displays all three exhaustive partition counters side-by-side:
  - **`{verifiedCount} official`** (`219`)
  - **`{moreInfoRequiredCount} need info`** (`6`, when `> 0`)
  - **`{counts.unknown} unknown`** (`16`, when `> 0`)
  - Together: **`219 official · 6 need info · 16 unknown = 241`**, matching the 8 legend category rows (`23 + 0 + 19 + 52 + 5 + 6 + 120 + 16 = 241`) 100%.

---

## 4. Automated Mathematical Invariants Verified (`counterConsistency.test.tsx`)

1. **Exact Partition Sum:** `visa_free + visa_held + visa_on_arrival + evisa + eta + more_information_required + visa_required + unknown === 241 === summary.results.size`.
2. **Official Header Exclusion:** `confirmedOfficialCount === confidenceDistribution.verified_official - counts.more_information_required` (strictly excludes `more_information_required`, `partially_verified`, `unverified`, `expired`, `conflicting`, and `missing`).
3. **Unknown Partition Equality:** `counts.unknown === partially_verified + unverified + expired + conflicting + missing`.
4. **Duplicate & Route Deduplication:** Injecting duplicate codes (`SG`, `sg`, `HK`, `MO`, `PR`, `BM`, `PN`, `AI`, `SH`, `AE`, `AQ`) and stacking multiple qualifying routes (`IN` passport + `AE` GCC residence + `US` B1/B2 + `Schengen` Type C) never increments totals above `241`, keeps `visa_held = 34` strictly outside `visa_free`, and resolves multi-route destinations (`GE`, `RS`, `AL`, `MX`) to a single authoritative map state.
5. **Cross-Passport Invariant Sweep:** Verified identically across `IN`, `US`, `GB`, `JP`, `DE`, and `BR` passport bundles.
