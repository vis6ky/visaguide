# Phase 2.3 — Global Visa Data Architecture

## 1. Objective
The Global Visa Eligibility Map uses a unified, global, versioned passport-eligibility architecture supporting all **199** registered passport jurisdictions across all **241** mapped destination territories without country-specific hardcoding or paid third-party APIs.

## 2. Registry & Data Separation
Eligibility state is persisted in decoupled JSON registries and file-backed governance state rather than inside React components or hardcoded TypeScript arrays:

1. **Passport Registry** (`public/data/countries.catalog.json` filtered by `isSelectablePassport: true`): Exactly **199** sovereign/passport-issuing jurisdictions (`1:1` parity with `public/data/rules/passports/*.json`).
2. **Destination Registry** (`public/data/countries.catalog.json`, excluding Antarctica `AQ`): **241** mapped destination countries and separately governed immigration territories (`public/data/countries.geo.json` + `public/data/microstates.geo.json`).
3. **Passport-Destination Rules** (`public/data/rules/passports/{ISO2}.json`): **199** sharded bundles totaling **39,634** passport-destination records, each storing `category`, `maxStayDays`, `conditions`, `recognizedThirdCountryBenefits`, `residenceExemptions`, `sources`, `provenance` (`tier`, `provider`, `methodology`, `license`), `verificationCycleDays`, `lastVerifiedAt`, and `lastChangedAt`.
4. **Residence-Based Rules** (`public/data/rules/residence/index.json`): Residence permit/PR waivers and exemptions layered onto passport eligibility via `evaluateResidenceEligibility()`.
5. **Additional-Visa Rules** (`public/data/rules/documents/index.json`): Third-country visa waiver rules (e.g., US, UK, Schengen, Canada, Japan, Australia) merged via `evaluateAdditionalDocuments()`.
6. **Source Registry** (`public/data/rules/sources.json`): **223** authoritative source entries classified into Tier 1 (**219**), Tier 2 (**3**), and Tier 3 (**1**).
7. **Versioning & Audit History** (`public/data/rules/versions.json` + runtime store `data/db/visa-governance.json`): Tracks dataset snapshots (`v2.0.0` through `v2.3.0+`), pending upstream validation queue (`PendingRuleUpdate`), approved overrides, and chronological audit history.

## 3. Common Dynamic Flow (No Country Hardcoding)
Every passport—whether India (`IN`), UAE (`AE`), United States (`US`), United Kingdom (`GB`), Germany (`DE`), Japan (`JP`), Brazil (`BR`), or any other of the 199 nationalities—runs through the identical pipeline:

1. `PassportRuleRepository.getPassportBundle(code)` fetches `/api/passports/:code` (live governance overrides merged on top of base bundle) with seamless static fallback to `/data/rules/passports/{CODE}.json`.
2. `GlobalVisaDataService.loadCitizenshipDataset(...)` evaluates the passport bundle, residence rules, and additional-visa rules via `EligibilityEngine.evaluateProfile(...)` and attaches `DataFreshnessStatus`, `provenanceTier`, `hasPendingUpdate`, and `lastChangedAt`.
3. `WorldMap`, `CategoryLegend`, `MapToolbar`, and `CountryDetailPanel` render from this common `GlobalDatasetSnapshot`.

## 4. Strict Truth & Verification Invariant
- Missing records never become `visa_required`; unmapped territories classify as `unknown` (`no_data_available`).
- Tier 3 open-dataset records remain `partially_verified` / `unknown` on the map and classify as `unverified` in freshness badges until confirmed against a Tier 1 or Tier 2 authority.
- Pending upstream changes (`update_detected_pending_validation`) never overwrite active verified eligibility until approved through `/api/admin/updates/:id/approve`.
