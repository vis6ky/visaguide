# Global Eligibility Data Quality Audit

**Audit Date:** 2026-12-07  
**Dataset Version:** `v2.6.0` (`public/data/countries.catalog.json`, `public/data/rules/`)  
**Reporting Policy:** All counts below are exact observed counts directly read from production data files and `VisaGovernanceStore`. Rules stored in rule bundles are strictly separated from theoretical passport–destination routes. No coverage percentages are invented or extrapolated.

---

## 1. Registry & Jurisdictional Scope

| Metric | Exact Count | Source |
| --- | --- | --- |
| Total catalog entries (`countries.catalog.json`) | **242** | Includes Antarctica (`AQ`) |
| Canonical map destinations evaluated by engine & legend | **241** | Excludes `AQ` |
| Selectable ordinary passports (`isSelectablePassport: true`) | **199** | Matched 1:1 with `199` passport JSON shards in `public/data/rules/passports/` |
| Distinct destination codes present across passport shards | **232** | Out of `241` canonical map destinations (`9` territories have zero stored passport rules) |
| Theoretical cross-border passport–destination pairs (`199 × 240`) | **47,760** | Cross-border pairs excluding each passport's own domestic corridor (`199` home pairs; `47,959` total pairs) |

---

## 2. Exact Rule vs. Route Counts Across All Three Layers

### Layer 1: Passport-Based Rules (`public/data/rules/passports/*.json`)

| Classification / Dimension | Exact Count | Runtime Evaluation Behavior |
| --- | --- | --- |
| **Total stored passport rule records** | **40,990** | Across `199` passport files (`199` home corridors + `40,791` cross-border rules) |
| **Missing cross-border pairs (`47,760 − 40,791`)** | **6,969** | Dynamically resolved at runtime to `unknown` (`unverified`, never coerced to `visa_required`) |
| **Confidence: `verified_official`** | **39,700** | Evaluated authoritatively according to `category` and validity/stay constraints |
| **Confidence: `secondary_source_only`** | **1,222** | Evaluated strictly as `unknown` at runtime |
| **Confidence: `partially_verified`** | **56** | Evaluated strictly as `unknown` at runtime |
| **Confidence: `conflicting`** | **6** | Evaluated strictly as `unknown` (`IN→BI`, `IN→BO`, `IN→GM`, `IN→PS`, `PK→GM`, `PK→PS`) |
| **Confidence: `unverified`** | **6** | Evaluated strictly as `unknown` at runtime |
| **Stored `unknown` rules (`category === 'unknown' \|\| confidenceStatus !== 'verified_official'`)** | **1,290** | Equals `1,222 + 56 + 6 + 6` non-official records |
| **Expired passport rules (`effectiveUntil < currentDate`)** | **0** | `0` expired as of `2026-12-07` |
| **Approaching expiry within 30 days** | **1** | `IN→MY` (`effectiveUntil: 2026-12-31`); additionally `8` `KR` rules expire `2027-12-31` |
| **Conditional rule metric discrepancy** | **40,978** (generic) / **5,224** (validity-conditional) | `getCoverageDashboard()` counts any rule with `conditions.length > 0` (`40,978`), which inflates conditional counts via standard entry conditions; **`5,224`** rules carry actual passport-validity conditions |

#### Layer 1 Stored Category Distribution (`40,990` Stored Records)
| Raw Stored Category | Exact Count | Notes |
| --- | --- | --- |
| `visa_required` | **13,414** | Official visa-required corridors |
| `visa_free` | **12,817** | Includes `199` domestic home corridors |
| `evisa` | **8,143** | Electronic visa corridors |
| `visa_on_arrival` | **3,954** | Visa on arrival corridors |
| `eta` | **1,348** | Electronic travel authorization corridors |
| `unknown` | **1,290** | Secondary, partial, conflicting, or unverified records |
| `no_admission` | **24** | Official entry restriction / zero-admission corridors |

---

### Layer 2: Residence-Based Rules (`public/data/rules/residence/index.json`)

| Metric | Exact Count | Details |
| --- | --- | --- |
| **Total stored residence rules** | **1,357** | All `1,357` are distinct destination–residence–permit rules (not passport–destination routes) |
| **Confidence: `verified_official`** | **1,357** | `0` secondary-source-only, `0` partially verified, `0` conflicting, `0` unverified |
| **Conditional rules** | **1,357** | Every residence benefit validates permit type, issuing jurisdiction, validity window, and status |
| **Expired rules** | **0** | Active against `2026-12-07` |
| **Issuing residence jurisdictions covered** | **41** | Recognized countries/jurisdictions issuing qualifying residence permits |
| **Destination jurisdictions granting residence benefits** | **54** | Distinct destination jurisdictions with explicit residence-recognition rules |

