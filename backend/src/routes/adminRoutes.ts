import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AffiliateProductCategory } from '@visaguide/shared-types';
import {
  CommercialAccessError,
  CommercialNotFoundError,
  CommercialValidationError,
  type NotificationIntelligenceService,
  type PostgresCommercialRepository,
} from '../commercial/index.ts';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';
import { AdminAuthRateLimiter } from '../middleware/authRateLimiter.ts';

const PassportCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Invalid ISO-2 passport code');

const DestCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}(-[A-Za-z0-9]{2,4})?$/, 'Invalid destination code');

const GovernanceLayerSchema = z.enum(['passport', 'residence', 'third_country_visa']);

const ProposedCategorySchema = z.enum([
  'visa_free',
  'visa_on_arrival',
  'evisa',
  'eta',
  'visa_required',
  'no_admission',
  'unknown',
]);

const ResidencePermitTypeSchema = z.enum([
  'ordinary_residence',
  'permanent_residence',
  'gcc_residence',
  'eu_residence',
  'specific_qualifying',
]);

const ResidenceStatusCategorySchema = z.enum([
  'standard',
  'skilled_professional',
  'golden_long_term',
  'investor_executive',
]);

const AdditionalDocCategorySchema = z.enum([
  'us_visa',
  'uk_visa',
  'schengen_visa',
  'canadian_visa',
  'australian_visa',
  'national_visa',
  'additional_residence_permit',
]);

const DocumentEntryAllowanceSchema = z.enum(['single', 'double', 'multiple']);

const SubmitUpdateBodySchema = z.object({
  layer: GovernanceLayerSchema.optional(),
  ruleId: z.string().trim().max(120).nullable().optional(),
  passportCode: PassportCodeParamSchema.nullable().optional(),
  issuingJurisdiction: z.string().trim().max(8).nullable().optional(),
  destinationCode: DestCodeParamSchema,
  sourceId: z.string().trim().min(1).max(120),
  proposedCategory: ProposedCategorySchema,
  proposedMaxStayDays: z.number().int().positive().max(3650).nullable(),
  proposedConditions: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  proposedNotes: z.string().trim().max(1000).nullable().default(null),
  evidenceSummary: z.string().trim().min(3).max(1000),
  initialStatus: z.enum(['detected', 'pending_validation', 'pending_review']).optional(),
  acceptedPermitTypes: z.array(ResidencePermitTypeSchema).max(10).optional(),
  requiredStatusCategories: z.array(ResidenceStatusCategorySchema).max(6).nullable().optional(),
  recognizedResidenceCategory: z.string().trim().max(200).nullable().optional(),
  minPermitValidityDays: z.number().int().nonnegative().max(3650).nullable().optional(),
  minPermitValidityNotes: z.string().trim().max(500).nullable().optional(),
  acceptedDocumentCategories: z.array(AdditionalDocCategorySchema).max(10).optional(),
  acceptedIssuingJurisdictions: z.array(PassportCodeParamSchema).max(40).optional(),
  recognizedDocumentCategory: z.string().trim().max(200).nullable().optional(),
  requiredEntryAllowances: z.array(DocumentEntryAllowanceSchema).max(4).nullable().optional(),
  requiresPreviouslyUsed: z.boolean().optional(),
  disallowsTransitOnly: z.boolean().optional(),
  requiresPhysicalDocument: z.boolean().optional(),
  minDocumentValidityDays: z.number().int().nonnegative().max(3650).nullable().optional(),
  minDocumentValidityNotes: z.string().trim().max(500).nullable().optional(),
  requiredResidenceJurisdictions: z.array(PassportCodeParamSchema).max(40).nullable().optional(),
  citizenshipScope: z.enum(['all_except_excluded', 'listed_only']).optional(),
  applicableCitizenships: z.array(PassportCodeParamSchema).max(250).nullable().optional(),
  excludedCitizenships: z.array(PassportCodeParamSchema).max(250).nullable().optional(),
});

const ImpactPreviewBodySchema = z.object({
  layer: GovernanceLayerSchema.optional(),
  ruleId: z.string().trim().max(120).nullable().optional(),
  passportCode: PassportCodeParamSchema.nullable().optional(),
  issuingJurisdiction: z.string().trim().max(8).nullable().optional(),
  destinationCode: DestCodeParamSchema,
  proposedCategory: ProposedCategorySchema,
  proposedMaxStayDays: z.number().int().positive().max(3650).nullable(),
});

