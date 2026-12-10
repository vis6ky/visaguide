import { Router } from 'express';
import { z } from 'zod';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';
import { ServerEligibilityService } from '../services/eligibilityService.ts';

const CountryIso2Schema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Invalid ISO-2 country code');

const DestCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}(-[A-Za-z0-9]{2,4})?$/, 'Invalid destination code');

const IsoDateOrNullSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .optional();

const PassportValiditySchema = z
  .object({
    documentValidityMode: z.enum(['assume_6_months', 'custom_expiry']).optional(),
    expiryDate: IsoDateOrNullSchema,
    confirmedBeyondDeparture6m: z.boolean().nullable().optional(),
    confirmedBeyondDeparture3m: z.boolean().nullable().optional(),
    confirmedBeyondStay3m: z.boolean().nullable().optional(),
    confirmedValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
    maxRemainingValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
    progressiveMode: z.boolean().optional(),
  })
  .nullable()
  .optional();

const ResidencePermitSchema = z
  .object({
    issuingJurisdiction: CountryIso2Schema,
    permitType: z
      .enum([
        'ordinary_residence',
        'permanent_residence',
        'gcc_residence',
        'eu_residence',
        'specific_qualifying',
      ])
      .nullable()
      .optional(),
    statusCategory: z
      .enum([
        'standard',
        'skilled_professional',
        'golden_long_term',
        'investor_executive',
      ])
      .nullable()
      .optional(),
    expiryDate: IsoDateOrNullSchema,
    documentValidityMode: z.enum(['assume_6_months', 'custom_expiry']).optional(),
    confirmedValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
    maxRemainingValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
    progressiveMode: z.boolean().optional(),
  })
  .nullable()
  .optional();

const AdditionalTravelDocumentSchema = z.object({
  documentId: z.string().trim().min(1).max(120),
  category: z.enum([
    'us_visa',
    'uk_visa',
    'schengen_visa',
    'canadian_visa',
    'australian_visa',
    'national_visa',
    'additional_residence_permit',
  ]),
  visaSubcategory: z
    .enum([
      'tourist_visa',
      'business_visa',
      'multiple_entry_visa',
      'residence_permit',
      'other_recognized_document',
    ])
    .nullable()
    .optional(),
  issuingJurisdiction: z.string().trim().min(2).max(10),
  documentType: z.string().trim().min(1).max(200),
  validityStatus: z.enum(['valid', 'expired', 'revoked_or_invalid']),
  expiryDate: IsoDateOrNullSchema,
  documentValidityMode: z.enum(['assume_6_months', 'custom_expiry']).optional(),
  entryAllowance: z.enum(['single', 'double', 'multiple']).nullable().optional(),
  previouslyUsed: z.boolean().nullable().optional(),
  restrictions: z
    .array(
      z.enum([
        'unrestricted',
        'tourism_business_only',
        'transit_only',
        'electronic_evisa_only',
        'physical_sticker_or_card_required',
      ])
    )
    .max(10)
    .optional(),
  confirmedValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
  maxRemainingValidityDays: z.number().int().nonnegative().max(36500).nullable().optional(),
  progressiveMode: z.boolean().optional(),
});

export const EvaluateEligibilityBodySchema = z.object({
  citizenshipCode: CountryIso2Schema,
  passportValidity: PassportValiditySchema,
  residenceCode: CountryIso2Schema.nullable().optional(),
  residencePermit: ResidencePermitSchema,
  additionalDocuments: z.array(AdditionalTravelDocumentSchema).max(25).optional(),
  purposeOfTravel: z.literal('short_term_tourism_visitor').optional(),
  plannedStayDays: z.number().int().positive().max(3650).nullable().optional(),
  destinationCodes: z.array(DestCodeSchema).max(300).optional(),
  phaseMode: z
    .enum([
      'phase1_passport_only',
      'phase2_passport_and_residence',
      'phase3_third_country_visas',
      'combined',
    ])
    .optional(),
});

export function createEligibilityRouter(store: VisaGovernanceStore): Router {
  const router = Router();
  const service = new ServerEligibilityService(store);

  router.post('/eligibility/evaluate', async (req, res) => {
    const parsed = EvaluateEligibilityBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid eligibility evaluation payload.',
      });
      return;
    }

    try {
      const response = await service.evaluate(parsed.data);
      res.json(response);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to evaluate travel profile eligibility.';
      const status =
        /Invalid passport code/i.test(message) ? 400 : 500;
      res.status(status).json({ error: message });
    }
  });

  return router;
}
