# Global Passport Data Retrieval & Evaluation Architecture

## Common Retrieval Pipeline (No Nationality Hardcoding)

Every selectable passport among the **199 jurisdictions** flows identically through a single deterministic pipeline:

1. **Canonical Selection (`TravelProfilePanel` -> `App`):**
   - `handleChangeCitizenship(iso2)` immediately clears prior `evaluationSummary`, `datasetSnapshot`, `activeBundle`, and `ruleError`, sets `isEvaluatingRules = true`, and updates `profile.citizenshipIso2` (`uppercase ISO-2`).
   - Synchronous clearing guarantees zero stale previous-passport polygons, legend figures, or detail panels appear during asynchronous bundle fetches.
2. **Bundle Resolution (`PassportRuleRepository`):**
   - Validates `^[A-Z]{2}$` (`normalizePassportCode`), loads `/data/rules/passports/${CODE}.json` (or `/api/passports/${CODE}` when backed by governance overrides), validates schema (`PassportRuleBundleSchema`), and checks all `destinationCode` references against `validCountryCodes`.
   - Unsupported/missing passport codes throw a validation error or return `null`; **no fallback to `IN` exists**.
3. **Common Dataset Service (`GlobalVisaDataService.loadCitizenshipDataset`):**
   - Loads source metadata (`sources.json`), applies active freshness classification (`classifyRecordFreshness`), resolves passport + residence + additional-visa layers (`EligibilityEngine.evaluateProfile`), computes `freshnessCounts`, and exposes `datasetVersion` (`v2.4.0`) + `latestVerifiedAt`.
   - Background destination refreshes (`refreshDestinationRule`) verify `citizenshipRef.current === passportCode` before committing state updates, eliminating cross-passport race conditions.
4. **3-Layer Deterministic Resolver (`EligibilityEngine`):**
   - **Layer 1 (Citizenship):** Evaluates temporal active status (`effectiveFrom <= evaluationDate <= effectiveUntil`), enforces strict confidence gating (`partially_verified`, `conflicting`, `unverified`, `expired` -> `unknown`), runs passport validity requirement checks (`evaluatePassportValidityRequirements`), and preserves `researchRecord` metadata on `partially_verified` records.
   - **Layer 2 (Residence):** Queries `StaticResidenceRuleRepository` (`1,357` rules across issuing jurisdictions), scoping by `citizenshipScope` (`all_except_excluded` or `listed_only`), permit validity, permit type, and status category.
   - **Layer 3 (Additional Visas):** Queries `StaticDocumentRuleRepository` (`58` rules across US, Schengen, UK, Canada, Japan, Australia visas), preserving `visa_held` for the issuing jurisdiction and preventing single-use/unused documents from granting false exemptions.
5. **Map, Legend & Detail Synchronization:**
   - **Map (`WorldMap` + `featureStateSync.ts`):** Updates all `241` boundaries across both `countries` (polygons) and `microstates` (circle markers) sources via `setFeatureState`.
   - **Legend (`CategoryLegend.tsx`):** Displays exact `counts` summing to `241`, `confirmedOfficialCount`, `moreInfoRequiredCount`, `unknown`, `datasetVersion`, and a partial-coverage transparency note whenever unverified destinations remain Grey.
   - **Detail Panel (`CountryDetailPanel.tsx`):** Displays official status, conditions, Tier-1/2 sources, progressive condition prompts, and—when a destination is Grey due to Tier-3-only data—renders an explicit *"Unverified Tier 3 Research Baseline Candidate (Not Official — Cannot Authorize Entry)"* block cleanly separated from confirmed official rules.
