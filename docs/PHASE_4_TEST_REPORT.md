# Phase 4 Test Report — Additional Visa Selection & Eligibility

**Execution Date:** `2026-11-29`  
**Test Runner:** Vitest `v5.1.2` + TypeScript (`tsc --noEmit`) + Production Build (`compile_applet` + `lint_applet`)

---

## 1. Test Suite Results Summary

- **Total Test Files:** `6 / 6` passed
- **Total Assertions / Tests:** `47 / 47` passed
  - `src/test/appInteraction.test.tsx`: `8 / 8` passed
  - `src/test/documents.test.ts`: `9 / 9` passed
  - `src/test/engine.test.ts`: `11 / 11` passed
  - `src/test/residence.test.ts`: `9 / 9` passed
  - `src/test/geodata.test.ts`: `7 / 7` passed
  - `src/test/mapEngine.test.ts`: `3 / 3` passed

---

## 2. Regression & Dropdown Scenarios Verified

| Scenario | Test Coverage | Result |
|---|---|---|
| Single compact **"Other Valid Visas (Optional)"** dropdown with placeholder `"Select visas you currently hold..."` and zero permanent checkboxes or uploads | `appInteraction.test.tsx` | Pass |
| Dropdown opens on focus/toggle, shows all `10` initial visa options, filters dynamically on search (`"Japan"`), and closes on outside click or `Escape` | `appInteraction.test.tsx` | Pass |
| Multi-select via click & keyboard (`ArrowDown`, `ArrowUp`, `Enter`), compact display inside field (`United States, Schengen`), toggle-remove on re-select, and **Clear all** reset | `appInteraction.test.tsx` | Pass |
| Combined **India + UAE residence + US & Schengen visas** map, legend (`+8 via AE`, `+N via visas`), and `CountryDetailPanel` (`Qualifying visa` = `Schengen visa (EU)` for Kosovo) | `appInteraction.test.tsx` + `documents.test.ts` | Pass |
| Engine rules: expired status, prior-use requirement (`SA`, `AL`), single-vs-multiple entry, conflicting (`unknown` Grey), and `partially_verified` / `unverified` rejection | `documents.test.ts` | Pass |
| Phase 2 (`25/12/10/4/43/147`) and Phase 3 (`IN + AE` `30/14/6/4/41/146`, `+8`) regression | `documents.test.ts` + `residence.test.ts` + `appInteraction.test.tsx` | Pass |

---

## 3. Verification Commands Executed

- `npm test -- --run` -> exit `0` (`6` files, `47` tests passed)
- `npx tsc --noEmit` -> exit `0`
- `compile_applet` + `lint_applet` -> passed cleanly.
