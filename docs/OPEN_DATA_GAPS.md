# Open Data Gaps & Resolution Strategy (Phase 0 & Phase 1)

## 1. Remaining Verified Coverage Gaps in `v2.6.0` (Out of 47,959 Passport–Destination Cells)

Across `199` passports × `241` renderable destinations (`47,959` cells), Phase 1 (`v2.6.0`) achieves `39,700` `verified_official` rules (`82.8%`). The remaining `8,259` cells stay explicitly `Unknown` / Grey with distinct, inspectable gap classifications:

1. **Uncovered Dependencies, Autonomous Territories & Disputed Zones (`42` non-VF destinations):**
   - `36` overseas territories, crown dependencies, constituent countries, and sub-Antarctic zones (`AI`, `AS`, `AU-ATC`, `AU-IOA`, `AW`, `AX`, `BL`, `BM`, `CK`, `CW`, `FO`, `GG`, `GL`, `GS`, `GU`, `HM`, `IM`, `JE`, `KY`, `MF`, `MP`, `MS`, `NC`, `NF`, `NU`, `PF`, `PM`, `PN`, `PR`, `SH`, `SX`, `TC`, `TF`, `VI`, `WF`) plus `6` disputed/indeterminate areas (`EH`, `FK`, `IO`, `XC-NCY`, `XI-KAS`, `XS-SOL`).
   - Curated Tier-1 territorial data covers many of these for `IN` (only `9` unmapped) and sovereign home jurisdictions (`GB`, `US`), while the remaining unverified territory cells stay `Unknown` (`no_rule_available` / `destination_not_covered_by_source`) rather than falsely inheriting parent-country rules.
2. **Secondary-Source-Only Corridors (`1,222` rule records):**
   - Corridors where external datasets cite Wikipedia, tour operators, media outlets, or airline/airport blogs rather than primary immigration authorities (notably `KP`, `SY`, `LY`, and selected corridors for `EG`, `PS`, `NE`, `TN`, `JO`). Held `unknown` (`secondary_source_only`) until primary government sources are verified.
3. **Unverified MIT Seed Rows (`56` rule records):**
   - Routes marked `verified=False` in the November 6, 2026 Visa Freely dataset (primarily `SS` South Sudan and selected `TW` / `KP` corridors). Held `unknown` (`partially_verified` / `rule_exists_unverified`).
4. **Active Governance Conflicts & Unavailable Official Portals (`6` `conflicting`, `6` `unverified`):**
   - Routes with active source discrepancies or suspended portals (`IN`/`PK` → `BO`, `BI`, `GM`, `PS`, `LS`, `LY`, `SY`), retained explicitly as `unknown` with transparent explanations in `CountryDetailPanel`.

## 2. Phase 1 Resolution Policy
- **Never default `Unknown` to `Visa Required`:** Missing or secondary-only rules stay Grey (`Unknown`) and are labeled *"Unknown does NOT mean visa required"*.
- **No Unverified Promotion:** Only Tier-1/Tier-2 primary government or intergovernmental evidence can promote an `Unknown` route to a confirmed eligibility state.
- **Future Phases (2–4):** Residence exemptions (`ResidenceEligibilityEngine`) and third-country visas (`ThirdCountryVisaEligibilityEngine`) remain isolated until their respective phases are activated.
