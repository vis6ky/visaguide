# Phase 5 Regression & Test Verification Report

## 1. Automated Test Execution Summary

After all Phase 5 backend, server, engine-cache, and UI changes were completed, the complete Vitest test suite and TypeScript typechecker executed with **zero failures**:

- **Test Files Passed:** `15 / 15`
- **Individual Tests Passed:** `130 / 130`
- **TypeScript (`npx tsc --noEmit`):** `0 errors`

---

## 2. Suite Breakdown (Phases 1–5)

| Test Suite File | Tests | Outcome | Scope Verified |
| :--- | :---: | :---: | :--- |
| `src/test/phase5Governance.test.tsx` | 4 | Pass | Normalized HTML/JSON diffing, formatting-only suppression, 10-class diff classification, 503 failure & exponential backoff, robots/CAPTCHA non-bypass, duplicate suppression, full approval/staging/publish workflow, pre-approval cross-layer impact, immutable v1/v2 history & comparison, rollback + `CombinedEligibilityResolver` cache invalidation, coverage metrics, prioritized alerts, RBAC (`401`), and `AdminGovernanceModal` E2E UI interaction |
| `src/test/appInteraction.test.tsx` | 13 | Pass | Full-app MapLibre interactions, Phase 1–4 isolation modes, India/US/AE/DE profiles, progressive disclosure, planned stay checks, `GlobalVisaDataService` integration |
| `src/test/globalDataArchitecture.test.tsx` | 7 | Pass | All 199 passport bundles, 476 registered sources, freshness taxonomy, service retries, search, server auth & rollback |
| `src/test/globalPassportFix.test.tsx` | 4 | Pass | All 199 selectable passports verified against real data & passport-switch isolation |
| `src/test/combinedEligibilityResolver.test.ts` | 10 | Pass | Phase 4 deterministic precedence, three-layer explanations, and conflict resolution |
| `src/test/thirdCountryVisaEngine.test.ts` | 18 | Pass | Layer 3 third-country visa & permit evaluation |
| `src/test/residenceEngine.test.ts` & `residence.test.ts` | 16 | Pass | Layer 2 legal residence evaluation across 41 issuing & 54 destination jurisdictions |
| `src/test/passportEngine.test.ts` & `engine.test.ts` | 16 | Pass | Layer 1 passport eligibility evaluation |
| `src/test/documents.test.ts` | 11 | Pass | Third-country visa document normalization & validity |
| `src/test/validity.test.ts` | 18 | Pass | Six-month validity reminders & progressive confirmation checks |
| `src/test/geodata.test.ts`, `mapEngine.test.ts`, `counterConsistency.test.tsx` | 13 | Pass | 241 map jurisdictions, polygons/microstates, and exact legend counter parity |

---

## 3. Regressions Identified & Resolved During Verification

1. **Classification Ordering (`server/sourceMonitor.ts`):** Notice strings mentioning residence permit validity months (`"residence permit valid 6 months"`) originally matched `stay_duration_change` before `residence_condition_change`. Reordered domain checks so residence and third-country visa signals classify ahead of generic stay-duration patterns.
2. **Resolver Repository Cache Invalidation (`src/engine/dataService.ts`):** `GlobalVisaDataService.clearCache()` called `resolver.clearCache()`, which cleared summary caches without clearing `PassportRuleRepository.cache` on rollback. Added `this.resolver?.invalidatePassport()` inside `GlobalVisaDataService.clearCache()` (while preserving Phase 1–4 engine files untouched) so published updates and rollbacks immediately recalculate across `CombinedEligibilityResolver`.
3. **Dashboard Performance & Hook Stability (`server/governanceStore.ts`, `AdminGovernanceModal.tsx`):** Reused static baseline file caches and single-pass `preloadedState` across all 199 passports inside `getCoverageDashboard()` and `computeMonitoringAlerts()`, and stabilized `fetchGovernance` dependencies to avoid double governance fetches.
