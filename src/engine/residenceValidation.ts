import { z } from 'zod';
import type { ResidenceRuleBundle, ResidenceRuleRecord } from './types';
import {
  ConfidenceStatusSchema,
  CountryCodeSchema,
  IsoDateSchema,
  PassportVisaCategorySchema,
  RuleSourceRefSchema,
  RuleValidationError,
} from './validation';

export const ResidencePermitTypeSchema = z.enum([
  'ordinary_residence',
  'permanent_residence',
  'gcc_residence',
  'eu_residence',
  'specific_qualifying',
]);

export const ResidenceStatusCategorySchema = z.enum([
  'standard',
  'skilled_professional',
  'golden_long_term',
  'investor_executive',
]);

export const ResidencePermitProfileSchema = z.object({
  issuingJurisdiction: CountryCodeSchema,
  permitType: ResidencePermitTypeSchema.nullable().optional(),
  statusCategory: ResidenceStatusCategorySchema.nullable().optional(),
  expiryDate: IsoDateSchema.nullable().optional(),
  documentValidityMode: z.enum(['assume_6_months', 'custom_expiry']).optional(),
  confirmedValidityDays: z.number().int().nonnegative().nullable().optional(),
  maxRemainingValidityDays: z.number().int().nonnegative().nullable().optional(),
  progressiveMode: z.boolean().optional(),
});

export const ResidenceRuleRecordSchema = z
  .object({
    ruleId: z.string().min(1, 'ruleId is required'),
    issuingJurisdiction: CountryCodeSchema,
    destinationCode: CountryCodeSchema,
    acceptedPermitTypes: z
      .array(ResidencePermitTypeSchema)
      .min(1, 'acceptedPermitTypes must list at least one permit type'),
    requiredStatusCategories: z
      .array(ResidenceStatusCategorySchema)
      .min(1)
      .nullable(),
    recognizedResidenceCategory: z
      .string()
      .min(1, 'recognizedResidenceCategory is required'),
    citizenshipScope: z.enum(['all_except_excluded', 'listed_only']),
    applicableCitizenships: z.array(CountryCodeSchema).nullable(),
    excludedCitizenships: z.array(CountryCodeSchema).nullable(),
    minPermitValidityDays: z.number().int().nonnegative().nullable(),
    minPermitValidityNotes: z.string().nullable(),
    purposeOfTravel: z.literal('short_term_tourism_visitor').optional(),
    category: PassportVisaCategorySchema,
    maxStayDays: z.number().int().positive().nullable(),
    stayUnit: z.enum(['days', 'months', 'unlimited', 'unspecified']).optional(),
    stayPeriodNotes: z.string().nullable(),
    confidenceStatus: ConfidenceStatusSchema,
    conditions: z.array(z.string()),
    sources: z
      .array(RuleSourceRefSchema)
      .min(1, 'Every residence rule must cite at least one official source'),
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
        message: 'listed_only citizenshipScope requires non-empty applicableCitizenships',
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
          'verified_official residence rules require at least one official_gov or official_embassy source',
      });
    }
    if (rule.confidenceStatus === 'verified_official' && rule.lastVerifiedAt === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lastVerifiedAt'],
        message: 'verified_official residence rules require a lastVerifiedAt date',
      });
    }
  });

export const ResidenceRuleBundleSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    generatedAt: z.string().min(1),
    datasetVersion: z.string().min(1).optional(),
    rules: z.array(ResidenceRuleRecordSchema),
  })
  .superRefine((bundle, ctx) => {
    const seenIds = new Set<string>();
    bundle.rules.forEach((rule, index) => {
      if (seenIds.has(rule.ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules', index, 'ruleId'],
          message: `Duplicate residence ruleId "${rule.ruleId}"`,
        });
      }
      seenIds.add(rule.ruleId);
    });
  });

export function validateResidenceRuleRecord(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): ResidenceRuleRecord {
  const parsed = ResidenceRuleRecordSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid residence rule record', diagnostics);
  }
  if (validCountryCodes) {
    const { issuingJurisdiction, destinationCode } = parsed.data;
    if (!validCountryCodes.has(issuingJurisdiction)) {
      throw new RuleValidationError('Unsupported residence issuing jurisdiction', [
        `issuingJurisdiction "${issuingJurisdiction}" is not in the normalized country catalog`,
      ]);
    }
    if (!validCountryCodes.has(destinationCode)) {
      throw new RuleValidationError('Unsupported destination code', [
        `destinationCode "${destinationCode}" is not in the normalized country catalog`,
      ]);
    }
  }
  return parsed.data;
}

export function validateResidenceBundle(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): ResidenceRuleBundle {
  const parsed = ResidenceRuleBundleSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid residence rule bundle', diagnostics);
  }
  if (validCountryCodes) {
    const diagnostics: string[] = [];
    for (const rule of parsed.data.rules) {
      if (!validCountryCodes.has(rule.issuingJurisdiction)) {
        diagnostics.push(
          `rule ${rule.ruleId} issuingJurisdiction "${rule.issuingJurisdiction}" is not in the normalized country catalog`
        );
      }
      if (!validCountryCodes.has(rule.destinationCode)) {
        diagnostics.push(
          `rule ${rule.ruleId} destinationCode "${rule.destinationCode}" is not in the normalized country catalog`
        );
      }
    }
    if (diagnostics.length > 0) {
      throw new RuleValidationError(
        'Residence bundle contains unsupported country identifiers',
        diagnostics
      );
    }
  }
  return parsed.data;
}