---

### Layer 3: Third-Country Visa & Document Rules (`public/data/rules/documents/index.json`)

| Metric | Exact Count | Details |
| --- | --- | --- |
| **Total stored third-country visa/document rules** | **58** | Structured conditional exemption rules |
| **Confidence: `verified_official`** | **58** | `0` secondary-source-only, `0` partially verified, `0` conflicting, `0` unverified |
| **Conditional rules** | **58** | Every rule checks document type, issuing jurisdiction, multiple-entry/used status, and validity |
| **Expired rules** | **0** | Active against `2026-12-07` |
| **Destination jurisdictions granting document benefits** | **47** | Destinations recognizing qualifying third-country visas/permits |
| **Accepted issuing document jurisdictions** | **47** | Issuing countries/blocs whose qualifying visas grant recognition |

---

## 3. Identified Coverage & Evidence Gaps

### A. Canonical Destinations Lacking Passport Rule Coverage (`9` Zero-Rule Territories)
Across all `199` passport shards, **`9` canonical map destinations have `0` stored rules** (causing them to evaluate to `unknown` for every passport globally):
1. `AU-ATC` — Ashmore and Cartier Islands
2. `IO` — British Indian Ocean Territory
3. `TF` — French Southern and Antarctic Lands
4. `HM` — Heard Island and McDonald Islands
5. `XC-NCY` — Northern Cyprus
6. `GS` — South Georgia and the South Sandwich Islands
7. `XI-KAS` — Siachen Glacier
8. `XS-SOL` — Somaliland
9. `EH` — Western Sahara

### B. Low-Official-Evidence Destinations
- **Near-Zero Official Passport Rules:** `AS` (American Samoa), `AI` (Anguilla), `PN` (Pitcairn Islands), and `SH` (Saint Helena) each have only **`1` `verified_official` rule**.
- **High-Rule / Low-Verification Destinations (`SY`, `PS`):**
  - **Syria (`SY`):** `199` stored rule records, but only **`1` `verified_official`** (`198` remain non-official / `unknown`).
  - **Palestine (`PS`):** `199` stored rule records, but only **`1` `verified_official`** (`198` remain non-official / `unknown`, including official-source conflicts for `IN` and `PK`).

### C. Passports With Highest Unverified / Missing Pair Counts
While `199` ordinary passports have dedicated rule files, the following passports exhibit the largest gaps against `241` map destinations:

| Passport Code | Verified Official Rules | Stored Non-Official (`unknown`) Rules | Missing Cross-Border Shard Pairs | Non-Verified Total |
| --- | --- | --- | --- | --- |
| `TW` | **190** | 14 | 37 | **51** |
| `XK` | **195** | 12 | 34 | **46** |
| `AD` | **196** | 8 | 37 | **45** |
| `MY` | **196** | 8 | 37 | **45** |
| `SC` | **196** | 8 | 37 | **45** |
| `BH`, `HK`, `KW`, `MO`, `MV`, `MH`, `FM` | **197** each | — | — | **44** each |

Notable specific passport audit notes:
- **`IN` (India):** `232` stored records (`225` `verified_official`, `4` `conflicting` [`BI`, `BO`, `GM`, `PS`], `3` `unverified`), leaving `9` zero-rule territories absent from shard (`total = 241`).
- **`PK` (Pakistan):** `228` stored records (`221` `verified_official`, `2` `conflicting` [`GM`, `PS`], `3` `unverified`, `2` `secondary_source_only`), plus missing territories.

### D. Conflicting Official Source Pairs (`6` Unresolved Conflicts)
1. `IN → BI` (Burundi)
2. `IN → BO` (Bolivia)
3. `IN → GM` (The Gambia)
4. `IN → PS` (Palestine)
5. `PK → GM` (The Gambia)
6. `PK → PS` (Palestine)

All 6 are safely surfaced as `unknown` (`confidenceStatus: 'conflicting'`) with critical monitoring alerts until resolved through governance review.

---

## 4. Data Integrity Assessment

- **Integrity Verdict:** **PASS for Phase 1–4 runtime accuracy**; **Medium gap in global territory/destination completeness (`9` unmapped territories + `SY`/`PS` + `1,290` stored non-official records + `6,969` missing pairs)**.
- Crucially, the engine upholds strict provenance separation: neither missing entries nor `secondary_source_only` records are ever fabricated or downgraded into `visa_required`.
- **Dashboard Reporting Improvement:** Update `getCoverageDashboard().passportLayer.conditionalRules` in a follow-up maintenance release so true validity/stay/purpose conditional rules (`5,224` Layer 1 rules) are tracked separately from routine static condition strings (`40,978`).
