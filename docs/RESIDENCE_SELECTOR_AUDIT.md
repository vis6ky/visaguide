# Residence Selector Investigation & UI Audit (`Task D`)

**Audit Date:** 2026-11-27  
**Scope:** Root-cause trace of why selecting **Citizenship = India (`IN`)** and **Country of Legal Residence = United Arab Emirates (`AE`)** produced no map color changes, plus Phase 2.1 UI remediation.

---

## 1. Executive Summary

Selecting a legal residence country (such as `AE`) previously allowed full user interaction in `TravelProfilePanel`, stored `profile.residenceIso2` in React state, and triggered a React `useEffect` in `src/App.tsx`—yet **never changed any eligibility output or map color**.

The Phase 2 engine strictly implements **citizenship/passport-only evaluation** (`eligibilityBasis: 'passport_only'`). Residence-based exemptions (e.g., UAE Golden/Residence Visa holders entering Georgia, Armenia, Uzbekistan, or GCC states) are explicitly scheduled for **Phase 3** and must **not** be fabricated or partially simulated in Phase 2.1. To eliminate user confusion without starting Phase 3 prematurely, the Legal Residence selector has been **disabled** in the UI, clearly badged **"Coming in Phase 3"**, and paired with explicit explanatory text.

---

## 2. End-to-End Code Trace (4 Required Audit Questions)

### Q1. Where is `residence` state stored?
- **State container:** `profile.residenceIso2` inside `useState<TravelProfileSelection>` in `src/App.tsx:51-54`:
  ```ts
  const [profile, setProfile] = useState<TravelProfileSelection>({
    citizenshipIso2: null,
    residenceIso2: null,
  });
  ```
- **Type definition:** `src/types/map.ts:12` (`residenceIso2: string | null`).
- **Pre-fix UI mutation:** `src/components/TravelProfilePanel.tsx` previously rendered an interactive, enabled `#residence-input` combobox and `#residence-listbox` dropdown that called `onChangeResidence(iso2)` (`src/App.tsx:386-388`), mutating `profile.residenceIso2` in React state.

### Q2. Is it passed to `evaluateEligibility()`?
- **Partially passed to `EligibilityEngine.evaluateProfile()`, then ignored inside `evaluateEligibility()`:**
  - `src/App.tsx:153-157` called `engine.evaluateProfile({ citizenshipCode: profile.citizenshipIso2, residenceCode: profile.residenceIso2 }, destinationCodes)`.
  - `src/engine/types.ts:68` defines `residenceCode?: string | null` explicitly as `/** Reserved for Phase 3 residence-based exemptions */`.
  - `src/engine/engine.ts:325-330` forwards `{ citizenshipCode: passportCode, residenceCode: profile.residenceCode }` into `evaluateEligibility()`.
  - **Cache key omits `residenceCode` (`src/engine/engine.ts:315`):**
    ```ts
    const cacheKey = `${passportCode}|${evaluationDate}|${bundle?.generatedAt ?? 'none'}|${destinationCodes.length}`;
    ```
    When a user selected `IN` first and then added `AE` residence, `evaluateProfile()` hit `this.evaluationCache.get(cacheKey)` and immediately returned the cached citizenship-only summary (`fromCache: true`) without even invoking `evaluateEligibility()`.
  - **`evaluateEligibility()` and `evaluateDestination()` ignore `residenceCode` (`src/engine/engine.ts:215-274, 44-203`):** Neither function reads `profile.residenceCode`. Every `verified_official` rule emits `eligibilityBasis: 'passport_only'` (`src/engine/engine.ts:194`).

### Q3. Are residence rules loaded anywhere?
- **No.** Zero residence-exemption datasets or repositories exist in Phase 2 / 2.1:
  - `PassportRuleRepository` (`src/engine/repository.ts`) loads exclusively `/data/rules/passports/{ISO2}.json`.
  - `public/data/rules/` contains only `index.json` and `passports/*.json` (`199` passport-only bundles).
  - There is no residence-permit schema, residency duration threshold evaluator, or `residence_exemptions` rule table loaded anywhere in the runtime or ingestion pipeline.

### Q4. Does `feature-state` sync react to residence changes?
- **No.** Because `engine.evaluateProfile()` returns the exact same cached `EligibilityEvaluationSummary` reference data (`evaluationSummary.results` unchanged), `visualStates` (`src/App.tsx:185-214`) produces identical `{ category, confidenceStatus, maxStayDays }` entries, and `syncMapVisualStates()` (`src/lib/map/featureStateSync.ts:16-62`) sets identical `{ category, selected, hover, dimmed }` values on MapLibre's `countries` and `microstates` sources (`src/lib/map/mapStyle.ts:91-100`).
- Even visually selecting `AE` as legal residence left all `241` renderable jurisdictions untouched—for example, `IN + AE` still left Armenia (`AM`), Azerbaijan (`AZ`), Georgia (`GE`), UAE (`AE`), and Uzbekistan (`UZ`) unchanged because residence-based exemptions do not exist until Phase 3.

---

## 3. Phase 2.1 Remediation Applied (Without Starting Phase 3)

| Component | Before Fix | After Phase 2.1 Fix | File & Lines |
|---|---|---|---|
| **Residence Combobox (`#residence-input`)** | Enabled, editable, opened `#residence-listbox` with 242 countries; implied live filtering | **`disabled` (`aria-disabled="true"`, `readOnly`)**, non-interactive `cursor-not-allowed`, placeholder `"Coming in Phase 3 (disabled)"` | `src/components/TravelProfilePanel.tsx:185-197` |
| **Residence Toggle Button** | Enabled, opened dropdown | **`disabled` (`aria-disabled="true"`)**, accessible label `"Legal residence selector disabled until Phase 3"` | `src/components/TravelProfilePanel.tsx:198-206` |
| **Phase 3 Visibility & Copy** | Header said `Legal Residence (Phase 3)` with note shown *only after* user picked a country | Explicit **`COMING IN PHASE 3`** badge next to `Legal Residence`, plus persistent explanatory text: *"Legal residence exemptions (such as UAE or EU permits) are disabled until Phase 3. Map colors currently evaluate citizenship passport rules only."* | `src/components/TravelProfilePanel.tsx:175-182, 209-211` |
| **App State Wiring** | `onChangeResidence` mutated `profile.residenceIso2`, re-running `useEffect` against cache | Removed active `onChangeResidence` handler in `App.tsx`; `profile.residenceIso2` stays `null` until Phase 3 | `src/App.tsx:377-390` |

---

## 4. Verification Results

- **Unit Test (`src/test/engine.test.ts`):** Verified `engine.evaluateProfile({ citizenshipCode: 'IN', residenceCode: 'AE' }, destCodes, '2026-11-27')` hits cache (`fromCache: true`) and matches `{ citizenshipCode: 'IN', residenceCode: null }` identically across all `241` destinations.
- **UI Integration Test (`src/test/appInteraction.test.tsx`):** Verified `#residence-input` and its toggle button are disabled (`toBeDisabled()`, `aria-disabled="true"`), `"Coming in Phase 3"` badge and non-misleading copy render, and focusing/clicking never opens a dropdown listbox.
