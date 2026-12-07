# Phase 4 — Coverage and Unknown Report

**Dataset Snapshot Evaluated:** `2026-12-07`  
**Canonical Map Destinations (excl. `AQ`):** `241` (`countries.catalog.json`: `242` total incl. `AQ`)  
**Selectable Passports:** `199`  

---

## 1. Layer-by-Layer Rule & Verification Inventory

### Layer 1 — Passport Baseline (`public/data/rules/index.json`, `v2.6.0`, generated `2026-12-06T23:00:00Z`)
- **Total Stored Rules:** `40,990`
- **Authoritative Sources Registered:** `476`
- **Confidence Distribution Across Stored Rules:**
  - `verified_official`: `39,700` (`39,501` cross-border pairs + `199` self/home passport rules)
  - `secondary_source_only`: `1,222` (evaluated as `unknown`)
  - `partially_verified`: `56` (evaluated as `unknown`)
  - `conflicting`: `6` (evaluated as `unknown`)
  - `unverified`: `6` (evaluated as `unknown`)
- **Category Breakdown Across All 40,791 Non-Self Passport Rule Records Evaluated on the 241 Map Destinations:**
  - `visa_required`: `13,414`
  - `visa_free`: `12,618`
  - `evisa`: `8,143`
  - `visa_on_arrival`: `3,954`
  - `eta`: `1,348`
  - `unknown`: `1,290` (`1,222 + 56 + 6 + 6`)
  - `no_admission`: `24`
- **Unmapped Cross-Border Map Corridors:**
  - Total cross-border map matrix cells (`199 × 240`): `47,760`
  - Missing explicit passport rules (primarily overseas dependencies/territories outside the 199-country bilateral core): `6,969` (evaluated conservatively as `unknown`, never promoted to `visa_required`)
  - Zero `nonVerifiedOther` leaks: `0` rules with non-`verified_official` confidence are classified as anything other than `unknown`.

### Layer 2 — Legal Residence (`public/data/rules/residence/index.json`, `res-v2.0.0`, generated `2026-12-06T00:00:00Z`)
- **Total Rules:** `1,357` (`100%` `verified_official`)
- **Issuing Residence Jurisdictions Covered:** `41`
- **Destination Jurisdictions Covered:** `54`

### Layer 3 — Third-Country Visas & Documents (`public/data/rules/documents/index.json`, `doc-v2.0.0`, generated `2026-12-06T00:00:00Z`)
- **Total Rules:** `58` (`100%` `verified_official`)
- **Destination Jurisdictions Covered:** `47`
- **Accepted Issuing Jurisdictions Covered:** `47`

---

## 2. Explicit Conflicting & Unverified Passport Corridors Retained as `unknown`

Per Policy Rule E, conflicting and unverified rules are strictly surfaced as `unknown` rather than coerced into `visa_required` or optimistic exemptions:

- **Conflicting (`6` rules):**
  - `IN -> BO`, `IN -> BI`, `IN -> GM`, `IN -> PS`
  - `PK -> GM`, `PK -> PS`
- **Unverified (`6` rules):**
  - `IN -> LS`, `IN -> LY`, `IN -> SY`
  - `PK -> LS`, `PK -> LY`, `PK -> SY`

---

## 3. Open Data Gaps & Next-Phase Priorities

1. **Overseas Territories & Sub-Jurisdictions (`6,969` missing bilateral pairs):** Dependent territories present in the 241-destination map registry beyond the 199 UN/sovereign state bilateral matrix remain `unknown` unless covered by a verified rule or Layer 2/3 corridor.
2. **Secondary-Source & Partially Verified Rules (`1,278` combined records):** Require primary government portal verification before promotion out of `unknown`.
3. **Conflicting Bilateral Corridors (`6` records above):** Require authoritative embassy/ministry reconciliation via governance review before unlocking a positive or `visa_required` classification.
4. **Stay-Duration Granularity:** Whenever a user specifies `plannedStayDays`, rules lacking `maxStayDays` (where `stayUnit === 'unspecified'`) do not falsely downgrade unless an explicit numeric cap is present and exceeded.
