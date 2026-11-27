# Deterministic Eligibility Engine Specification

## 1. Purpose & Design Contract

The **Eligibility Engine** is a pure, deterministic TypeScript module (`@engine/evaluate`) completely decoupled from MapLibre GL JS and React UI state. Given an identical `(TravelProfile, RuleRepository, evaluationDate)`, it **must** always produce the identical `Map<string, EligibilityResult>`.

### Core Safety Invariants
1. **Never blindly pick the most favorable category.** Immigration law is rule-specific and conditional; an exemption applies *only* if every qualifying condition and nationality inclusion/exclusion passes.
2. **Never invent eligibility.** If no valid active rule exists for a destination, return `category: 'unknown'`, `basis: 'unknown'`.
3. **Never silently ignore expired or unmet documents.** Expired documents (`validUntil < evaluationDate`) are excluded *and* recorded in `warnings` / `rejectedExemptions` so the user understands why an exemption did not apply.
4. **Explicit conflict resolution.** Conflicting rules or negative restrictions (e.g., *"US visa exemption does NOT apply to holders of passport X"*) override positive general exemptions.

---

## 2. Evaluation Pipeline (Per Destination)

For a given `destinationIso2` and `evaluationDate` (`YYYY-MM-DD`):

### Step 1: Self-Entry / Freedom of Movement Check
- If `destinationIso2 === profile.citizenshipIso2`, or if a verified sovereign-territory freedom-of-movement rule applies (e.g., EU/EEA citizen traveling within EU/EEA, or citizen entering an overseas territory with unrestricted citizen entry), resolve via explicit `passport` rule (`visa_free`, basis: `'passport_only'`, stay: `'Unlimited (Right of abode)'` or `'Freedom of movement'`).

### Step 2: Filter Active Rules by Temporal Validity
Keep only rules where:
- `rule.isActive === true`
- `rule.effectiveFrom <= evaluationDate`
- `rule.effectiveUntil === null || rule.effectiveUntil >= evaluationDate`

### Step 3: Retrieve & Evaluate Baseline Passport Rule
- Query `passport`-scoped rule for `(profile.citizenshipIso2, destinationIso2)`.
- If none exists, record `baselinePassportRule = null` (`category = 'unknown'`).
- Check any passport-level conditions (e.g. eTA eligibility vs visa required).

### Step 4: Evaluate Residence-Based Exemptions (If `profile.residence` is provided)
- Query `residence`-scoped rules matching `(destinationIso2, profile.residence.countryIso2)` (plus bloc matches like `EU` or `GCC` if `country.isEuMember` / `country.isGccMember` is true).
- Check nationality constraints:
  - If `rule.excludedPassports` includes `profile.citizenshipIso2` -> **Reject** (record reason).
  - If `rule.includedPassports !== null` and does NOT include `profile.citizenshipIso2` -> **Reject** (record reason).
