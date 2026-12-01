import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { VisaGovernanceStore } from './server/governanceStore.ts';

const PassportCodeParamSchema = z.string().trim().regex(/^[A-Za-z]{2}$/, 'Invalid ISO-2 passport code');
const DestCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}(-[A-Za-z0-9]{2,4})?$/, 'Invalid destination code');

const RefreshBodySchema = z.object({
  passportCode: PassportCodeParamSchema,
  destinationCode: DestCodeParamSchema,
});

const SubmitUpdateBodySchema = z.object({
  passportCode: PassportCodeParamSchema,
  destinationCode: DestCodeParamSchema,
  sourceId: z.string().trim().min(1).max(120),
  proposedCategory: z.enum(['visa_free', 'visa_on_arrival', 'evisa', 'eta', 'visa_required', 'unknown']),
  proposedMaxStayDays: z.number().int().positive().max(3650).nullable(),
  proposedConditions: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  proposedNotes: z.string().trim().max(1000).nullable().default(null),
  evidenceSummary: z.string().trim().min(3).max(1000),
});

const ReviewBodySchema = z.object({
  reviewNotes: z.string().trim().max(1000).optional(),
});

const SourceStatusBodySchema = z.object({
  status: z.enum(['active', 'unavailable', 'rate_limited']),
  reason: z.string().trim().max(500).optional(),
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

export function createGovernanceApp(store: VisaGovernanceStore = new VisaGovernanceStore()) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // Simple in-memory IP rate limiter for /api/visa/refresh (max 20 checks / min)
  const ipWindow = new Map<string, { count: number; resetAt: number }>();

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    const actor = store.verifySessionToken(req.headers.authorization);
    if (!actor) {
      res.status(401).json({ error: 'Administrator authentication required.' });
      return;
    }
    res.locals.adminActor = actor;
    next();
  };

  app.get('/api/health', (_req, res) => {
    const state = store.loadState();
    res.json({
      status: 'ok',
      datasetVersion: state.manifest.currentVersion,
      sourceCount: state.sources.length,
    });
  });

  app.get('/api/passports/:code', (req, res) => {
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

  app.get('/api/visa/coverage', (_req, res) => {
    res.json(store.getIndexSummary());
  });

  app.get('/api/visa/sources', (_req, res) => {
    const state = store.loadState();
    res.json({
      schemaVersion: '1.0',
      generatedAt: state.manifest.lastScheduledCheckAt ?? new Date().toISOString(),
      sources: state.sources,
    });
  });

  app.get('/api/visa/rule-state/:passportCode/:destinationCode', (req, res) => {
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
    const rule = bundle.rules.find((r) => r.destinationCode === dCode) ?? null;
    const state = store.loadState();
    const pendingUpdate =
      state.manifest.pendingUpdates.find(
        (u) =>
          u.passportCode === pCode &&
          u.destinationCode === dCode &&
          u.status === 'pending_validation'
      ) ?? null;
    const history = state.manifest.auditHistory
      .filter(
        (h) =>
          (h.passportCode === pCode && h.destinationCode === dCode) ||
          (!h.passportCode && !h.destinationCode)
      )
      .slice(0, 15);

    res.json({
      datasetVersion: state.manifest.currentVersion,
      rule,
      pendingUpdate,
      history,
    });
  });

  app.post('/api/visa/refresh', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    const now = Date.now();
    const bucket = ipWindow.get(clientIp);
    if (!bucket || bucket.resetAt < now) {
      ipWindow.set(clientIp, { count: 1, resetAt: now + 60_000 });
    } else if (bucket.count >= 20) {
      res.status(429).json({
        status: 'rate_limited',
        message: 'Too many refresh checks from this client. Please retry shortly.',
      });
      return;
    } else {
      bucket.count += 1;
    }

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
  });

  // --- Admin Auth & Governance Routes ---
  app.get('/api/admin/auth/status', (_req, res) => {
    const status = store.getAuthStatus();
    res.json({
      configured: status.envConfigured || status.claimed,
      requiresFirstRunClaim: !status.envConfigured && !status.claimed,
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    const parsed = AuthBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Passcode must be at least 8 characters.' });
      return;
    }
    try {
      const session = store.claimFirstAdminPasscode(parsed.data.passcode);
      res.json(session);
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Admin setup already completed.',
      });
    }
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const parsed = AuthBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credentials payload.' });
      return;
    }
    const session = store.loginAdmin(parsed.data.passcode);
    if (!session) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }
    res.json(session);
  });

  app.get('/api/admin/governance', requireAdmin, (_req, res) => {
    const state = store.loadState();
    res.json({
      manifest: state.manifest,
      sources: state.sources,
      overrideCount: Object.keys(state.ruleOverrides).length,
      overrides: Object.values(state.ruleOverrides),
    });
  });

  app.post('/api/admin/updates', requireAdmin, (req, res) => {
    const parsed = SubmitUpdateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update submission payload.' });
      return;
    }
    try {
      const update = store.submitCandidateUpdate(String(res.locals.adminActor), parsed.data);
      res.status(201).json(update);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to submit update.',
      });
    }
  });

  app.post('/api/admin/updates/:id/approve', requireAdmin, (req, res) => {
    const parsed = ReviewBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid review payload.' });
      return;
    }
    try {
      const result = store.approvePendingUpdate(
        String(req.params.id),
        String(res.locals.adminActor),
        parsed.data.reviewNotes
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Approval rejected.',
      });
    }
  });

  app.post('/api/admin/updates/:id/reject', requireAdmin, (req, res) => {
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

  app.post('/api/admin/sources/:sourceId/status', requireAdmin, (req, res) => {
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

  app.post('/api/admin/rules/reverify', requireAdmin, (req, res) => {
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

  app.post('/api/admin/versions/rollback', requireAdmin, (req, res) => {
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

  return app;
}

async function startServer() {
  const app = createGovernanceApp();
  const port = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Global Visa Eligibility server listening on http://0.0.0.0:${port}`);
  });
}

const isMainEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  void startServer();
}
