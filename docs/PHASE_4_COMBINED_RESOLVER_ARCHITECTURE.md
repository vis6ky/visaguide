# Phase 4 — Combined Eligibility Resolver Architecture

**Resolver Version:** `combined-v1.0.0` (`COMBINED_RESOLVER_VERSION`)  
**Phase Status:** Implemented & Verified (`npx vitest run` 14/14 files, 126/126 tests; pending review before Phase 5)  
**Scope:** Short-term tourism / visitor entry evaluation (`purposeOfTravel: 'short_term_tourism_visitor'`)

---

## 1. Architectural Principle: Independent Authoritative Layers

Phase 4 introduces `CombinedEligibilityResolver` (`/src/engine/combinedEligibilityResolver.ts`) as a centralized orchestration and precedence-resolution layer above the three independent eligibility engines:

1. **Layer 1 — Passport Eligibility (`PassportEligibilityEngine`, `/src/engine/passportEngine.ts`)**  
   Evaluates ordinary passport nationality baseline (`v2.6.0` canonical passport bundles, `199` selectable passports, `40,990` rules across `241` canonical non-AQ map destinations).
2. **Layer 2 — Legal Residence Eligibility (`ResidenceEligibilityEngine`, `/src/engine/residenceEngine.ts`)**  
   Evaluates residence permits issued by qualifying jurisdictions (`res-v2.0.0`, `1,357` `verified_official` rules across `41` issuing jurisdictions and `54` destinations).
3. **Layer 3 — Third-Country Visa & Document Eligibility (`ThirdCountryVisaEligibilityEngine`, `/src/engine/thirdCountryVisaEngine.ts`)**  
   Evaluates valid foreign visas and qualifying travel documents (`doc-v2.0.0`, `58` `verified_official` rules covering `47` destinations and `47` accepted issuing jurisdictions).

**Strict Non-Modification Guarantee:**  
None of the Phase 1–3 engines or helper normalizers (`passportEngine.ts`, `residenceEngine.ts`, `residence.ts`, `thirdCountryVisaEngine.ts`, `documents.ts`) were altered or merged. `CombinedEligibilityResolver` calls each engine in parallel via `Promise.all(...)` and resolves every destination exclusively from their structured outputs without mutating internal engine state.

---

## 2. Evaluation Pipeline & Orchestration Flow

When `CombinedEligibilityResolver.evaluateProfile(profile, destinationCodes, evaluationDate)` executes:

1. **Input Validation & Normalization:**
   - Validates `evaluationDate` (`YYYY-MM-DD`) and `profile.citizenshipCode` (`CountryCodeSchema`).
   - Normalizes legal residence (`normalizeResidenceProfile(profile)`) and third-country documents (`normalizeAdditionalDocuments(profile)`).
   - Normalizes `purposeOfTravel` (defaults to `'short_term_tourism_visitor'`) and positive integer `plannedStayDays` (`normalizePlannedStayDays`).
   - Propagates the profile's baseline `documentValidityMode` (`'assume_6_months'` by default unless `'custom_expiry'` / progressive is explicitly set) to documents without an explicit mode override.

2. **Parallel Layer Execution:**
   - Calls `passportEngine.evaluatePassport(...)` for Layer 1 results and loads `PassportRuleBundle` (`getPassportBundle`).
   - Loads `ResidenceRuleBundle` and, when a residence profile exists, calls `residenceEngine.evaluateDestinations(...)`.
   - Loads `DocumentRuleBundle` and, when at least one third-country document exists, calls `thirdCountryVisaEngine.evaluateDestinations(...)`.

3. **Composite Cache Keying:**
   - Resolves `ruleVersions` (`resolverVersion`, `passportDatasetVersion`, `residenceDatasetVersion`, `documentDatasetVersion`).
   - Builds a composite cache key spanning resolver version, citizenship, serialized `passportValidity`, serialized residence permit (jurisdiction, type, status, expiry, validity mode, confirmed/max validity days, progressive mode), serialized third-country document list, `purposeOfTravel`, `plannedStayDays`, `evaluationDate`, all three dataset versions, and destination count.
   - Returns `{ ...cached, fromCache: true }` on exact match; exposes `clearCache()`, `invalidatePassport(code)`, and `invalidateAll()` so governance updates immediately purge stale results across both the combined cache and all three child engines.