const TransitionBodySchema = z.object({
  status: z.enum(['pending_review', 'under_verification', 'deferred']),
  notes: z.string().trim().max(1000).optional(),
});

const ReviewBodySchema = z.object({
  reviewNotes: z.string().trim().max(1000).optional(),
  publishNow: z.boolean().optional(),
});

const SourceRegisterBodySchema = z.object({
  sourceId: z.string().trim().min(3).max(100).regex(/^[a-zA-Z0-9_-]+$/),
  authorityName: z.string().trim().min(2).max(200),
  countryOrJurisdiction: z.string().trim().min(2).max(10),
  sourceCategory: z.enum([
    'immigration_authority',
    'foreign_ministry',
    'embassy_consulate',
    'border_authority',
    'intergovernmental',
    'designated_portal',
    'reference_dataset',
  ]),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  sourceType: z.enum([
    'official_gov',
    'official_embassy',
    'intergovernmental',
    'gov_advisory',
    'designated_provider',
    'secondary_source',
    'mit_open_dataset',
  ]),
  url: z.string().trim().url().max(500),
  sourceLanguage: z.string().trim().min(2).max(24).optional(),
  supportedLayers: z.array(GovernanceLayerSchema).min(1).max(3).optional(),
  associatedDestinations: z.array(DestCodeParamSchema).max(250).optional(),
  license: z.string().trim().max(200).optional(),
  updateFrequency: z.enum(['daily', 'weekly', 'monthly']).optional(),
  knownAccessRestrictions: z.string().trim().max(200).nullable().optional(),
  verificationNotes: z.string().trim().max(500).nullable().optional(),
});

const SourceStatusBodySchema = z.object({
  status: z.enum(['active', 'unavailable', 'rate_limited']),
  reason: z.string().trim().max(500).optional(),
});

const MonitorRunBodySchema = z.object({
  cadence: z.enum(['daily', 'weekly', 'monthly', 'all']).default('daily'),
  limit: z.number().int().min(1).max(50).default(10),
});

const ReverifyBodySchema = z.object({
  passportCode: PassportCodeParamSchema,
  destinationCode: DestCodeParamSchema,
  reason: z.string().trim().max(500).optional(),
});

const RollbackBodySchema = z.object({
  versionId: z.string().trim().min(1).max(40),
});

const AuthBodySchema = z.object({
  passcode: z.string().min(1).max(200),
});

const ClaimBodySchema = z.object({
  passcode: z.string().min(1).max(200),
  bootstrapSecret: z.string().min(1).max(300).optional(),
});

const AffiliateCategoryInputSchema = z
  .enum([
    'evisa_service',
    'travel_insurance',
    'flights',
    'hotels',
    'esim',
    'airport_transfer',
    'airport_transfers',
    'activities',
  ])
  .transform(
    (val): AffiliateProductCategory =>
      val === 'airport_transfers' ? 'airport_transfer' : val
  );

const AffiliateApprovalStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'approved',
  'active',
  'paused',
  'suspended',
  'rejected',
  'terminated',
]);

const AffiliatePartnerCreateBodySchema = z.object({
  partnerId: z.string().trim().min(2).max(64),
  partnerName: z.string().trim().min(2).max(120),
  productCategory: AffiliateCategoryInputSchema,
  approvalStatus: AffiliateApprovalStatusSchema.optional(),
  permittedProducts: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
  affiliateUrlTemplate: z.string().trim().url().max(600),
  trackingParams: z.record(z.string(), z.string()).optional(),
  disclosureText: z.string().trim().min(10).max(400),
  geoAvailability: z.array(DestCodeParamSchema).max(250).optional(),
  approvedDestinationMarkets: z.array(DestCodeParamSchema).max(250).optional(),
  supportedCurrencies: z.array(z.string().trim().length(3)).max(30).optional(),
  commissionRateInfo: z.string().trim().max(200).nullable().optional(),
  commissionModel: z.string().trim().max(120).nullable().optional(),
  attributionWindowDays: z.number().int().min(1).max(365).nullable().optional(),
  trackingRequirements: z.string().trim().max(500).nullable().optional(),
  affiliateNetwork: z.string().trim().max(80).nullable().optional(),
  websiteUrl: z.string().trim().url().max(400).nullable().optional(),
  affiliateProgramUrl: z.string().trim().url().max(400).nullable().optional(),
  approvedDomains: z.array(z.string().trim().min(3).max(200)).max(20).optional(),
  isActive: z.boolean().optional(),
  isTestPartner: z.boolean().optional(),
});

