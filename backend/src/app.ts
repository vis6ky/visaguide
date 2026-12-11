import express from 'express';
import { hasDatabaseConfig } from '../../src/db/index.ts';
import {
  NotificationIntelligenceService,
  PostgresCommercialRepository,
  StagingSessionTokenService,
  StripeTestModeBillingService,
} from './commercial/index.ts';
import { VisaGovernanceStore } from './governance/governanceStore.ts';
import { AdminAuthRateLimiter } from './middleware/authRateLimiter.ts';
import { createCorsMiddleware } from './middleware/cors.ts';
import { errorHandlerMiddleware } from './middleware/errorHandler.ts';
import { securityHeadersMiddleware } from './middleware/securityHeaders.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';
import {
  createCommercialStagingRouter,
  createStripeWebhookRouter,
  type IssuedAccountTokenNotice,
} from './routes/commercialStagingRoutes.ts';
import { createDestinationRouter } from './routes/destinationRoutes.ts';
import { createEligibilityRouter } from './routes/eligibilityRoutes.ts';
import { createHealthRouter } from './routes/healthRoutes.ts';
import { createVisaRouter } from './routes/visaRoutes.ts';

export interface GovernanceAppOptions {
  authRateLimiter?: AdminAuthRateLimiter;
  allowedOrigins?: readonly string[];
  trustProxy?: boolean | number;
  commercial?: {
    repository: PostgresCommercialRepository;
    billingService: StripeTestModeBillingService;
    notificationService?: NotificationIntelligenceService;
    sessionAuth?: StagingSessionTokenService;
    onAccountTokenIssued?: (notice: IssuedAccountTokenNotice) => void | Promise<void>;
  };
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

  const shouldEnableCommercial =
    process.env.COMMERCIAL_STAGING_ENABLED !== 'false' &&
    (process.env.COMMERCIAL_STAGING_ENABLED === 'true' || hasDatabaseConfig(process.env));

  const commercialConfig = options.commercial
    ? {
        ...options.commercial,
        notificationService:
          options.commercial.notificationService ??
          new NotificationIntelligenceService({ repository: options.commercial.repository }),
      }
    : shouldEnableCommercial
      ? (() => {
          const repository = new PostgresCommercialRepository();
          const billingService = new StripeTestModeBillingService({ repository });
          const notificationService = new NotificationIntelligenceService({ repository });
          return {
            repository,
            billingService,
            notificationService,
            sessionAuth: new StagingSessionTokenService(),
            onAccountTokenIssued: undefined,
          };
        })()
      : null;

  if (commercialConfig) {
    app.locals.notificationService = commercialConfig.notificationService;
    store.onRulePublished(async (event) => {
      await commercialConfig.notificationService.recordPublishedRuleChange(event);
    });
  }

  // CRITICAL: Mount raw-body Stripe webhook route BEFORE express.json() strictly on /api/billing/webhooks.
  if (commercialConfig) {
    app.use(
      '/api/billing/webhooks',
      express.raw({ type: 'application/json', limit: '256kb' }),
      createStripeWebhookRouter(commercialConfig.billingService)
    );
  }

  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  const authRateLimiter = options.authRateLimiter ?? new AdminAuthRateLimiter();

  // Strict admin endpoint isolation: reject B2B API keys and commercial user session tokens
  app.use('/api/admin', (req, res, next) => {
    const apiKeyHeader = req.header('x-api-key');
    const authHeader = req.header('authorization') ?? '';
    if (
      apiKeyHeader ||
      authHeader.startsWith('Bearer vg_live_') ||
      authHeader.startsWith('Bearer vg_usr_')
    ) {
      res.status(403).json({
        error: 'Forbidden: Commercial user tokens and B2B API keys cannot access /api/admin/*.',
      });
      return;
    }
    next();
  });

  app.use('/api', createHealthRouter(store));
  app.use('/api', createDestinationRouter(store));
  app.use('/api', createEligibilityRouter(store));
  app.use('/api', createVisaRouter(store));
  app.use(
    '/api/admin',
    createAdminRouter(
      store,
      authRateLimiter,
      commercialConfig?.repository,
      commercialConfig?.notificationService
    )
  );

  if (commercialConfig) {
    app.use(
      '/api',
      createCommercialStagingRouter({
        repo: commercialConfig.repository,
        billingService: commercialConfig.billingService,
        notificationService: commercialConfig.notificationService,
        sessionAuth: commercialConfig.sessionAuth ?? new StagingSessionTokenService(),
        governanceStore: store,
        onAccountTokenIssued: commercialConfig.onAccountTokenIssued,
      })
    );
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandlerMiddleware);

  return app;
}
