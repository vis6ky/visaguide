# India Ordinary Passport — Current Access Status & Reference Reconciliation

**Audit Date:** `2026-11-30`  
**Primary Official References:**  
- Ministry of External Affairs (MEA), Government of India — [Visa Facilities for Indian Nationals (`VFFIN.htm`)](https://www.mea.gov.in/VFFIN.htm)  
- Parliament of India Replies (Feb 2026 Lok Sabha & March 19, 2026 Rajya Sabha Unstarred Question No. 3135)  
- Sovereign/Territorial Immigration & Foreign Ministry Portals (225 verified official Indian baseline rules)  

---

## 1. Before-and-After Category Counts (`241` Mapped Destinations)

| Map Category | Pre-Audit Phase 2.1 (Baseline / Confirmed) | Phase 2.2 Baseline (Default Profile) | Phase 2.2 Confirmed Validity (`>=6m dep / >=3m stay`) | Net Delta (Confirmed) |
|---|---:|---:|---:|---:|
| **Visa-free** (`visa_free`) | `20` / `25` | **`23`** | **`28`** | **`+3`** (`+SN`, `+TT`, `+PN`; `CK/KI/NU/PH/WS` move from Orange on validity confirmation) |
| **Visa held** (`visa_held`) | `0` / `0` | **`0`** | **`0`** | `0` (kept strictly separate from exemptions; activates on held visa/residence) |
| **Visa on arrival** (`visa_on_arrival`) | `12` / `12` | **`19`** | **`19`** | **`+7`** (`+KM`, `+GW`, `+MG`, `+MH`, `+NA`, `+LC`, `+TV`) |
| **eVisa** (`evisa`) | `9` / `10` | **`52`** | **`53`** | **`+43`** (`+41` sovereigns + `+AI`, `+SH`; `UZ` moves from Orange on validity confirmation) |
| **eTA** (`eta`) | `4` / `4` | **`5`** | **`5`** | **`+1`** (`+ZA` Electronic Travel Authorization) |
| **More info required** (`more_information_required`) | `6` / `0` | **`6`** | **`0`** | `0` (`CK`, `KI`, `NU`, `PH`, `WS`, `UZ`) |
| **Visa required** (`visa_required`) | `43` / `43` | **`120`** | **`120`** | **`+77`** (`+50` sovereigns + `+27` overseas/autonomous territories) |
| **Unknown** (`unknown`) | `147` / `147` | **`16`** | **`16`** | **`-131`** (`101/108` MIT rows + `30/39` missing catalog territories resolved) |
| **Total Mapped** | **`241`** | **`241`** | **`241`** | — |
| **Header Totals** | **`94 official + 6 need info`** *(buggy double-count)* | **`219 official + 6 need info + 16 unknown`** | **`225 official + 16 unknown`** | **Fixed double-counting & reconciled `241`** |

---

## 2. Category Integrity Enforcement Checks

Every verified destination underwent strict category taxonomy validation:
- **`eta` never classified as `evisa`:** `HK` (14d PAR), `KE` (90d eTA), `LK` (30d ETA), `SC` (90d Travel Auth), and `ZA` (ETA) sit exclusively in `eta` (`5`), never in `evisa`.
- **`visa_on_arrival` never classified as `visa_free`:** `CV`, `ET`, `GW`, `ID`, `JO`, `KM`, `LA`, `LC`, `MG`, `MH`, `MV`, `NA`, `PW`, `QA`, `RW`, `TL`, `TV`, `TZ`, `ZW` (`19`) are strictly `visa_on_arrival`.
- **`evisa` never classified as `visa_free`:** `53` confirmed destinations requiring pre-departure online visa issuance (`AG`, `AI`, `AL`, `AM`, `AZ`, `BH`, `CU`, `GE`, `OM`, `RU`, `VN`, etc.) remain `evisa`.
- **`visa_held` never merged into `visa_free`:** Holding a destination's own visa (or valid residence permit in an issuing state) surfaces as **`visa_held`** (`#0D9488`), counted separately from treaty/unilateral `visa_free` exemptions.
- **Transit-only waivers excluded from tourist entry:** Airside/short transit facilities (e.g., China 24h TWOV, UK TWOV, Saudi 96h stopover visa) do not promote a destination out of `visa_required`.
- **Conditional exemptions excluded from baseline passport access:** Third-country-visa/residence waivers (`AE`, `AR`, `CR`, `DO`, `MX`, `PA`, `PE`, `RS`, `SA`, `SV`, `TR`, `TW`, etc.) remain `visa_required` on a baseline ordinary Indian passport and activate conditionally in Phase 3 (Residence) and Phase 4 (Additional Visas).

---

## 3. Comparison with Reference Figures & Country-by-Country Reconciliation

### 3.1 Summary Against Reference Datasets

| Category / Group | Indian Parliament (Feb/Mar 2026) | Independent Dataset (29 Nov 2026) | Our Phase 2.2 (Confirmed Baseline) | Our Phase 2.2 (Default Baseline) | Key Structural Drivers |
|---|---:|---:|---:|---:|---|
| **Visa-free** | `27` | `21` | `28` | `23` + `5` pending | Includes self (`IN`) + territories (`MO`, `CK`, `NU`, `MS`, `PN`) vs sovereign-only lists |
| **Visa on arrival** | `47` *(broad)* | `20` | `19` | `19` | Parliament tally groups several e-Visa / eTA / suspended / VoA-option countries; `BI`/`BO` held `unknown` here due to conflict |
| **eVisa + eTA combined** | *(66 e-Visa in RS Q.3135)* | `60` | `58` (`53` eVisa + `5` eTA) | `57` + `1` pending (`UZ`) | `LS`/`LY`/`SY` kept `unknown` (`source_unavailable`); `AI`/`SH` territories included here |
| **Visa required** | — | `89` | `120` | `120` | Includes `+27` separately governed territories (`PR`, `VI`, `GU`, `BM`, `KY`, `VG`, `AW`, `CW`, `PF`, `NC`, `GL`, `FO`, `AX`, `GG`, `JE`, `IM`, etc.) |
| **Unknown / Unverified** | — | `8` | `16` | `16` | `7` audited uncertain/conflicting (`BO`, `BI`, `GM`, `PS`, `LS`, `LY`, `SY`) + `9` restricted/disputed catalog territories |
| **Total Coverage** | Subset | `198` foreign | `241` mapped (`240` foreign + `IN`) | `241` mapped | Our engine covers **42 non-CSV territories/disputed entities** in addition to all 199 MIT rows |

### 3.2 Category-by-Category & Country-by-Country Reconciliation

1. **Why Our `visa_free` (`28` confirmed) Differs from `27` (Parliament) and `21` (Nov 29 Dataset):**
   - **Included in our `28`:** `IN` (self), `22` foreign sovereigns (`AO`, `BB`, `BT`, `DM`, `FJ`, `FM`, `GD`, `HT`, `JM`, `KI`, `KN`, `KZ`, `MU`, `MY`, `NP`, `PH`, `SN`, `TH`, `TT`, `VC`, `VU`, `WS`), plus `5` separately governed territories (`MO`, `CK`, `NU`, `MS`, `PN`).
   - **Reclassified out of `visa_free` vs older/broad lists:**
     - **Iran (`IR`):** Suspended unilateral tourist visa-free entry effective `2025-11-22` -> **`visa_required`**.
     - **El Salvador (`SV`):** Tourist Card waiver requires valid US/Canada/Schengen visa -> baseline **`visa_required`** (Phase 4 waiver).
     - **Rwanda (`RW`):** Official DGIE rule is 30-day free Commonwealth VoA -> **`visa_on_arrival`**, not unconditional `visa_free`.
     - **Seychelles (`SC`):** Mandatory advance Travel Authorization -> **`eta`**, not unconditional `visa_free`.
     - **Palestine (`PS`):** Border crossings require Israeli visa/COGAT or Jordan/Egypt permits -> **`unknown` (`jurisdiction_mismatch`)**.
     - **The Gambia (`GM`):** MIT lists `90d visa_free` while GID Annexure C imposes Prior Entry Clearance + VoA -> **`unknown` (`conflicting_rules`)**.

2. **Why Our `visa_on_arrival` (`19`) Differs from Parliament (`47`) and Nov 29 (`20`):**
   - **Reclassified from VoA to `evisa` / `eta` based on current primary `.gov` rules:** `KH` (Cambodia e-Visa recommended / VoA fee transition), `DJ` (Djibouti mandatory e-Visa), `GH` (Ghana e-Visa/pre-approval), `MM` (Myanmar tourist e-Visa required; VoA suspended for ordinary tourism), `MN` (Mongolia e-Visa), `MR` (Mauritania mandatory advance e-Visa eff. `2025-01-05`), `SL` (Sierra Leone e-Visa), `LK` (Sri Lanka ETA), `PG` (Papua New Guinea e-Visa), `WS` (Samoa 60d `visa_free` Visitor Permit).
   - **Parliament's `47` VoA figure** historically aggregates VoA, e-Visa-on-arrival hybrids, conditional VoA (e.g., `AE`, `SA`, `BH`, `OM`, `QA`), and older MEA circulars before 2025–2026 mandatory e-Visa transitions.
   - **Nov 29's `20` VoA vs our `19`:** Our `19` (`CV`, `ET`, `GW`, `ID`, `JO`, `KM`, `LA`, `LC`, `MG`, `MH`, `MV`, `NA`, `PW`, `QA`, `RW`, `TL`, `TV`, `TZ`, `ZW`) excludes `BO` and `BI` (`conflicting_rules` -> held `unknown`) and includes `NA` (Namibia 2025 VoA expansion) and `QA` (conditional Discover Qatar hotel booking VoA).

3. **Why Our `evisa` (`53` confirmed) + `eta` (`5`) = `58` Differs from Nov 29 (`60`):**
   - **Added / Verified from sovereign `.gov` + territories:** `AI` (Anguilla), `SH` (St Helena), `BY` (Belarus Mar 2025 e-Visa), `CU` (Cuba `evisacuba.cu`), `IL` (Israel ETA-IL/eVisa portal), `UA` (Ukraine e-Visa), `CO` (Colombia online visa), `SO` (Somalia eTAS), `NG` (Nigeria e-Visa), `SB` (Solomon Islands), `ZA` (South Africa ETA -> `eta`).
   - **Excluded as `unknown` due to unavailable portals (`-3` vs aggregators):** `LS` (Lesotho portal suspended), `LY` (Libya sponsor-gated advisory/portal), `SY` (Syria `evisa.sy` transitional suspension).
   - **Classified cleanly as `visa_required` (not `evisa`) without third-country visas:** `KR` (consular C-3), `TR` (conditional e-Visa only with US/UK/IE/Schengen visa), `AE` (sponsor/airline visa or Phase 3/4 VoA), `SA` (Tasheer visa or Phase 3/4 VoA/eVisa), `JP` (consular / Phase 3 residence eVisa), `AU`/`SG`/`TW`.

4. **Why Our `visa_required` (`120`) Exceeds Sovereign-Only `89`:**
   - Sovereign-only datasets omit **`+27` separately mapped overseas territories and crown dependencies** present in our `241`-destination map (`AS`, `AU-IOA`, `AW`, `AX`, `BL`, `BM`, `CW`, `FK`, `FO`, `GG`, `GL`, `GU`, `IM`, `JE`, `KY`, `MF`, `MP`, `NC`, `NF`, `PF`, `PM`, `PR`, `SX`, `TC`, `VG`, `VI`, `WF`), all verified at `visa_required` on a baseline Indian passport. Removing those `27` yields `93` sovereign `visa_required` destinations — closely matching the `89` sovereign baseline once conditional-waiver countries (`SA`, `TR`, `AE`, `SV`, etc.) are counted strictly on passport-only rules.
