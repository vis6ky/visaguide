# Data Model & Normalized Schema

## 1. Design Principles

1. **Multi-Rule Independence:** Multiple independent rules (passport baseline, residence exemption, US visa exemption, Schengen visa exemption, bilateral agreement) can exist for the same destination simultaneously.
2. **Condition Explicitness:** Conditions (multiple-entry, prior usage, minimum remaining validity, specific entry ports, nationality exclusions) are first-class structured entities, never buried solely in unparsed prose.
3. **Temporal & Historical Support:** Every rule carries `effectiveFrom`, `effectiveUntil`, and `version`/`supersedesRuleId` so historical rules and scheduled policy changes (e.g., ETIAS rollout dates) are modeled cleanly.
4. **Mandatory Provenance:** Every rule links to one or more `RuleSource` records via `SourceVerification` tracking URL, check date, and confidence status.
5. **ISO Canonicalization:** All country references use canonical `countryCode` (ISO 3166-1 alpha-2, plus explicitly documented user-assigned codes like `XK` for Kosovo and territory codes like `HK`, `MO`, `TW`, `PR`).

---

## 2. Entity-Relationship Diagram (ERD)

```
+---------------+       1:N       +-------------------+
|    Country    |<----------------|   VisaRule        |
| (PK: iso2)    |  (destination)  | (PK: ruleId)      |
+-------+-------+                 +---+-----------+---+
        ^                             |           |
        | (passportIso /              | 1:N       | 1:N
        |  residenceIso)              v           v
+-------+-------+         +---------------+   +--------------------+
|   Passport    |         | Eligibility-  |   | SourceVerification |
| (PK: iso2)    |         | Condition     |   | (PK: verifId)      |
+---------------+         +---------------+   +---------+----------+
                                                        | N:1
+---------------+                                       v
| Residence-    |                             +--------------------+
| Status        |                             |    RuleSource      |
+---------------+                             | (PK: sourceId)     |
                                              +--------------------+
+---------------+         +------------------------+
| Travel-       |         | DestinationRequirement |
| Document      |-------->| (Arrival / Border Docs)|
+---------------+         +------------------------+
```

---

## 3. Entity Definitions

### 3.1 `Country`
Represents sovereign countries, territories, and special administrative regions rendered on the map or selectable as citizenship/residence.

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `iso2` | `string` (2 chars) | **PK** | Canonical ISO 3166-1 alpha-2 (or documented custom code e.g. `XK`). |
| `iso3` | `string` (3 chars) | UNIQUE, NOT NULL | ISO 3166-1 alpha-3 code. |
| `numericCode` | `string \| null` | NULLABLE | UN M49 numeric code. |
| `name` | `string` | NOT NULL | Common English display name. |
| `officialName` | `string` | NOT NULL | Formal diplomatic name. |
| `region` | `string` | NOT NULL | Continent / UN region. |
| `subregion` | `string` | NOT NULL | Subregion (e.g., `Schengen Area`, `GCC`, `Southeast Asia`). |
| `entityType` | `enum` | NOT NULL | `'sovereign' \| 'territory' \| 'sar' \| 'disputed' \| 'supranational_zone'`. |
| `parentIso2` | `string \| null` | FK -> `Country.iso2` | Parent state for overseas territories (e.g. `FR` for `GF`). |
| `isSchengenMember` | `boolean` | NOT NULL | True if part of Schengen Area. |
| `isGccMember` | `boolean` | NOT NULL | True if part of GCC. |
| `isEuMember` | `boolean` | NOT NULL | True if EU member state. |
| `flagEmoji` | `string` | NOT NULL | Unicode flag or asset reference. |
| `centroid` | `[number, number]` | NOT NULL | `[lng, lat]` for search fly-to and label placement. |
| `bbox` | `[number, number, number, number]` | NOT NULL | `[minLng, minLat, maxLng, maxLat]` for zoom-to-fit. |

### 3.2 `Passport`
Represents a passport-issuing authority selectable as Citizenship.

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `passportCode` | `string` | **PK**, FK -> `Country.iso2` | Issuing country/authority code (e.g., `IN`, `US`, `TW`, `HK`). |
| `issuingCountryName` | `string` | NOT NULL | Display label (e.g., `"India"`, `"Hong Kong SAR"`). |
| `isActive` | `boolean` | NOT NULL | Whether selectable in UI. |
| `notes` | `string \| null` | NULLABLE | Special notes (e.g. BNO vs British Citizen). |

### 3.3 `ResidenceStatus` (User Profile Input)
Represents the user's optional country of legal residence.

