# Travel Document Data Model (`Phase 4`)

## 1. User Travel Document Model (`AdditionalTravelDocument`)

Defined in `src/engine/types.ts` and normalized in `src/engine/documents.ts`:

```ts
export type AdditionalDocumentCategory =
  | 'us_visa'
  | 'uk_visa'
  | 'schengen_visa'
  | 'canadian_visa'
  | 'australian_visa'
  | 'national_visa'
  | 'additional_residence_permit';

export type DocumentValidityStatus = 'valid' | 'expired' | 'revoked_or_invalid';
export type DocumentEntryAllowance = 'single' | 'double' | 'multiple';
export type DocumentRestrictionScope =
  | 'unrestricted'
  | 'tourism_business_only'
  | 'transit_only'
  | 'electronic_evisa_only'
  | 'physical_sticker_or_card_required';

export interface AdditionalTravelDocument {
  documentId: string;
  category: AdditionalDocumentCategory;
  issuingJurisdiction: string; // ISO-2 or 'EU'
  documentType: string; // e.g. 'US B1/B2 Visitor Visa'
  validityStatus: DocumentValidityStatus;
  expiryDate?: string | null; // Optional YYYY-MM-DD
  entryAllowance: DocumentEntryAllowance;
  previouslyUsed: boolean;
  restrictions?: DocumentRestrictionScope[];
}
```

### Zero-PII Policy
- No passport numbers, visa control numbers, foil numbers, dates of birth, names, or images are ever requested, stored, or transmitted.

---

## 2. Document Rule Record Schema (`DocumentRuleRecord`)

Validated by `src/engine/documentValidation.ts` at build-time (`npm run ingest:documents`) and runtime (`StaticDocumentRuleRepository`):

| Field | Type | Validation / Semantics |
|---|---|---|
| `ruleId` | `string` | Unique identifier across `public/data/rules/documents/index.json` |
| `destinationCode` | `string` | Must exist in `countries.catalog.json` |
| `acceptedDocumentCategories` | `AdditionalDocumentCategory[]` | Non-empty allowlist of accepted document categories |
| `acceptedIssuingJurisdictions` | `string[]` | Non-empty allowlist of ISO-2 country codes or `'EU'` |
| `recognizedDocumentCategory` | `string` | Official recognized document grouping label |
| `citizenshipScope` | `'all_except_excluded' \| 'listed_only'` | Nationality scope control |
| `applicableCitizenships` | `string[] \| null` | Required non-empty when `listed_only` |
| `excludedCitizenships` | `string[] \| null` | Explicit nationality exclusions |
| `requiredEntryAllowances` | `DocumentEntryAllowance[] \| null` | Enforces `['multiple']` where required (e.g., `MX`, `PA`, `CR`, `AL`, `XK`) |
| `requiresPreviouslyUsed` | `boolean` | Enforces prior entry/use stamp (`SA`, `AL`) |
| `disallowsTransitOnly` | `boolean` | Rejects `transit_only` documents |
| `requiresPhysicalDocument` | `boolean` | Rejects `electronic_evisa_only` documents (`TR`) |
| `minDocumentValidityDays` | `number \| null` | Minimum remaining days on `evaluationDate` |
| `requiredResidenceJurisdictions` | `string[] \| null` | Optional gate requiring concurrent legal residence |
| `category` | `VisaCategory` | Resulting entry category (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`, `unknown`) |
| `maxStayDays` | `number \| null` | Maximum permitted stay in days |
| `confidenceStatus` | `ConfidenceStatus` | Must be `'verified_official'` to upgrade public map outcomes |
| `conditions` | `string[]` | Mandatory entry conditions preserved in final output |
| `sources` | `RuleSourceRef[]` | Requires >=1 `https://` `official_gov` or `official_embassy` citation for `verified_official` |
