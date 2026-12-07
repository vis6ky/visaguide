# Global Visa Map — Phase 3 Third-Country Visa Unknown & Non-Qualifying Reasons

**Principle:** `unknown` (Grey) is strictly distinct from `visa_required` (Red) and `not_qualified`. Unverified or secondary references never promote eligibility.

---

## 1. Document Evaluation Outcomes & Map Impact

| Layer-3 Status (`DocumentEvaluationStatus`) | Cause | Map / Eligibility Impact |
| :--- | :--- | :--- |
| **`qualified`** | `verified_official` rule matched all conditions (passport scope, issuer, subcategory, validity, entry allowance, prior use, physical/eVisa). | Upgrades final map state only if strictly more permissive than Layer 1 & Layer 2; otherwise enriches trace (`CountryDetailPanel`). |
| **`needs_more_info`** | Rule matches issuer/passport/document, but progressive disclosure still needs user input (`doc_entry_allowance`, `doc_previously_used`, `doc_physical_sticker`, or custom validity). | Displays Amber `More Information Required` until answered; keeps safe fallback category (`fallbackCategory`) if skipped. |
| **`not_qualified`** | Document disqualified due to passport nationality exclusion, subcategory mismatch, single-entry vs multiple-entry, unused vs used, transit-only, eVisa-only, planned stay overflow, or insufficient remaining validity. | Layer 3 provides no exemption; preserves Layer 1/Layer 2 outcome cleanly. |
| **`expired`** | `validityStatus === 'expired'` or `expiryDate < evaluationDate` or `rule.effectiveUntil < evaluationDate`. | Never qualifies—even for the issuing country itself (`US`/`GB`/Schengen). |
| **`secondary_source_only`** | Candidate rule relies on secondary compiled directories without Tier-1 `official_gov` / `official_embassy` confirmation. | Recorded in evaluation diagnostics & verification notice; **never** promotes eligibility. |
| **`partially_verified` / `unverified`** | Incomplete or unverified third-country candidate. | Recorded in diagnostics; **never** promotes eligibility. |
| **`conflicting`** | Contradictory `verified_official` rules detected for the same corridor and credential. | Forces final result to **`unknown`** (`conflicting_rules`) until reconciled. |
| **`missing`** | Destination has no third-country exemption for the held visa/permit. | Preserves exact Layer 1 + Layer 2 baseline (including keeping `unknown` baselines `unknown`, never turning them into `visa_required`). |
