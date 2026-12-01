# Country & Territory Coverage Report (All 199 Passport Bundles & 241 Map Jurisdictions)

**Audit Date:** `2026-11-30`  
**Total Catalog Entries (`countries.catalog.json`):** `242` (`241` mapped destinations + `AQ` Antarctica excluded from evaluation/map rendering)  
**Total Passport Bundles (`public/data/rules/passports/*.json`):** `199`  
**Total Passport Rules Across All Bundles:** `39,634` (`529 verified_official`, `39,098 partially_verified`, `4 conflicting`, `3 unverified`)  

---

## 1. Reconciling `241` Map Jurisdictions vs. `199` MIT CSV Rows

| Coverage Slice | Count | Breakdown |
|---|---:|---|
| **MIT Open Dataset (`passport-index-tidy-iso2.csv`)** | `199` | `198` foreign sovereign/SAR destinations + `1` self (`IN`) |
| **Non-CSV Territories & Disputed Entities in Map Catalog** | `42` | `3` added in Phase 2.1 (`CK`, `NU`, `MS`) + `30` verified in Phase 2.2 (`1 visa_free`, `2 evisa`, `27 visa_required`) + `9` remaining restricted/disputed (`unknown`) |
| **Total Renderable Mapped Destinations** | **`241`** | `242` catalog entries minus Antarctica (`AQ`) |

### Non-CSV Territories Resolved for India (`33` of `42`)
- **`visa_free` (`4`):** Cook Islands (`CK`), Montserrat (`MS`), Niue (`NU`), Pitcairn Islands (`PN`).
- **`evisa` (`2`):** Anguilla (`AI`), Saint Helena (`SH`).
- **`visa_required` (`27`):** American Samoa (`AS`), Australian Indian Ocean Territories (`AU-IOA`), Aruba (`AW`), Åland (`AX`), Saint-Barthélemy (`BL`), Bermuda (`BM`), Curaçao (`CW`), Falkland Islands (`FK`), Faroe Islands (`FO`), Guernsey (`GG`), Greenland (`GL`), Guam (`GU`), Isle of Man (`IM`), Jersey (`JE`), Cayman Islands (`KY`), Saint-Martin (`MF`), Northern Mariana Islands (`MP`), New Caledonia (`NC`), Norfolk Island (`NF`), French Polynesia (`PF`), Saint Pierre and Miquelon (`PM`), Puerto Rico (`PR`), Sint Maarten (`SX`), Turks and Caicos Islands (`TC`), British Virgin Islands (`VG`), U.S. Virgin Islands (`VI`), Wallis and Futuna (`WF`).

### Non-CSV Jurisdictions Remaining `unknown` (`9`)
- `AU-ATC` (Ashmore and Cartier Islands), `EH` (Western Sahara), `GS` (South Georgia and the South Sandwich Islands), `HM` (Heard Island and McDonald Islands), `IO` (British Indian Ocean Territory), `TF` (French Southern and Antarctic Lands), `XC-NCY` (Northern Cyprus), `XI-KAS` (Siachen Glacier), `XS-SOL` (Somaliland).

---

## 2. Shared Multi-Layer Data Architecture Across All `199` Passport Bundles

1. **Zero-Regression Confidence Gate (`src/engine/engine.ts`):**
   - Every passport bundle undergoes strict Zod validation (`validatePassportBundle`) verifying ISO-2 membership against `countries.catalog.json` and rejecting duplicate `(passportCode, destinationCode)` keys.
   - Any rule whose `confidenceStatus` is not `'verified_official'` (or whose `effectiveUntil` is expired relative to `evaluationDate`) resolves strictly to `category: 'unknown'` (Grey) with explicit `unknownReason` classification.
2. **Current Passport Bundle Verification Distribution (`public/data/rules/index.json`):**
   - **`IN` (India — Phase 2.2 Priority Audited):** `232` rules (`225 verified_official`, `4 conflicting`, `3 unverified`, `0 partially_verified`) + `9` missing restricted/disputed territories = `241`.
   - **`AU`, `CA`, `DE`, `FR`, `GB`, `JP`, `SG`, `US` (8 Peer Tier Bundles):** `199` rules each (`38 verified_official`, `161 partially_verified` safely gated Grey).
   - **Remaining `190` Passport Bundles:** `199` rules each (`37,810` total `partially_verified` entries safely gated Grey pending country-by-country primary `.gov` verification, zero fabricated rules).
3. **Shared Conditional Layers (`residence/index.json` & `documents/index.json`):**
   - **Residence Bundle (`1,357` rules, `41` issuing jurisdictions):** `AE`, `SA`, `QA`, `BH`, `OM`, `KW`, `US`, `GB`, `CA`, `AU`, `JP`, `SG`, and `29` Schengen states covering **`54`** unique Indian-eligible destination overrides/re-entries.
   - **Additional Visas & Permits Bundle (`58` rules, `7` document categories):** `us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, `national_visa`, `additional_residence_permit` covering **`46`** unique Indian-eligible destination waivers/held routes.
