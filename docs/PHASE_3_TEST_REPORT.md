# Phase 3 Test Report — Residence-Based Visa Eligibility

**Execution Date:** `2026-11-27`  
**Test Runner:** Vitest `v5.1.2` + TypeScript (`tsc --noEmit`) + Production Build (`npm run build`)

---

## 1. Test Suite Results Summary

- **Total Test Files:** `5 / 5` passed
- **Total Assertions / Tests:** `37 / 37` passed
  - `src/test/residence.test.ts`: `9 / 9` passed
  - `src/test/engine.test.ts`: `11 / 11` passed
  - `src/test/appInteraction.test.tsx`: `7 / 7` passed
  - `src/test/geodata.test.ts`: `7 / 7` passed
  - `src/test/mapEngine.test.ts`: `3 / 3` passed

---

## 2. Phase 3 Scenarios Verified

| Scenario | Test Coverage | Result |
|---|---|---|
| Pure engine architecture (zero React/MapLibre/DOM imports) | `residence.test.ts` + `engine.test.ts` | Pass |
| Schema & official source validation (`1,357` rules, `41` jurisdictions, `54` destinations) | `residence.test.ts` + `npm run ingest:residence` | Pass |
| Indian passport without residence (`25 / 12 / 10 / 4 / 43 / 147`, `94 official`) | `residence.test.ts` + `engine.test.ts` | Pass |
| Indian passport + UAE (`AE`) standard GCC residence (`+8` upgrades: `AE`, `GE`, `AM`, `UZ`, `OM`, `AZ`, `KW`, `SA`; `BH` = `both`; `QA` stays `passport_only` VoA) | `residence.test.ts` + `appInteraction.test.tsx` | Pass |
| Switching residence jurisdictions (`SA`, `DE` EU, `US` Green Card vs. ordinary residence, `null`) | `residence.test.ts` + `appInteraction.test.tsx` | Pass |
| Permit type & status category gates (US Green Card vs. H-1B for `CA`/`MX`; UAE Golden Visa for `AL`; UAE skilled profession for `BH` VoA) | `residence.test.ts` + `appInteraction.test.tsx` | Pass |
| Expired residence permits & insufficient remaining validity (`120` days fails `AZ` >180d & `AM` >=180d while passing `UZ` >=90d & `GE` >=1d) | `residence.test.ts` + `appInteraction.test.tsx` | Pass |
| Conditional exemptions preserve mandatory conditions (insurance, hotel booking, return ticket) | `residence.test.ts` | Pass |
| Conflicting residence rules -> `unknown` (`conflicting` Grey) | `residence.test.ts` | Pass |
| `partially_verified` / `unverified` residence rules never shown as confirmed eligibility | `residence.test.ts` | Pass |
| Live map feature states (`COUNTRIES_SOURCE_ID` + `MICROSTATES_SOURCE_ID`), legend badge (`+8 via AE`), & `CountryDetailPanel` breakdown | `appInteraction.test.tsx` | Pass |
| `EligibilityEngine` cache isolation across residence & permit keys | `engine.test.ts` + `residence.test.ts` | Pass |

---

## 3. Verification Commands Executed

- `npm run ingest:residence` -> exit `0` (`1,357` rules generated)
- `npm test -- --run` -> exit `0` (`37 passed`)
- `npx tsc --noEmit` -> exit `0`
- `npm run build` / `compile_applet` + `lint_applet` -> verified prior to Phase 3 sign-off.
