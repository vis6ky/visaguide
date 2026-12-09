# Migration & Separation Regression Report

## Summary

The Visaguide Global Visa Eligibility Platform has been refactored from a single-project Vite + Express bundle into three cleanly isolated packages inside the repository:
- `shared/types/` (`@visaguide/shared-types`)
- `backend/` (`@visaguide/backend`)
- `frontend/` (`@visaguide/frontend`)

All existing eligibility engines, datasets, security remediations (F-01 through F-04), MapLibre vector/microstate rendering, UI layout, and automated source monitoring capabilities are preserved without regression.

---

## Verification Matrix

| Check | Command | Scope & Outcome |
| :--- | :--- | :--- |
| Shared types build | `npm --prefix shared/types run build` | Passed cleanly (`shared/types/dist/`). |
| Backend build | `npm --prefix backend run build` | Passed cleanly (`backend/dist/server.js`, 411.7 kb). |
| Frontend build | `npm --prefix frontend run build` | Passed cleanly (`frontend/dist/`). |
| Workspace typecheck (`lint`) | `npm run lint` | Passed across `shared/types`, `backend`, `frontend` (`src/` + `tests/`). |
| Backend test suite | `npm --prefix backend test` | **13 test files, 110 tests passed.** |
| Frontend test suite | `npm --prefix frontend test` | **5 test files, 22 tests passed.** |

---

## Preserved Phase & Security Coverage

1. **All 5 Eligibility Phases:**
   - **Phase 1:** 199 ordinary passport nationalities evaluated across 241 non-`AQ` destinations with 1:1 dataset parity (`backend/tests/globalDataBackend.test.ts`, `passportEngine.test.ts`).
   - **Phase 2:** Legal residence exemptions with permit types, status categories, and validity constraints (`residence.test.ts`, `residenceEngine.test.ts`).
   - **Phase 3:** Third-country visas & permits with entry-allowance, prior-use, physical sticker, and validity enforcement (`documents.test.ts`, `thirdCountryVisaEngine.test.ts`).
   - **Phase 4:** Server-side `CombinedEligibilityResolver` with best-benefit precedence, progressive clarification questions, 6-month passport validity assumption preservation, and `phaseMode` isolation (`combinedEligibilityResolver.test.ts`, `validity.test.ts`, `counterInvariants.test.ts`).
   - **Phase 5:** Automated source monitoring, normalized HTML diffing, pre-approval impact analysis, state-machine approvals, immutable rule versions, snapshot rollback, and alerting (`phase5GovernanceApi.test.ts`).
2. **Production Blocker Remediations (F-01 – F-04):**
   - Verified in `backend/tests/productionRemediation.test.ts` and `backend/tests/apiSeparation.test.ts`:
   - `F-01`: Multi-layer governance publication & cache invalidation.
   - `F-02`: Atomic `monitor.lock` preventing overlapping monitoring batches.
   - `F-03`: Production auth lockdown, sliding-window rate limiting, and token revocation on logout.
   - `F-04`: SSRF guard blocking private/loopback/metadata IPs with DNS pinning.
3. **Frontend & API Isolation:**
   - `frontend/` contains zero eligibility engine modules and zero imports from `backend/`.
   - `frontend/tests/apiClient.test.ts`, `uiComponents.test.tsx`, and `appIntegration.test.tsx` verify HTTP API communication, `AbortController` stale-request cancellation, neutral start state, single-line bottom legend bar, and zero credential storage in `localStorage`/`sessionStorage`.
   - `backend/tests/apiSeparation.test.ts` verifies strict `https://visaguide.vis6ky.com` production CORS enforcement (`403` on disallowed origins), `404` on root `/`, and restart persistence of governance updates.
