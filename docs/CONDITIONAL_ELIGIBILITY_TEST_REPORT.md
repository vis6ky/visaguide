# Conditional Eligibility & Validity Assumptions — Test & Audit Report

## Summary

All **7 test suites (67 tests)**, TypeScript static checks (`tsc --noEmit`), and Vite production build (`npm run build`) pass with **0 errors**.

---

## Key Profile Behavior & `MORE_INFORMATION_REQUIRED` (Orange) Verification

### Indian Passport Baseline (`citizenshipCode: 'IN'`)
- **Covered by 6-Month Arrival Assumption (No Prompting)**:
  - `FM` (Micronesia, 120d from arrival $\le 180$d) evaluates directly to `visa_free` (`confirmed_eligibility`) with `Assumed (6-mo baseline)` badge.
- **Triggered `more_information_required` (Orange = 6 destinations)**:
  - `PH` (Philippines), `WS` (Samoa), `CK` (Cook Islands), `KI` (Kiribati) — require **6 months beyond departure**.
  - `NU` (Niue) — requires **3 months beyond intended stay**.
  - `UZ` (Uzbekistan) — requires **3 months beyond visa expiration**.
- **Interactive Resolution**:
  - Confirming $\ge 6$ months beyond departure upgrades `PH`, `WS`, `CK`, and `KI` to `visa_free` (`Confirmed by user`).
  - Declining validity resolves safely to `visa_required` (never false eligibility).

### Additional Travel Visas (`IN` + US Visa)
- **Covered by 6-Month Arrival Assumption**:
  - `AE` (UAE VoA requiring $\ge 180$d US/UK/EU visa validity) qualifies immediately as `visa_on_arrival` with `Assumed (6-mo baseline)` disclosure.
- **Progressive Multi-Condition Sequencing**:
  - `MX` & `CR` prompt once for `entryAllowance` (`multiple`); answering once unlocks **both** destinations simultaneously.
  - `SA` prompts for `entryAllowance` and `previouslyUsed` in order, resolving to `visa_on_arrival` only when all conditions are met.
  - Answering negatively (`single`-entry) or skipping safely prevents false `visa_free` promotion.
- **Document Removal / Citizenship Change**:
  - Removing an additional visa invalidates its exemptions immediately (`MX` reverts to `unknown`).
  - Switching citizenship resets passport validity confirmations and re-evaluates all rules.

---

## Test Suite Breakdown

| Test File | Scope | Passed / Total |
| :--- | :--- | :---: |
| `src/test/validity.test.ts` | 16 scenarios covering baseline passport/visa/residence assumptions, beyond-departure & beyond-stay anchors, Orange status, confirmation/rejection transitions, answer reuse, skip, edit, document removal, citizenship switch, and 8-category legend counts | 16 / 16 |
| `src/test/appInteraction.test.tsx` | End-to-end UI tests for simplified profile inputs, 6-month validity reminder banner, Orange `More info` legend & counters, clicking `PH` and confirming validity, residence & additional visa progressive questions | 9 / 9 |
| `src/test/documents.test.ts` | Pure additional travel documents engine, rule bundle validation, 10-profile regression, progressive disclosure | 11 / 11 |
| `src/test/engine.test.ts` | Core passport evaluation engine, architecture independence, rule validation, caching | 11 / 11 |
| `src/test/residence.test.ts` | Legal residence exemptions, progressive disclosure, precedence combination | 10 / 10 |
| `src/test/geodata.test.ts` | Country boundary normalization, centroids, microstates | 7 / 7 |
| `src/test/mapEngine.test.ts` | 8-category MapLibre color scale & legend metadata | 3 / 3 |
| **Total** | **All Suites** | **67 / 67** |
