import express from 'express';
import { VisaGovernanceStore } from './governance/governanceStore.ts';
import { AdminAuthRateLimiter } from './middleware/authRateLimiter.ts';
import { createCorsMiddleware } from './middleware/cors.ts';
import { errorHandlerMiddleware } from './middleware/errorHandler.ts';
import { securityHeadersMiddleware } from './middleware/securityHeaders.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';
import { createDestinationRouter } from './routes/destinationRoutes.ts';
import { createEligibilityRouter } from './routes/eligibilityRoutes.ts';
import { createHealthRouter } from './routes/healthRoutes.ts';
import { createVisaRouter } from './routes/visaRoutes.ts';

export interface GovernanceAppOptions {
  authRateLimiter?: AdminAuthRateLimiter;
  allowedOrigins?: readonly string[];
  trustProxy?: boolean | number;
}

export function createGovernanceApp(
  store: VisaGovernanceStore = new VisaGovernanceStore(),
  options: GovernanceAppOptions = {}
) {
  const app = express();
  app.disable('x-powered-by');

  const trustProxy =
    options.trustProxy ?? (process.env.TRUST_PROXY === 'true' ? 1 : false);
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  app.use(securityHeadersMiddleware);
  app.use(
    createCorsMiddleware({
      allowedOrigins: options.allowedOrigins,
    })
  );
  app.use(express.json({ limit: '256kb' }));

  const authRateLimiter = options.authRateLimiter ?? new AdminAuthRateLimiter();

  app.use('/api', createHealthRouter(store));
  app.use('/api', createDestinationRouter(store));
  app.use('/api', createEligibilityRouter(store));
  app.use('/api', createVisaRouter(store));
  app.use('/api/admin', createAdminRouter(store, authRateLimiter));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandlerMiddleware);

  return app;
}
