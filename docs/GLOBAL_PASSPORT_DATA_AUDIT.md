# Global Passport Data Audit (`v2.3.0` vs. `v2.4.0`)

## Scope & Methodology

- **Catalog Jurisdictions:** `242` total (`241` evaluated destinations after excluding treaty-governed Antarctica `AQ`; `199` selectable passport nationalities).
- **Upstream Research Baseline:** `ilyankou/passport-index-dataset` (`199 x 199 = 39,601` matrix; `39,634` merged rules including `33` curated non-CSV territory rows for India).
- **Strict Tier Policy:** Tier-3 open dataset entries remain `partially_verified` -> mapped strictly to `unknown` (`Grey`) until verified against a **Tier 1** (national immigration authority / foreign ministry / official statutory regulation) or **Tier 2** (intergovernmental / EU / treaty publication) primary source. No Tier-3 records were auto-promoted.

---

## Before vs. After Totals for Target Test Passports

All evaluated counts exclude Antarctica (`AQ`) and sum to exactly **`241` destinations**:
`confirmedOfficialCount + moreInfoRequiredCount + unknown === 241`.

### 1. Baseline (`v2.3.0`) — Before Fix

| Passport | Raw Verified Rules | Raw Partially Verified | Conflicting / Unverified | Visa-Free | Visa Held | VoA | eVisa | eTA | More Info Req. | Visa Required | Unknown | Official Header |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **IN** (India) | 225 | 0 | 4 / 3 | 23 | 0 | 19 | 52 | 5 | 6 | 120 | 16 | 219 |
| **AE** (UAE) | 0 | 199 | 0 / 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 241 | 0 |
| **US** (United States) | 38 | 161 | 0 / 0 | 5 | 0 | 1 | 1 | 2 | 29 | 0 | 203 | 9 |
| **GB** (United Kingdom) | 38 | 161 | 0 / 0 | 4 | 0 | 1 | 1 | 3 | 29 | 0 | 203 | 9 |
| **DE** (Germany) | 38 | 161 | 0 / 0 | 32 | 0 | 1 | 1 | 4 | 0 | 0 | 203 | 38 |
| **FR** (France) | 38 | 161 | 0 / 0 | 32 | 0 | 1 | 1 | 4 | 0 | 0 | 203 | 38 |
| **JP** (Japan) | 38 | 161 | 0 / 0 | 3 | 0 | 1 | 1 | 4 | 29 | 0 | 203 | 9 |
| **SG** (Singapore) | 38 | 161 | 0 / 0 | 4 | 0 | 0 | 1 | 4 | 29 | 0 | 203 | 9 |
| **CA** (Canada) | 38 | 161 | 0 / 0 | 5 | 0 | 1 | 1 | 2 | 29 | 0 | 203 | 9 |
| **AU** (Australia) | 38 | 161 | 0 / 0 | 4 | 0 | 1 | 1 | 3 | 29 | 0 | 203 | 9 |
| **BR / KR / CN / RU / ZA / CU** | 0 | 199 | 0 / 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 241 | 0 |

### 2. Fixed Global Dataset (`v2.4.0`) — After Fix

| Passport | Raw Verified Rules | Raw Partially Verified | Conflicting / Unverified | Visa-Free | Visa Held | VoA | eVisa | eTA | More Info Req. | Visa Required | Unknown | Official Header |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **IN** (India) | 225 | 0 | 4 / 3 | 23 | 0 | 19 | 52 | 5 | 6 | 120 | 16 | 219 |
| **AE** (UAE) | 69 | 130 | 0 / 0 | 20 | 0 | 3 | 2 | 7 | 32 | 5 | 172 | 37 |
| **US** (United States) | 69 | 130 | 0 / 0 | 19 | 0 | 4 | 6 | 6 | 32 | 2 | 172 | 37 |
| **GB** (United Kingdom) | 69 | 130 | 0 / 0 | 21 | 0 | 4 | 4 | 7 | 32 | 1 | 172 | 37 |
| **DE** (Germany) | 69 | 130 | 0 / 0 | 50 | 0 | 4 | 5 | 8 | 2 | 0 | 172 | 67 |
| **FR** (France) | 69 | 130 | 0 / 0 | 50 | 0 | 4 | 5 | 8 | 2 | 0 | 172 | 67 |
| **JP** (Japan) | 69 | 130 | 0 / 0 | 20 | 0 | 4 | 5 | 8 | 32 | 0 | 172 | 37 |
| **SG** (Singapore) | 69 | 130 | 0 / 0 | 23 | 0 | 2 | 5 | 7 | 32 | 0 | 172 | 37 |
| **CA** (Canada) | 69 | 130 | 0 / 0 | 20 | 0 | 4 | 6 | 6 | 32 | 1 | 172 | 37 |
| **AU** (Australia) | 69 | 130 | 0 / 0 | 20 | 0 | 4 | 6 | 6 | 32 | 1 | 172 | 37 |
| **BR** (Brazil) | 37 | 162 | 0 / 0 | 2 | 0 | 1 | 0 | 3 | 30 | 1 | 204 | 7 |
| **KR** (South Korea) | 37 | 162 | 0 / 0 | 2 | 0 | 1 | 0 | 4 | 30 | 0 | 204 | 7 |
| **ZA** (South Africa) | 37 | 162 | 0 / 0 | 2 | 0 | 1 | 0 | 1 | 0 | 33 | 204 | 37 |
| **RU** (Russia) | 36 | 163 | 0 / 0 | 1 | 0 | 1 | 0 | 1 | 0 | 33 | 205 | 36 |
| **CN** (China) | 35 | 164 | 0 / 0 | 1 | 0 | 1 | 0 | 0 | 0 | 33 | 206 | 35 |
| **CU** (Cuba) | 32 | 167 | 0 / 0 | 1 | 0 | 1 | 0 | 0 | 0 | 30 | 209 | 32 |

---

## Aggregate Confidence Distribution Across All 199 Passports

| Metric | `v2.3.0` (Before) | `v2.4.0` (After) | Delta |
|---|---:|---:|---:|
| Selectable Passports | 199 | 199 | 0 |
| Passports with `0` Verified Rules | **190** | **0** | **-190** |
| Total Passport-Destination Rules | 39,634 | 39,634 | 0 |
| `verified_official` Rules | 529 (1.33%) | **7,209 (18.19%)** | **+6,680** |
| `partially_verified` Rules (Tier 3 -> `unknown`) | 39,098 | 32,418 | -6,680 |
| `conflicting` Rules (Held `unknown`) | 4 | 4 | 0 |
| `unverified` Rules (Held `unknown`) | 3 | 3 | 0 |
| Registered Authoritative Sources | 145 | **226** | **+81** |

### Why Some Destinations Show `more_information_required` on First Load
- Under **Regulation (EU) 2018/1806 / Schengen Borders Code Art. 6(1)(a)**, non-EU visa-exempt third-country nationals (`AE, US, GB, JP, SG, CA, AU, BR, KR`) must hold passports valid for at least **3 months beyond intended departure** (`30` Schengen/EU states). Because the map defaults to an initial *6 months from arrival* assumption without knowing departure date, those `30` states evaluate safely to `more_information_required` (Orange) until the user confirms `>= 3 months beyond stay/departure`. By contrast, `DE` and `FR` hold EU freedom-of-movement rights and are immediately `visa_free` across all Schengen/EU members (`2` `more_information_required` only for `PH` & `MO`).
- Similarly, the **Philippines (`PH`, EO 408)** and **Macao (`MO`)** require 6 months beyond stay / 90 days beyond stay, keeping initial evaluation at `more_information_required` across all eligible nationalities until confirmed.
