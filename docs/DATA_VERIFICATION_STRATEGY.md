# Data Verification, Reliability & Safety Strategy

## 1. Core Data Reliability Principles

Immigration policies change frequently (temporary visa suspensions, new eTA rollouts such as UK ETA / EU ETIAS, bilateral visa waivers, and unilateral exemptions). Treating stale or unverified data as authoritative creates real travel risk (denied boarding, fines, deportation).

Therefore, the system enforces five non-negotiable guarantees:

1. **No Sourceless Rules:** Every active rule in production datasets must reference at least one `RuleSource` with a valid HTTPS URL (`RuleSource.url`) and `lastCheckedAt` date.
2. **Never Default Missing to Visa-Free:** Missing corridors emit `unknown` (Grey).
3. **Explicit Confidence Tiers:** Every result exposes its `verificationStatus` and visual confidence indicator in the Country Details panel.
4. **Automatic Staleness Detection:** Rules exceeding verification TTL windows are automatically downgraded to `stale` and display a freshness warning.
5. **Mandatory Informational Disclaimer:** Clear notice across the UI that entry eligibility is informational guidance only and final entry admission rests exclusively with destination immigration and border authorities.

---

## 2. Verification Status Taxonomy

| Status | Meaning | UI Presentation |
|---|---|---|
| `verified_official` | Directly confirmed against an official government immigration/MFA portal within TTL. | Green shield badge + Official Source link + Verified Date. |
| `verified_cross_checked` | Confirmed across ≥ 2 independent authoritative sources (e.g., government portal + embassy advisory). | Verified badge + both sources listed. |
| `partially_verified` | Seeded from the MIT `ilyankou/passport-index-dataset` open baseline; awaiting direct government URL verification. | **Forced to Grey / `unknown` on the public map**; Country Details panel displays `"Partially verified (shown as Unknown)"` + verification notice (MIT `proposedCategory` retained in internal `researchRecord` only). |
| `stale` | Previously verified, but `lastCheckedAt` exceeds freshness threshold (e.g., > 180 days for passport rules, > 90 days for conditional exemptions). | Amber warning banner: *"Last verified on YYYY-MM-DD; policy may have changed."* |
| `conflicting` | Two sources disagree on category or stay limit and discrepancy has not yet been resolved. | Red/Amber conflict alert; engine defaults to the **more restrictive** category or `unknown`. |
| `unverified` | No reliable source available or corridor not yet audited. | Grey `Unknown / Unverified` badge + prompt to check destination embassy. |

---

## 3. Automated & Editorial Verification Pipeline

### Build-Time / CI Checks (Blocking)
Before any dataset JSON is bundled or deployed:
1. **Schema Validation (Zod):** Rejects rules missing `destinationIso2`, `category`, `effectiveFrom`, or `sources`.
2. **ISO Canonicalization Check:** Ensures every `passportIso2`, `residenceIso2`, and `destinationIso2` exists in `countries.json` (catches `-99` or deprecated codes like `AN` / `YU`).
3. **Temporal Sanity Check:** Rejects rules where `effectiveUntil < effectiveFrom`, or active rules with `effectiveUntil < today` that haven't been archived.
4. **Conflict Detector:** Scans for overlapping active rules targeting the same `(ruleScope, passportIso2, residenceIso2, qualifyingDocCategory, destinationIso2)` with different `category` outputs and fails the build unless explicitly tagged `conflicting` with resolution notes.

### Scheduled Audit Jobs (Ongoing Maintenance)
1. **Staleness Scanner (Weekly):** Flags all rules where `today - lastCheckedAt > TTL` (`90 days` for high-volatility exemptions / eVisas / eTAs; `180 days` for standard bilateral treaties).
2. **Link Health Checker (Weekly):** Issues HTTP HEAD/GET requests to all `RuleSource.url` endpoints, flagging `404`, `410`, or domain changes for human review.
3. **Rule Change Diffing:** Tracks every rule update via `supersedesRuleId` and git-committed changelogs so users and maintainers can audit when and why a rule changed.

---

## 4. Handling Incomplete & Conflicting Information in UI

- **Baseline vs. Exemption Transparency:** If a user selects India + UAE Residence, and the destination has a verified passport baseline (`visa_required`) but no curated record for UAE residence exemptions, the UI does **not** pretend UAE residents have no exemption worldwide—instead it clearly notes: *"Showing citizenship baseline. Residence-based exemption data for this destination has not been verified."*
- **Partial Profile Warnings:** If a user adds a US visa but leaves `entryAllowance` as `'unknown'` or `hasBeenUsed` as `'unknown'`, any rule requiring multiple-entry or prior use **will not grant the exemption** and will explicitly instruct the user: *"Set entry allowance (single/multiple) on your US visa to check conditional exemption eligibility."*

---

## 5. Phase 2 Implemented Validation & Ingestion Gate

1. **Ingestion Pipeline (`scripts/ingest-passport-rules.ts`):**
   - Validates upstream `ilyankou/passport-index-dataset` (`39,601` rows across `199` passports × `199` destinations) against `public/data/countries.catalog.json`.
   - Enforces `0` duplicate pairs, `0` unsupported destinations, and preserves `rawRequirement` + `proposedCategory`.
   - Emits `199` sharded JSON bundles only after every bundle passes `validatePassportBundle(..., validCountryCodes)`.
2. **Runtime Zod Enforcement (`src/engine/validation.ts`):**
   - Every bundle fetched by `PassportRuleRepository` is re-validated via `PassportRuleBundleSchema` before evaluation.
   - Invalid schemas, malformed ISO dates (`2026-02-30`), `-99` identifiers, or duplicate corridors throw `RuleValidationError` and surface a dismissible/retryable alert banner without coloring unverified polygons.

