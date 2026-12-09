import { z } from 'zod';
import type { PassportRuleBundle, PassportRuleRecord } from './types';

export const COUNTRY_CODE_REGEX = /^[A-Z]{2}(-[A-Z0-9]{2,4})?$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const CountryCodeSchema = z
  .string()
  .trim()
  .refine((val) => val !== '-99' && COUNTRY_CODE_REGEX.test(val), {
    message: 'Invalid canonical country code (expected ISO-2 or documented territory code)',
  });

export const IsoDateSchema = z
  .string()
  .refine(isValidIsoDate, {
    message: 'Invalid calendar date (expected YYYY-MM-DD)',
  });

export const PassportVisaCategorySchema = z.enum([
  'visa_free',
  'visa_on_arrival',
  'evisa',
  'eta',
  'visa_required',
  'no_admission',
  'unknown',
]);

export const VisaCategorySchema = z.enum([
  'visa_free',
  'visa_held',
  'visa_on_arrival',
  'evisa',
  'eta',
  'more_information_required',
  'visa_required',
  'no_admission',
  'unknown',
]);

export const ConfidenceStatusSchema = z.enum([
  'verified_official',
  'partially_verified',
  'secondary_source_only',
  'unverified',
  'expired',
  'conflicting',
]);

export const SourceTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const RuleSourceRefSchema = z.object({
  sourceId: z.string().min(1, 'sourceId is required'),
  authorityName: z.string().min(1, 'authorityName is required'),
  sourceType: z.enum([
    'official_gov',
    'official_embassy',
    'intergovernmental',
    'gov_advisory',
    'designated_provider',
    'secondary_source',
    'mit_open_dataset',
  ]),
  url: z
    .string()
    .url('Source URL must be a valid URL')
    .refine((u) => u.startsWith('https://'), {
      message: 'Source URL must use HTTPS',
    }),
  retrievedAt: IsoDateSchema,
});

export const RuleProvenanceSchema = z.object({
  tier: SourceTierSchema,
  provider: z.string().min(1),
  methodology: z.string().min(1),
  license: z.string().nullable().optional(),
});

export const RuleEntryConditionsSchema = z.object({
  passportValidity: z.string().nullable().optional(),
  returnOnwardTicket: z.boolean().nullable().optional(),
  accommodationOrFunds: z.boolean().nullable().optional(),
  priorAuthorizationRequired: z.boolean().nullable().optional(),
});

export const PassportRuleRecordSchema = z
  .object({
    ruleId: z.string().min(1, 'ruleId is required'),
    passportCode: CountryCodeSchema,
    destinationCode: CountryCodeSchema,
    rawRequirement: z.string().min(1, 'rawRequirement must preserve original dataset value'),
    proposedCategory: PassportVisaCategorySchema,
    category: PassportVisaCategorySchema,
    maxStayDays: z.number().int().positive().nullable(),
    stayUnit: z.enum(['days', 'months', 'unlimited', 'unspecified']).optional(),
    stayPeriodNotes: z.string().nullable(),
    purposeOfTravel: z.literal('short_term_tourism_visitor').optional(),
    confidenceStatus: ConfidenceStatusSchema,
    conditions: z.array(z.string()),
    entryConditions: RuleEntryConditionsSchema.nullable().optional(),
    sources: z.array(RuleSourceRefSchema).min(1, 'Every rule must cite at least one source'),
    effectiveFrom: IsoDateSchema,
    effectiveUntil: IsoDateSchema.nullable(),
    lastVerifiedAt: IsoDateSchema.nullable(),
    lastChangedAt: IsoDateSchema.nullable().optional(),
    datasetVersion: z.string().nullable().optional(),
    provenance: RuleProvenanceSchema.nullable().optional(),
    verificationCycleDays: z.number().int().positive().nullable().optional(),
    recognizedThirdCountryBenefits: z.array(z.string()).optional(),
    residenceExemptions: z.array(z.string()).optional(),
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
      rule.confidenceStatus === 'verified_official' &&
      !rule.sources.some(
        (s) =>
          s.sourceType === 'official_gov' ||
          s.sourceType === 'official_embassy' ||
          s.sourceType === 'intergovernmental' ||
          s.sourceType === 'gov_advisory' ||
          s.sourceType === 'designated_provider'
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sources'],
        message: 'verified_official rules require at least one Tier 1 or Tier 2 authoritative source',
      });
    }
    if (rule.confidenceStatus === 'verified_official' && rule.lastVerifiedAt === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lastVerifiedAt'],
        message: 'verified_official rules require a lastVerifiedAt date',
      });
    }
  });

export const PassportRuleBundleSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    passportCode: CountryCodeSchema,
    generatedAt: z.string().min(1),
    datasetVersion: z.string().min(1).optional(),
    upstreamDataset: z.object({
      name: z.string().min(1),
      repositoryUrl: z.string().url(),
      commitSha: z.string().min(7),
      commitDate: z.string().min(1),
      license: z.string().min(1),
    }),
    rules: z.array(PassportRuleRecordSchema),
  })
  .superRefine((bundle, ctx) => {
    const seenPairs = new Set<string>();
    bundle.rules.forEach((rule, index) => {
      if (rule.passportCode !== bundle.passportCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules', index, 'passportCode'],
          message: `Rule passportCode (${rule.passportCode}) does not match bundle passportCode (${bundle.passportCode})`,
        });
      }
      const pairKey = `${rule.passportCode}:${rule.destinationCode}`;
      if (seenPairs.has(pairKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules', index, 'destinationCode'],
          message: `Duplicate rule pair detected for ${pairKey}`,
        });
      }
      seenPairs.add(pairKey);
    });
  });

export class RuleValidationError extends Error {
  public readonly diagnostics: string[];

  constructor(message: string, diagnostics: string[]) {
    super(`${message}: ${diagnostics.join('; ')}`);
    this.name = 'RuleValidationError';
    this.diagnostics = diagnostics;
  }
}

export function validatePassportRuleRecord(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): PassportRuleRecord {
  const parsed = PassportRuleRecordSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid passport rule record', diagnostics);
  }
  if (validCountryCodes) {
    const { passportCode, destinationCode } = parsed.data;
    if (!validCountryCodes.has(passportCode)) {
      throw new RuleValidationError('Unsupported passport code', [
        `passportCode "${passportCode}" is not in the normalized country catalog`,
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

export function validatePassportBundle(
  input: unknown,
  validCountryCodes?: ReadonlySet<string>
): PassportRuleBundle {
  const parsed = PassportRuleBundleSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    );
    throw new RuleValidationError('Invalid passport rule bundle', diagnostics);
  }

  if (validCountryCodes) {
    const diagnostics: string[] = [];
    if (!validCountryCodes.has(parsed.data.passportCode)) {
      diagnostics.push(
        `bundle passportCode "${parsed.data.passportCode}" is not in the normalized country catalog`
      );
    }
    for (const rule of parsed.data.rules) {
      if (!validCountryCodes.has(rule.destinationCode)) {
        diagnostics.push(
          `rule ${rule.ruleId} destinationCode "${rule.destinationCode}" is not in the normalized country catalog`
        );
      }
    }
    if (diagnostics.length > 0) {
      throw new RuleValidationError(
        'Bundle contains unsupported country identifiers',
        diagnostics
      );
    }
  }

  return parsed.data;
}
