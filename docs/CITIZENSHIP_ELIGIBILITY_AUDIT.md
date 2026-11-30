# Citizenship Eligibility Audit

**Audit Date:** 2026-11-29  
**Dataset:** `public/data/rules/passports/*.json` (`199` bundles, `39,604` rules) + `public/data/countries.catalog.json` (`242` entries, `241` renderable excluding `AQ`)

---

## 1. Global Passport Bundle Distribution (`199` Bundles)

| Metric | Count | Notes |
|---|---|---|
| Total passport bundle JSON files | `199` | One per MIT `passport-index-dataset` passport column (`e111423a`) |
| Total passport-to-destination records | `39,604` | `198` bundles x `199` + `IN` (`202` records incl. `3` verified territories `CK, MS, NU`) |
| `verified_official` records | `398` | Distributed across `9` bundles (`IN`: `94`; `AU, CA, DE, FR, GB, JP, SG, US`: `38` each) |
| `partially_verified` records | `39,206` | Rendered strictly as `Unknown` / Grey (`#64748B`) per confidence policy |
| Unverified bundles | `190` | All rules `partially_verified` — **including self-entry (`XX -> XX`, `rawRequirement: "-1"`)** |

*Critical Finding on Non-Verified Passports:* In the `190` non-verified bundles (e.g., `BR`, `AE`, `ZA`), the upstream MIT `rawRequirement: "-1"` self-entry row was imported as `partially_verified` with `category: "unknown"`. Only `9` passport bundles currently verify self-entry and key corridors officially; all other rows remain `unknown` unless upgraded by verified Layer 2 (Residence) or Layer 3 (Additional Visas / Held Visas).

---

## 2. India Passport (`IN.json`) Complete Breakdown

- **Catalog destinations:** `241` renderable (`242` total minus Antarctica `AQ`)
- **Records present in `IN.json`:** `202`
- **Missing catalog destinations (no record in `IN.json`):** `39` (mainly dependent/separately governed territories: `AI, AW, BL, BM, BQ, CW, CX, EH, FK, FO, GF, GG, GI, GL, GP, GU, IM, IO, JE, KY, MF, MP, MQ, NC, NF, PF, PM, PR, RE, SH, SX, TC, TF, TK, VG, VI, WF, YT`, plus `AQ`)

| Final Map Category (`IN` Baseline) | Count | Confidence Status | Examples |
|---|---|---|---|
| `visa_free` | `25` | `verified_official` | `NP, BT, MV?` (`NP, BT, MU, MY, TH, PH, FJ, CK, NU, MS, WS, BB, GD, DM, JM, HT, KN, VC, SN?` — `NP, BT, TH, MY, PH, FJ, MU, BB, DM, GD, HT, JM, KN, VC, CK, NU, MS, WS, ...`) |
| `visa_on_arrival` | `12` | `verified_official` | `ID, JO, QA, MV, TZ, KE?` (`ID, JO, QA, MV, RW, TZ, ZW, KH, LA, ...`) |
| `evisa` | `10` | `verified_official` | `VN, OM, GE, AM, AZ, BH, EG, UZ, ...` |
| `eta` | `4` | `verified_official` | `LK, HK, SC, KE` |
| `visa_required` | `43` | `verified_official` | `US, GB, CA, AU, DE, FR, JP, SG, KR, CN, AE, SA, TR, IR, NZ, IE, ...` |
| `unknown` (`partially_verified`) | `108` | `partially_verified` | MIT research baseline entries awaiting official verification (`BR, AR, CL, CO, PE, MX, ZA, SV, TT, ...`) |
| `unknown` (missing record) | `39` | `unverified` (`missing`) | Overseas/dependent territories absent from MIT base (`PR, VI, GU, MP, AW, CW, SX, BM, KY, TC, VG, AI, GG, JE, IM, ...`) |
| **Total Renderable** | **`241`** | **`94` official / `147` unknown** | **100% deterministic sum (`25+12+10+4+43+147 = 241`)** |

---

## 3. Verified MIT Baseline Discrepancies & Preserved Caution

During audit against official government portals and India MEA references:
- **Corrected within `IN.json` (`94` verified rows):**
  - `PH`: MIT listed `visa required`; Philippines Bureau of Immigration / DFA grants `14`-day **visa-free** (`2025/2026` policy).
  - `IR`: MIT listed `15`; Iran MFA suspended unilateral visa-free for ordinary Indian passports -> **`visa_required`**.
  - `KR`: MIT listed `e-visa`; South Korea embassy requires standard advance visa for ordinary Indian tourists -> **`visa_required`**.
  - `HK`: MIT listed `e-visa`; Hong Kong ImmD uses Pre-arrival Registration -> **`eta`** (`14` days).
  - `WS`: Samoa grants **`visa_free`** (`60` days), whereas MIT listed `visa on arrival`.
  - `RW`: Rwanda grants **`visa_on_arrival`** (`30` days), whereas MIT listed `30` (visa-free).
- **MIT rows intentionally held as `partially_verified` / `Unknown` pending direct bilateral confirmation:**
  - `SV` (El Salvador MIT lists `180` / `visa_free`, whereas DGME generally requires Consular Visa or Valid US/CA/Schengen visa; now accurately unlocked by Layer 3 when holding valid US/CA/Schengen visa), `TT` (conflicting 2025/2026 notices), `LC`, `BO`, `ZA`, `CI`.
- **Distinct Immigration Territories Preserved:** `HK` (`eta`), `MO` (`visa_free`), `CN` (`visa_required`); `CK, NU` (`visa_free`), `NZ` (`visa_required`); `MS` (`visa_free`), `GB` (`visa_required`).
