import { z } from 'zod';
import type { DocumentRuleBundle, DocumentRuleRecord } from './types';
import {
  ConfidenceStatusSchema,
  CountryCodeSchema,
  IsoDateSchema,
  RuleSourceRefSchema,
  RuleValidationError,
  VisaCategorySchema,
} from './validation';

export const AdditionalDocumentCategorySchema = z.enum([
  'us_visa',
  'uk_visa',
  'schengen_visa',
  'canadian_visa',
  'australian_visa',
  'national_visa',
  'additional_residence_permit',
]);

export const DocumentValidityStatusSchema = z.enum([
  'valid',
  'expired',
  'revoked_or_invalid',
]);

export const DocumentEntryAllowanceSchema = z.enum([
  'single',
  'double',
  'multiple',
]);

export const DocumentRestrictionScopeSchema = z.enum([
  'unrestricted',
  'tourism_business_only',
  'transit_only',
  'electronic_evisa_only',
  'physical_sticker_or_card_required',
]);

export const ThirdCountryVisaSubcategorySchema = z.enum([
  'tourist_visa',
  'business_visa',
  'multiple_entry_visa',
  'residence_permit',
  'other_recognized_document',
]);

/** 'EU' is allowed alongside normalized ISO-2 catalog codes for generic Schengen visas. */
export const DocumentJurisdictionCodeSchema = z
  .string()
  .regex(/^[A-Z]{2}$/, 'Jurisdiction code must be a 2-letter uppercase ISO/bloc code');

export const AdditionalTravelDocumentSchema = z.object({
  documentId: z.string().min(1),
  category: AdditionalDocumentCategorySchema,
  visaSubcategory: ThirdCountryVisaSubcategorySchema.nullable().optional(),
  issuingJurisdiction: DocumentJurisdictionCodeSchema,
  documentType: z.string().min(1),
  validityStatus: DocumentValidityStatusSchema,
  expiryDate: IsoDateSchema.nullable().optional(),
  documentValidityMode: z.enum(['assume_6_months', 'custom_expiry']).optional(),
  entryAllowance: DocumentEntryAllowanceSchema.nullable().optional(),
  previouslyUsed: z.boolean().nullable().optional(),
  restrictions: z.array(DocumentRestrictionScopeSchema).optional(),
  confirmedValidityDays: z.number().int().nonnegative().nullable().optional(),
  maxRemainingValidityDays: z.number().int().nonnegative().nullable().optional(),
  progressiveMode: z.boolean().optional(),
});

export const DocumentRuleRecordSchema = z
  .object({
    ruleId: z.string().min(1, 'ruleId is required'),
    destinationCode: CountryCodeSchema,
    acceptedDocumentCategories: z
      .array(AdditionalDocumentCategorySchema)
      .min(1, 'acceptedDocumentCategories must include at least one category'),
    recognizedVisaSubcategories: z
      .array(ThirdCountryVisaSubcategorySchema)
      .min(1)
      .nullable()
      .optional(),
    acceptedIssuingJurisdictions: z
      .array(DocumentJurisdictionCodeSchema)
      .min(1, 'acceptedIssuingJurisdictions must include at least one jurisdiction'),
    recognizedDocumentCategory: z
      .string()
      .min(1, 'recognizedDocumentCategory is required'),
    citizenshipScope: z.enum(['all_except_excluded', 'listed_only']),
    applicableCitizenships: z.array(CountryCodeSchema).nullable(),
    excludedCitizenships: z.array(CountryCodeSchema).nullable(),
    requiredEntryAllowances: z
      .array(DocumentEntryAllowanceSchema)
      .min(1)
      .nullable(),
    requiresPreviouslyUsed: z.boolean(),
    disallowsTransitOnly: z.boolean(),
    requiresPhysicalDocument: z.boolean(),
    requiresValidAtArrival: z.boolean().optional(),
    minDocumentValidityDays: z.number().int().nonnegative().nullable(),
    minDocumentValidityNotes: z.string().nullable(),
    requiredResidenceJurisdictions: z
      .array(DocumentJurisdictionCodeSchema)
      .min(1)
      .nullable(),
    purposeOfTravel: z.literal('short_term_tourism_visitor').optional(),
    category: VisaCategorySchema,
    maxStayDays: z.number().int().positive().nullable(),
    stayUnit: z.enum(['days', 'months', 'unlimited', 'unspecified']).optional(),
    stayPeriodNotes: z.string().nullable(),
    confidenceStatus: ConfidenceStatusSchema,
    conditions: z.array(z.string()),
    sources: z
      .array(RuleSourceRefSchema)
      .min(1, 'Every document rule must cite at least one official source'),
    effectiveFrom: IsoDateSchema,
    effectiveUntil: IsoDateSchema.nullable(),
    lastVerifiedAt: IsoDateSchema.nullable(),
    lastChangedAt: IsoDateSchema.nullable().optional(),
    datasetVersion: z.string().min(1).nullable().optional(),
    provenance: z
      .object({
        tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        provider: z.string().min(1),
        methodology: z.string().min(1),
        license: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    notes: z.string().nullable(),
  })
  .superRefine((rule, ctx) => {
    if (rule.effectiveUntil !== null && rule.effectiveUntil < rule.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effectiveUntil'],
        message: `effectiveUntil (${rule.effectiveUntil}) cannot precede effectiveFrom (${rule.effectiveFrom})`,
      });
    }
    if (
      rule.citizenshipScope === 'listed_only' &&
      (!rule.applicableCitizenships || rule.applicableCitizenships.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['applicableCitizenships'],
        message:
          'listed_only citizenshipScope requires non-empty applicableCitizenships',
      });
    }
    if (
      rule.confidenceStatus === 'verified_official' &&
      !rule.sources.some(
        (s) => s.sourceType === 'official_gov' || s.sourceType === 'official_embassy'
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sources'],
        message:
          'verified_official document rules require at least one official_gov or official_embassy source',
      });
    }
    if (rule.confidenceStatus === 'verified_official' && rule.lastVerifiedAt === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lastVerifiedAt'],
        message: 'verified_official document rules require a lastVerifiedAt date',
      });
    }
  });