const AffiliatePartnerUpdateBodySchema = AffiliatePartnerCreateBodySchema.omit({
  partnerId: true,
}).partial();

const AffiliateCredentialsBodySchema = z.object({
  keyLabel: z.string().trim().min(1).max(80).default('default'),
  webhookSecret: z.string().trim().min(8).max(400).nullable().optional(),
  apiKey: z.string().trim().min(4).max(400).nullable().optional(),
});

const AffiliateCampaignCreateBodySchema = z.object({
  partnerId: z.string().trim().min(2).max(64),
  campaignName: z.string().trim().min(2).max(120),
  productCategory: AffiliateCategoryInputSchema.optional(),
  destinationMarkets: z.array(DestCodeParamSchema).max(250).optional(),
  status: z.enum(['draft', 'active', 'paused', 'archived']).optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const AffiliateCampaignUpdateBodySchema = AffiliateCampaignCreateBodySchema.omit({
  partnerId: true,
}).partial();

const AffiliateLinkCreateBodySchema = z.object({
  partnerId: z.string().trim().min(2).max(64),
  campaignId: z.string().uuid().nullable().optional(),
  linkLabel: z.string().trim().min(2).max(120),
  productCategory: AffiliateCategoryInputSchema.optional(),
  targetUrlTemplate: z.string().trim().url().max(600),
  destinationCodes: z.array(DestCodeParamSchema).max(250).optional(),
  trackingParams: z.record(z.string(), z.string()).optional(),
  status: z.enum(['active', 'paused', 'expired', 'revoked']).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

const AffiliateLinkUpdateBodySchema = AffiliateLinkCreateBodySchema.omit({
  partnerId: true,
  campaignId: true,
}).partial();

function handleAffiliateAdminError(res: Response, err: unknown): void {
  if (err instanceof CommercialValidationError || err instanceof z.ZodError) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid affiliate administration payload.',
    });
    return;
  }
  if (err instanceof CommercialNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof CommercialAccessError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error('[AdminAffiliateRoutes] Unexpected error:', err);
  res.status(500).json({ error: 'Affiliate administration operation failed.' });
}

export function createAdminRouter(
  store: VisaGovernanceStore,
  authRateLimiter: AdminAuthRateLimiter = new AdminAuthRateLimiter(),
  commercialRepo?: PostgresCommercialRepository,
  notificationService?: NotificationIntelligenceService
): Router {
  const router = Router();

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    const actor = store.verifySessionToken(req.headers.authorization);
    if (!actor) {
      res.status(401).json({ error: 'Administrator authentication required.' });
      return;
    }
    res.locals.adminActor = actor;
    next();
  };

  router.get('/auth/status', (_req, res) => {
    const status = store.getAuthStatus();
    res.json({
      configured: status.envConfigured || status.claimed,
      requiresFirstRunClaim: status.requiresFirstRunClaim,
      productionMode: status.productionMode,
      adminSetupDisabled: status.adminSetupDisabled,
    });
  });

  router.post('/auth/claim', (req, res) => {
    const clientIp = req.ip || 'unknown';
    const rateCheck = authRateLimiter.checkClaimAllowed(clientIp);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many authentication attempts. Please try again later.',
      });
      return;
    }

    const parsed = ClaimBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Passcode must be at least 8 characters.' });
      return;
    }
    try {
      const session = store.claimFirstAdminPasscode(
        parsed.data.passcode,
        parsed.data.bootstrapSecret
      );
      res.json(session);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Administrator setup unavailable.';
      if (message.includes('at least 8 characters')) {
        res.status(400).json({ error: 'Passcode must be at least 8 characters.' });
        return;
      }
      res.status(403).json({
        error: store.isProductionMode()
          ? 'Public first-run administrator claiming is disabled in production.'
          : message,
      });
    }
  });

  router.post('/auth/login', (req, res) => {
    const clientIp = req.ip || 'unknown';
    const preCheck = authRateLimiter.checkLoginAllowed(clientIp, 'admin');
    if (!preCheck.allowed) {
      res.setHeader('Retry-After', String(preCheck.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many authentication attempts. Please try again later.',
      });
      return;
    }

    const parsed = AuthBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const fail = authRateLimiter.recordLoginFailure(clientIp, 'admin');
      if (fail.lockedOut) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many authentication attempts. Please try again later.',
        });
        return;
      }
      res.status(400).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const session = store.loginAdmin(parsed.data.passcode);
    if (!session) {
      const fail = authRateLimiter.recordLoginFailure(clientIp, 'admin');
      if (fail.lockedOut) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many authentication attempts. Please try again later.',
        });
        return;
      }
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    authRateLimiter.recordLoginSuccess(clientIp, 'admin');
    res.json(session);
  });

  router.post('/auth/logout', requireAdmin, (req, res) => {
    store.revokeSessionToken(req.headers.authorization);
    res.json({ ok: true });
  });

  router.get('/governance', requireAdmin, (_req, res) => {
    const state = store.loadState();
    const dashboard = store.getCoverageDashboard();
    const alerts = store.computeMonitoringAlerts();
    const residenceOverrides = Object.values(state.residenceOverrides ?? {});
    const documentOverrides = Object.values(state.documentOverrides ?? {});
    res.json({
      manifest: state.manifest,
      sources: state.sources,
      overrideCount: Object.keys(state.ruleOverrides).length,
      overrides: Object.values(state.ruleOverrides),
      residenceOverrideCount: residenceOverrides.length,
      residenceOverrides,
      documentOverrideCount: documentOverrides.length,
      documentOverrides,
      dashboard,
      alerts: alerts.slice(0, 120),
      ruleVersionHistory: store.getRuleVersionHistory().slice(0, 100),
    });
  });

  router.get('/coverage', requireAdmin, (_req, res) => {
    res.json(store.getCoverageDashboard());
  });

  router.get('/alerts', requireAdmin, (_req, res) => {
    const alerts = store.computeMonitoringAlerts();
    res.json({ totalAlerts: alerts.length, alerts });
  });

  router.post('/sources', requireAdmin, (req, res) => {
    const parsed = SourceRegisterBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid official source registration payload.' });
      return;
    }
    try {
      const created = store.registerOfficialSource(
        String(res.locals.adminActor),
        parsed.data
      );
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to register source.',
      });
    }
  });

  router.post('/sources/:sourceId/check', requireAdmin, async (req, res) => {
    try {
      const result = await store.monitorSourceById({
        sourceId: String(req.params.sourceId),
        cooldownMs: 0,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Source verification failed.',
      });
    }
  });

  router.post('/monitor/run', requireAdmin, async (req, res) => {
    const parsed = MonitorRunBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid scheduled monitor run payload.' });
      return;
    }
    try {
      const report = await store.runScheduledBatch(
        parsed.data.cadence,
        parsed.data.limit,
        {
          respectBackoff: true,
          cooldownMs: 0,
        }
      );
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Monitoring batch failed.',
      });
    }
  });

  router.post('/impact-preview', requireAdmin, (req, res) => {
    const parsed = ImpactPreviewBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid impact preview payload.' });
      return;
    }
    try {
      const impact = store.previewDraftImpact(parsed.data);
      res.json(impact);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to calculate impact.',
      });
    }
  });

  router.get('/updates/:id/impact', requireAdmin, (req, res) => {
    try {
      const impact = store.calculateUpdateImpact(String(req.params.id));
      res.json(impact);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Update not found.',
      });
    }
  });

  router.post('/updates', requireAdmin, (req, res) => {
    const parsed = SubmitUpdateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update submission payload.' });
      return;
    }
    try {
      const update = store.submitCandidateUpdate(
        String(res.locals.adminActor),
        parsed.data
      );
      res.status(201).json(update);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to submit update.',
      });
    }
  });

  router.post('/updates/:id/transition', requireAdmin, (req, res) => {
    const parsed = TransitionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status transition payload.' });
      return;
    }
    try {
      const updated = store.transitionUpdateStatus(
        String(req.params.id),
        parsed.data.status,
        String(res.locals.adminActor),
        parsed.data.notes
      );
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Workflow transition failed.',
      });
    }
  });

  router.post('/updates/:id/approve', requireAdmin, async (req, res) => {
    const parsed = ReviewBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid review payload.' });
      return;
    }
    try {
      const result = store.approvePendingUpdate(
        String(req.params.id),
        String(res.locals.adminActor),
        parsed.data.reviewNotes,
        { publishNow: parsed.data.publishNow ?? true }
      );
      await store.waitForPublishListeners();
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Approval rejected.',
      });
    }
  });

  router.post('/updates/:id/publish', requireAdmin, async (req, res) => {
    const parsed = ReviewBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid publish payload.' });
      return;
    }
    try {
      const result = store.publishPendingUpdate(
        String(req.params.id),
        String(res.locals.adminActor),
        parsed.data.reviewNotes
      );
      await store.waitForPublishListeners();
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Publication failed.',
      });
    }
  });

  router.post('/updates/:id/reject', requireAdmin, (req, res) => {
    const parsed = ReviewBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid review payload.' });
      return;
    }
    try {
      const result = store.rejectPendingUpdate(
        String(req.params.id),
        String(res.locals.adminActor),
        parsed.data.reviewNotes ?? 'Rejected by administrator.'
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Rejection failed.',
      });
    }
  });

  router.post('/sources/:sourceId/status', requireAdmin, (req, res) => {
    const parsed = SourceStatusBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid source status payload.' });
      return;
    }
    try {
      const result = store.setSourceStatus(
        String(req.params.sourceId),
        parsed.data.status,
        String(res.locals.adminActor),
        parsed.data.reason
      );
      res.json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Source not found.',
      });
    }
  });

  router.post('/rules/reverify', requireAdmin, (req, res) => {
    const parsed = ReverifyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid re-verification request.' });
      return;
    }
    const entry = store.requestReverification(
      parsed.data.passportCode,
      parsed.data.destinationCode,
      String(res.locals.adminActor),
      parsed.data.reason
    );
    res.status(201).json(entry);
  });

  router.get('/rules/:ruleId/versions', requireAdmin, (req, res) => {
    const versions = store.getRuleVersionHistory(String(req.params.ruleId));
    res.json({ ruleId: req.params.ruleId, versions });
  });

  router.get('/rules/:ruleId/compare', requireAdmin, (req, res) => {
    const fromVersionId = String(req.query.from ?? '').trim();
    const toVersionId = String(req.query.to ?? '').trim();
    if (!fromVersionId || !toVersionId) {
      res.status(400).json({
        error: 'Query parameters "from" and "to" are required.',
      });
      return;
    }
    try {
      const diff = store.compareRuleVersions(
        String(req.params.ruleId),
        fromVersionId,
        toVersionId
      );
      res.json(diff);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Version comparison failed.',
      });
    }
  });

  router.post('/versions/rollback', requireAdmin, (req, res) => {
    const parsed = RollbackBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid versionId.' });
      return;
    }
    try {
      const snapshot = store.rollbackToVersion(
        parsed.data.versionId,
        String(res.locals.adminActor)
      );
      res.json(snapshot);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Snapshot not found.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Commercial Phase 4: Admin-Only Affiliate Registry, Campaigns, Links & Revenue
  // ---------------------------------------------------------------------------

  const requireCommercialRepo = (res: Response): PostgresCommercialRepository | null => {
    if (!commercialRepo) {
      res.status(503).json({
        error: 'Commercial PostgreSQL affiliate repository is not configured in this runtime.',
      });
      return null;
    }
    return commercialRepo;
  };

  router.get('/affiliate/partners', requireAdmin, async (_req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const [partners, credentialSummaries] = await Promise.all([
        repo.listAffiliatePartners({ includeUnapproved: true }),
        repo.listAffiliatePartnerCredentialSummaries(),
      ]);
      res.json({ partners, credentialSummaries });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post('/affiliate/partners', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliatePartnerCreateBodySchema.parse(req.body);
      const partner = await repo.registerAffiliatePartner(body, String(res.locals.adminActor));
      res.status(201).json({ partner });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.patch('/affiliate/partners/:partnerId', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliatePartnerUpdateBodySchema.parse(req.body);
      const partner = await repo.updateAffiliatePartner(
        String(req.params.partnerId),
        body,
        String(res.locals.adminActor)
      );
      res.json({ partner });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post('/affiliate/partners/:partnerId/credentials', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliateCredentialsBodySchema.parse(req.body);
      const credentialSummary = await repo.upsertAffiliatePartnerCredentials(
        String(req.params.partnerId),
        body,
        String(res.locals.adminActor)
      );
      res.json({ credentialSummary });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.get('/affiliate/campaigns', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const partnerId = typeof req.query.partnerId === 'string' ? req.query.partnerId : undefined;
      const campaigns = await repo.listAffiliateCampaigns(partnerId);
      res.json({ campaigns });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post('/affiliate/campaigns', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliateCampaignCreateBodySchema.parse(req.body);
      const campaign = await repo.createAffiliateCampaign(body, String(res.locals.adminActor));
      res.status(201).json({ campaign });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.patch('/affiliate/campaigns/:campaignId', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliateCampaignUpdateBodySchema.parse(req.body);
      const campaign = await repo.updateAffiliateCampaign(
        String(req.params.campaignId),
        body,
        String(res.locals.adminActor)
      );
      res.json({ campaign });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.get('/affiliate/links', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const partnerId = typeof req.query.partnerId === 'string' ? req.query.partnerId : undefined;
      const links = await repo.listAffiliateLinks(partnerId);
      res.json({ links });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post('/affiliate/links', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliateLinkCreateBodySchema.parse(req.body);
      const link = await repo.createAffiliateLink(body, String(res.locals.adminActor));
      res.status(201).json({ link });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.patch('/affiliate/links/:linkId', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const body = AffiliateLinkUpdateBodySchema.parse(req.body);
      const link = await repo.updateAffiliateLink(
        String(req.params.linkId),
        body,
        String(res.locals.adminActor)
      );
      res.json({ link });
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.get('/affiliate/reports', requireAdmin, async (req, res) => {
    const repo = requireCommercialRepo(res);
    if (!repo) return;
    try {
      const dateFrom =
        typeof req.query.dateFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateFrom)
          ? req.query.dateFrom
          : null;
      const dateTo =
        typeof req.query.dateTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateTo)
          ? req.query.dateTo
          : null;
      const report = await repo.getAffiliateReportingSummary({ dateFrom, dateTo });
      res.json(report);
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Commercial Phase 5: Admin-Only Notification Reporting, Job Run & Retry
  // ---------------------------------------------------------------------------

  const requireNotificationService = (
    res: Response
  ): NotificationIntelligenceService | null => {
    if (!notificationService) {
      res.status(503).json({
        error: 'Commercial Phase 5 notification service is not configured in this runtime.',
      });
      return null;
    }
    return notificationService;
  };

  router.get('/notifications/reports', requireAdmin, async (_req, res) => {
    const svc = requireNotificationService(res);
    if (!svc) return;
    try {
      const report = await svc.getAdminNotificationReport();
      res.json(report);
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post('/notifications/jobs/run', requireAdmin, async (req, res) => {
    const svc = requireNotificationService(res);
    if (!svc) return;
    try {
      const body = z
        .object({
          evaluationTimestamp: z.string().datetime().optional(),
        })
        .parse(req.body ?? {});
      const now = body.evaluationTimestamp ? new Date(body.evaluationTimestamp) : undefined;
      const result = await svc.runIntelligenceCycle({ now });
      res.json(result);
    } catch (err) {
      handleAffiliateAdminError(res, err);
    }
  });

  router.post(
    '/notifications/deliveries/:deliveryId/retry',
    requireAdmin,
    async (req, res) => {
      const svc = requireNotificationService(res);
      if (!svc) return;
      try {
        const delivery = await svc.retryDeliveryById(
          String(req.params.deliveryId),
          String(res.locals.adminActor)
        );
        res.json({ delivery });
      } catch (err) {
        handleAffiliateAdminError(res, err);
      }
    }
  );

  return router;
}
