# Eligibility Precedence Specification (`Citizenship + Legal Residence`)

Implemented deterministically in `combineCitizenshipAndResidence()` (`src/engine/residence.ts`).

---

## 1. Category Permissiveness Ordering (`VISA_CATEGORY_RANK`)

```ts
export const VISA_CATEGORY_RANK: Record<VisaCategory, number> = {
  visa_free: 5,
  visa_on_arrival: 4,
  eta: 3,
  evisa: 2,
  visa_required: 1,
  unknown: 0,
};
```

---

## 2. Deterministic Precedence Rules

Evaluation runs in two independent steps per destination (`evaluateDestination` for citizenship, `evaluateResidenceEligibility` for residence) and then combines as follows:

1. **Conflicting Guidance Wins (`status === 'conflicting'` on either layer):**
   - Final `category = 'unknown'`, `confidenceStatus = 'conflicting'`, `eligibilityBasis = 'unknown'` (Grey).
   - Never silently picks a permissive rule when official guidance conflicts.
2. **Unverified / Partially Verified Residence Rules Never Color Publicly:**
   - If `residence.confidenceStatus` is `'partially_verified'` or `'unverified'`, residence is rejected (`status: 'partially_verified' | 'unverified'`), citizenship eligibility stands untouched, and a verification warning is surfaced.
3. **Expired or Insufficiently Valid Permits Never Qualify:**
   - If `permit.expiryDate < evaluationDate` -> `status: 'expired'`.
   - If `(permit.expiryDate - evaluationDate) < rule.minPermitValidityDays` -> `status: 'not_qualified'`.
   - In both cases, citizenship eligibility stands untouched and the reason is surfaced in `CountryDetailPanel`.
4. **Non-Qualifying Citizenship Scope / Permit Type / Status Category:**
   - If passport nationality is excluded (or absent from `applicableCitizenships`), or `permitType` / `statusCategory` does not satisfy the rule -> `status: 'not_qualified'`. Citizenship eligibility stands.
5. **Verified Qualified Residence vs. Citizenship Comparison:**
   - **Strictly More Permissive Residence (`resRank > citRank`):**
     - Upgrades final `category` to `residence.category`, `confidenceStatus: 'verified_official'`, `eligibilityBasis: 'residence_only'`.
     - Preserves all mandatory residence entry conditions and official sources.
     - Note: Verified official residence *can* upgrade an unverified/partially-verified/unknown citizenship baseline (for example, Kuwait (`KW`) for Indian citizens with valid UAE residence -> `visa_on_arrival`) because the residence exemption itself is `verified_official`.
   - **Equal Permissiveness (`resRank === citRank` and both `verified_official`):**
     - Final `eligibilityBasis = 'both'`.
     - Uses the longer `maxStayDays` if specified and merges conditions/sources.
   - **Citizenship Already More Permissive (`citRank > resRank`):**
     - Preserves citizenship result (`eligibilityBasis: 'passport_only'`) so residence never silently overrides or downgrades a stronger passport right (for example, Indian passport VoA in Qatar (`QA`, rank 4) outranks Hayya A2 GCC Resident e-Visa (`evisa`, rank 2)). Both outcomes remain visible in `CountryDetailPanel`.

---

## 3. Concrete Walkthrough: India (`IN`) + UAE (`AE`) Standard GCC Residence (`2026-11-27`)

| Destination | Citizenship (`IN`) | Residence (`AE` GCC) | Final Category | Basis |
|---|---|---|---|---|
| `AE` (United Arab Emirates) | `visa_required` (1) | `visa_free` (5) | `visa_free` | `residence_only` |
| `GE` (Georgia) | `evisa` (2) | `visa_free` (5) | `visa_free` | `residence_only` |
| `AM` (Armenia) | `evisa` (2) | `visa_free` (5) | `visa_free` | `residence_only` |
| `UZ` (Uzbekistan) | `evisa` (2) | `visa_free` (5) | `visa_free` | `residence_only` |
| `OM` (Oman) | `evisa` (2) | `visa_free` (5) | `visa_free` | `residence_only` |
| `AZ` (Azerbaijan) | `evisa` (2) | `visa_on_arrival` (4) | `visa_on_arrival` | `residence_only` |
| `KW` (Kuwait) | `unknown` (0) | `visa_on_arrival` (4) | `visa_on_arrival` | `residence_only` |
| `SA` (Saudi Arabia) | `visa_required` (1) | `evisa` (2) | `evisa` | `residence_only` |
| `BH` (Bahrain, standard) | `evisa` (2) | `evisa` (2) | `evisa` | `both` |
| `BH` (Bahrain, skilled) | `evisa` (2) | `visa_on_arrival` (4) | `visa_on_arrival` | `residence_only` |
| `QA` (Qatar) | `visa_on_arrival` (4) | `evisa` (2) | `visa_on_arrival` | `passport_only` |
| `AL` (Albania, standard) | `unknown` (0) | `not_qualified` | `unknown` | `unknown` |
| `AL` (Albania, Golden Visa) | `unknown` (0) | `visa_free` (5) | `visa_free` | `residence_only` |
