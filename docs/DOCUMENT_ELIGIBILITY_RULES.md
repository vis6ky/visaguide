# Document Eligibility Rules & Precedence (`Phase 4`)

## 1. Safety & Rejection Rules (Evaluated Before Any Upgrade)

1. **Confidence Gate First:**
   - `conflicting` -> forces final destination status to `unknown` (Grey, `confidenceStatus: 'conflicting'`) regardless of passport/residence status.
   - `partially_verified` / `unverified` -> never grants eligibility; preserves Citizenship + Residence outcome and attaches a warning.
2. **Temporal Rule Bounds:**
   - Rules with `effectiveFrom > evaluationDate` or `effectiveUntil < evaluationDate` or `confidenceStatus: 'expired'` cannot qualify.
3. **Expired & Invalid Document Rejection (Zero Grace Assumption):**
   - Any attached document with `validityStatus === 'expired'`, `validityStatus === 'revoked_or_invalid'`, or `expiryDate < evaluationDate` is **never** treated as valid, even when a country rule specifies `minDocumentValidityDays: 0`.
4. **Remaining Validity Thresholds:**
   - `PA`, `CO`, `AE`, `AM`: require `>= 180` days remaining validity when `expiryDate` is set.
   - `OM`: requires `>= 90` days; `QA`: `>= 30` days; `XK`: `>= 15` days; `AL`: `>= 3` days.
5. **Entry Allowance (`single` vs. `double` vs. `multiple`):**
   - `MX`, `PA`, `CR`, `AL` (visas), and `XK` require `entryAllowance === 'multiple'`. Single-entry and double-entry visas fail with `not_qualified`.
6. **Previously Used Requirement:**
   - `SA` (`doc_SA_used_us_uk_schengen_visa`) and `AL` (`doc_AL_used_multiple_visa`) strictly require `previouslyUsed === true`. Unused visas return `not_qualified`.
7. **Purpose & Format Restrictions:**
   - `transit_only` documents are rejected on all transit-disallowing rules (`MX`, `PA`, `CR`, `CO`, `AL`, `RS`, `XK`, `TR`, `SA`, `AE`, `OM`, `QA`, `AM`, `PH`).
   - `electronic_evisa_only` documents fail `TR` (`requiresPhysicalDocument: true`).
8. **Required Residence Combinations (`requiredResidenceJurisdictions`):**
   - When populated, both the matching legal residence jurisdiction AND the additional document must be active concurrently; holding the document alone fails with `not_qualified`.

---

## 2. Deterministic 3-Layer Precedence

1. Compare verified ranks across **Citizenship**, **Legal Residence**, and **Additional Documents** (`visa_free: 5 > visa_on_arrival: 4 > e_visa_or_eta: evisa(2) / eta(1) > visa_required: 0`).
2. **Strict Upgrade:** If a verified document yields a strictly higher rank than both Citizenship and Residence, the final outcome upgrades to the document category (`eligibilityBasis: 'document_only'`), sets `qualifyingDocumentLabel`, sets `requiredCombination: "Valid passport + <Document>"`, and preserves all rule `conditions` and `sources`.
3. **Tie at Top:** If the document ties at the highest rank, `eligibilityBasis` becomes `passport_and_document`, `residence_and_document`, or `combined`, keeping the longer `maxStayDays` and merging conditions/sources.
4. **Lower Rank Than Passport/Residence:** The higher active passport or residence access remains unchanged (e.g., Qatar passport VoA rank `4` outranks Hayya A3 eTA rank `1`), while recording the document result in `documentResult`.
