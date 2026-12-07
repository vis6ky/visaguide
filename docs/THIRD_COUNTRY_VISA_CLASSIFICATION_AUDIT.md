# Global Visa Map — Phase 3 Third-Country Visa Classification Audit

**Scope:** Short-term tourist/visitor eligibility via qualifying third-country visas or residence permits (`doc-v2.0.0`).

---

## 1. Subcategory & Condition Separation Audit

| Condition Dimension | Enforced Behavior | Audited Corridors |
| :--- | :--- | :--- |
| **Expired Visa / Past `expiryDate`** | Returns `expired`; never grants access—even to the issuing state itself (`US`, `GB`, `FR`). | Global (`evalDate < expiryDate` or `validityStatus === 'expired'`) |
| **Insufficient Remaining Validity** | Returns `not_qualified` when `expiryDate` or `maxRemainingValidityDays` falls below destination minimum (`180`d, `90`d, `45`d, `30`d, `20`d, `15`d). | `CL` (180d), `PA` (180d), `CO` (180d), `AE` (180d), `SA` PR (90d), `MA` (90d), `BM` (45d), `QA` (30d), `MK` (20d), `XK` (15d) |
| **Single vs. Double vs. Multiple Entry** | Single-entry visas are disqualified from multiple-entry rules (`MX`, `PA`, `CR`, `XK`) and double/multiple rules (`CY`). Unspecified progressive visas prompt `doc_entry_allowance`. | `MX`, `PA`, `CR`, `BZ`, `ST`, `SV`, `DO`, `AW`, `CW`, `SX`, `BA`, `MA`, `MK`, `XK`, `CY` |
| **Previously Used vs. Unused Visa** | Unused visas are disqualified from rules requiring prior entry in the issuing country (`SA` VoA, `AL` visa, `IE` SSVWP, `BH`, `EG`, `BY`). | `SA`, `AL`, `IE`, `BH`, `EG`, `BY` |
| **Tourist/Business Visa vs. Residence Permit** | Explicit `visaSubcategory` check separates `residence_permit` rules (`SA` eVisa `doc_SA_permanent_residence`, `AL`/`BA`/`AW`/`CW`/`SX`/`DO` permit tracks) from visitor visa tracks (`SA` VoA `doc_SA_used_us_uk_schengen_visa`). | `SA`, `AL`, `BA`, `AW`, `CW`, `SX`, `DO` |
| **Physical Sticker/Card vs. Electronic eVisa** | Electronic-only visas (`electronic_evisa_only`) are disqualified where physical visa stickers/cards are legally required. | `TR`, `IE`, `MA`, `MK` |
| **Transit-Only Visas** | `transit_only` restrictions never qualify for short-stay tourist/visitor exemptions or direct `visa_held` entry. | All 58 rules (`disallowsTransitOnly: true`) + direct held |
| **Planned Stay Exceeding Rule Cap** | `plannedStayDays > rule.maxStayDays` returns `not_qualified` (`exceedsPlannedStay: true`). | All rules with finite `maxStayDays` (14–180 days) |
| **Passport Nationality Filtering** | `listed_only` rules (24) and `excludedCitizenships` rules (3) filter ineligible passports **before** asking progressive questions, avoiding dead-end prompts. | `AE`, `AR`, `BH`, `BS`, `BY`, `CA`, `CL`, `CO`, `EC`/`GT`/`HN`/`OM`/`PE`/`PH`/`SV`/`TR`/`TW`/`UY` |

---

## 2. Layer Separation Verification

- **Passport vs. Residence vs. Third-Country Visa:** Held visas and third-country exemptions cannot weaken a more permissive passport-only (`Layer 1`) or residence-based (`Layer 2`) entitlement.
- **No Unintended Global Promotion:** Selecting `US Visa`, `UK Visa`, or `Schengen Visa` leaves uncovered countries (e.g., `FR`, `CN`, `AU`, `JP` when holding US visa) strictly at their Layer 1 / Layer 2 outcome.
