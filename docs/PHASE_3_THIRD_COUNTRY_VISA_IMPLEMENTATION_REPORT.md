# Global Visa Map — Phase 3 Third-Country Visa Implementation Report

**Phase:** Phase 3 — Third-Country Visa-Based Eligibility  
**Dataset Version:** `doc-v2.0.0`  
**Phase Mode (Live App):** `phase3_third_country_visas`  
**Status:** Complete & Verified (awaiting Phase 4 approval)

---

## 1. Architecture & Layer Isolation Guarantees

1. **Preserved Layer 1 Passport Engine (`src/engine/passportEngine.ts`):**
   - Zero modifications to ordinary passport rules or `evaluatePassportDestination` / `evaluatePassportEligibility`.
   - When `phaseMode` is `phase1_passport_only`, both residence and third-country documents remain inert.
2. **Preserved Layer 2 Residence Engine (`src/engine/residenceEngine.ts` & `src/engine/residence.ts`):**
   - Zero modifications to Layer-2 residence rules (`res-v2.0.0`, 1,357 rules) or `ResidenceEligibilityEngine`.
   - When `phaseMode` is `phase2_passport_and_residence`, third-country documents remain inert (`documentModifiedCount === 0`, `visaHeldCount === 0`).
3. **Isolated Layer 3 Third-Country Visa Engine (`src/engine/thirdCountryVisaEngine.ts` & `src/engine/documents.ts`):**
   - `ThirdCountryVisaEligibilityEngine`, `evaluateThirdCountryVisaDestination`, and `evaluateThirdCountryVisaBatch` run purely in TypeScript with zero React, MapLibre, `window`, or DOM references.
   - Evaluates third-country visas and qualifying residence permits independently per `(passportCode, documents, residenceCode, destinationCode, purposeOfTravel, plannedStayDays, documentValidityMode, evaluationDate)`.
   - Never hardcodes nationality exceptions or assumes universal exemption; every cross-border benefit requires a `verified_official` rule in `DocumentRuleBundle`.
   - **Phase Boundary:** A dedicated Phase 4 combined eligibility resolver is **not** introduced in Phase 3; the existing `EligibilityEngine` (`phase3_third_country_visas`) coordinates Layer 1, Layer 2, and Layer 3 via the preserved deterministic combiner (`combineCitizenshipResidenceAndDocuments`).

---

## 2. Third-Country Data Model, Dataset & Subcategory Rules (`doc-v2.0.0`)

- **Schema Extensions (`src/engine/types.ts` & `src/engine/documentValidation.ts`):**
  - Added `'phase3_third_country_visas'` to `EligibilityPhaseMode`.
  - Added `ThirdCountryVisaSubcategory`: `'tourist_visa' | 'business_visa' | 'multiple_entry_visa' | 'residence_permit' | 'other_recognized_document'`.
  - Added `visaSubcategory`, `documentValidityMode`, `recognizedVisaSubcategories`, `requiresValidAtArrival`, `purposeOfTravel`, `stayUnit`, `lastChangedAt`, `datasetVersion`, and Tier-1 `provenance`.
  - Added `secondary_source_only` gating to `DocumentEvaluationStatus` alongside `partially_verified`, `unverified`, `expired`, and `conflicting`.
- **Canonical Verified Rule Bundle (`public/data/rules/documents/index.json`):**
  - Generated cleanly via `npm run ingest:documents` (`scripts/ingest-document-rules.ts` + `scripts/data/verified-document-rules.ts`).
  - **58** `verified_official` third-country rules covering **47** destination jurisdictions and **7** document categories (`us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, `national_visa`, `additional_residence_permit`), plus **41** direct issuing-country `visa_held` jurisdictions.

---

## 3. UI Activation & Zero-PII Safeguards

- **`src/lib/visas/selectableVisas.ts`:** Preserved all 10 existing visa options (`US`, `GB`, `EU`, `CA`, `AU`, `JP`, `SG`, `KR`, `NZ`, `IE`) and appended 4 qualifying third-country residence permit options (`US PR / Green Card`, `UK Residence Permit / ILR`, `Schengen / EU Residence Permit`, `Canada PR Card`).
- **`src/components/TravelProfilePanel.tsx`:** Activated `"Other valid visas or residence permits"` with searchable multi-select, no document numbers, no file uploads, and shared global 6-month vs custom expiry validity selector.
- **`src/components/CountryDetailPanel.tsx`:** Displays separate **Citizenship**, **Residence**, and **Third-Country Visa / Permit** evaluations in `Evaluation Breakdown`, shows recognized credential + document validity mode disclosure, handles `secondary_source_only`, and allows progressive disclosure editing of entry allowance, prior use, physical/eVisa format, visa/permit category, and expiry date.
