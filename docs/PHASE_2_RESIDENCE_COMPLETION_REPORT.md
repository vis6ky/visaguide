# Global Visa Map — Phase 2 Completion Report (Residence-Based Eligibility)

**Phase:** Phase 2 — Residence-Based Visa Eligibility Implementation  
**Dataset Version:** `res-v2.0.0`  
**Phase Mode (Live App):** `phase2_passport_and_residence`  
**Status:** Complete & Verified  

---

## 1. Architecture & Isolation Guarantees

1. **Preserved Layer 1 Passport Engine (`src/engine/passportEngine.ts`):**
   - Zero changes to ordinary passport rules or `evaluatePassportDestination` / `evaluatePassportEligibility`.
   - Phase 1 baseline outputs remain identical whenever `residenceCode` is unselected or when no verified residence exemption applies.
2. **Isolated Layer 2 Residence Engine (`src/engine/residenceEngine.ts` & `src/engine/residence.ts`):**
   - `ResidenceEligibilityEngine`, `evaluateResidenceDestination`, and `evaluateResidenceEligibilityBatch` operate purely in TypeScript with zero React, MapLibre, or DOM imports.
   - Evaluates `(passportCode, residenceCode, residencePermit, destinationCode, purposeOfTravel, plannedStayDays, documentValidityMode, evaluationDate)` independently against `ResidenceRuleBundle`.
   - Deterministic combination (`combineCitizenshipAndResidence`) resolves precedence strictly without overwriting ordinary passport rights with weaker rules and without promoting `secondary_source_only`, `partially_verified`, or `unverified` residence records.
3. **Phase 2 Boundary Enforcement (`phase2_passport_and_residence`):**
   - `App.tsx` runs `EligibilityEngine` in `phase2_passport_and_residence` mode: Layer 1 (Passport) + Layer 2 (Legal Residence) are active, while Layer 3 (`Other Valid Visas (Optional)`) stays inert (`documentModifiedCount === 0`, `visaHeldCount === 0`) until Phase 3.

---

## 2. Canonical Residence Data Model & Dataset (`res-v2.0.0`)

- **Normalized Rule Fields (`ResidenceRuleRecord`):**
  - `ruleId`, `issuingJurisdiction`, `destinationCode`, `acceptedPermitTypes`, `requiredStatusCategories`, `recognizedResidenceCategory`
  - `citizenshipScope`, `applicableCitizenships`, `excludedCitizenships`
  - `minPermitValidityDays`, `minPermitValidityNotes`, `purposeOfTravel` (`short_term_tourism_visitor`)
  - `category`, `maxStayDays`, `stayUnit`, `stayPeriodNotes`, `conditions`
  - `sources` (Tier-1 `official_gov` / `official_embassy` HTTPS portals), `confidenceStatus`, `effectiveFrom`, `effectiveUntil`, `lastVerifiedAt`, `lastChangedAt`, `datasetVersion`, `provenance`
- **Verified Rule Coverage (`public/data/rules/residence/index.json`):**
  - **1,357** `verified_official` rules across **41** issuing residence jurisdictions (6 GCC, 29 Schengen EU/EFTA, US, GB, CA, AU, JP, SG) and **54** destination jurisdictions.
  - Enforces strict distinctions between permit categories (e.g., US `permanent_residence` Green Card vs. `ordinary_residence` H-1B/F-1; UAE `gcc_residence` vs. `skilled_professional` vs. 10-year `golden_long_term` Visa; EU temporary vs. `permanent_residence`).
- **Confidence & Unknown Safety:**
  - Explicit handling added for `secondary_source_only`, `partially_verified`, `unverified`, `expired`, and `conflicting` residence rules — unverified or secondary candidates never promote eligibility and never convert `unknown` passport baselines into `visa_required`.

---

## 3. Validity Assumptions, Progressive Disclosure & Zero-PII UI

- **Global 6-Month Assumption vs. Explicit Expiry Date:**
  - Actual permit `expiryDate` and explicit user confirmations (`confirmedValidityDays` / `maxRemainingValidityDays`) always take strict precedence over the global 6-month assumption.
  - `ResidenceEligibilityResult` tracks `usedUserProvidedValidity`, `usedGlobalSixMonthAssumption`, `applicableValidityRequirements`, and `assumptionDisclosures`, rendered clearly in `CountryDetailPanel` (`Evaluation Breakdown` & `Document Validity Requirements`).
- **No Unnecessary / Sensitive Fields:**
  - `TravelProfilePanel` keeps legal residence selection simplified (country dropdown + optional expiry date inside the expandable `Provide actual expiry dates` drawer) and resolves destination-specific permit type, status tier, or remaining validity questions progressively inside `CountryDetailPanel` only when a destination rule requires them.
  - Zero document numbers, permit IDs, uploads, or scans are requested or stored.

---

## 4. Verification Summary

- `npm run ingest:residence`: Regenerated `public/data/rules/residence/index.json` (`1,357` rules, `41` jurisdictions, `54` destinations, `1,357` `verified_official`).
- `npx vitest run`: All unit and UI integration tests pass, including new `src/test/residenceEngine.test.ts` and Phase 2 isolation integration test in `src/test/appInteraction.test.tsx`.
- `compile_applet` & `lint_applet`: Production build and TypeScript static check (`tsc --noEmit`) passed with zero errors.
