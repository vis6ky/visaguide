import { Router } from 'express';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';

export function createDestinationRouter(store: VisaGovernanceStore): Router {
  const router = Router();

  router.get('/destinations', (_req, res) => {
    const catalog = store.getDestinationCatalog();
    const state = store.loadState();
    const totalDestinations = catalog.filter((c) => c.countryCode !== 'AQ').length;
    const supportedPassports = catalog.filter(
      (c) => c.countryCode !== 'AQ' && c.isSelectablePassport
    ).length;

    res.json({
      totalDestinations,
      supportedPassports,
      datasetVersion: state.manifest.currentVersion,
      catalog,
    });
  });

  return router;
}