| Field | Type | Description |
|---|---|---|
| `residenceCountryIso2` | `string` (FK -> `Country.iso2`) | Country of legal residence (e.g., `AE`, `DE`, `US`). |
| `residencyType` | `'permanent' \| 'temporary' \| 'unspecified'` | Whether permanent resident or temporary resident. |
| `validUntil` | `string \| null` | ISO-8601 date (`YYYY-MM-DD`) if known. |

### 3.4 `TravelDocument` (User Profile Input — Additional Visas & Permits)
Represents a visa or residence permit held by the traveler.

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `documentId` | `string` (UUID) | **PK** (client/session) | Unique identifier in user's profile. |
| `category` | `enum` | NOT NULL | `'us_visa' \| 'uk_visa' \| 'schengen_visa' \| 'ca_visa' \| 'au_visa' \| 'eu_residence_permit' \| 'gcc_residence_permit' \| 'other_residence_permit' \| 'other_visa'`. |
| `issuingAuthority` | `string` | NOT NULL | ISO-2 code or bloc code (`US`, `GB`, `SCHENGEN`, `CA`, `AU`, `DE`, `AE`, etc.). |
| `documentType` | `enum` | NOT NULL | `'visa' \| 'residence_permit' \| 'permanent_resident'`. |
| `visaSubType` | `string \| null` | NULLABLE | E.g., `'B1/B2'`, `'Type C'`, `'Type D'`, `'Golden Visa'`. |
| `validFrom` | `string \| null` | NULLABLE | ISO-8601 date `YYYY-MM-DD`. |
| `validUntil` | `string` | NOT NULL | Expiration date `YYYY-MM-DD`. |
| `entryAllowance` | `'single' \| 'double' \| 'multiple' \| 'unknown'` | NOT NULL | Entry count allowed on the document. |
| `hasBeenUsed` | `boolean \| null` | NULLABLE | Whether traveler has already entered the issuing country on this visa (`null` = unknown). |
| `isPhysicalStickerOrCard` | `boolean \| null` | NULLABLE | Some countries reject eVisas/digital-only visas as exemption qualifiers. |

### 3.5 `VisaRule`
Core normalized rule record. Multiple independent `VisaRule` rows may target the same `destinationIso2`.

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `ruleId` | `string` | **PK** | Deterministic ID (e.g. `rule_passport_IN_TH_v2`). |
| `ruleScope` | `enum` | NOT NULL | `'passport' \| 'residence' \| 'additional_document' \| 'combined'`. |
| `passportIso2` | `string \| null` | FK -> `Country.iso2`, INDEX | Required passport (`null` if applies to all passports holding a document, subject to `excludedPassports`). |
| `excludedPassports` | `string[]` | NOT NULL (default `[]`) | Passports explicitly excluded from a residence/visa exemption. |
| `includedPassports` | `string[] \| null` | NULLABLE | If non-null, exemption applies *only* to these nationalities. |
| `residenceIso2` | `string \| null` | FK -> `Country.iso2`, INDEX | Required legal residence country (or bloc like `GCC` / `EU`). |
| `qualifyingDocCategory` | `string \| null` | INDEX | Required additional document category (e.g., `us_visa`, `schengen_visa`, `gcc_residence_permit`). |
| `qualifyingIssuingAuthority` | `string \| null` | NULLABLE | Specific issuer if narrower than category. |
| `destinationIso2` | `string` | FK -> `Country.iso2`, INDEX | Target destination country/territory. |
| `category` | `EligibilityCategory` | NOT NULL | `'visa_free' \| 'visa_on_arrival' \| 'evisa' \| 'eta' \| 'visa_required' \| 'unknown'`. |
| `maxStayDays` | `number \| null` | NULLABLE | Max permitted stay in days (e.g., `30`, `90`). |
| `stayPeriodNotes` | `string \| null` | NULLABLE | E.g., `"90 days within any 180-day period"`. |
| `permittedPurposes` | `string[]` | NOT NULL | E.g., `['tourism', 'business']`. |
| `priorityTier` | `number` | NOT NULL | Deterministic rule precedence weight (see `ELIGIBILITY_ENGINE_SPEC.md`). |
| `effectiveFrom` | `string` | NOT NULL | ISO-8601 date when rule took effect. |
| `effectiveUntil` | `string \| null` | NULLABLE | ISO-8601 date when rule expires (`null` if indefinite). |
| `supersedesRuleId` | `string \| null` | FK -> `VisaRule.ruleId` | Historical chain link. |
| `isActive` | `boolean` | NOT NULL | False for archived/historical rules. |

**Unique / Integrity Constraints:**
- Active `passport`-scoped rule: unique on `(passportIso2, destinationIso2, effectiveFrom)` where `ruleScope = 'passport'` and `isActive = true`.
- Active exemption rule: unique on `(ruleScope, qualifyingDocCategory, residenceIso2, destinationIso2, passportIso2, effectiveFrom)`.

