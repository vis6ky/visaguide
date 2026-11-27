# Phase 4 — Additional Travel Documents & Visa-Based Eligibility

**Status:** Complete (Pending User Review)  
**Scope:** Independent additional-document eligibility engine (`src/engine/documents.ts`, `documentRepository.ts`, `documentValidation.ts`), deterministic 3-layer precedence (`combineCitizenshipResidenceAndDocuments`), curated official document rule bundle (`public/data/rules/documents/index.json`), interactive zero-PII Additional Visas & Permits builder in `TravelProfilePanel`, 3-layer `CountryDetailPanel` breakdown, `CategoryLegend` document badge, and Phase 4 test suite.

---

## 1. Architecture Summary

1. **Three-Layer Pure TypeScript Engine (`src/engine/`):**
   - **Layer 1 — Citizenship (`evaluateDestination`):** Evaluates passport-only visa rules from `PassportRuleRepository`.
   - **Layer 2 — Legal Residence (`evaluateResidenceEligibility`):** Evaluates verified legal residence / permit exemptions from `StaticResidenceRuleRepository`.
   - **Layer 3 — Additional Travel Documents (`evaluateAdditionalDocuments`):** Evaluates one or more attached visas or additional residence permits from `StaticDocumentRuleRepository`, zero React/MapLibre/DOM dependencies.
   - **Deterministic Combiner (`combineCitizenshipResidenceAndDocuments`):** Preserves individual snapshots (`citizenshipResult`, `residenceResult`, `documentResult`), computes `eligibilityBasis` (`passport_only`, `residence_only`, `both`, `document_only`, `passport_and_document`, `residence_and_document`, `combined`, `unknown`), identifies `qualifyingDocumentId` / `qualifyingDocumentLabel`, and populates `requiredCombination`.

2. **Zero-PII Travel Document Builder (`TravelProfilePanel`):**
   - Users can add, toggle (`Previously used`, `Entries: single | double | multiple`), and remove additional visas or permits without collecting passport numbers, visa numbers, document scans, or personal identifiers.
   - Supported categories: `us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, `national_visa`, and `additional_residence_permit`.

3. **Live Map, Legend & Detail Panel Integration:**
   - Adding, modifying, or removing documents triggers immediate re-evaluation in `EligibilityEngine.evaluateProfile` and updates polygon and microstate feature states without page reload.
   - `CategoryLegend` adds `+{documentModifiedCount} via docs` alongside `+{residenceModifiedCount} via {ISO2}` and `{verifiedCount} official`.
   - `CountryDetailPanel` displays `Final Eligibility`, `Eligibility basis`, `Benefit document`, `Evaluation Breakdown` (Citizenship, Residence, Additional Documents + per-document status), `Required combination`, `Entry Conditions & Restrictions`, official sources, and `Verified YYYY-MM-DD`.

---

## 2. Production Document Coverage Summary

- **Total Verified Rules:** `19` (`confidenceStatus: 'verified_official'`)
- **Covered Destinations (`17`):** `AE`, `AL`, `AM`, `CO`, `CR`, `GE`, `ME`, `MX`, `OM`, `PA`, `PH`, `QA`, `RS`, `SA`, `TR`, `TW`, `XK`
- **Supported Document Categories (`7`):** `us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, `national_visa`, `additional_residence_permit`
- **Excluded Transit-Only Programs:** Singapore 96-hour VFTF (`ica.gov.sg`) is intentionally excluded from general tourism/visit coloring because it applies exclusively to air/sea **transit** passengers holding onward confirmed tickets within 96 hours.

---

## 3. Known Data Gaps & Phase Boundary

- Only destinations with explicitly verified official government exemption portals are included; destinations outside the `17` covered jurisdictions return `'missing'` for additional documents and fall back cleanly to Citizenship + Residence.
- **Phase Boundary:** Implementation stops at **Phase 4**. Phase 5 features are not started.
