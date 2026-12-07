# Phase 4 — Precedence and Conflict Policy

**Resolver Version:** `combined-v1.0.0`  
**Canonical Precedence Function:** `resolveCombinedDestination` (`/src/engine/combinedEligibilityResolver.ts`)

---

## 1. Deterministic Precedence Rules (Rules A–E)

### Rule A — Passport Baseline Integrity
1. **Unconditional Baseline:** Ordinary passport eligibility from `PassportEligibilityEngine` is evaluated first for every corridor (`evaluationDate`).
2. **Self / Home Corridor:** Passport nationality matching destination jurisdiction resolves directly as `visa_free` (`citizenship_home`, `verified_official`).
3. **Preserved Verified `visa_free`:** When Layer 1 returns `verified_official` `visa_free` (and does not exceed `plannedStayDays`), it is preserved unconditionally. Invalid, expired, secondary-only, or even conflicting Layer 2/3 records never strip a verified `visa_free` passport right; if a secondary layer had conflicting guidance, `reasonCodes` adds `CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED` with an explanatory warning.
4. **Explicit Entry Prohibition (`no_admission`):** When Layer 1 returns `verified_official` `no_admission`, it cannot be casually bypassed by tourist/visitor residence or third-country visa rules (`PASSPORT_NO_ADMISSION`).

### Rule B — Legal Residence Exemptions & Upgrades
1. A residence rule from `ResidenceEligibilityEngine` is eligible only when:
   - `status === 'qualified'`,
   - `confidenceStatus === 'verified_official'`,
   - `category !== null`, and
   - `!exceedsPlannedStay` (if `plannedStayDays` was provided).
2. Passport `visa_required` (or inferior access such as `evisa`, `eta`, `visa_on_arrival`) is upgraded only when a verified, applicable residence rule explicitly recognizes the traveller's passport citizenship, issuing jurisdiction, permit type/status, validity horizon, and planned stay.
3. Rejection signals from Layer 2 (`expired`, `secondary_source_only`, `partially_verified`, `unverified`, `exceeds_stay`, or `ineligible`) are recorded into `reasonCodes` (`RESIDENCE_REJECTED_*`) and `differenceFromPassportExplanation` without inventing benefits.

### Rule C — Third-Country Visa Exemptions & `visa_held`
1. Every document held by the traveller is evaluated independently by `ThirdCountryVisaEligibilityEngine`.
2. A document evaluation contributes a qualifying pathway only when:
   - `status === 'qualified'`,
   - `confidenceStatus === 'verified_official'`,
   - `visaCategory !== null`, and
   - `!exceedsPlannedStay`.
3. **Direct Visa Held (`visa_held`):** When the traveller already holds a valid multiple-entry/applicable visa issued by the destination jurisdiction itself (e.g., US Visa when evaluating destination `US`), `ThirdCountryVisaEligibilityEngine` yields `visa_held`, ranked highest (`VISA_CATEGORY_RANK['visa_held'] = 6`) and intentionally kept **distinct from `visa_free`** (`eligibilityState: 'destination_visa_held'`, `reasonCodes: ['THIRD_COUNTRY_VISA_HELD_DIRECT']`).

### Rule D — Multi-Layer Selection, Tie-Breaking & Condition Isolation
When multiple verified qualifying pathways exist across Layer 1, Layer 2, and one or more Layer 3 documents, all qualifying pathways are collected and sorted deterministically by `compareQualifyingPathways`:

1. **Primary Sort — Ease / Access Rank (`VISA_CATEGORY_RANK`):**  
   `visa_held (6) > visa_free (5) > visa_on_arrival (4) > eta (3) > evisa (2) > more_information_required (1.5) > visa_required (1) > no_admission (0.5) > unknown (0)`.
2. **Secondary Sort — Longest Permitted Stay (`getEffectiveStayMetric`):**  
   `stayUnit === 'unlimited'` (`Number.MAX_SAFE_INTEGER`) > higher numeric `maxStayDays` > `0`.
3. **Tertiary Tie-Breaker — Layer Specificity (`LAYER_TIE_ORDER`):**  
   `passport (3) > residence (2) > third_country_visa (1)`.

**Multi-Layer Attribution & Condition Isolation:**
- If multiple **distinct layers** independently qualify at the top winning rank (for instance, both `residence` and `third_country_visa` grant `visa_free` for Georgia), `appliedBenefitLayer` is set to `'multiple'` and `MULTIPLE_INDEPENDENT_PATHWAYS` is emitted.
- **Strict Condition Isolation:** `result.conditions` contains **only** the deduplicated conditions of the winning pathway (`Array.from(new Set(winner.conditions))`). Unrelated conditions from losing or co-equal alternative rules are never concatenated into the winning condition list; instead, every independent pathway retains its own `conditions`, `maxStayDays`, `stayUnit`, and `sources` inside `alternativeQualifyingPathways`.

### Rule E — Uncertainty, Progressive Questions, Conflicts & Refusal to Guess
1. **`unknown` Never Converts to `visa_required`:**  
   If Layer 1 is non-verified (`secondary_source_only`, `partially_verified`, `unverified`, `expired`, missing rule) and no verified Layer 2/3 upgrade or pending progressive question applies, `finalStatus` remains strictly `'unknown'` (`PASSPORT_UNKNOWN_PRESERVED`).