### 3.6 `EligibilityCondition`
Structured predicates attached to a `VisaRule` (`1:N`). All conditions must evaluate to `true` for the rule to grant eligibility.

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `conditionId` | `string` | **PK** | Unique ID. |
| `ruleId` | `string` | FK -> `VisaRule.ruleId`, INDEX | Parent rule. |
| `conditionType` | `enum` | NOT NULL | `'min_doc_remaining_days' \| 'requires_multiple_entry' \| 'requires_prior_use' \| 'requires_physical_sticker' \| 'requires_valid_residence' \| 'min_passport_validity_months' \| 'entry_port_restriction' \| 'arrival_mode_restriction' \| 'nationality_exclusion' \| 'custom_manual_check'`. |
| `operator` | `enum` | NOT NULL | `'eq' \| 'gte' \| 'lte' \| 'in' \| 'not_in' \| 'is_true'`. |
| `value` | `string \| number \| boolean \| string[]` | NOT NULL | Threshold or allowed set (e.g., `180` days, `true`). |
| `description` | `string` | NOT NULL | Human-readable condition explanation shown in UI. |
| `isMachineEvaluable` | `boolean` | NOT NULL | True if engine can evaluate against `TravelProfile`; false if advisory/border check (e.g., return ticket). |

### 3.7 `DestinationRequirement`
Border & application requirements attached to a `VisaRule` (`1:N`).

| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `requirementId` | `string` | **PK** | Unique ID. |
| `ruleId` | `string` | FK -> `VisaRule.ruleId`, INDEX | Parent rule. |
| `documentName` | `string` | NOT NULL | E.g., `"Return or onward flight ticket"`, `"Hotel reservation"`, `"Online e-Arrival Card"`. |
| `isMandatory` | `boolean` | NOT NULL | Mandatory vs. recommended. |
| `notes` | `string \| null` | NULLABLE | Additional guidance. |

### 3.8 `RuleSource` & `SourceVerification`
Tracks authoritative references and audit checks.

**`RuleSource`:**
| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `sourceId` | `string` | **PK** | Unique source identifier. |
| `authorityName` | `string` | NOT NULL | E.g., `"Secretaría de Relaciones Exteriores (Mexico)"`. |
| `sourceType` | `enum` | NOT NULL | `'official_gov' \| 'official_embassy' \| 'iata_timatic' \| 'cross_checked_open' \| 'third_party_aggregator'`. |
| `url` | `string` | NOT NULL | Canonical HTTPS URL to immigration page. |
| `countryIso2` | `string \| null` | FK -> `Country.iso2` | Governing country. |

**`SourceVerification`:**
| Field | Type | Key / Constraint | Description |
|---|---|---|---|
| `verificationId` | `string` | **PK** | Unique ID. |
| `ruleId` | `string` | FK -> `VisaRule.ruleId`, INDEX | Audited rule. |
| `sourceId` | `string` | FK -> `RuleSource.sourceId` | Source checked. |
| `lastCheckedAt` | `string` | NOT NULL | ISO-8601 date (`YYYY-MM-DD`). |
| `verificationStatus` | `enum` | NOT NULL | `'verified_official' \| 'verified_cross_checked' \| 'partially_verified' \| 'stale' \| 'conflicting' \| 'unverified'`. |
| `confidenceScore` | `number` | NOT NULL | `0.0` to `1.0`. |
| `reviewerNotes` | `string \| null` | NULLABLE | Notes on discrepancies or ambiguities. |

### 3.9 `EligibilityResult` (Computed Output Contract)
Consumed by the Map Renderer and Country Details panel.

```typescript
interface EligibilityResult {
  destinationIso2: string;
  category: 'visa_free' | 'visa_on_arrival' | 'evisa' | 'eta' | 'visa_required' | 'unknown';
  basis:
    | 'passport_only'
    | 'residence_based'
    | 'additional_document_based'
    | 'combined'
    | 'conditional'
    | 'unknown';
  winningRuleId: string | null;
  baselinePassportCategory: EligibilityCategory;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  permittedPurposes: string[];
  conditions: Array<{
    description: string;
    satisfied: boolean | 'advisory';
    failureReason?: string;
  }>;
  rejectedExemptions: Array<{
    ruleId: string;
    documentLabel: string;
    reason: string; // e.g., "Requires multiple-entry US visa; profile has single-entry"
  }>;
  requiredDocuments: string[];
  sources: Array<{
    authorityName: string;
    sourceType: string;
    url: string;
    lastCheckedAt: string;
    verificationStatus: string;
  }>;
  confidenceStatus: 'verified_official' | 'verified_cross_checked' | 'partially_verified' | 'stale' | 'conflicting' | 'unverified';
  warnings: string[];
}
```

---

