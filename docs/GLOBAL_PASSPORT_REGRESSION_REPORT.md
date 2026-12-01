# Global Passport Regression & Verification Report (`v2.4.0`)

## 1. Automated Vitest Suite (`npx vitest run`)

Executed across all **10** test suites (**81 / 81 tests passed, 0 failures**):

| Test Suite | Tests Passed | Scope Verified |
|---|---:|---|
| `src/test/globalPassportFix.test.tsx` | 4 / 4 | All 199 selectable passport bundles validated (`>= 32` verified rules each, zero 0-verified regressions, self-country `visa_free`), all 10 major test passports (`IN, AE, US, GB, DE, FR, JP, SG, CA, AU`) + sample global peers (`BR, CN, CU`), live multi-passport UI switching (`null -> IN (+US visa) -> AE -> DE -> US -> SG -> IN`) with open detail panel, Tier-3 candidate disclosure (`TD`), and negative invalid passport rejection |
| `src/test/appInteraction.test.tsx` | 9 / 9 | End-to-end US & India citizenship switching, Mercator/Globe preservation, polygons & microstate markers, residence & additional-visa progressive disclosure, validity reminders, destination search, and error states |
| `src/test/globalDataArchitecture.test.tsx` | 7 / 7 | 199/199 bundle parity, `v2.4.0` version manifest, dynamic 10-passport dataset retrieval (`241` total invariant), all 7 freshness states, caching/rate-limiting/retry backoff, 4-way global search, and Express governance auth / SSRF / Tier 1–2 approval & `v2.4.0` rollback (`AE -> TD`) |
| `src/test/counterConsistency.test.tsx` | 3 / 3 | Header vs legend exact parity (`confirmedOfficialCount + moreInfoRequiredCount + unknown = 241`), category taxonomy separation, and unknown explanation rendering |
| `src/test/engine.test.ts` | 11 / 11 | Pure `src/engine/` DOM/React/MapLibre independence, confidence gating, and effective/expiry date enforcement |
| `src/test/documents.test.ts` | 11 / 11 | Additional travel document exemptions, `visa_held` preservation, and entry allowance conditions |
| `src/test/residence.test.ts` | 10 / 10 | Residence permit eligibility precedence and validity rules |
| `src/test/validity.test.ts` | 16 / 16 | Passport 6-month / 3-month validity rule evaluation |
| `src/test/geodata.test.ts` | 7 / 7 | 242 GeoJSON features (241 destinations + Antarctica), microstate markers, and 199 selectable passports |
| `src/test/mapEngine.test.ts` | 3 / 3 | Mercator/Globe projection helpers and color-scale mapping |

---

## 2. Dynamic Live Passport Switching Evidence

Verified interactively in `src/test/globalPassportFix.test.tsx` while the France (`FR`) `CountryDetailPanel` remained continuously open:

1. **`IN` Selected:** `FR` polygon `visa_required`, `CN` `visa_required`, `GB` `visa_required`; legend `219 official`; open panel displays `Visa required`.
2. **`IN` + US Visa Selected -> Switch to `AE`:** Immediately cleared prior `IN` state synchronously on switch; `SA` flipped to `visa_free`, `CN` to `visa_free`, `GB` to `eta`, `SG` microstate to `visa_free`, `FR` to `more_information_required` (EU 3m validity condition), and `US` remained `visa_held` under active US visa without leaking India's passport rules.
3. **Clear Additional Visas -> Switch to `DE`:** `FR` flipped immediately to `visa_free` (EU freedom of movement), `RU` to `evisa`, `US` to `eta`, and open `France` panel updated live to `Visa-free`.
4. **Switch to `US` -> Open Unverified `TD` (Chad):** `BR` showed `evisa`, `CA` `visa_free`, `CN` `visa_required`; inspecting `TD` rendered `"Eligibility Not Yet Officially Verified"` alongside the unverified Tier-3 candidate card (`Not Official — Cannot Authorize Entry`).
5. **Switch to `SG` -> Switch Back to `IN`:** `SG` rendered `KH: visa_free`, `KE: visa_free`, `IN: evisa`; returning to `IN` restored `KE: eta`, `BR: visa_required`, and exact `219 official` legend total.

---

## 3. Build & Lint / Typecheck Verification

- `compile_applet` (`vite build`): **Passed** — clean production client bundle with 0 build errors.
- `lint_applet` (`tsc --noEmit`): **Passed** — 0 TypeScript or lint errors across `src/`, `server/`, and `scripts/`.
