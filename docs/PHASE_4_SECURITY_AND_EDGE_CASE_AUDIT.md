# Phase 4 — Security and Edge Case Audit

**Resolver Version:** `combined-v1.0.0`  
**Audit Scope:** Privacy/PII boundaries, untrusted/non-official rule rejection, temporal boundaries, UI link hygiene, and async concurrency integrity.

---

## 1. Zero-PII & Data Minimization Check

- `TravelProfile` and `TravelProfileSelection` collect strictly non-identifying structural travel attributes:
  - `citizenshipCode`, `residenceCode`, `residencePermit` (`issuingJurisdiction`, `permitType`, `statusCategory`, validity mode / expiry date), `additionalDocuments` (`category`, `visaSubcategory`, `issuingJurisdiction`, validity mode / expiry date, `entryAllowance`, `previouslyUsed`, `restrictions`), `purposeOfTravel`, and `plannedStayDays`.
- Zero names, passport numbers, visa numbers, birthdates, addresses, or personal identifiers are stored or transmitted by `CombinedEligibilityResolver`, `GlobalVisaDataService`, or React UI components.

---

## 2. Adversarial Rule & Authority Hardening

Verified by automated adversarial suites in `/src/test/combinedEligibilityResolver.test.ts`:

1. **Rejection of Non-Official Sources (`secondary_source_only`, `partially_verified`, `unverified`):**
   - Synthetic `visa_free` / `evisa` rules in Layer 2 and Layer 3 tagged `secondary_source_only`, `partially_verified`, or `unverified` never upgrade a `visa_required` or `unknown` passport baseline (`RESIDENCE_REJECTED_UNVERIFIED_OR_SECONDARY`, `THIRD_COUNTRY_VISA_REJECTED_UNVERIFIED_OR_SECONDARY`).
2. **Temporal Validity & Superseded Rules (`effectiveFrom`, `effectiveUntil`, `confidenceStatus: 'expired'`):**
   - Passport rules with `effectiveUntil < evaluationDate` resolve to `unknown` (`confidenceStatus: 'expired'`).
   - Passport rules with `effectiveFrom > evaluationDate` (future effective dates) are not prematurely activated and remain `unknown`.
   - Residence and document rules flagged `expired` or outside effective windows never grant upgrades.
3. **Rule Conflict Isolation:**
   - Conflicting Layer 1 rules resolve to `unknown` (`CONFLICTING_RULE_UNKNOWN`).
   - Conflicting Layer 2/3 rules prevent speculative upgrades when Layer 1 is not `visa_free`, while verified Layer 1 `visa_free` access is never stripped by a conflicting secondary rule (`CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED`).
4. **No Silent Condition Merging:**
   - Verified `winner.conditions` contains strictly the winning pathway's requirements (`expect(tr.conditions).toEqual(['DOC_US_ONLY_CONDITION'])`) without bleeding conditions from co-existing residence permits or other third-country visas.

---

## 3. UI & Browser Runtime Hygiene

- **No Blocking Native Dialogs:** Verified zero usage of `window.alert`, `window.confirm`, or `window.open` across `App.tsx`, `TravelProfilePanel.tsx`, and `CountryDetailPanel.tsx`.
- **Safe External Source Links:** Source links in `CountryDetailPanel.tsx` render via standard `<a>` tags (`target="_blank" rel="noopener noreferrer"`) with validated `RuleSourceRef` entries—no `dangerouslySetInnerHTML` or raw HTML injection.
- **Monotonic Async Race Protection:** `App.tsx` tracks a monotonically increasing `evalSeqRef.current` across every `useEffect` and `runEvaluation` call, discarding results from superseded profile updates so rapid clicks or typing in `#planned-stay-days-input` / dropdown switches cannot render stale map colors or panel breakdowns.

---

## 4. Boundary & Edge-Case Matrix Checked

- `citizenshipCode: null` -> deterministic `unknown` (`no_citizenship_selected`), zero crashes.
- `plannedStayDays`: positive integer clamping (`Math.floor`), ignoring non-positive/NaN inputs cleanly (`null`), downgrading exceeded Layer 1 `maxStayDays` unless an independent Layer 2 or Layer 3 pathway explicitly accommodates the full duration.
- `custom_expiry` vs `assume_6_months`: tested against `OM` (`minPermitValidityDays: 90`) where a valid permit under `assume_6_months` qualifies (`visa_free`), whereas a permit expiring in `13` days (`2026-12-20` vs `2026-12-07`) fails validity cleanly and falls back to ordinary passport `evisa`.
- Destination `AQ` (Antarctica): excluded consistently from canonical `241` evaluated destinations and counters.