export const DocumentRuleBundleSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    generatedAt: z.string().min(1),
    datasetVersion: z.string().min(1).optional(),
    rules: z.array(DocumentRuleRecordSchema),
  })
  .superRefine((bundle, ctx) => {
    const seenIds = new Set<string>();
    bundle.rules.forEach((rule, index) => {
      if (seenIds.has(rule.ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules', index, 'ruleId'],
          message: `Duplicate document ruleId "${rule.ruleId}"`,
        });
      }
      seenIds.add(rule.ruleId);
    });
  });

function isAllowedDocumentJurisdiction(
  code: string,
  validCountryCodes: ReadonlySet<string>
): boolean {
  return code === 'EU' || validCountryCodes.has(code);
}

export function validateDocumentRuleRecord(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): DocumentRuleRecord {
  const parsed = DocumentRuleRecordSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid document rule record', diagnostics);
  }
  if (validCountryCodes) {
    if (!validCountryCodes.has(parsed.data.destinationCode)) {
      throw new RuleValidationError('Unsupported destination code', [
        `destinationCode "${parsed.data.destinationCode}" is not in the normalized country catalog`,
      ]);
    }
    for (const jur of parsed.data.acceptedIssuingJurisdictions) {
      if (!isAllowedDocumentJurisdiction(jur, validCountryCodes)) {
        throw new RuleValidationError('Unsupported document issuing jurisdiction', [
          `acceptedIssuingJurisdictions entry "${jur}" is not in the normalized country catalog`,
        ]);
      }
    }
  }
  return parsed.data;
}

export function validateDocumentBundle(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): DocumentRuleBundle {
  const parsed = DocumentRuleBundleSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid document rule bundle', diagnostics);
  }
  if (validCountryCodes) {
    const diagnostics: string[] = [];
    for (const rule of parsed.data.rules) {
      if (!validCountryCodes.has(rule.destinationCode)) {
        diagnostics.push(
          `rule ${rule.ruleId} destinationCode "${rule.destinationCode}" is not in the normalized country catalog`
        );
      }
      for (const jur of rule.acceptedIssuingJurisdictions) {
        if (!isAllowedDocumentJurisdiction(jur, validCountryCodes)) {
          diagnostics.push(
            `rule ${rule.ruleId} issuing jurisdiction "${jur}" is not in the normalized country catalog`
          );
        }
      }
    }
    if (diagnostics.length > 0) {
      throw new RuleValidationError(
        'Document bundle contains unsupported country identifiers',
        diagnostics
      );
    }
  }
  return parsed.data;
}
