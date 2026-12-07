# Destination Matching Report (241 Map Jurisdictions vs. 199 External Destinations)

## 1. Registry Reconciliation Overview
- **Canonical Application Destination Registry (`public/data/countries.catalog.json` excluding Antarctica `AQ`):** `241` renderable jurisdictions
- **Canonical Selectable Passport Registry (`isSelectablePassport: true`):** `199` passports
- **Visa Freely (`honru09/visa-requirements-dataset`, 2026-11-06) Coverage:**
  - `199` passport codes (`0` missing against our `199` selectable passports)
  - `199` destination codes
- **Direct Exact ISO-2 Destination Matches:** `199 / 241` (`82.6%`)
  - Includes sovereign states plus separately governed non-UN / SAR / disputed entities already modeled in Visa Freely: Hong Kong SAR (`HK`), Macau SAR (`MO`), Taiwan (`TW`), Kosovo (`XK`), Palestine (`PS`), Monaco (`MC`), Vatican City (`VA`).
- **Map Destinations Not Present in Visa Freely (`42 / 241`):**
  - `36` Territories, Dependencies, Crown Dependencies, and Autonomous Jurisdictions
  - `5` Disputed Territories (`IO`, `FK`, `XC-NCY`, `XS-SOL`, `EH`)
  - `1` Indeterminate Zone (`XI-KAS` — Siachen Glacier)

## 2. Classification of the 42 Uncovered Destinations

We **strictly prohibit** blindly inheriting parent-country rules for territories where entry policies differ (for example, UK Overseas Territories, Dutch Caribbean, US Insular Areas, French Overseas Collectivities, or NZ Realm territories). Instead, coverage is resolved strictly per governing authority:

### A. Separately Governed Overseas Territories & Dependencies (Covered by Tier 1 Curated Rules for Selected Passports, Otherwise `Unknown`)
1. **UK Overseas Territories & Crown Dependencies (11):**
   - `AI` (Anguilla), `BM` (Bermuda), `VG` (British Virgin Is.), `KY` (Cayman Is.), `FK` (Falkland Is.), `MS` (Montserrat), `PN` (Pitcairn Is.), `SH` (Saint Helena), `TC` (Turks & Caicos Is.)
   - `GG` (Guernsey), `IM` (Isle of Man), `JE` (Jersey) — Common Travel Area (distinct CTA entry vs UK ETA scope)
2. **French Overseas Collectivities & Special Territories (6):**
   - `BL` (St-Barthélemy), `MF` (St-Martin), `NC` (New Caledonia), `PF` (Fr. Polynesia), `PM` (St. Pierre & Miquelon), `WF` (Wallis & Futuna Is.) — outside standard Schengen zone (`FR`) visa area
3. **Dutch Caribbean Autonomous Countries (3):**
   - `AW` (Aruba), `CW` (Curaçao), `SX` (Sint Maarten) — Kingdom of the Netherlands non-Schengen Caribbean policy
4. **United States Insular Territories (5):**
   - `AS` (American Samoa — separate local entry permit system), `GU` (Guam), `MP` (N. Mariana Is.), `PR` (Puerto Rico), `VI` (U.S. Virgin Is.)
5. **New Zealand Realm Associated States (2):**
   - `CK` (Cook Is.), `NU` (Niue) — independent immigration policies separate from `NZ`
6. **Nordic Autonomous Territories (3):**
   - `AX` (Åland — Schengen/Finland alignment), `FO` (Faeroe Is. — non-Schengen Danish territory), `GL` (Greenland — non-Schengen Danish territory)
7. **Australian External & Sub-Antarctic / UK-French Antarctic Territories (6):**
   - `NF` (Norfolk Island), `AU-IOA` (Indian Ocean Territories: Christmas / Cocos), `AU-ATC` (Ashmore & Cartier Is.), `HM` (Heard I. & McDonald Is.), `TF` (Fr. S. Antarctic Lands), `GS` (S. Georgia & S. Sandwich Is.)

### B. Disputed & Indeterminate Jurisdictions (`5` Disputed + `1` Indeterminate)
- `EH` (Western Sahara) — disputed
- `IO` (British Indian Ocean Territory) — military-restricted / disputed
- `XC-NCY` (Northern Cyprus) — disputed
- `XI-KAS` (Siachen Glacier) — indeterminate military zone
- `XS-SOL` (Somaliland) — disputed / separate unrecognized administration
- (`FK` counted under UKOT/disputed; total non-VF rows = `42`)

### C. Microstates
- All sovereign/recognized microstates in the map catalog (`AD`, `AG`, `BB`, `BH`, `BN`, `CV`, `DM`, `FM`, `GD`, `KI`, `KN`, `LC`, `LI`, `MC`, `MH`, `MT`, `MU`, `MV`, `NR`, `PW`, `SC`, `SG`, `SM`, `ST`, `TO`, `TV`, `VA`, `VC`, `WS`) are among the **199 exact ISO-2 matches** in Visa Freely.

## 3. Coverage & Unknown Reduction Results (241 Destinations)

Destinations missing from Visa Freely retain existing verified Tier-1 territorial rules (e.g., `IN` has 33 verified territorial records, `GB` has verified Crown Dependency rules, `US` has verified US insular territory rules) and keep genuinely unverified territories safely in `unknown` (`destination_not_covered_by_source` / `no_rule_available`) — never fabricated as `visa_required`.

| Passport | Verified Official (`v2.6.0`) | `no_admission` Included | Unknown (`v2.6.0` / 241) | Remaining Unknown Breakdown (`sec` / `part` / `conf` / `unv` / `miss`) |
| --- | ---: | ---: | ---: | --- |
| India (`IN`) | `225` | `0` | `16` | `0` / `0` / `4` / `3` / `9` |
| Pakistan (`PK`) | `221` | `0` | `20` | `2` / `0` / `2` / `3` / `13` |
| United Kingdom (`GB`) | `202` | `0` | `39` | `5` / `0` / `0` / `0` / `34` |
| Cuba (`CU`) | `201` | `0` | `40` | `6` / `0` / `0` / `0` / `34` |
| China (`CN`) | `200` | `0` | `41` | `7` / `0` / `0` / `0` / `34` |
| Germany (`DE`), France (`FR`), Singapore (`SG`), Canada (`CA`), Australia (`AU`) | `199` | `0` | `42` | `5` / `0` / `0` / `0` / `37` |
| United States (`US`) | `198` | `3` (`GA`, `ML`, `TD`) | `43` | `6` / `0` / `0` / `0` / `37` |
| Japan (`JP`), Brazil (`BR`) | `198` | `0` | `43` | `6` / `0` / `0` / `0` / `37` |
| UAE (`AE`) | `197` | `0` | `44` | `6` / `1` (`SS`) / `0` / `0` / `37` |
| Taiwan (`TW`) | `190` | `2` (`GE`, `PS`) | `51` | `5` / `9` / `0` / `0` / `37` |

Across all `199` selectable passports in `v2.6.0`, minimum verified destination coverage is `190 / 241` (`TW`) and maximum is `225 / 241` (`IN`), with every remaining `Unknown` destination backed by an explicit, inspectable provenance reason.
