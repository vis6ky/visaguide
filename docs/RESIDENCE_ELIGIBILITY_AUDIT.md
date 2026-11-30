# Residence Eligibility Audit

**Audit Date:** 2026-11-29  
**Dataset & Module:** `public/data/rules/residence/index.json`, `src/engine/residence.ts`, `src/engine/residenceValidation.ts`

---

## 1. Dataset Coverage Summary

| Metric | Value | Notes |
|---|---|---|
| Total residence rules | `1,357` | `100%` `verified_official` with `official_gov` / `official_embassy` URLs |
| Issuing residence jurisdictions | `41` | `AE, AT, AU, BE, BG, BH, CA, CH, CZ, DE, DK, EE, ES, FI, FR, GB, GR, HR, HU, IE, IS, IT, JP, KR, KW, LI, LT, LU, LV, MT, NL, NO, NZ, OM, PL, PT, QA, RO, SA, SE, SI, SK, US` |
| Unique destinations covered | `54` | Includes `41` self-residence re-entry rules + regional exemptions (e.g., Schengen internal mobility, GCC/Caucasus/Americas) |
| Schema enforcement | `PassportVisaCategorySchema` | Tightened in audit so residence rules only emit the `6` base entry categories (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`, `unknown`), reserving `visa_held` strictly for held travel visas |

---

## 2. Verified Permit & Status Category Discrimination

1. **UAE (`AE`) Standard GCC Residence vs. Skilled / Golden Permits (`Citizenship: IN`):**
   - Standard `gcc_residence`: `residenceModifiedCount = 8` (`AE, GE, UZ, OM, AM` -> `visa_free`; `AZ, KW` -> `visa_on_arrival`; `SA` -> `evisa`; `BH` ties passport `evisa` as `both`; `QA` keeps passport `visa_on_arrival` over Hayya A2 `evisa`).
   - `skilled_professional`: unlocks **Bahrain (`BH`)** `visa_on_arrival`.
   - `specific_qualifying` + `golden_long_term` (10-year UAE Golden Visa): unlocks **Albania (`AL`)** `visa_free`.
2. **US Ordinary Residence (e.g., H-1B) vs. Permanent Resident Card (Green Card):**
   - `ordinary_residence`: unlocks `AE` (`visa_on_arrival`), `GE` (`visa_free`), `TR` (`evisa`), `TW` (`eta`); **does not** unlock `CA` or `MX`.
   - `permanent_residence` (Green Card): unlocks `CA, MX, PA, CR` (`visa_free`) and `SA` (`evisa`).
3. **EU Residence (e.g., `DE`) Ordinary vs. Permanent Residence:**
   - `ordinary_residence`: unlocks Schengen states (`FR, IT, ...` -> `visa_free`), `RS, XK` (`visa_free`), `AE` (`visa_on_arrival`), `TR` (`evisa`), `TW` (`eta`).
   - `permanent_residence`: unlocks `MX` (`visa_free`) and `SA` (`evisa`).
4. **Strict Expiry & Minimum Validity Enforcement:**
   - Expired residence permits (`expiryDate < evaluationDate`) yield `residenceModifiedCount = 0` and fall back cleanly to passport eligibility.
   - Permits with `< 180` days remaining pass short-window destinations (`UZ >= 90d`, `GE >= 1d`) and fail `>= 180d` destinations (`AZ, AM, KW`).
