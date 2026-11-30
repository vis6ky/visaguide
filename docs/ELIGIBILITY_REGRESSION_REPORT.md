# Eligibility Regression Report

**Report Date:** 2026-11-29  
**Test Runner:** Vitest + React Testing Library (`npm test -- --run`) + TypeScript (`npx tsc --noEmit`)

---

## 1. Verified Results Across All 10 Target Profile Scenarios (`241` Renderable Jurisdictions)

| # | Travel Profile | `visa_free` | `visa_held` | `visa_on_arrival` | `evisa` | `eta` | `visa_required` | `unknown` | Verified Official | Residence `+` | Third-Country Visas `+` | Held | Sum |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | `IN` baseline | `25` | `0` | `12` | `10` | `4` | `43` | `147` | `94` | `0` | `0` | `0` | `241` |
| 2a | `IN + US visa` (multi, unused) | `56` | `5` | `14` | `9` | `5` | `39` | `113` | `128` | `0` | `+36` | `5` | `241` |
| 2b | `IN + US visa` (multi, previously used) | `57` | `5` | `17` | `7` | `5` | `38` | `112` | `129` | `0` | `+40` | `5` | `241` |
| 3 | `IN + UK visa` (multi, used) | `47` | `4` | `17` | `8` | `5` | `38` | `122` | `119` | `0` | `+30` | `4` | `241` |
| 4 | `IN + Schengen visa` (multi, used) | `53` | `29` | `17` | `7` | `5` | `10` | `120` | `121` | `0` | `+36` | `29` | `241` |
| 5 | `IN + Canadian visa` (multi) | `50` | `1` | `14` | `9` | `5` | `40` | `122` | `119` | `0` | `+29` | `1` | `241` |
| 6 | `IN + Australian visa` (multi) | `30` | `1` | `13` | `9` | `5` | `40` | `143` | `98` | `0` | `+8` | `1` | `241` |
| 7 | `IN + US + Schengen` (multi, used) | `60` | `34` | `17` | `7` | `5` | `9` | `109` | `132` | `0` | `+43` | `34` | `241` |
| 8 | `IN + AE residence` (GCC standard) | `30` | `0` | `14` | `6` | `4` | `41` | `146` | `95` | `+8` | `0` | `0` | `241` |
| 9 | `IN + AE res + US + Schengen` (used) | `62` | `34` | `18` | `5` | `5` | `9` | `108` | `133` | `+8` | `+39` | `34` | `241` |
| 10 | `BR + US visa` (multi) | `17` | `5` | `1` | `1` | `2` | `0` | `215` | `26` | `0` | `+21` | `5` | `241` |

---

## 2. Edge & Negative Scenarios Verified

- **Expired US visa (`validityStatus: 'expired'` or `expiryDate < evaluationDate`):** Reverts `US + PR/VI/GU/MP` back to citizenship/residence baseline (`visaHeldCount = 0`, `documentModifiedCount = 0`).
- **Transit-only US visa (`restrictions: ['transit_only']`):** Strictly yields `0` held coverage and `0` third-country upgrades (`241` counts identical to `IN` baseline).
- **Single-entry vs. double/multiple-entry:**
  - Single-entry `US` visa unlocks `GE, AE, OM, TW, TR, PH, QA`, while cleanly rejecting multiple-entry rules (`MX, PA, CR, CO, CL, PE, AW, CW, SX, DO, BS, BZ, BM, GT, HN, MA, ST, SV, UY`).
  - Double-entry `Schengen` visa unlocks `CY` and `MK`, while rejecting strictly `multiple`-only rules (`XK, AL, BY, BA, MX`).
- **Previously used vs. unused:**
  - `IN + US visa` toggles `AL, SA, BH, EG` only when `previouslyUsed === true`.
  - `IN + UK visa` unlocks Ireland SSVWP (`IE`) only when `previouslyUsed === true` and visa is physical (`!electronic_evisa_only`).
- **Omitted expiry date warning:** Leaving `expiryDate: null` with `minDocumentValidityDays > 1` (e.g., `AE`, `PA`) surfaces an explicit verification notice (`Expiry date not specified...`).
- **Zero-PII & UI Contract:** `TravelProfilePanel` renders zero `<input type="checkbox">` and zero `<input type="file">` controls; toggling condition `<select>` inputs updates map polygons, legend summary counters, and `CountryDetailPanel` live.
