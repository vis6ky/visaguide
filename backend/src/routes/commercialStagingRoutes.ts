import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  type AffiliateProductCategory,
  type SavedTripCategoryChange,
  type SavedTripDestinationSnapshot,
  type SavedTripEligibilitySnapshot,
  type SavedTripRecheckResponse,
  type SavedTripRecord,
  type SavedTripTravellerEvaluation,
  type TravellerProfileRecord,
  type VisaCategory,
} from '@visaguide/shared-types';
import { adminAuth } from '../../../src/lib/firebase-admin.ts';
import {
  CommercialAccessError,
  CommercialNotFoundError,
  CommercialValidationError,
  normalizePostbackPayload,
  type NotificationIntelligenceService,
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

export interface IssuedAccountTokenNotice {
  userId: string;
  email: string;
  tokenType: 'email_verification' | 'password_reset';
  rawToken: string;
  expiresAt: string;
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
  notificationService?: NotificationIntelligenceService;
  sessionAuth: StagingSessionTokenService;
  governanceStore: VisaGovernanceStore;
  onAccountTokenIssued?: (notice: IssuedAccountTokenNotice) => void | Promise<void>;
}): Router {
  const router = Router();
  const {
    repo,
    billingService,
    notificationService,
    sessionAuth,
    governanceStore,
    onAccountTokenIssued,
  } = deps;
  const eligibilityService = new ServerEligibilityService(governanceStore);
  const authRateLimiter = new IpRateLimiter({ maxRequests: 30, windowMs: 60_000 });

  const resolveCountryValidators = () => {
    const catalog = governanceStore.getDestinationCatalog();
    const allDestinationCodes = new Set(catalog.map((c) => c.countryCode.toUpperCase()));
    const selectablePassportCodes = new Set(
      catalog.filter((c) => c.isSelectablePassport).map((c) => c.countryCode.toUpperCase())
    );
    return { allDestinationCodes, selectablePassportCodes };
  };

  const assertValidPassportCode = (rawCode: string, fieldLabel = 'citizenshipCode'): string => {
    const normalized = rawCode.trim().toUpperCase();
    const { allDestinationCodes, selectablePassportCodes } = resolveCountryValidators();
    if (selectablePassportCodes.size > 0) {
      if (!selectablePassportCodes.has(normalized)) {
        throw new CommercialValidationError(
          `Unsupported ${fieldLabel} "${normalized}". Must be an active passport in Visaguide's catalog.`
        );
      }
      return normalized;
    }
    if (allDestinationCodes.size > 0 && !allDestinationCodes.has(normalized)) {
      throw new CommercialValidationError(`Unsupported ${fieldLabel} "${normalized}".`);
    }
    return normalized;
  };

  const assertValidCatalogCode = (rawCode: string, fieldLabel: string): string => {
    const normalized = rawCode.trim().toUpperCase();
    const { allDestinationCodes } = resolveCountryValidators();
    if (allDestinationCodes.size > 0 && !allDestinationCodes.has(normalized)) {
      throw new CommercialValidationError(
        `Unsupported ${fieldLabel} "${normalized}". Must exist in Visaguide's country catalog.`
      );
    }
    return normalized;
  };

  const evaluateTripSnapshot = async (
    actingUserId: string,
    trip: SavedTripRecord
  ): Promise<SavedTripEligibilitySnapshot> => {
    const userProfiles = await repo.listTravellerProfilesForUser(actingUserId);
    const profilesById = new Map(userProfiles.map((p) => [p.profileId, p]));

    const attachedProfiles: TravellerProfileRecord[] = trip.travellerProfileIds
      .map((id) => profilesById.get(id))
      .filter((p): p is TravellerProfileRecord => Boolean(p));

    const evaluationTargets: Array<{
      profileId: string;
      label: string;
      relationship: TravellerProfileRecord['relationship'];
      citizenshipCode: string;
      passportValidity: TravellerProfileRecord['passportValidity'];
      residenceCode: string | null;
      residencePermit: TravellerProfileRecord['residencePermit'];
      additionalDocuments: TravellerProfileRecord['additionalDocuments'];
      purposeOfTravel: TravellerProfileRecord['purposeOfTravel'];
    }> =
      attachedProfiles.length > 0
        ? attachedProfiles.map((p) => ({
            profileId: p.profileId,
            label: p.label,
            relationship: p.relationship,
            citizenshipCode: p.citizenshipCode,
            passportValidity: p.passportValidity ?? null,
            residenceCode: p.residenceCode ?? null,
            residencePermit: p.residencePermit ?? null,
            additionalDocuments: p.additionalDocuments ?? [],
            purposeOfTravel: p.purposeOfTravel ?? 'short_term_tourism_visitor',
          }))
        : [
            {
              profileId: `trip-primary-${trip.tripId}`,
              label: `Primary Traveller (${trip.passportCode})`,
              relationship: 'self',
              citizenshipCode: trip.passportCode,
              passportValidity: null,
              residenceCode: trip.residenceCode ?? null,
              residencePermit: null,
              additionalDocuments: [],
              purposeOfTravel: 'short_term_tourism_visitor',
            },
          ];

    let datasetVersion = governanceStore.loadState().manifest.currentVersion ?? 'v2.6.0';
    const byTraveller: SavedTripTravellerEvaluation[] = [];

    for (const target of evaluationTargets) {
      const response = await eligibilityService.evaluate({
        citizenshipCode: target.citizenshipCode,
        passportValidity: target.passportValidity,
        residenceCode: target.residenceCode,
        residencePermit: target.residencePermit,
        additionalDocuments: target.additionalDocuments,
        purposeOfTravel: target.purposeOfTravel,
        plannedStayDays: trip.plannedStayDays,
        destinationCodes: trip.destinationCodes,
        phaseMode: 'combined',
      });
      if (response.datasetVersion) {
        datasetVersion = response.datasetVersion;
      }

      const results: SavedTripDestinationSnapshot[] = trip.destinationCodes.map((destCode) => {
        const res = response.summary.results[destCode];
        if (!res) {
          return {
            destinationCode: destCode,
            category: 'unknown',
            confidenceStatus: 'unverified',
            freshnessStatus: 'no_data_available',
            maxStayDays: null,
            eligibilityBasis: 'unknown',
            appliedBenefitLayer: 'none',
            qualifyingDocumentLabel: null,
            stayPeriodNotes: null,
            unknownReason: 'no_rule_available',
            unknownExplanation:
              'No verified official eligibility rule was returned for this destination.',
            sources: [],
          };
        }
        return {
          destinationCode: destCode,
          category: res.category,
          confidenceStatus: res.confidenceStatus,
          freshnessStatus: res.freshnessStatus ?? 'unverified',
          maxStayDays: res.maxStayDays ?? null,
          eligibilityBasis: res.eligibilityBasis,
          appliedBenefitLayer: res.appliedBenefitLayer ?? 'none',
          qualifyingDocumentLabel: res.qualifyingDocumentLabel ?? null,
          stayPeriodNotes: res.stayPeriodNotes ?? null,
          unknownReason: res.unknownReason ?? null,
          unknownExplanation: res.unknownExplanation ?? null,
          sources: (res.sources ?? []).map((src) => ({
            sourceId: src.sourceId,
            sourceName: src.authorityName,
            url: src.url,
            tier: 1,
          })),
        };
      });

      byTraveller.push({
        profileId: target.profileId,
        label: target.label,
        relationship: target.relationship,
        citizenshipCode: target.citizenshipCode,
        residenceCode: target.residenceCode,
        purposeOfTravel: target.purposeOfTravel,
        results,
      });
    }

    return {
      evaluatedAt: new Date().toISOString(),
      datasetVersion,
      byTraveller,
    };
  };

  const diffSnapshots = (
    previousSnapshot: SavedTripEligibilitySnapshot | null,
    currentSnapshot: SavedTripEligibilitySnapshot
  ): SavedTripCategoryChange[] => {
    if (!previousSnapshot) return [];
    const changes: SavedTripCategoryChange[] = [];
    const prevByTraveller = new Map(
      previousSnapshot.byTraveller.map((t) => [t.profileId, t])
    );

    for (const currTraveller of currentSnapshot.byTraveller) {
      const prevTraveller = prevByTraveller.get(currTraveller.profileId);
      const prevResults = new Map(
        (prevTraveller?.results ?? []).map((r) => [r.destinationCode, r])
      );
      for (const currDest of currTraveller.results) {
        const prevDest = prevResults.get(currDest.destinationCode);
        if (
          !prevDest ||
          prevDest.category !== currDest.category ||
          prevDest.maxStayDays !== currDest.maxStayDays ||
          prevDest.confidenceStatus !== currDest.confidenceStatus
        ) {
          changes.push({
            profileId: currTraveller.profileId,
            travellerLabel: currTraveller.label,
            destinationCode: currDest.destinationCode,
            previousCategory: prevDest ? prevDest.category : null,
            currentCategory: currDest.category,
            previousMaxStayDays: prevDest ? prevDest.maxStayDays : null,
            currentMaxStayDays: currDest.maxStayDays,
            previousConfidenceStatus: prevDest ? prevDest.confidenceStatus : null,
            currentConfidenceStatus: currDest.confidenceStatus,
          });
        }
      }
    }
    return changes;
  };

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
        const activeState = await repo.getActiveUserWithSecurityState(stagingClaims.sub);
        const tokenIssuedMs =
          typeof stagingClaims.iatMs === 'number'
            ? stagingClaims.iatMs
            : stagingClaims.iat * 1000;
        if (
          activeState.sessionRevokedBefore &&
          tokenIssuedMs <= activeState.sessionRevokedBefore.getTime()
        ) {
          res.status(401).json({ error: 'Session has been logged out or revoked. Please sign in again.' });
          return;
        }
        req.commercialAuth = {
          userId: activeState.user.userId,
          email: activeState.user.email,
          role: activeState.user.role,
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
      const syncedUser = await repo.upsertFirebaseUser(decoded.uid, email, 'user', {
        displayName: typeof decoded.name === 'string' ? decoded.name : null,
        emailVerified: Boolean(decoded.email_verified),
      });
      const activeState = await repo.getActiveUserWithSecurityState(syncedUser.userId);
      const authTimeMs =
        typeof decoded.auth_time === 'number' ? decoded.auth_time * 1000 : Date.now();
      if (
        activeState.sessionRevokedBefore &&
        authTimeMs < activeState.sessionRevokedBefore.getTime() - 1000
      ) {
        res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
        return;
      }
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
  // Authentication, Verification, Password Recovery & Session Revocation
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
          displayName: z.string().nullable().optional(),
          preferredCurrency: z.string().optional(),
          role: z.enum(['user', 'b2b_customer']).optional(),
        })
        .parse(req.body);

      const user = await repo.registerUser(parsed);
      const token = sessionAuth.issueToken(user);
      const entitlements = await repo.resolveUserEntitlements(user.userId);

      const verificationNotice = await repo.issueAccountToken(user.email, 'email_verification', 60);
      if (verificationNotice.issued && onAccountTokenIssued) {
        await onAccountTokenIssued({
          userId: verificationNotice.userId,
          email: verificationNotice.email,
          tokenType: 'email_verification',
          rawToken: verificationNotice.rawToken,
          expiresAt: verificationNotice.expiresAt,
        });
      }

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

  router.post(
    '/account/logout',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const { firebaseUid } = await repo.revokeUserSessions(req.commercialAuth!.userId);
        if (firebaseUid) {
          await adminAuth.revokeRefreshTokens(firebaseUid).catch(() => {
            // Non-fatal in offline/local environments without Google IAM service credentials
          });
        }
        res.json({ ok: true });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  // Anti-enumeration: always returns identical HTTP 202 payload whether email exists or not
  router.post('/account/verify-email/request', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many verification requests. Please try again later.' });
      return;
    }
    try {
      const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
      if (parsed.success) {
        const issued = await repo.issueAccountToken(parsed.data.email, 'email_verification', 60);
        if (issued.issued && onAccountTokenIssued) {
          await onAccountTokenIssued({
            userId: issued.userId,
            email: issued.email,
            tokenType: 'email_verification',
            rawToken: issued.rawToken,
            expiresAt: issued.expiresAt,
          });
        }
      }
      res.status(202).json({
        accepted: true,
        message: 'If an eligible account exists, a verification link has been issued.',
      });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.post('/account/verify-email/confirm', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many verification attempts. Please try again later.' });
      return;
    }
    try {
      const parsed = z.object({ token: z.string() }).parse(req.body);
      const user = await repo.confirmEmailVerificationToken(parsed.token);
      res.json({ verified: true, user });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  // Anti-enumeration: always returns identical HTTP 202 payload whether email exists or not
  router.post('/account/password-recovery/request', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many password recovery requests. Please try again later.' });
      return;
    }
    try {
      const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
      if (parsed.success) {
        const issued = await repo.issueAccountToken(parsed.data.email, 'password_reset', 30);
        if (issued.issued && onAccountTokenIssued) {
          await onAccountTokenIssued({
            userId: issued.userId,
            email: issued.email,
            tokenType: 'password_reset',
            rawToken: issued.rawToken,
            expiresAt: issued.expiresAt,
          });
        }
      }
      res.status(202).json({
        accepted: true,
        message: 'If an eligible account exists, password recovery instructions have been issued.',
      });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.post('/account/password-recovery/confirm', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!authRateLimiter.check(ip)) {
      res.status(429).json({ error: 'Too many password reset attempts. Please try again later.' });
      return;
    }
    try {
      const parsed = z
        .object({
          token: z.string(),
          newPassword: z.string(),
        })
        .parse(req.body);
      const user = await repo.confirmPasswordResetToken(parsed.token, parsed.newPassword);
      res.json({ reset: true, user });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Account Profile, Export & Deletion
  // ---------------------------------------------------------------------------

  router.get('/account/me', requireCommercialUser, async (req: CommercialAuthenticatedRequest, res) => {
    try {
      const userId = req.commercialAuth!.userId;
      const [user, entitlements, profiles, trips] = await Promise.all([
        repo.getActiveUserById(userId),
        repo.resolveUserEntitlements(userId),
        repo.listTravellerProfilesForUser(userId),
        repo.listSavedTripsForUser(userId),
      ]);
      res.json({
        user,
        entitlements,
        travellerProfilesCount: profiles.length,
        savedTripsCount: trips.length,
      });
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.patch('/account/me', requireCommercialUser, async (req: CommercialAuthenticatedRequest, res) => {
    try {
      const body = z
        .object({
          displayName: z.string().nullable().optional(),
          preferredCurrency: z.string().optional(),
          defaultPurposeOfTravel: z
            .enum(['short_term_tourism_visitor', 'short_term_business_visitor', 'airport_transit'])
            .optional(),
          defaultPassportCode: z.string().nullable().optional(),
          defaultResidenceCode: z.string().nullable().optional(),
        })
        .parse(req.body);

      if (body.defaultPassportCode) {
        body.defaultPassportCode = assertValidPassportCode(
          body.defaultPassportCode,
          'defaultPassportCode'
        );
      }
      if (body.defaultResidenceCode) {
        body.defaultResidenceCode = assertValidCatalogCode(
          body.defaultResidenceCode,
          'defaultResidenceCode'
        );
      }

      const user = await repo.updateUserProfile(req.commercialAuth!.userId, body);
      res.json({ user });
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

  const handleAccountDelete = async (
    req: CommercialAuthenticatedRequest,
    res: Response
  ): Promise<void> => {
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
  };

  router.delete('/account', requireCommercialUser, handleAccountDelete);
  router.delete('/account/me', requireCommercialUser, handleAccountDelete);

  // ---------------------------------------------------------------------------
  // Personal & Family Traveller Profiles (/account/profiles & /account/travellers)
  // ---------------------------------------------------------------------------

  const handleListTravellers = async (
    req: CommercialAuthenticatedRequest,
    res: Response
  ): Promise<void> => {
    try {
      const profiles = await repo.listTravellerProfilesForUser(req.commercialAuth!.userId);
      res.json({ profiles, travellers: profiles });
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  const handleSaveTraveller = async (
    req: CommercialAuthenticatedRequest,
    res: Response,
    overrideProfileId?: string
  ): Promise<void> => {
    try {
      const payload = { ...(req.body as Record<string, unknown>) };
      if (overrideProfileId) {
        payload.profileId = overrideProfileId;
      }
      const rawPassport =
        typeof payload.citizenshipCode === 'string'
          ? payload.citizenshipCode
          : typeof payload.passportCode === 'string'
            ? payload.passportCode
            : null;
      if (rawPassport) {
        payload.citizenshipCode = assertValidPassportCode(rawPassport, 'citizenshipCode');
      }
      if (typeof payload.residenceCode === 'string' && payload.residenceCode.trim()) {
        payload.residenceCode = assertValidCatalogCode(payload.residenceCode, 'residenceCode');
      }

      const profile = await repo.saveTravellerProfile(
        req.commercialAuth!.userId,
        payload as Parameters<PostgresCommercialRepository['saveTravellerProfile']>[1]
      );
      res.status(overrideProfileId || payload.profileId ? 200 : 201).json({
        profile,
        traveller: profile,
      });
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.get('/account/profiles', requireCommercialUser, handleListTravellers);
  router.get('/account/travellers', requireCommercialUser, handleListTravellers);

  router.put(
    '/account/profiles',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      // Keep status 200 on PUT /api/account/profiles for Phase 1 test compatibility
      try {
        const payload = { ...(req.body as Record<string, unknown>) };
        const rawPassport =
          typeof payload.citizenshipCode === 'string'
            ? payload.citizenshipCode
            : typeof payload.passportCode === 'string'
              ? payload.passportCode
              : null;
        if (rawPassport) {
          payload.citizenshipCode = assertValidPassportCode(rawPassport, 'citizenshipCode');
        }
        if (typeof payload.residenceCode === 'string' && payload.residenceCode.trim()) {
          payload.residenceCode = assertValidCatalogCode(payload.residenceCode, 'residenceCode');
        }
        const profile = await repo.saveTravellerProfile(
          req.commercialAuth!.userId,
          payload as Parameters<PostgresCommercialRepository['saveTravellerProfile']>[1]
        );
        res.json({ profile, traveller: profile });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post('/account/travellers', requireCommercialUser, (req, res) =>
    handleSaveTraveller(req, res)
  );

  router.get(
    '/account/travellers/:profileId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const profile = await repo.getTravellerProfileByIdForUser(
          req.commercialAuth!.userId,
          String(req.params.profileId)
        );
        res.json({ profile, traveller: profile });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.patch('/account/travellers/:profileId', requireCommercialUser, (req, res) =>
    handleSaveTraveller(req, res, String(req.params.profileId))
  );

  const handleDeleteTraveller = async (
    req: CommercialAuthenticatedRequest,
    res: Response
  ): Promise<void> => {
    try {
      await repo.deleteTravellerProfileForUser(
        req.commercialAuth!.userId,
        String(req.params.profileId)
      );
      res.status(204).send();
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.delete('/account/travellers/:profileId', requireCommercialUser, handleDeleteTraveller);
  router.delete('/account/profiles/:profileId', requireCommercialUser, handleDeleteTraveller);

  // ---------------------------------------------------------------------------
  // Saved Trips & Live Eligibility Recheck
  // ---------------------------------------------------------------------------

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
        const payload = { ...(req.body as Record<string, unknown>) };
        if (typeof payload.passportCode === 'string' && payload.passportCode.trim()) {
          payload.passportCode = assertValidPassportCode(payload.passportCode, 'passportCode');
        }
        if (typeof payload.residenceCode === 'string' && payload.residenceCode.trim()) {
          payload.residenceCode = assertValidCatalogCode(payload.residenceCode, 'residenceCode');
        }
        if (typeof payload.originCode === 'string' && payload.originCode.trim()) {
          payload.originCode = assertValidCatalogCode(payload.originCode, 'originCode');
        }
        if (Array.isArray(payload.destinationCodes)) {
          payload.destinationCodes = payload.destinationCodes.map((code) =>
            assertValidCatalogCode(String(code), 'destinationCode')
          );
        }

        const created = await repo.createSavedTrip(
          req.commercialAuth!.userId,
          payload as Parameters<PostgresCommercialRepository['createSavedTrip']>[1]
        );

        let finalTrip = created;
        if (payload.evaluateInitial !== false && !created.savedEligibilitySnapshot) {
          const snapshot = await evaluateTripSnapshot(req.commercialAuth!.userId, created);
          finalTrip = await repo.saveTripEligibilitySnapshot(
            req.commercialAuth!.userId,
            created.tripId,
            snapshot,
            0
          );
        }

        res.status(201).json({ trip: finalTrip });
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

  router.patch(
    '/account/trips/:tripId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const payload = { ...(req.body as Record<string, unknown>) };
        if (typeof payload.passportCode === 'string' && payload.passportCode.trim()) {
          payload.passportCode = assertValidPassportCode(payload.passportCode, 'passportCode');
        }
        if (typeof payload.residenceCode === 'string' && payload.residenceCode.trim()) {
          payload.residenceCode = assertValidCatalogCode(payload.residenceCode, 'residenceCode');
        }
        if (typeof payload.originCode === 'string' && payload.originCode.trim()) {
          payload.originCode = assertValidCatalogCode(payload.originCode, 'originCode');
        }
        if (Array.isArray(payload.destinationCodes)) {
          payload.destinationCodes = payload.destinationCodes.map((code) =>
            assertValidCatalogCode(String(code), 'destinationCode')
          );
        }

        const updated = await repo.updateSavedTripForUser(
          req.commercialAuth!.userId,
          String(req.params.tripId),
          payload as Parameters<PostgresCommercialRepository['updateSavedTripForUser']>[2]
        );
        res.json({ trip: updated });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/account/trips/:tripId/recheck',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const actingUserId = req.commercialAuth!.userId;
        const trip = await repo.getSavedTripByIdForUser(
          actingUserId,
          String(req.params.tripId)
        );
        const previousSnapshot = trip.savedEligibilitySnapshot ?? null;
        const snapshot = await evaluateTripSnapshot(actingUserId, trip);
        const changesDetected = diffSnapshots(previousSnapshot, snapshot);
        const updatedTrip = await repo.saveTripEligibilitySnapshot(
          actingUserId,
          trip.tripId,
          snapshot,
          changesDetected.length
        );

        const responsePayload: SavedTripRecheckResponse = {
          trip: updatedTrip,
          snapshot,
          previousSnapshot,
          changesDetected,
        };
        res.json(responsePayload);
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

  router.get(
    '/account/notifications',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const prefs = await repo.getNotificationPreferences(req.commercialAuth!.userId);
        res.json(prefs);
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
  // Commercial Phase 5: Notification Centre, Preferences & Voluntary Expiry Reminders
  // ---------------------------------------------------------------------------

  const requireNotifService = (res: Response): NotificationIntelligenceService | null => {
    if (!notificationService) {
      res.status(503).json({
        error: 'Notification service is unavailable in this configuration.',
      });
      return null;
    }
    return notificationService;
  };

  router.get(
    '/notifications',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      const svc = requireNotifService(res);
      if (!svc) return;
      try {
        const category =
          typeof req.query.category === 'string' &&
          [
            'visa_rule_change',
            'saved_destination_update',
            'trip_reminder',
            'passport_expiry',
            'visa_expiry',
          ].includes(req.query.category)
            ? (req.query.category as
                | 'visa_rule_change'
                | 'saved_destination_update'
                | 'trip_reminder'
                | 'passport_expiry'
                | 'visa_expiry')
            : null;
        const unreadOnly = req.query.unreadOnly === 'true';
        const limit = req.query.limit ? Number(req.query.limit) : 25;
        const offset = req.query.offset ? Number(req.query.offset) : 0;

        const safeLimit = Number.isFinite(limit) ? limit : 25;
        const safeOffset = Number.isFinite(offset) ? offset : 0;

        const result = await svc.listUserNotifications(req.commercialAuth!.userId, {
          category,
          unreadOnly,
          limit: safeLimit,
          offset: safeOffset,
        });
        res.json({
          ...result,
          total: result.totalCount,
          limit: safeLimit,
          offset: safeOffset,
        });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/notifications/unread-count',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      const svc = requireNotifService(res);
      if (!svc) return;
      try {
        const unreadCount = await svc.getUnreadCount(req.commercialAuth!.userId);
        res.json({ unreadCount });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.post(
    '/notifications/read-all',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      const svc = requireNotifService(res);
      if (!svc) return;
      try {
        const result = await svc.markAllNotificationsRead(req.commercialAuth!.userId);
        res.json(result);
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/notifications/preferences',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const preferences = await repo.getNotificationPreferences(req.commercialAuth!.userId);
        res.json({
          preferences,
          emailProviderStatus: notificationService?.getEmailProviderStatus() ?? {
            configured: false,
            providerName: 'unconfigured',
            detail: 'Email relay unavailable.',
          },
        });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.patch(
    '/notifications/preferences',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const preferences = await repo.updateNotificationPreferences(
          req.commercialAuth!.userId,
          req.body
        );
        res.json({ preferences });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.get(
    '/notifications/expiry-reminders',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        const reminders = await repo.listExpiryRemindersForUser(req.commercialAuth!.userId);
        res.json({ reminders });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  const handleSaveExpiryReminder = async (
    req: CommercialAuthenticatedRequest,
    res: Response,
    overrideExpiryId?: string
  ) => {
    try {
      const payload = { ...(req.body as Record<string, unknown>) };
      if (overrideExpiryId) payload.expiryId = overrideExpiryId;
      if (typeof payload.countryCode === 'string' && payload.countryCode.trim()) {
        payload.countryCode = assertValidCatalogCode(payload.countryCode, 'countryCode');
      }
      const reminder = await repo.saveExpiryReminder(
        req.commercialAuth!.userId,
        payload as Parameters<PostgresCommercialRepository['saveExpiryReminder']>[1]
      );
      res.status(overrideExpiryId || payload.expiryId ? 200 : 201).json({ reminder });
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.post('/notifications/expiry-reminders', requireCommercialUser, (req, res) =>
    handleSaveExpiryReminder(req, res)
  );
  router.patch('/notifications/expiry-reminders/:expiryId', requireCommercialUser, (req, res) =>
    handleSaveExpiryReminder(req, res, String(req.params.expiryId))
  );

  router.delete(
    '/notifications/expiry-reminders/:expiryId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      try {
        await repo.deleteExpiryReminderForUser(
          req.commercialAuth!.userId,
          String(req.params.expiryId)
        );
        res.status(204).send();
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  const handleUnsubscribe = async (req: Request, res: Response) => {
    try {
      const token =
        typeof req.query.token === 'string'
          ? req.query.token
          : typeof (req.body as { token?: unknown } | undefined)?.token === 'string'
            ? String((req.body as { token: string }).token)
            : null;
      if (token && notificationService) {
        const preferences = await notificationService.unsubscribeViaToken(token);
        res.json({ unsubscribed: true, preferences });
        return;
      }
      // Also allow authenticated user self-unsubscribe without token
      const authHeader = req.header('authorization');
      if (authHeader?.startsWith('Bearer vg_usr_')) {
        const claims = sessionAuth.verifyToken(authHeader.replace('Bearer ', '').trim());
        if (claims) {
          const preferences = await repo.updateNotificationPreferences(claims.sub, {
            emailEnabled: false,
            marketingOptIn: false,
            unsubscribeAll: true,
          });
          res.json({ unsubscribed: true, preferences });
          return;
        }
      }
      res.status(400).json({ error: 'Valid unsubscribe token or authenticated session required.' });
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.get('/notifications/unsubscribe', handleUnsubscribe);
  router.post('/notifications/unsubscribe', handleUnsubscribe);

  router.patch(
    '/notifications/:notificationId/read',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      const svc = requireNotifService(res);
      if (!svc) return;
      try {
        const body = z
          .object({ isRead: z.boolean().optional() })
          .parse(req.body ?? {});
        const notification = await svc.markNotificationRead(
          req.commercialAuth!.userId,
          String(req.params.notificationId),
          body.isRead ?? true
        );
        res.json({ notification });
      } catch (err) {
        handleCommercialError(res, err);
      }
    }
  );

  router.delete(
    '/notifications/:notificationId',
    requireCommercialUser,
    async (req: CommercialAuthenticatedRequest, res) => {
      const svc = requireNotifService(res);
      if (!svc) return;
      try {
        await svc.deleteUserNotification(
          req.commercialAuth!.userId,
          String(req.params.notificationId)
        );
        res.status(204).send();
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

  // ---------------------------------------------------------------------------
  // Commercial Phase 4: Affiliate Recommendations, Safe Redirects & Conversions
  // ---------------------------------------------------------------------------

  const normalizeOptionalAffiliateCategory = (
    rawCategory: unknown
  ): AffiliateProductCategory | undefined => {
    if (typeof rawCategory !== 'string' || !rawCategory.trim()) return undefined;
    const normalized = rawCategory.trim().toLowerCase();
    const mapped = normalized === 'airport_transfers' ? 'airport_transfer' : normalized;
    const parsed = z
      .enum([
        'evisa_service',
        'travel_insurance',
        'flights',
        'hotels',
        'esim',
        'airport_transfer',
        'activities',
      ])
      .parse(mapped);
    return parsed;
  };

  const tryExtractOptionalCommercialUserId = (req: Request): string | null => {
    const authHeader = req.header('authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.startsWith('vg_live_')) return null;
    const claims = sessionAuth.verifyToken(token);
    return claims?.sub ?? null;
  };

  const AFFILIATE_DISCLOSURE_NOTICE =
    'Optional third-party travel partner links. Visaguide may earn a commission on qualifying bookings or referrals. Partner listings never influence visa eligibility results or official government guidance.';

  const handleAffiliateOffersRequest = async (req: Request, res: Response) => {
    try {
      const destinationCode =
        typeof req.query.destinationCode === 'string' && req.query.destinationCode.trim()
          ? assertValidCatalogCode(req.query.destinationCode, 'destinationCode')
          : undefined;
      const productCategory = normalizeOptionalAffiliateCategory(req.query.productCategory);
      const offers = await repo.listApprovedAffiliateOffers({
        destinationCode,
        productCategory,
      });
      res.json({
        offers,
        recommendations: offers,
        disclosureNotice: AFFILIATE_DISCLOSURE_NOTICE,
      });
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.get('/affiliates/offers', handleAffiliateOffersRequest);
  router.get('/affiliate/recommendations', handleAffiliateOffersRequest);

  const AffiliateClickBodySchema = z
    .object({
      partnerId: z.string().trim().min(2).max(64),
      linkId: z.string().uuid().nullable().optional(),
      campaignId: z.string().uuid().nullable().optional(),
      destinationCode: z.string().trim().min(2).max(10),
      eligibilityCategorySnapshot: z.enum([
        'visa_free',
        'visa_on_arrival',
        'evisa',
        'eta',
        'visa_required',
        'no_admission',
        'more_information_required',
        'visa_held',
        'unknown',
      ]),
      referrerSurface: z.enum([
        'country_detail_panel',
        'trip_planner',
        'saved_trips',
        'resources_drawer',
      ]),
      sessionAnonHash: z.string().trim().max(128).nullable().optional(),
      consentGranted: z.boolean().optional(),
    })
    .strict();

  const handleAffiliateClickRecord = async (req: Request, res: Response) => {
    try {
      const body = AffiliateClickBodySchema.parse(req.body);
      const destinationCode = assertValidCatalogCode(body.destinationCode, 'destinationCode');
      const userId = tryExtractOptionalCommercialUserId(req);
      const record = await repo.recordAffiliateClick({
        ...body,
        destinationCode,
        userId,
      });
      res.status(201).json(record);
    } catch (err) {
      handleCommercialError(res, err);
    }
  };

  router.post('/affiliates/click', handleAffiliateClickRecord);
  router.post('/affiliate/click', handleAffiliateClickRecord);

  router.get('/affiliate/redirect/:id', async (req: Request, res: Response) => {
    try {
      // Strictly reject any arbitrary open-redirect parameters
      const forbiddenKeys = ['targetUrl', 'redirectUrl', 'redirect', 'url', 'next', 'to'];
      for (const k of forbiddenKeys) {
        if (req.query[k] !== undefined) {
          res.status(400).json({
            error: `Open-redirect query parameter "${k}" is strictly forbidden.`,
          });
          return;
        }
      }

      const rawDest =
        typeof req.query.destinationCode === 'string' && req.query.destinationCode.trim()
          ? assertValidCatalogCode(req.query.destinationCode, 'destinationCode')
          : 'US';
      const categoryRaw =
        typeof req.query.eligibilityCategorySnapshot === 'string'
          ? (req.query.eligibilityCategorySnapshot as VisaCategory)
          : 'unknown';
      const surfaceRaw =
        typeof req.query.referrerSurface === 'string' &&
        ['country_detail_panel', 'trip_planner', 'saved_trips', 'resources_drawer'].includes(
          req.query.referrerSurface
        )
          ? (req.query.referrerSurface as
              | 'country_detail_panel'
              | 'trip_planner'
              | 'saved_trips'
              | 'resources_drawer')
          : 'country_detail_panel';
      const consentGranted = req.query.consentGranted === 'true';
      const sessionAnonHash =
        consentGranted && typeof req.query.sessionAnonHash === 'string'
          ? req.query.sessionAnonHash.slice(0, 128)
          : null;

      const click = await repo.resolveRedirectByTargetId({
        targetId: String(req.params.id),
        destinationCode: rawDest,
        eligibilityCategorySnapshot: categoryRaw,
        referrerSurface: surfaceRaw,
        userId: tryExtractOptionalCommercialUserId(req),
        sessionAnonHash,
        consentGranted,
      });

      res.redirect(302, click.resolvedRedirectUrl);
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  router.post('/affiliate/conversions/webhook/:partnerId', async (req: Request, res: Response) => {
    try {
      const partnerId = String(req.params.partnerId);
      const rawBody =
        (req as Request & { rawBody?: Buffer }).rawBody ??
        (Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body ?? {}));
      const signatureHeader =
        req.header('x-affiliate-signature') ?? req.header('x-signature-256') ?? undefined;
      const bodyObj =
        Buffer.isBuffer(req.body)
          ? (JSON.parse(req.body.toString('utf8')) as Record<string, unknown>)
          : ((req.body ?? {}) as Record<string, unknown>);
      const payload = normalizePostbackPayload(bodyObj);

      const result = await repo.ingestAffiliateConversion({
        partnerId,
        rawBody,
        signatureHeader,
        payload,
      });

      if (!result.accepted && !result.signatureVerified) {
        res.status(401).json(result);
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      handleCommercialError(res, err);
    }
  });

  return router;
}
