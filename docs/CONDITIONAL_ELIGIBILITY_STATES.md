# Conditional Eligibility States & Precedence

## Eligibility Status State Machine

Every destination evaluation produces both a **Map Category** (`VisaCategory`) and a granular **Eligibility Status State** (`EligibilityStatusState` in `src/engine/eligibilityState.ts`):

| `EligibilityStatusState` | Map Category (`VisaCategory`) | Meaning |
| :--- | :--- | :--- |
| `confirmed_eligibility` | `visa_free`, `visa_on_arrival`, `evisa`, `eta` | Verified passport/citizenship access with all validity and rule conditions satisfied (or covered by baseline 6-mo arrival assumption). |
| `conditional_eligibility` | `visa_free`, `visa_on_arrival`, `evisa`, `eta` | Verified benefit unlocked via Legal Residence or Additional Travel Documents after all required conditions are satisfied. |
| `more_information_required` | `more_information_required` (Orange) | A potential eligibility benefit exists (`potentialCategory`), but an official destination rule (e.g., validity beyond departure, multiple-entry, prior use, status category) has not yet been confirmed. |
| `destination_visa_already_held` | `visa_held` | Traveler already holds a valid visa issued by the destination jurisdiction (or qualifying Schengen / Common Travel Area state). |
| `visa_required` | `visa_required` | Officially verified that a visa is required prior to travel (or conditional criteria were answered negatively and fallback is `visa_required`). |
| `unknown_unverified` | `unknown` | Unverified baseline dataset record (`partially_verified`), conflicting official rules, or insufficient evidence (`fallbackCategory` is `unknown`). |

---

## Multi-Layer Evaluation & Combination Order

The engine (`src/engine/engine.ts`, `src/engine/residence.ts`, `src/engine/documents.ts`) evaluates layers independently and preserves full trace metadata:

1. **Citizenship Passport Layer**:
   - Evaluates passport rule bundle against destination.
   - Evaluates passport validity rules (`evaluatePassportValidityRequirements`) against arrival, stay, and departure anchors.
   - If an unconfirmed validity rule applies (e.g., `PH`, `WS`, `CK`, `KI` 6 months beyond departure; `NU`, `UZ` 3 months beyond stay/expiry), marks pending questions and sets `category: 'more_information_required'` while recording `potentialCategory` and safe `fallbackCategory`.
2. **Legal Residence Layer**:
   - Evaluates residence exemptions against `residence_rules.json` (`StaticResidenceRuleRepository`).
   - Checks `acceptedPermitTypes`, `requiredStatusCategories`, and `minPermitValidityDays`.
   - When `progressiveMode` is active and a condition is unanswered (not disqualified), produces `needs_more_info` with contextual `PendingConditionQuestion` entries.
3. **Additional Travel Documents Layer**:
   - Evaluates each selected document (`us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, etc.) against `document_rules.json`.
   - Checks direct visa-held matches (`visa_held`) vs. third-country exemptions.
   - Checks `requiredEntryAllowances`, `requiresPreviouslyUsed`, `requiresPhysicalDocument`, `requiredResidenceJurisdictions`, and `minDocumentValidityDays` (using 6-month baseline arrival assumption for $\le 180$d from arrival, and prompting for $> 180$d or beyond-departure/stay rules).
4. **Precedence Combination**:
   - A strictly higher **verified & confirmed** layer suppresses lower-ranked pending questions (`filterAndDeduplicatePendingQuestions` in `src/engine/eligibilityState.ts`). For example, if a qualifying US visa grants `visa_free` access to `PH` (AJACSSUK waiver), or `QA` is already `visa_on_arrival` via passport, redundant lower-ranked prompts are suppressed.
   - If no confirmed higher-ranked rule qualifies and a higher-ranked benefit has unanswered required conditions, the combined result resolves to `more_information_required` (Orange).

---

## Reuse & Automatic Invalidation

- **Cross-Destination Reuse**: Answers saved on the Travel Profile (passport validity confirmations, residence permit type/status/validity, or document entry allowance / prior use / validity) are automatically reused across every destination sharing that condition (e.g., answering US visa `multiple-entry` unlocks `MX` and `CR` together).
- **Document Removal**: Removing a visa or residence permit deletes its saved answers immediately and recalculates all affected destinations.
- **Citizenship Change**: Switching citizenship resets passport-specific validity confirmations (`passportValidity` is cleared in `App.tsx`) and re-evaluates all residence and document applicability scopes against the new nationality.
