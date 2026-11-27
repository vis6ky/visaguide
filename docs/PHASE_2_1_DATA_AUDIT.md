# Phase 2.1 Data Audit — India Passport, MEA Comparison & Map Coverage

**Audit Date:** 2026-11-27  
**External Government Reference:** Ministry of External Affairs (MEA), Government of India — [Visa Facilities for Indian Nationals (Ordinary Passports)](https://www.mea.gov.in/VFFIN.htm) & Rajya Sabha Unstarred Question No. 3135 (answered March 19, 2026)  
**Pre-Audit Phase 2 Baseline:** `39,601` rules across `199` bundles (`342 verified_official`, `39,259 partially_verified`; India `38` official)  
**Mid-Audit Expansion:** `39,601` rules (`358 verified_official`; India `54` official)  
**Final Phase 2.1 Verified State:** `39,604` rules across `199` bundles (`398 verified_official`, `39,206 partially_verified`; India `IN.json` expanded to **`202` rules** with **`94 verified_official`**, **`108 partially_verified`**, **`0` duplicates**, **`39` missing** catalog territories)

---

## 1. Executive Summary: Reconciling India Map Coverage with MEA's `27 / 47 / 66`

In its March 19, 2026 parliamentary reply (Rajya Sabha Q.3135) and `https://www.mea.gov.in/VFFIN.htm`, the Government of India reported **`27` visa-free**, **`47` visa-on-arrival (VoA)**, and **`66` e-Visa** facilities for Indian ordinary passport holders. Initial Phase 2 only showed `3` non-Red countries (`38` colored total) for India. After two systematic official verification passes across `mea.gov.in/VFFIN.htm` and destination-country immigration portals, India now displays **`94 verified_official` destinations (`51` non-Red + `43` `visa_required`)**:

- **`25` Visa-free (Green):** `IN` (self) + **`24` foreign visa-free destinations** (`TH`, `NP`, `BT`, `MY`*, `MU`, `KZ`, `FJ`, `PH`, `MO`, `CK`, `NU`, `MS`, `BB`, `DM`, `GD`, `JM`, `KN`, `VC`, `FM`, `KI`, `VU`, `WS`, `AO`, `HT`)
- **`12` Visa on arrival (Yellow):** `ID`, `MV`, `QA`, `JO`, `LA`, `PW`, `TL`, `CV`, `TZ`, `ZW`, `RW`, `ET`
- **`10` eVisa (Blue):** `VN`, `KH`, `EG`, `AZ`, `UZ`, `RU`, `BH`, `OM`, `GE`, `AM`
- **`4` eTA (Purple):** `LK`, `KE`, `SC`, `HK`
- **`43` Visa required (Red):** 29 Schengen + `US`, `GB`, `CA`, `AU`, `JP`, `SG`, `AE`, `NZ`, `IR`, `KR`, `TW`, `CN`, `SA`, `TR`
- **`147` Unknown (Grey):** `108` `partially_verified` MIT research rows + `39` missing dependent/overseas territories

Four structural and policy factors explain the remaining difference between our verified public map counts (`24` foreign visa-free / `12` VoA / `10` eVisa / `4` eTA) and MEA's broader `27 / 47 / 66` tallies:

1. **Strict `verified_official`-Only Coloring & Intentional Grey Isolation of Conflicting Rows (`108` + `39` = `147` Grey):**  
   Several destinations cited in third-party summaries or broad lists have active policy conflicts or port-level ambiguity in official government portals—for example **Trinidad & Tobago (`TT`)**, **Saint Lucia (`LC`)**, **El Salvador (`SV`)**, **Bolivia (`BO`)**, **Senegal (`SN`)**, and **The Gambia (`GM`)**—or remain unverified in our Tier-1 `.gov` queue (`CI`, `PG`, `ZA`, `KM`, `DJ`, `MM`, `MG`, `BI`, `GH`, etc.). In strict compliance with our accuracy policy, all `108` `partially_verified` entries and `39` missing dependent territories remain **Grey (`unknown`)** rather than guessing from secondary aggregators.
2. **MIT Baseline Errors & Outdated Records Corrected (`PH`, `IR`, `KR`, `HK`, `WS`, `RW`, `TH`):**  
   Auditing `IN.json` against MEA `VFFIN.htm` and destination portals uncovered multiple upstream MIT CSV defects:
   - **Philippines (`PH`):** MIT CSV says `"visa required"`, whereas official Philippine Bureau of Immigration policy effective `2025-06-08` grants **14 days `visa_free`** (`evisa.gov.ph`).
   - **Iran (`IR`):** MIT CSV still says `"15"` (`visa_free`), whereas Iran suspended unilateral tourist visa-free entry for ordinary Indian passports effective **`2025-11-22`** (confirmed by MEA advisory & March 2026 Q.3135) -> corrected to **`visa_required`**.
   - **South Korea (`KR`):** MIT CSV labels `"e-visa"`, whereas general Indian tourists require a consular C-3 Visitor Visa (`visa.go.kr`) -> corrected to **`visa_required`**.
   - **Hong Kong SAR (`HK`):** MIT CSV labels `"e-visa"`, whereas ordinary Indian passports require free online **Pre-arrival Registration (PAR)** -> classified accurately as **`eta` (Purple)**.
   - **Samoa (`WS`):** MIT CSV labels `"visa on arrival"`, whereas Samoa MFAT (`mfat.gov.ws`) & MEA grant **60-day `visa_free` Visitor Permit on arrival**.
   - **Rwanda (`RW`):** MIT CSV labels `"30"` (`visa_free`), whereas DGIE Rwanda (`migration.gov.rw`) issues a free **30-day Commonwealth `visa_on_arrival`**.
   - **Thailand (`TH`):** MIT CSV still says `"60"`, whereas Thai MFA revised stay to **30 days** effective `2026-09-15` with mandatory TDAC.
3. **Catalog Gaps Beyond the 199-Row MIT CSV (`CK`, `NU`, `MS` Added):**  
   `Cook Islands (CK)`, `Niue (NU)`, and `Montserrat (MS)` exist as separate immigration territories in `countries.catalog.json` and appear on MEA `VFFIN.htm`, but were absent from the 199-destination MIT CSV. Verifying all three directly against official portals expanded `IN.json` from `199` to **`202` rules** and reduced missing catalog territories from `42` to **`39`**.
4. **Conditional Third-Country Exemptions & 6-Category Taxonomy Separation:**  
   Broad lists count **UAE (`AE`)**, **Saudi Arabia (`SA`)**, **Turkey (`TR`)**, **Taiwan (`TW`)**, **Oman (`OM`)**, **Georgia (`GE`)**, **Armenia (`AM`)**, and **Bahrain (`BH`)** as VoA/visa-free because travelers holding valid **US / UK / Schengen visas or GCC residence** qualify for waivers. On a baseline ordinary Indian passport without extra visas or residence permits, `AE`, `SA`, `TR`, and `TW` are **`visa_required` (Red)** and `OM`, `GE`, `AM`, and `BH` are **`evisa` (Blue)**, with conditional waivers reserved for **Phase 3 (Residence)** and **Phase 4 (Additional Visas)**.

---

## 2. India (`IN.json`) Complete Audit Breakdown

- **Renderable catalog jurisdictions (`countries.catalog.json` excluding `AQ`):** `241`
- **Rules in `public/data/rules/passports/IN.json`:** `202` (`0` duplicate `(passportCode, destinationCode)` pairs)
- **Catalog territories missing from `IN.json`:** `39`

### 2.1 Public Map State Progression (Phase 2 Initial → Mid-Audit → Final Phase 2.1)

| Category | Map Color | Phase 2 Initial | Mid-Audit (`54`) | **Final Phase 2.1 (`94`)** | `partially_verified` (Grey) | `missing` (Grey) | **Current Public Map Total** |
|---|---|---:|---:|---:|---:|---:|---:|
| **Visa-free** | Green (`#16A34A`) | 2 | 8 | **25** (`IN` + 24 foreign) | 0 (`5` proposed) | 0 | **25** |
| **Visa on arrival** | Yellow (`#EAB308`) | 1 | 3 | **12** | 0 (`14` proposed) | 0 | **12** |
| **eVisa** | Blue (`#2563EB`) | 0 | 3 | **10** | 0 (`32` proposed) | 0 | **10** |
| **eTA** | Purple (`#9333EA`) | 0 | 3 | **4** | 0 (`2` proposed) | 0 | **4** |
| **Visa required** | Red (`#DC2626`) | 35 | 37 | **43** | 0 (`55` proposed) | 0 | **43** |
| **Unknown** | Grey (`#64748B`) | 203 | 187 | **0** | **108** | **39** | **147** |
| **Total** | — | **241** | **241** | **94** | **108** | **39** | **241** |

*Note: Malaysia (`MY`) carries `effectiveUntil: "2026-12-31"` and automatically transitions to `unknown` (`expired`) starting `2027-01-01`.*

### 2.2 Complete `IN.json` (`202` Rules) Matrix by Confidence Status & `proposedCategory`

| Status | `visa_free` | `visa_on_arrival` | `evisa` | `eta` | `visa_required` | `unknown` | Total Rules |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`verified_official`** | 25 | 12 | 10 | 4 | 43 | 0 | **94** |
| **`partially_verified`** | 5 | 14 | 32 | 2 | 55 | 0 | **108** |
| **`unverified`** | 0 | 0 | 0 | 0 | 0 | 0 | **0** |
| **`expired`** | 0 | 0 | 0 | 0 | 0 | 0 | **0** |
| **`conflicting`** | 0 | 0 | 0 | 0 | 0 | 0 | **0** |
| **All `IN.json` (`proposedCategory`)** | **30** | **26** | **42** | **6** | **98** | **0** | **202** |
| **Catalog `missing`** | — | — | — | — | — | **39** | **39** |

---

## 3. Destination-by-Destination Comparison vs. MEA `VFFIN.htm`

### 3.1 Verified Visa-Free (`25` Green) & MIT Defect Corrections

| ISO-2 | Destination | Sovereign / Territory | MEA / Official Authority | MIT Raw | Final Verified Category & Stay | Audit Finding |
|---|---|---|---|---|---|---|
| `IN` | India | Sovereign (home) | `boi.gov.in` | `-1` | `visa_free` (citizen) | Self-country citizenship record |
| `NP` | Nepal | Sovereign | `immigration.gov.np` | `visa free` | `visa_free` (unlimited treaty) | Passport or original EPIC only (Aadhaar rejected) |
| `BT` | Bhutan | Sovereign | `doi.gov.bt` | `14` | `visa_free` (Entry Permit + SDF) | MIT `14` understates open-ended treaty permit + SDF |
| `TH` | Thailand | Sovereign | `mfa.go.th` | `60` | `visa_free` (`30` days eff. `2026-09-15`) | Corrected outdated MIT `60` + added TDAC condition |
| `MY` | Malaysia | Sovereign | `imi.gov.my` | `visa free` | `visa_free` (`30` days until `2026-12-31`) | Temporal expiry tracked via `effectiveUntil` + MDAC |
| `PH` | **Philippines** | Sovereign | `evisa.gov.ph` | **`visa required`** | **`visa_free` (`14` days eff. `2025-06-08`)** | **Fixed wrong MIT `"visa required"`**; 14d non-extendable + eTravel |
| `MU` | Mauritius | Sovereign | `passport.govmu.org` | `90` | `visa_free` (`60` days) | Corrected initial 60d tourist grant + Travel Form |
| `KZ` | Kazakhstan | Sovereign | `gov.kz` | `14` | `visa_free` (`14` days / 42 per 180d) | Verified unilateral exemption |
| `FJ` | Fiji | Sovereign | `immigration.gov.fj` | `120` | `visa_free` (`120` days) | Verified 4-month permit on arrival |
| `MO` | Macao SAR | **SAR (`CN`)** | `gov.mo` | `30` | `visa_free` (`30` days) | Separately governed SAR (`CN` stays `visa_required`) |
| `CK` | **Cook Islands** | **Territory (`NZ`)** | `mfai.gov.ck` | **Missing** | **`visa_free` (`31` days)** | **Added missing territory**; independent of `NZ` (`visa_required`) |
| `NU` | **Niue** | **Territory (`NZ`)** | `gov.nu` | **Missing** | **`visa_free` (`30` days)** | **Added missing territory**; independent of `NZ` (`visa_required`) |
| `MS` | **Montserrat** | **BOT (`GB`)** | `www.gov.ms` | **Missing** | **`visa_free` (`180` days)** | **Added missing territory**; independent of `GB` (`visa_required`) |
| `BB` | Barbados | Sovereign | `immigration.gov.bb` | `90` | `visa_free` (`90` days) | Verified + mandatory ED Form (`travelform.gov.bb`) |
| `DM` | Dominica | Sovereign | `dominica.gov.dm` | `180` | `visa_free` (`180` days) | Verified 6-month exemption + arrival declaration |
| `GD` | Grenada | Sovereign | `gov.gd` | `90` | `visa_free` (`90` days) | Verified visa-waiver arrangement |
| `JM` | Jamaica | Sovereign | `pica.gov.jm` | `visa free` | `visa_free` (`30` days) | Verified + mandatory online C5 form |
| `KN` | St. Kitts & Nevis | Sovereign | `mofa.gov.kn` | `90` | `visa_free` (`90` days) | Verified visa-exempt list + arrival card |
| `VC` | St. Vincent & Gren. | Sovereign | `gov.vc` | `90` | `visa_free` (`90` days) | Verified 90-day visa-free entry |
| `FM` | Micronesia | Sovereign | `gov.fm` | `30` | `visa_free` (`30` days) | Verified permit-free short visit |
| `KI` | Kiribati | Sovereign | `mfa.gov.ki` | `90` | `visa_free` (`90` days) | Verified 2023 Exemption Order |
| `VU` | Vanuatu | Sovereign | `immigration.gov.vu` | `120` | `visa_free` (`120` days) | Verified visa-exempt visitor entry |
| `WS` | **Samoa** | Sovereign | `mfat.gov.ws` | **`visa on arrival`** | **`visa_free` (`60` days)** | **Corrected MIT VoA label** to `visa_free` (60d permit on arrival) |
| `AO` | Angola | Sovereign | `sme.gov.ao` | `30` | `visa_free` (`30` days) | Verified + Yellow Fever certificate requirement |
| `HT` | Haiti | Sovereign | `mea.gov.in/VFFIN.htm` | `90` | `visa_free` (`90` days) | Verified via MEA VFFIN + USD 10 entry fee |

### 3.2 Verified Visa on Arrival (`12` Yellow), eTA (`4` Purple), eVisa (`10` Blue) & Overturned MIT Entries (`Red`)

- **Visa on Arrival (`12` Yellow):** `ID` (30d), `MV` (30d + IMUGA), `QA` (30d conditional on Discover Qatar hotel + MOPH insurance), `JO` (30d), `LA` (30d), `PW` (30d + Palau Entry Form QR), `TL` (30d Dili airport/seaport), `CV` (30d + EASE pre-registration), `TZ` (90d), `ZW` (30d), **`RW` (30d free Commonwealth VoA — refined from MIT `"30"`)**, `ET` (30d Addis Ababa Bole Airport VoA / advance e-Visa).
- **eTA (`4` Purple):** `LK` (30d free ETA), `KE` (90d eTA), `SC` (90d Travel Authorization), **`HK` (14d free PAR — corrected from MIT `"e-visa"`, separate SAR from `CN`)**.
- **eVisa (`10` Blue):** `VN` (90d), `KH` (30d), `EG` (30d), `AZ` (30d ASAN), `UZ` (30d), `RU` (30d Unified e-Visa), **`BH`** (14d baseline e-Visa vs conditional VoA), **`OM`** (30d baseline e-Visa vs conditional 14d waiver), **`GE`** (30d baseline e-Visa vs conditional 90d waiver), **`AM`** (21d baseline e-Visa vs conditional easing).
- **Newly Verified `visa_required` (`+6` -> `43` Red):** **`IR`** (**fixed outdated MIT `"15"`**; suspended `2025-11-22`), **`KR`** (**fixed wrong MIT `"e-visa"`**; C-3 visa required), **`TW`** (Visitor Visa baseline vs Phase 4 ROC TAC), **`CN`** (Mainland L Visa, independent from `HK`/`MO`), **`SA`** (consular/Tasheer baseline vs Phase 3/4 conditional eVisa/VoA), **`TR`** (sticker visa baseline vs Phase 4 conditional e-Visa).

### 3.3 Conflicting, Ambiguous & Unresolved Destinations Intentionally Kept Grey (`108` + `39` = `147`)

- **Conflicting / Conditional Ambiguity (`partially_verified`, Grey):**
  - **`TT` (Trinidad & Tobago):** Conflicting government portal references (eVisa requirement vs 90-day visa-free).
  - **`LC` (Saint Lucia):** Conflicting official notices between advance visa vs 6-week VoA/visa-free.
  - **`SV` (El Salvador):** Conflicting advance visa vs US/Schengen-dependent tourist card guidance.
  - **`BO` (Bolivia):** Group II VoA vs Group III prior authorization classification ambiguity.
  - **`SN` (Senegal)** & **`GM` (The Gambia):** Conflicting airline/consular pre-clearance notices vs 90-day exemption lists.
  - **`PS` (Palestine):** De facto Israeli border clearance prevents treating MIT `"visa free"` as unconditional access.
- **Remaining `partially_verified` MIT Rows (`101` others):** `CI`, `PG` (`eta`), `ZA`, `CO`, `MA`, `UG`, `ZM`, `TJ`, `KG`, `AL`, `AG`, `BS`, `BW`, etc. (`evisa`), `BI`, `KM`, `DJ`, `GH`, `GW`, `MG`, `MH`, `MR`, `MN`, `MM`, `SL`, `TV` (`visa_on_arrival`), and `55` unverified `visa_required` countries.
- **Remaining `39` Missing Catalog Overseas/Dependent/Disputed Territories:** `AX`, `AS`, `AI`, `AW`, `AU-ATC`, `BM`, `IO`, `VG`, `KY`, `CW`, `FO`, `FK`, `PF`, `TF`, `GL`, `GU`, `GG`, `HM`, `AU-IOA`, `IM`, `JE`, `XC-NCY`, `MP`, `NC`, `NF`, `PN`, `PR`, `GS`, `SH`, `XI-KAS`, `SX`, `XS-SOL`, `BL`, `MF`, `PM`, `TC`, `VI`, `EH`, `WF`.
