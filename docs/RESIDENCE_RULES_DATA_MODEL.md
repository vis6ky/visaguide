# Residence Rules Data Model (`Phase 3`)

## 1. Residence Permit Profile (`TravelProfile.residencePermit`)

Implemented in `src/engine/types.ts` and validated by `src/engine/residenceValidation.ts`:

```ts
export type ResidencePermitType =
  | 'ordinary_residence'
  | 'permanent_residence'
  | 'gcc_residence'
  | 'eu_residence'
  | 'specific_qualifying';

export type ResidenceStatusCategory =
  | 'standard'
  | 'skilled_professional'
  | 'golden_long_term'
  | 'investor_executive';

export interface ResidencePermitProfile {
  issuingJurisdiction: string; // ISO2 normalized against countries.catalog.json
  permitType: ResidencePermitType;
  statusCategory?: ResidenceStatusCategory | null;
  expiryDate?: string | null; // Optional YYYY-MM-DD; zero PII collected
}
```

### Default Permit Type Inference
- GCC issuing states (`AE`, `SA`, `QA`, `BH`, `KW`, `OM`) default to `'gcc_residence'`.
- EU / Schengen issuing states default to `'eu_residence'`.
- All other jurisdictions (`US`, `GB`, `CA`, `AU`, `JP`, `SG`, etc.) default to `'ordinary_residence'`.

---

## 2. Residence Rule Record Schema (`ResidenceRuleRecord`)

Stored in `public/data/rules/residence/index.json` and validated at build-time (`npm run ingest:residence`) and runtime (`StaticResidenceRuleRepository`):

| Field | Type | Validation / Purpose |
|---|---|---|
| `ruleId` | `string` | Unique identifier across the bundle |
| `issuingJurisdiction` | `string` | Validated against `countries.catalog.json` |
| `destinationCode` | `string` | Validated against `countries.catalog.json` |
| `acceptedPermitTypes` | `ResidencePermitType[]` | Non-empty allowlist (distinguishes Green Card / PR / Golden Visa / GCC / EU) |
| `requiredStatusCategories` | `ResidenceStatusCategory[] \| null` | Optional restriction (e.g., `['golden_long_term']` for Albania via UAE, `['skilled_professional', ...]` for Bahrain VoA) |
| `recognizedResidenceCategory` | `string` | Human-readable category name shown in `CountryDetailPanel` |
| `citizenshipScope` | `'all_except_excluded' \| 'listed_only'` | Controls nationality inclusion/exclusion |
| `applicableCitizenships` | `string[] \| null` | Required non-empty array when `citizenshipScope === 'listed_only'` |
| `excludedCitizenships` | `string[] \| null` | Explicit nationality exclusions |
| `minPermitValidityDays` | `number \| null` | Minimum remaining validity on `evaluationDate` (`expiryDate - evaluationDate`) |
| `minPermitValidityNotes` | `string \| null` | Official validity constraint text |
| `category` | `VisaCategory` | Resulting entry category (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`, `unknown`) |
| `maxStayDays` | `number \| null` | Permitted stay limit (or `null` for resident re-entry) |
| `stayPeriodNotes` | `string \| null` | Period/conditions summary |
| `confidenceStatus` | `ConfidenceStatus` | Must be `'verified_official'` for public upgrades |
| `conditions` | `string[]` | Mandatory entry conditions preserved on upgrade |
| `sources` | `RuleSourceRef[]` | Must include >=1 `https://` `official_gov` or `official_embassy` ref when `verified_official` |
| `effectiveFrom` / `effectiveUntil` | `YYYY-MM-DD` / nullable | Calendar-valid ISO date bounds (`effectiveUntil >= effectiveFrom`) |
| `lastVerifiedAt` | `YYYY-MM-DD \| null` | Required for `verified_official` rules |

---

## 3. Permit Distinctions Enforced in Production Data

1. **US Permanent Residence (`permanent_residence`, Green Card I-551) vs. Ordinary US Residence (`ordinary_residence`, e.g., H-1B/F-1):**
   - `CA`, `MX`, `PA`, `CR`, and `SA` accept `permanent_residence` only; `ordinary_residence` returns `status: 'not_qualified'` with clear explanation.
2. **UAE 10-Year Golden Visa vs. Standard GCC Residence (`AE`):**
   - `AL` (`punetejashtme.gov.al`) strictly requires `specific_qualifying` or `permanent_residence` + `statusCategory: 'golden_long_term'` + `>= 365` days validity. Standard `gcc_residence` returns `not_qualified`.
   - `BH` grants `evisa` on standard `gcc_residence`, whereas `skilled_professional` / `golden_long_term` / `investor_executive` (`>= 180` days) unlocks `visa_on_arrival`.
3. **EU/Schengen Permanent Residence vs. Temporary EU Residence:**
   - Intra-Schengen circulation (`29` states), `RS`, `ME`, `XK`, `AL`, `GE`, `AM`, `CR`, `AE` VoA, `TR` e-Visa, and `TW` ROC TAC apply to standard `eu_residence`.
   - `MX`, `PA`, and `SA` require explicit `permanent_residence`.
