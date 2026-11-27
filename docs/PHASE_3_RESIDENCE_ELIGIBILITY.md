# Phase 3 — Residence-Based Visa Eligibility Engine

**Status:** Complete (Pending User Review)  
**Scope:** Residence-based visa eligibility (`src/engine/residence.ts`, `residenceRepository.ts`, `residenceValidation.ts`), curated official residence rule bundle (`public/data/rules/residence/index.json`), interactive Legal Residence & permit selector UI, `CountryDetailPanel` citizenship vs. residence breakdown, and Phase 3 test suite. Phase 4 (`Additional Visas & Permits`) remains intentionally deferred.

---

## 1. Architecture Summary

1. **Independent Citizenship & Residence Layers:**
   - Citizenship evaluation (`evaluateDestination()`) remains pure and self-contained.
   - Residence evaluation (`evaluateResidenceEligibility()`) runs as a separate pure TypeScript pass against `ResidenceRuleBundle` without React, MapLibre, or DOM dependencies.
   - Deterministic combination (`combineCitizenshipAndResidence()`) resolves final `category`, `eligibilityBasis`, `conditions`, `sources`, `citizenshipResult`, `residenceResult`, and `basisExplanation`.
2. **Zero-PII Residence Profile:**
   - Users select Country of Legal Residence (`#residence-input`), Permit Type (`#residence-permit-type`), Status Category (`#residence-status-category`), and optional Expiry Date (`#residence-expiry-date`).
   - Permit numbers, national IDs, visa numbers, passport numbers, and personal identifiers are never collected or stored.
3. **Live Map, Legend & Detail Panel Integration:**
   - Changing residence or permit attributes recalculates eligibility immediately (`EligibilityEngine.evaluateProfile`) and updates all polygon and microstate feature states without page reload.
   - `CategoryLegend` shows the verified official count plus a `+{residenceModifiedCount} via {ISO2}` badge when legal residence upgrades one or more destinations.
   - `CountryDetailPanel` renders an **Evaluation Breakdown** card comparing `Citizenship (<Country>)`, `Residence (<Country>)`, `Recognized category`, `Eligibility basis`, `Maximum stay`, `Entry Conditions & Restrictions`, official portal links, verification date, and plain-language explanation.

---

## 2. Supported Residence Coverage (Phase 3 Baseline)

- **Total Verified Rules:** `1,357` (`confidenceStatus: 'verified_official'`)
- **Issuing Jurisdictions (`41`):**
  - **GCC (`6`):** `AE`, `BH`, `KW`, `OM`, `QA`, `SA`
  - **Schengen EU / EFTA (`29`):** `AT`, `BE`, `BG`, `CH`, `CZ`, `DE`, `DK`, `EE`, `ES`, `FI`, `FR`, `GR`, `HR`, `HU`, `IS`, `IT`, `LI`, `LT`, `LU`, `LV`, `MT`, `NL`, `NO`, `PL`, `PT`, `RO`, `SE`, `SI`, `SK`
  - **Major Global Hubs (`6`):** `US`, `GB`, `CA`, `AU`, `JP`, `SG`
- **Covered Destinations (`54`):** `AE`, `AL`, `AM`, `AT`, `AU`, `AZ`, `BE`, `BG`, `BH`, `CA`, `CH`, `CR`, `CZ`, `DE`, `DK`, `EE`, `ES`, `FI`, `FR`, `GB`, `GE`, `GR`, `HR`, `HU`, `IS`, `IT`, `JP`, `KW`, `LI`, `LT`, `LU`, `LV`, `ME`, `MT`, `MX`, `NL`, `NO`, `OM`, `PA`, `PL`, `PT`, `QA`, `RO`, `RS`, `SA`, `SE`, `SG`, `SI`, `SK`, `TR`, `TW`, `US`, `UZ`, `XK`
- **Category Breakdown:** `1,195` `visa_free`, `46` `visa_on_arrival`, `82` `evisa`, `34` `eta`.

---

## 3. Known Data Gaps & Future Work

- **Issuing Jurisdictions Outside the 41 Covered States:** Selecting residence in jurisdictions outside GCC, Schengen, `US`, `GB`, `CA`, `AU`, `JP`, or `SG` returns `'missing'` for residence exemptions and cleanly preserves citizenship-only results without inventing exemptions.
- **Non-Schengen EU States (`IE`, `CY`):** Not included in automatic intra-Schengen circulation rules because Ireland and Cyprus operate separate immigration borders.
- **Profession-Specific GCC & Oman Rules:** Certain Gulf entry channels (e.g., Oman Type 29A vs. 14-day conditional entry, Bahrain VoA managerial/specialist lists) depend on specific profession titles; Phase 3 models `skilled_professional` explicitly so standard residents are never falsely shown VoA.
- **Phase 4 Deferred Scope:** Short-term visitor visas (valid US B1/B2, UK visitor visa, Schengen C visa, etc.) belong to Phase 4 (`Additional Visas & Travel Documents`) and remain disabled in the UI preview shell.