2. **`more_information_required` Distinct from `unknown`:**  
   When progressive condition disclosure is active (`pendingQuestions` exist whose `potentialCategory` strictly outranks `topVerifiedRank` per `filterAndDeduplicatePendingQuestions`), `finalStatus` resolves to `'more_information_required'`. Its `fallbackCategory` is `qualifyingPathways[0].category` if a lower verified pathway exists, or the verified passport baseline, or `'unknown'` if Layer 1 itself is not officially verified (never `'visa_required'` by default).
3. **Conflicting Rule Handling:**
   - Conflicting Layer 1 rule (`confidenceStatus === 'conflicting'`) -> `'unknown'` (`CONFLICTING_RULE_UNKNOWN`).
   - Conflicting Layer 2 or Layer 3 rule when Layer 1 is **not** `verified_official` `visa_free` -> `'unknown'` (`CONFLICTING_RULE_UNKNOWN`).
   - Conflicting Layer 2 or Layer 3 rule when Layer 1 **is** `verified_official` `visa_free` -> preserves `'visa_free'` (`CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED`).

---

## 2. Planned Stay & Document Validity Policies

### Planned Stay (`plannedStayDays`)
- When `plannedStayDays > 0`:
  - **Layer 1 (`PassportEligibilityEngine` unmodified):** Checked inside `resolveCombinedDestination` without mutating Layer 1 internals. If Layer 1 grants a stay-limited `visa_free`, `visa_on_arrival`, `eta`, or `evisa` whose `maxStayDays < plannedStayDays` (and `stayUnit !== 'unlimited'`), `effectivePassportCategory` downgrades to `'visa_required'` (`PASSPORT_PLANNED_STAY_EXCEEDED`), allowing Layer 2/3 pathways with sufficient `maxStayDays` to step in cleanly if verified.
  - **Layer 2 & Layer 3:** `ResidenceEligibilityEngine` and `ThirdCountryVisaEligibilityEngine` evaluate `plannedStayDays` natively and flag `exceedsPlannedStay: true` when a rule's `maxStayDays` is insufficient; `CombinedEligibilityResolver` excludes stay-exceeded pathways and logs `RESIDENCE_REJECTED_STAY_EXCEEDED` / `THIRD_COUNTRY_VISA_REJECTED_STAY_EXCEEDED`.

### Validity Horizon (Section 6)
- By default (`documentValidityMode: 'assume_6_months'`), passport, residence permits, and third-country visas are evaluated under the standard 6-month (`~180`-day) remaining validity assumption (`ASSUMED_6_MONTH_VALIDITY`).
- When the traveller supplies an explicit `custom_expiry` date (`expiryDate: 'YYYY-MM-DD'`), deterministic calendar day arithmetic (`USER_PROVIDED_EXPIRY`) overrides the 6-month assumption cleanly across all applicable layers, rejecting permits or visas that fall short of the destination rule's `minPermitValidityDays` or `minDocumentValidityDays`.

---

## 3. Machine-Readable Reason Codes (`CombinedReasonCode`)

| Reason Code | Trigger |
|---|---|
| `PASSPORT_VERIFIED_BASELINE` | Layer 1 has verified positive entry access |
| `PASSPORT_VISA_REQUIRED` | Layer 1 requires a prior visa and no Layer 2/3 upgrade qualified |
| `PASSPORT_NO_ADMISSION` | Layer 1 verified entry prohibition |
| `PASSPORT_UNKNOWN_PRESERVED` | Missing/unverified/secondary/expired Layer 1 rule preserved as `unknown` |
| `PASSPORT_PLANNED_STAY_EXCEEDED` | Requested `plannedStayDays` exceeds Layer 1 `maxStayDays` |
| `PASSPORT_MORE_INFO_REQUIRED` | Layer 1 requires additional validity confirmation |
| `RESIDENCE_UPGRADE_APPLIED` | Layer 2 upgraded entry above Layer 1 baseline |
| `RESIDENCE_CO_EQUAL_PATHWAY` | Layer 2 also qualifies alongside winning/equal pathway |
| `RESIDENCE_REJECTED_EXPIRED_OR_INVALID` | Layer 2 permit failed expiry / minimum validity / permit type / citizenship scope |
| `RESIDENCE_REJECTED_UNVERIFIED_OR_SECONDARY` | Layer 2 rule rejected due to non-`verified_official` confidence |
| `RESIDENCE_REJECTED_STAY_EXCEEDED` | Layer 2 rule excluded because `plannedStayDays > maxStayDays` |
| `THIRD_COUNTRY_VISA_UPGRADE_APPLIED` | Layer 3 upgraded entry above Layer 1 baseline |
| `THIRD_COUNTRY_VISA_CO_EQUAL_PATHWAY` | Layer 3 also qualifies alongside winning/equal pathway |
| `THIRD_COUNTRY_VISA_HELD_DIRECT` | User holds valid visa issued by destination jurisdiction (`visa_held`) |
| `THIRD_COUNTRY_VISA_REJECTED_EXPIRED_OR_INVALID` | Layer 3 document failed expiry / validity / allowance / prior-use checks |
| `THIRD_COUNTRY_VISA_REJECTED_UNVERIFIED_OR_SECONDARY` | Layer 3 rule rejected due to non-`verified_official` confidence |
| `THIRD_COUNTRY_VISA_REJECTED_STAY_EXCEEDED` | Layer 3 rule excluded because `plannedStayDays > maxStayDays` |
| `MULTIPLE_INDEPENDENT_PATHWAYS` | Multiple distinct layers (or multiple third-country docs) tie/qualify independently |
| `CONFLICTING_RULE_UNKNOWN` | Conflicting official sources force `unknown` |
| `CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED` | Verified `visa_free` passport preserved despite secondary layer conflict |
