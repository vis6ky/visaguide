# Global Unknown Coverage Audit

## 1. Scope & Matrix Dimensions
- **Passports Scanned:** 199 ordinary ordinary-passport nationalities (fully reconciled against canonical registry).
- **Destinations Scanned:** 241 map destinations (excluding Antarctica `AQ`).
- **Total Matrix Cells:** 47,959 combination cells evaluated across Layer 1 (citizenship), Layer 2 (residence exemptions), and Layer 3 (third-country visa exemptions).

## 2. Unknown Breakdown & Categorization
Out of 47,959 cells, total unknown count stands at **8,259** (`17.22%`), distributed strictly across the 8 defined unknown reasons:
1. `no_rule_available`: **6,969** (primarily overseas dependencies, disputed regions, and unrepresented territories).
2. `secondary_source_only`: **1,222** (entries relying on secondary aggregators awaiting Tier 1 official portal verification).
3. `rule_exists_unverified`: **56** (rules under active governance ingestion queue awaiting sign-off).
4. `conflicting_rules`: **4** (divergent source records under administrative resolution).
5. `source_unavailable`: **6** (temporary authority portal downtime or restricted government endpoints).
6. `jurisdiction_mismatch`: **2** (ambiguous multi-sovereignty border administrative areas).
7. `destination_not_covered_by_source`: **0**
8. `other_technical_error`: **0**

## 3. High-Impact Unknown Cohorts
- **Territories & Disputed Regions (`AU-ATC`, `IO`, `TF`, `HM`, `XC-NCY`, `GS`, `XI-KAS`, `XS-SOL`, `EH`):** Unpopulated or disputed territories with no civilian public immigration registry.
- **Dependencies (`AW`, `BM`, `VG`, `KY`, `CK`, `CW`, `FO`, `FK`, `PF`, `GL`, `GU`, `MS`, `MP`, `NC`, `NU`, `SX`, `BL`, `MF`, `PM`, `TC`, `WF`, etc.):** Overseas territories governed by separate local legislative frameworks.
- **Sovereign States with Restrictive Entry Policy (`LY`, `KP`, `TN`, `EG`, `JO`, `CI`):** Specific nationalities requiring consular pre-approval with restricted public digital visa waiver data.
