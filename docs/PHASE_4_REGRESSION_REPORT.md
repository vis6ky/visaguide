# Phase 4 — Regression Report

**Resolver Version:** `combined-v1.0.0`  
**Verification Run Date:** `2026-12-07`  

---

## 1. Automated Test Suite Summary (`npx vitest run`)

**Result:** `14 passed (14)` test files | `126 passed (126)` tests | `0` failed | Duration `38.57s`

| Test Suite | Tests | Scope & Regression Guarantee |
|---|---|---|
| `src/test/combinedEligibilityResolver.test.ts` | `10` | Phase 4 Rules A–E, multi-document/multi-layer tie breaking & `appliedBenefitLayer: 'multiple'`, strict condition separation (no unrelated merging), non-official/expired/future rule rejection, `unknown` preservation, conflicting rule handling, progressive disclosure (`more_information_required`), 6-month vs `custom_expiry` validation, `plannedStayDays` stay-duration checks across Layers 1–3, cache keying/invalidation, `GlobalVisaDataService`, and 241-destination × 9-passport consistency matrix against isolated Layer 1/2/3 engines. |
| `src/test/appInteraction.test.tsx` | `13` | Full UI E2E flows across Phase 1-only, Phase 2-only, Phase 3, and live Phase 4 `CombinedEligibilityResolver`, including simplified profile dropdowns, progressive condition confirmation, 3-layer explanation rendering, `plannedStayDays` live updates, and `Clear all` state reset. |
| `src/test/globalPassportFix.test.tsx` | `4` | Integrity of all `199` selectable passport bundles and dynamic passport switching without stale prior-citizenship residue. |
| `src/test/globalDataArchitecture.test.tsx` | `7` | Global governance API security, SSRF protection, admin auth, rollback, freshness telemetry, and multi-category search UI. |
| `src/test/counterConsistency.test.tsx` | `3` | Header/legend counter parity (`241` canonical non-AQ destinations) and `unknown` explanation UI. |
| `src/test/passportEngine.test.ts` | `5` | Phase 1 `PassportEligibilityEngine` isolation & invariants. |
| `src/test/residenceEngine.test.ts` | `6` | Phase 2 `ResidenceEligibilityEngine` isolation & invariants. |
| `src/test/residence.test.ts` | `10` | Legal residence normalization & validity-horizon logic. |
| `src/test/thirdCountryVisaEngine.test.ts` | `18` | Phase 3 `ThirdCountryVisaEligibilityEngine` isolation & invariants. |
| `src/test/documents.test.ts` | `11` | Third-country document normalization, `visa_held`, and entry-allowance evaluation. |
| `src/test/engine.test.ts` | `11` | Core eligibility engine helper logic & backward compatibility. |
| `src/test/validity.test.ts` | `18` | Date arithmetic, 6-month assumption, and explicit expiry bounds. |
| `src/test/geodata.test.ts` | `7` | `241` canonical map destinations & `countries.catalog.json` / GeoJSON alignment. |
| `src/test/mapEngine.test.ts` | `3` | MapLibre layer color/state mapping. |

---

## 2. Phase 1–3 Matrix & State-Clearing Confirmation

- **Layer 1 Parity Matrix:** Across all `241` canonical destinations and `9` representative passports (`US`, `IN`, `DE`, `AE`, `SG`, `NG`, `JP`, `BR`, `PK`), evaluating `{ citizenshipCode }` alone via `CombinedEligibilityResolver` matched isolated `PassportEligibilityEngine` output on `100%` (`2,169 / 2,169`) of passport–destination pairs.
- **Layer 2 & Layer 3 Isolation Parity:** Direct invocations of `ResidenceEligibilityEngine` and `ThirdCountryVisaEligibilityEngine` remained identical to Phase 2 and Phase 3 baselines (`res-v2.0.0`, `doc-v2.0.0`).
- **Profile Switching, Clearing & Race Protection:** Removing a residence permit or third-country document or switching citizenship (`IN -> DE`) immediately purges derived benefits, switches cache keys cleanly (`fromCache: false`), and ignores stale in-flight async evaluations via `evalSeqRef` in `App.tsx`.