4. **Per-Destination Resolution (`resolveCombinedDestination`):**
   - Evaluates each non-`AQ` canonical destination once, producing both the normalized `CombinedEligibilityResult` and backward-compatible fields on `EligibilityResult`.
   - Aggregates `counts`, `confidenceDistribution`, `confirmedOfficialCount`, `residenceModifiedCount`, `documentModifiedCount`, `visaHeldCount`, and `moreInfoRequiredCount` into `EligibilityEvaluationSummary`.

---

## 3. Normalized Output Model (`CombinedEligibilityResult`)

Defined in `/src/engine/types.ts`, every evaluated destination yields a `CombinedEligibilityResult` attached to `EligibilityResult.combinedResult` plus mirrored top-level fields on `EligibilityResult`:

- **`finalStatus: VisaCategory`** — Final resolved entry status (`visa_free`, `visa_held`, `visa_on_arrival`, `eta`, `evisa`, `more_information_required`, `visa_required`, `no_admission`, `unknown`).
- **`appliedBenefitLayer: AppliedBenefitLayer`** — `'passport' | 'residence' | 'third_country_visa' | 'multiple' | 'none'`.
- **`passportLayerResult: CitizenshipOutcomeSnapshot`** — Preserved Layer 1 category, confidence, max stay, stay unit, conditions, sources, verification date, and `exceedsPlannedStay`.
- **`residenceLayerResult: ResidenceEligibilityResult | null`** — Preserved Layer 2 raw evaluation output.
- **`thirdCountryVisaLayerResult: ThirdCountryVisaLayerSnapshot | null`** — Preserved Layer 3 raw outcome (including per-document `evaluationDetails` and `exceedsPlannedStay`).
- **`alternativeQualifyingPathways: QualifyingPathwaySummary[]`** — Sorted list of every independently verified qualifying pathway (`layer`, `category`, `recognizedCategory`, `ruleId`, `documentId`, `maxStayDays`, `stayUnit`, `stayPeriodNotes`, `conditions`, `sources`, `lastVerifiedAt`, `reason`).
- **`conditions: string[]`** — Strictly the winning rule's conditions (deduplicated), keeping conditions separated per Rule D.
- **`maxStayDays: number | null` & `stayUnit: StayDurationUnit`** — Duration metadata from the winning pathway (or `null` / `'unspecified'` when passport stay was exceeded or status is `unknown` / `visa_required` / `no_admission`).
- **`sources: RuleSourceRef[]` & `lastVerifiedAt: string | null`** — Deduplicated official source references across passport and qualifying/applicable layers.
- **`explanation: string`** — Primary plain-language explanation of final status.
- **`differenceFromPassportExplanation: string | null`** — Explains why final status differs from ordinary passport baseline (e.g., Layer 2/3 upgrade, Layer 3 `visa_held`, exceeded passport stay, rejected secondary/expired optional benefit, or conflicting secondary rule).
- **`reasonCodes: CombinedReasonCode[]`** — Deterministic machine-readable codes recording exact precedence, rejection, conflict, expiry, and stay-duration triggers.
- **`ruleVersions: CombinedRuleVersions`** — Exact active `resolverVersion`, `passportDatasetVersion`, `residenceDatasetVersion`, and `documentDatasetVersion`.
- **`evaluatedAt: string`**, **`purposeOfTravel: TravelPurposeScope`**, **`plannedStayDays: number | null`**.

---

## 4. UI & Data Service Integration

1. **`GlobalVisaDataService` (`/src/engine/dataService.ts`):**  
   Accepts optional `resolver?: CombinedEligibilityResolver` in `GlobalVisaDataServiceOptions`. When present, `loadCitizenshipDataset(...)` delegates full multi-layer evaluation directly to `resolver.evaluateProfile(...)` and clears all layer caches cleanly on `clearCache()`.
2. **`App.tsx` (`/src/App.tsx`):**  
   Instantiates a default `CombinedEligibilityResolver` wrapping `PassportEligibilityEngine`, `ResidenceEligibilityEngine`, and `ThirdCountryVisaEligibilityEngine` (while preserving optional `eligibilityEngine` injection for Phase 1/2 isolation tests). Uses a monotonic request counter (`evalSeqRef`) inside both initial `useEffect` evaluation and `runEvaluation` so rapid citizenship, residence, document, purpose, or planned-stay changes never allow stale async responses to overwrite newer selections.
3. **`TravelProfilePanel.tsx` & `CountryDetailPanel.tsx`:**  
   Exposes `purposeOfTravel` and `plannedStayDays` controls alongside citizenship, legal residence, passport validity, and third-country visas, and displays **Applied pathway**, **Compared to passport-only**, **Qualifying Entry Pathways**, and **Resolver & Rule versions** in the destination breakdown.
