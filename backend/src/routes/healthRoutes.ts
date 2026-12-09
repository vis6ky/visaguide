import { Router } from 'express';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';

export function createHealthRouter(store: VisaGovernanceStore): Router {
  const router = Router();
  const startedAt = Date.now();

  router.get('/health', (_req, res) => {
    const state = store.loadState();
    const sourcesBaselined = state.sources.filter((s) =>
      Boolean(s.contentHash && s.normalizedContentHash)
    ).length;

    res.json({
      status: 'ok',
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      datasetVersion: state.manifest.currentVersion,
      sourceCount: state.sources.length,
      sourcesBaselined,
      lastScheduledCheckAt: state.manifest.lastScheduledCheckAt ?? null,
      nextScheduledCheckAt: state.manifest.nextScheduledCheckAt ?? null,
      lastSuccessfulRefreshAt: state.manifest.lastSuccessfulRefreshAt ?? null,
      schedulerRuntimeStatus:
        state.manifest.schedulerRuntimeStatus ?? 'manual_or_external_cron_required',
      lastMonitorReport: state.manifest.lastMonitorReport ?? null,
    });
  });

  return router;
}