- Evaluate every `EligibilityCondition` attached to the rule against `profile.residence` and `evaluationDate`.
- Classify result:
  - All machine-evaluable conditions pass -> **Candidate Eligible Rule** (`basis: 'residence_based'` or `'combined'` if rule also specifies passport tier).
  - Any machine-evaluable condition fails -> **Rejected Exemption** with explicit `failureReason`.
  - Unverified/missing user field (e.g., user didn't specify permanent vs. temporary residence when rule requires permanent) -> **Do NOT grant exemption**; record in `rejectedExemptions` as `"Requires confirmation of permanent residency status"`.

### Step 5: Evaluate Additional-Document Exemptions (For each `doc` in `profile.additionalDocuments`)
1. **Document Validity Pre-Check:**
   - If `doc.validUntil < evaluationDate`: mark document **Expired**, skip granting exemptions, add warning (`"Your [Document] expired on YYYY-MM-DD and was excluded"`).
   - If `doc.validFrom && doc.validFrom > evaluationDate`: mark **Not Yet Valid**, skip granting exemptions.
2. **Rule Matching:**
   - Query `additional_document`-scoped rules for `destinationIso2` matching `doc.category` (and `doc.issuingAuthority` if specified).
   - Check `excludedPassports` and `includedPassports` against `profile.citizenshipIso2`.
3. **Condition Evaluation Matrix:**
   - `requires_multiple_entry`: Passes iff `doc.entryAllowance === 'multiple'`. (If `'single'`, `'double'`, or `'unknown'`, **reject** with explicit explanation.)
   - `requires_prior_use`: Passes iff `doc.hasBeenUsed === true`. (If `false` or `null`, **reject** with explicit explanation.)
   - `min_doc_remaining_days`: Compute `remainingDays = diffDays(doc.validUntil, evaluationDate)`. Passes iff `remainingDays >= condition.value`.
   - `requires_physical_sticker`: Passes iff `doc.isPhysicalStickerOrCard === true`.
   - `requires_valid_residence`: Requires matching active residence status in `profile.residence`.

### Step 6: Conflict & Precedence Resolution (Critical Safety Step)
At this point, we may have:
- `baselineRule` (from Step 3)
- `0..N` passing `residence` / `additional_document` / `combined` candidate rules (from Steps 4–5)
- `0..M` explicit restriction/denial rules (e.g. `no_admission` or nationality-specific exclusion)

**Deterministic Resolution Order (NOT "pick best color"):**

1. **Explicit Prohibition / Exclusion Wins:** If an active verified `visa_required` / `no_admission` override exists specifically restricting `(citizenshipIso2, destinationIso2)` regardless of held documents, it **overrides** general document exemptions.
2. **Conflicting Source Audit:** If active rules for the same scope & destination have contradictory categories and unresolved `verificationStatus === 'conflicting'`, do **not** pick the laxer rule; select the **more restrictive** verified category (or `unknown` if baseline itself is disputed) and attach a prominent conflict warning.
3. **Document Exemption vs. Baseline Comparison:**
   - A passing, verified exemption rule only supersedes the baseline passport rule when:
     - The exemption rule's conditions are 100% satisfied (no unmet prerequisites), **AND**
     - The exemption represents a valid legal pathway documented by an official authority for that traveler's nationality + document combination (e.g., baseline is `visa_required`, verified US visa exemption grants `evisa` or `visa_free`).
   - If a traveler's passport *already* grants `visa_free` unconditionally (e.g. US citizen visiting France) and they also hold another visa, the baseline `passport_only` rule remains primary (`basis: 'passport_only'`) because they do not rely on conditional document privileges.
   - When an exemption rule *is* selected over a more restrictive baseline, `basis` is set to:
     - `'residence_based'` (if unlocked solely by residence)
     - `'additional_document_based'` (if unlocked solely by visa/permit)
     - `'combined'` (if rule requires specific passport + residence/document together)
     - `'conditional'` (if the rule carries mandatory operational conditions like specific entry airports or prior visa use, even when machine checks pass)
4. **Multiple Valid Exemptions:** If two *different* valid exemptions apply (e.g., both a valid US visa and a valid Schengen visa grant `evisa` vs `visa_free` to the same destination via distinct verified legal regimes), select according to `priorityTier` (official statutory exemption tier) -> verification confidence (`verified_official` > `verified_cross_checked`) -> legal scope specificity (`combined` > `residence` > `additional_document`), and list the alternative qualifying pathway in rule notes rather than silently discarding context.

### Step 7: Emit Normalized `EligibilityResult`
Return complete `EligibilityResult` containing:
- Final `category` (one of the 6 map categories)
- `basis`
- `baselinePassportCategory` (so UI can show *"Baseline passport: Visa required -> Upgraded via US Visa"*)
- `conditions` (with pass/advisory status)
- `rejectedExemptions` (explaining why held documents did *not* unlock entry!)
- `sources`, `confidenceStatus`, and `warnings`.

---

## 3. Example Eligibility Calculation Walkthrough

### Scenario
- **Citizenship:** `IN` (India)
- **Residence:** `AE` (United Arab Emirates, valid residence permit)
- **Additional Document:** US B1/B2 Visa (`entryAllowance: 'single'`, `validUntil: '2027-06-01'`, `hasBeenUsed: false`)
- **Evaluation Date:** `2026-11-26`

**Destination A (Hypothetical country where UAE residents get VoA, verified official):**
1. Baseline `IN -> DestA`: `visa_required`.
2. Residence rule `residence=AE -> DestA`: Checks `excludedPassports` (not excluded), checks residence validity (`>= 180 days` remaining -> pass). Result: `visa_on_arrival`, `basis: 'residence_based'`.

**Destination B (Country requiring *multiple-entry* US visa for visa-free exemption):**
1. Baseline `IN -> DestB`: `visa_required`.
2. Additional doc rule `doc=us_visa -> DestB`: Checks `requires_multiple_entry`. User has `'single'`. **Rule rejected** with reason: *"Requires multiple-entry US visa; your profile lists single-entry."*
3. Final Result: `visa_required`, `basis: 'passport_only'`, `rejectedExemptions: [...]`. (Never falsely shows green!)

**Destination C (Unverified / missing baseline & no exemption):**
1. Baseline `null`, exemptions `[]`.
2. Final Result: `unknown`, `basis: 'unknown'`, `confidenceStatus: 'unverified'`, `warnings: ['No verified entry rule available for this corridor.']`.

---

## 4. Phase 2 Implemented Engine Architecture (`src/engine/`)

The Phase 2 deterministic engine is implemented in pure TypeScript under `src/engine/` with zero imports from React, MapLibre GL JS, or browser DOM globals:

- `src/engine/types.ts` — Core types (`VisaCategory`, `ConfidenceStatus`, `EligibilityBasis`, `PassportRuleRecord`, `PassportRuleBundle`, `TravelProfile`, `EligibilityResult`, `EligibilityEvaluationSummary`).
- `src/engine/validation.ts` — Zod schemas (`PassportRuleRecordSchema`, `PassportRuleBundleSchema`) validating ISO codes, rejecting `-99` and unsupported catalog codes, enforcing calendar-valid `YYYY-MM-DD` dates (`effectiveUntil >= effectiveFrom`), requiring HTTPS official sources on `verified_official` records, and rejecting duplicate `(passportCode, destinationCode)` pairs.
- `src/engine/repository.ts` — `RuleRepository` interface + `PassportRuleRepository` (async fetch or custom loader, runtime Zod validation, in-memory bundle cache, concurrent request deduplication).
- `src/engine/engine.ts` — `evaluateDestination()`, `evaluateEligibility()`, and stateful `EligibilityEngine` (memoized by `(citizenshipCode, evaluationDate, destinationCodes)`).

### Phase 2 Confidence Gating Behavior
- **`verified_official`** within active date window (`effectiveFrom <= evaluationDate <= effectiveUntil`): emits colored `VisaCategory` (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`), `eligibilityBasis: 'passport_only'`, stay limits, conditions, and official sources.
- **`partially_verified`**: forces `category: 'unknown'` (Grey), `eligibilityBasis: 'unknown'`, attaches a verification notice, and preserves `researchRecord` internally without rendering unverified MIT requirements as confirmed eligibility.
- **`unverified` / `expired` / `conflicting` / out-of-window / missing**: forces `category: 'unknown'` (Grey) with explicit warnings; never infers `visa_free` from missing records.