## 4. Indexing Strategy (PostgreSQL / Future Backend & In-Memory)

When deployed to PostgreSQL (Phase 6+ / scale-out):
- `CREATE INDEX idx_visarule_passport_dest ON visa_rules (passport_iso2, destination_iso2) WHERE is_active = true;`
- `CREATE INDEX idx_visarule_residence_dest ON visa_rules (residence_iso2, destination_iso2) WHERE is_active = true;`
- `CREATE INDEX idx_visarule_doc_dest ON visa_rules (qualifying_doc_category, destination_iso2) WHERE is_active = true;`
- `CREATE INDEX idx_visarule_dates ON visa_rules (effective_from, effective_until);`
- `CREATE INDEX idx_verif_rule_status ON source_verifications (rule_id, verification_status, last_checked_at DESC);`

---

## 5. Example JSON Records (Illustrative Schema Sample)

> **Note:** The example below illustrates the **schema structure** using general immigration policy patterns; actual production rules must be populated only from verified official sources during Phases 2–5.

```json
{
  "ruleId": "rule_doc_usvisa_MX_v1",
  "ruleScope": "additional_document",
  "passportIso2": null,
  "excludedPassports": [],
  "includedPassports": null,
  "residenceIso2": null,
  "qualifyingDocCategory": "us_visa",
  "qualifyingIssuingAuthority": "US",
  "destinationIso2": "MX",
  "category": "visa_free",
  "maxStayDays": 180,
  "stayPeriodNotes": "Up to 180 days for tourism/business without remuneration",
  "permittedPurposes": ["tourism", "business", "transit"],
  "priorityTier": 20,
  "effectiveFrom": "2016-05-01",
  "effectiveUntil": null,
  "isActive": true,
  "conditions": [
    {
      "conditionId": "cond_mx_us_multi",
      "conditionType": "requires_multiple_entry",
      "operator": "is_true",
      "value": true,
      "description": "US visa must be valid and multiple-entry.",
      "isMachineEvaluable": true
    },
    {
      "conditionId": "cond_mx_us_valid",
      "conditionType": "min_doc_remaining_days",
      "operator": "gte",
      "value": 1,
      "description": "US visa must remain valid for the entire duration of stay.",
      "isMachineEvaluable": true
    }
  ],
  "sources": [
    {
      "sourceId": "src_mx_inm",
      "authorityName": "Instituto Nacional de Migración (INM), Mexico",
      "sourceType": "official_gov",
      "url": "https://www.inm.gob.mx/",
      "lastCheckedAt": "2026-11-01",
      "verificationStatus": "verified_official"
    }
  ]
}
```

---

## 6. Phase 2 Implemented Passport-Sharded Schema (`src/engine/`)

Phase 2 implements the passport-sharded static JSON contracts (`public/data/rules/passports/{ISO2}.json` + `public/data/rules/index.json`) validated at both ingestion time and runtime by Zod schemas in `src/engine/validation.ts`:

- **`PassportRuleBundle`:**
  - `schemaVersion`: `'1.0'`
  - `passportCode`: canonical ISO-2 / territory code (cannot be `-99`)
  - `generatedAt`: ISO timestamp
  - `upstreamDataset`: `{ name, repositoryUrl, commitSha, commitDate, license }`
  - `rules`: `PassportRuleRecord[]` (enforces unique `(passportCode, destinationCode)` pairs)
- **`PassportRuleRecord`:**
  - `ruleId`, `passportCode`, `destinationCode`
  - `rawRequirement`, `proposedCategory` (preserves original MIT dataset value for research without altering public semantics)
  - `category` (`'unknown'` on all non-`verified_official` records; actual `VisaCategory` only when `verified_official`)
  - `maxStayDays`, `stayPeriodNotes`, `confidenceStatus` (`'verified_official' | 'partially_verified' | 'unverified' | 'expired' | 'conflicting'`)
  - `conditions`: `string[]`
  - `sources`: `RuleSourceRef[]` (non-empty array; `https://` URLs; `verified_official` requires `official_gov` or `official_embassy` with non-null `lastVerifiedAt`)
  - `effectiveFrom`, `effectiveUntil` (strict calendar-validated `YYYY-MM-DD`, enforcing `effectiveUntil >= effectiveFrom`), `lastVerifiedAt`, `notes`
- **`EligibilityResult` (Phase 2 Runtime Output):**
  - `destinationCode`, `category`, `confidenceStatus`, `eligibilityBasis` (`'passport_only' | 'unknown'`), `maxStayDays`, `stayPeriodNotes`, `conditions`, `sources`, `lastVerifiedAt`, `warnings`, `ruleId`, and optional `researchRecord` (populated internally when `confidenceStatus === 'partially_verified'` while public `category` remains `'unknown'`).

