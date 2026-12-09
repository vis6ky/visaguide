import { Router } from 'express';
import { z } from 'zod';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';
import { IpRateLimiter } from '../middleware/rateLimiter.ts';

const PassportCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Invalid ISO-2 passport code');

const DestCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}(-[A-Za-z0-9]{2,4})?$/, 'Invalid destination code');

const GovernanceLayerSchema = z.enum(['passport', 'residence', 'third_country_visa']);

const RefreshBodySchema = z.object({
  passportCode: PassportCodeParamSchema,
  destinationCode: DestCodeParamSchema,
});

export function createVisaRouter(store: VisaGovernanceStore): Router {
  const router = Router();
  const refreshRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 20 });

  router.get('/passports/:code', (req, res) => {
    const parsed = PassportCodeParamSchema.safeParse(req.params.code);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid passport code.' });
      return;
    }
    const bundle = store.getPassportBundleWithOverrides(parsed.data.toUpperCase());
    if (!bundle) {
      res.status(404).json({ error: 'Passport bundle not found.' });
      return;
    }
    res.json(bundle);
  });

  router.get('/visa/residence', (_req, res) => {
    res.json(store.getResidenceBundleWithOverrides());
  });

  router.get('/visa/documents', (_req, res) => {
    res.json(store.getDocumentBundleWithOverrides());
  });

  router.get('/visa/coverage', (_req, res) => {
    res.json({
      ...store.getIndexSummary(),
      dashboard: store.getCoverageDashboard(),
    });
  });

  router.get('/visa/sources', (_req, res) => {
    const state = store.loadState();
    res.json({
      schemaVersion: '1.0',
      generatedAt: state.manifest.lastScheduledCheckAt ?? new Date().toISOString(),
      sources: state.sources,
    });
  });

  router.get('/visa/alerts', (_req, res) => {
    const alerts = store.computeMonitoringAlerts();
    res.json({
      generatedAt: new Date().toISOString(),
      totalAlerts: alerts.length,
      alerts: alerts.slice(0, 100),
    });
  });

  router.get('/visa/rule-inspector', (req, res) => {
    const layerCheck = GovernanceLayerSchema.safeParse(req.query.layer ?? 'passport');
    const destCheck = DestCodeParamSchema.safeParse(req.query.destinationCode);
    if (!layerCheck.success || !destCheck.success) {
      res.status(400).json({ error: 'Invalid layer or destinationCode.' });
      return;
    }
    const rawPassport =
      typeof req.query.passportCode === 'string' ? req.query.passportCode : null;
    if (
      layerCheck.data === 'passport' &&
      (!rawPassport || !PassportCodeParamSchema.safeParse(rawPassport).success)
    ) {
      res.status(400).json({
        error: 'Valid passportCode is required for passport layer inspection.',
      });
      return;
    }
    try {
      const inspected = store.getRuleStateForInspector({
        layer: layerCheck.data,
        passportCode: rawPassport,
        issuingJurisdiction:
          typeof req.query.issuingJurisdiction === 'string'
            ? req.query.issuingJurisdiction
            : null,
        destinationCode: destCheck.data,
        ruleId: typeof req.query.ruleId === 'string' ? req.query.ruleId : null,
      });
      res.json(inspected);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to inspect rule.',
      });
    }
  });

  router.get('/visa/rule-state/:passportCode/:destinationCode', (req, res) => {
    const pCheck = PassportCodeParamSchema.safeParse(req.params.passportCode);
    const dCheck = DestCodeParamSchema.safeParse(req.params.destinationCode);
    if (!pCheck.success || !dCheck.success) {
      res.status(400).json({ error: 'Invalid passport or destination code.' });
      return;
    }
    const pCode = pCheck.data.toUpperCase();
    const dCode = dCheck.data.toUpperCase();
    const bundle = store.getPassportBundleWithOverrides(pCode);
    if (!bundle) {
      res.status(404).json({ error: 'Passport bundle not found.' });
      return;
    }
    const inspected = store.getRuleStateForInspector({
      layer: 'passport',
      passportCode: pCode,
      destinationCode: dCode,
    });
    res.json({
      datasetVersion: inspected.datasetVersion,
      rule: inspected.rule,
      pendingUpdate: inspected.pendingUpdate,
      history: inspected.history,
      ruleVersions: inspected.ruleVersions,
    });
  });

  router.post(
    '/visa/refresh',
    (req, res, next) => refreshRateLimiter.middleware(req, res, next),
    async (req, res) => {
      const parsed = RefreshBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid refresh request payload.' });
        return;
      }

      try {
        const outcome = await store.checkAndQueueSourceRefresh({
          passportCode: parsed.data.passportCode,
          destinationCode: parsed.data.destinationCode,
        });
        res.json(outcome);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to refresh rule.',
        });
      }
    }
  );

  return router;
}
