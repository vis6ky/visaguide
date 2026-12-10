import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { SUBSCRIPTION_PLAN_CATALOG } from '@visaguide/shared-types';
import { adminAuth } from '../../../src/lib/firebase-admin.ts';
import {
  CommercialAccessError,
  CommercialNotFoundError,
  CommercialValidationError,
  type PostgresCommercialRepository,
  type StagingSessionTokenService,
  type StripeTestModeBillingService,
} from '../commercial/index.ts';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';
import { IpRateLimiter } from '../middleware/rateLimiter.ts';
import { ServerEligibilityService } from '../services/eligibilityService.ts';
import { EvaluateEligibilityBodySchema } from './eligibilityRoutes.ts';

export interface CommercialAuthenticatedRequest extends Request {
  commercialAuth?: {
    userId: string;
    email: string;
    role: 'user' | 'b2b_customer';
  };
}

function handleCommercialError(res: Response, err: unknown): void {
  if (err instanceof CommercialValidationError || err instanceof z.ZodError) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid commercial request payload.',
    });
    return;
  }
  if (err instanceof CommercialAccessError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof CommercialNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  console.error('[CommercialRoutes] Unexpected error:', err);
  res.status(500).json({ error: 'Commercial operation failed.' });
}

export function createStripeWebhookRouter(
  billingService: StripeTestModeBillingService
): Router {
  const router = Router();

  // Raw-body buffer route mounted at /api/billing/webhooks BEFORE global express.json()
  router.post('/stripe', async (req: Request, res: Response) => {
    try {
      const sigHeader = req.header('stripe-signature');
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Raw Buffer body required for Stripe webhook verification.' });
        return;
      }
      const result = await billingService.processStripeWebhook({
        rawBody: req.body,
        signatureHeader: sigHeader,
      });
      if (!result.signatureVerified) {
        res.status(401).json(result);
        return;
      }
      if (!result.accepted) {
        res.status(400).json(result);
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  return router;
}

export function createCommercialStagingRouter(deps: {
  repo: PostgresCommercialRepository;
  billingService: StripeTestModeBillingService;
  sessionAuth: StagingSessionTokenService;
  governanceStore: VisaGovernanceStore;
}): Router {
  const router = Router();
  const { repo, billingService, sessionAuth, governanceStore } = deps;
  const eligibilityService = new ServerEligibilityService(governanceStore);
  const authRateLimiter = new IpRateLimiter({ maxRequests: 30, windowMs: 60_000 });

  const requireCommercialUser = async (
    req: CommercialAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    // Reject B2B API keys on interactive account/billing/client-management endpoints
    if (req.header('x-api-key')) {
      res.status(403).json({
        error: 'B2B API keys are scoped to /api/v1/* endpoints only.',
      });
      return;
    }

    const authHeader = req.header('authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Authentication token missing.' });
      return;
    }

    // Reject B2B key passed via Bearer header as well
    if (token.startsWith('vg_live_')) {
      res.status(403).json({
        error: 'B2B API keys cannot access account or billing endpoints.',
      });
      return;
    }

    const stagingClaims = sessionAuth.verifyToken(token);
    if (stagingClaims) {
      try {
        const activeUser = await repo.getActiveUserById(stagingClaims.sub);
        req.commercialAuth = {
          userId: activeUser.userId,
          email: activeUser.email,
          role: activeUser.role,
        };
        next();
        return;
      } catch {
        res.status(401).json({ error: 'Session account is no longer active.' });
        return;
      }
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = decoded.email ?? `${decoded.uid}@firebase-user.local`;
      const syncedUser = await repo.upsertFirebaseUser(decoded.uid, email, 'user');
      req.commercialAuth = {
        userId: syncedUser.userId,
        email: syncedUser.email,
        role: syncedUser.role,
      };
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  };

  // ---------------------------------------------------------------------------
  // Account & Profile Management
  // ---------------------------------------------------------------------------

  router.post('/account/register', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many account requests. Please try again later.' });
      return;
    }
    try {
      const parsed = z
        .object({
          email: z.string(),
          password: z.string(),
          role: z.enum(['user', 'b2b_customer']).optional(),
        })
        .parse(req.body);

      const user = await repo.registerUser(parsed);
      const token = sessionAuth.issueToken(user);
      const entitlements = await repo.resolveUserEntitlements(user.userId);
      res.status(201).json({ token, user, entitlements });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.post('/account/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
      return;
    }
    try {
      const parsed = z
        .object({
          email: z.string(),
          password: z.string(),
        })
        .parse(req.body);

      const user = await repo.authenticateUser(parsed.email, parsed.password);
      const token = sessionAuth.issueToken(user);
      const entitlements = await repo.resolveUserEntitlements(user.userId);
      res.json({ token, user, entitlements });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.get('/account/me', requireCommercialUser, async (req: CommercialAuthenticatedRequest, res) => {
    try {
      const userId = req.commercialAuth!.userId;
      const [user, entitlements] = await Promise.all([
        repo.getActiveUserById(userId),
        repo.resolveUserEntitlements(userId),
      ]);
      res.json({ user, entitlements });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.post(
    '/account/export',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const exported = await repo.exportUserData(req.commercialAuth!.userId);
        res.json(exported);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.delete(
    '/account',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const body = z.object({ confirmEmail: z.string().email() }).parse(req.body);
        if (body.confirmEmail.trim().toLowerCase() !== req.commercialAuth!.email.toLowerCase()) {
          res.status(400).json({ error: 'Confirmation email does not match authenticated account.' });
          return;
        }
        await repo.deleteUserAccount(req.commercialAuth!.userId);
        res.status(204).send();
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/account/profiles',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const profiles = await repo.listTravellerProfilesForUser(req.commercialAuth!.userId);
        res.json({ profiles });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.put(
    '/account/profiles',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const profile = await repo.saveTravellerProfile(req.commercialAuth!.userId, req.body);
        res.json({ profile });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/account/trips',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const trips = await repo.listSavedTripsForUser(req.commercialAuth!.userId);
        res.json({ trips });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/account/trips',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const trip = await repo.createSavedTrip(req.commercialAuth!.userId, req.body);
        res.status(201).json({ trip });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/account/trips/:tripId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const trip = await repo.getSavedTripByIdForUser(
          req.commercialAuth!.userId,
          String(req.params.tripId)
        );
        res.json({ trip });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.delete(
    '/account/trips/:tripId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        await repo.deleteSavedTripForUser(
          req.commercialAuth!.userId,
          String(req.params.tripId)
        );
        res.status(204).send();
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.patch(
    '/account/notifications',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const prefs = await repo.updateNotificationPreferences(
          req.commercialAuth!.userId,
          req.body
        );
        res.json(prefs);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Subscriptions & Stripe Test-Mode Checkout / Portal
  // ---------------------------------------------------------------------------

  router.get('/billing/plans', (_req, res) => {
    res.json({ plans: Object.values(SUBSCRIPTION_PLAN_CATALOG) });
  });

  router.get(
    '/billing/subscription',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const userId = req.commercialAuth!.userId;
        const [subscription, entitlements] = await Promise.all([
          repo.getLatestSubscriptionForUser(userId),
          repo.resolveUserEntitlements(userId),
        ]);
        res.json({ subscription, entitlements });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/billing/checkout-session',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const body = z
          .object({
            planCode: z.enum(['plus', 'pro_traveller']),
            successUrl: z.string().url(),
            cancelUrl: z.string().url(),
          })
          .parse(req.body);

        const session = await billingService.createTestCheckoutSession({
          userId: req.commercialAuth!.userId,
          userEmail: req.commercialAuth!.email,
          ...body,
        });
        res.status(201).json(session);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/billing/portal-session',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const body = z.object({ returnUrl: z.string().url() }).parse(req.body);
        const portal = await billingService.createTestCustomerPortalSession({
          userId: req.commercialAuth!.userId,
          returnUrl: body.returnUrl,
        });
        res.status(201).json(portal);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // B2B Customer Key Management & Metered /api/v1 Eligibility API
  // ---------------------------------------------------------------------------

  router.post(
    '/b2b/clients',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const body = z
          .object({
            companyName: z.string(),
            billingEmail: z.string(),
            planTier: z.enum(['b2b_starter', 'b2b_growth', 'b2b_enterprise']),
            monthlyQuota: z.number().int().positive().optional(),
            perMinuteLimit: z.number().int().positive().optional(),
          })
          .parse(req.body);
        const client = await repo.createB2BClient({
          ownerUserId: req.commercialAuth!.userId,
          ...body,
        });
        res.status(201).json({ client });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/b2b/clients/:clientId/keys',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const keys = await repo.listB2BApiKeys(
          req.commercialAuth!.userId,
          String(req.params.clientId)
        );
        res.json({ keys });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/b2b/clients/:clientId/keys',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const body = z
          .object({
            label: z.string(),
            scopes: z
              .array(
                z.enum([
                  'eligibility:read',
                  'destinations:read',
                  'rules:metadata:read',
                  'usage:read',
                ])
              )
              .optional(),
            expiresAt: z.string().datetime().nullable().optional(),
          })
          .parse(req.body);
        const issued = await repo.issueB2BApiKey(req.commercialAuth!.userId, {
          clientId: String(req.params.clientId),
          ...body,
        });
        res.status(201).json(issued);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/b2b/keys/:keyId/rotate',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const rotated = await repo.rotateB2BApiKey(
          req.commercialAuth!.userId,
          String(req.params.keyId)
        );
        res.status(201).json(rotated);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.delete(
    '/b2b/keys/:keyId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const revoked = await repo.revokeB2BApiKey(
          req.commercialAuth!.userId,
          String(req.params.keyId)
        );
        res.json({ keyRecord: revoked });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/b2b/clients/:clientId/usage',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const summary = await repo.getB2BUsageSummary(
          req.commercialAuth!.userId,
          String(req.params.clientId)
        );
        res.json(summary);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post('/v1/eligibility/evaluate', async (req, res) => {
    const apiKey = req.header('x-api-key');
    if (!apiKey) {
      res.status(401).json({ error: 'X-API-Key header is required.' });
      return;
    }

    const parsedBody = EvaluateEligibilityBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid eligibility evaluation payload.' });
      return;
    }

    try {
      const meter = await repo.evaluateB2BApiRequest(apiKey, {
        endpoint: '/api/v1/eligibility/evaluate',
        method: 'POST',
        requiredScope: 'eligibility:read',
      });
      res.setHeader('X-Quota-Remaining', String(meter.usageSummary.remainingUnits));
      if (!meter.allowed) {
        res.status(429).json({ error: meter.reason, usage: meter.usageSummary });
        return;
      }

      const evaluation = await eligibilityService.evaluate(parsedBody.data);
      res.json(evaluation);
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.get('/v1/destinations', async (req, res) => {
    const apiKey = req.header('x-api-key');
    if (!apiKey) {
      res.status(401).json({ error: 'X-API-Key header is required.' });
      return;
    }
    try {
      const meter = await repo.evaluateB2BApiRequest(apiKey, {
        endpoint: '/api/v1/destinations',
        method: 'GET',
        requiredScope: 'destinations:read',
      });
      res.setHeader('X-Quota-Remaining', String(meter.usageSummary.remainingUnits));
      if (!meter.allowed) {
        res.status(429).json({ error: meter.reason, usage: meter.usageSummary });
        return;
      }

      const catalog = governanceStore.getDestinationCatalog();
      const state = governanceStore.loadState();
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
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  return router;
}
