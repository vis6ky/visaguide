import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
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

export function createAdminRouter(
  store: VisaGovernanceStore,
  authRateLimiter: AdminAuthRateLimiter = new AdminAuthRateLimiter()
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

  router.post('/updates/:id/approve', requireAdmin, (req, res) => {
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
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Approval rejected.',
      });
    }
  });

  router.post('/updates/:id/publish', requireAdmin, (req, res) => {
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

  return router;
}
