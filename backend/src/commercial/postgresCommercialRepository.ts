import crypto from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  type AccountExportPayload,
  type AffiliateCampaignRecord,
  type AffiliateCampaignStatus,
  type AffiliateClickRecord,
  type AffiliateClickRequest,
  type AffiliateCommissionStatus,
  type AffiliateConversionEventType,
  type AffiliateConversionPostbackPayload,
  type AffiliateConversionRecord,
  type AffiliateLinkRecord,
  type AffiliateLinkStatus,
  type AffiliateOfferView,
  type AffiliatePartnerApprovalStatus,
  type AffiliatePartnerCredentialSummary,
  type AffiliatePartnerRecord,
  type AffiliateProductCategory,
  type AffiliateReportingSummary,
  type AffiliateRevenueBreakdownRow,
  type B2BApiKeyIssueResult,
  type B2BApiKeyRecord,
  type B2BApiScope,
  type B2BClientRecord,
  type B2BPlanTier,
  type B2BUsageSummary,
  type CommercialActorRole,
  type CommercialAuditAction,
  type CommercialAuditLogEntry,
  type CommercialUserRecord,
  type ExpiryDocumentKind,
  type ExpiryReminderRecord,
  type NotificationDeliveryChannel,
  type NotificationDeliveryStatus,
  type NotificationMetadata,
  type NotificationPreferenceRecord,
  type PaymentProviderName,
  type ResolvedUserEntitlements,
  type SavedTripEligibilitySnapshot,
  type SavedTripRecord,
  type SavedTripStatus,
  type SubscriptionPlanCode,
  type SubscriptionRecord,
  type SubscriptionStatus,
  type TravellerDefaultPreferences,
  type TravellerProfileRecord,
  type TravellerRelationship,
  type UserNotificationRecord,
} from '@visaguide/shared-types';
import type {
  AdditionalTravelDocument,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
  VisaCategory,
} from '@visaguide/shared-types';
import { db as defaultDb, type createPool } from '../../../src/db/index.ts';
import {
  accountTokens,
  affiliateCampaigns,
  affiliateClicks,
  affiliateConversions,
  affiliateLinks,
  affiliatePartnerCredentials,
  affiliatePartners,
  b2bApiKeys,
  b2bClients,
  b2bUsageLogs,
  commercialAuditLogs,
  commercialUsers,
  expiryReminders,
  notificationDeliveries,
  notificationPreferences,
  paymentWebhookEvents,
  savedTripDestinations,
  savedTrips,
  savedTripTravellers,
  subscriptionPlans,
  travellerProfiles,
  userNotifications,
  userSubscriptions,
  verifiedRuleChangeEvents,
} from '../../../src/db/schema.ts';
import {
  AffiliateAdapterRegistry,
  AffiliateCredentialCipher,
  assertSafeHttpsAffiliateUrl,
  deriveApprovedDomainsFromPartnerUrls,
  normalizeApprovedDomainList,
  resolveAffiliateRedirectUrl,
} from './affiliateAdapter.ts';
import {
  CommercialAccessError,
  CommercialNotFoundError,
  CommercialValidationError,
  assertNoSensitivePii,
} from './commercialStore.ts';

export class CommercialDatabaseError extends Error {
  readonly statusCode = 500;
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CommercialDatabaseError';
  }
}

const EmailSchema = z.string().trim().toLowerCase().email().max(254);
const IsoCountryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}(-[A-Z0-9]{2,4})?$/);
const CurrencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);
const TravelPurposeSchema = z.enum([
  'short_term_tourism_visitor',
  'short_term_business_visitor',
  'airport_transit',
]);
const RelationshipSchema = z.enum(['self', 'spouse', 'child', 'other']);

function computeStayDaysInclusive(departureDate: string, returnDate: string): number | null {
  const start = Date.parse(`${departureDate}T00:00:00Z`);
  const end = Date.parse(`${returnDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  const days = Math.round((end - start) / 86_400_000) + 1;
  return days >= 1 && days <= 365 ? days : null;
}

function hashAccountToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashApiKey(rawKey: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(rawKey, 'utf8').digest('hex');
}

function monthKeyFromDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

const TimeHHMMSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be formatted as HH:MM (24-hour clock).');

function validateIanaTimezone(rawTz: string): string {
  const tz = rawTz.trim();
  if (!tz || tz.length > 80) {
    throw new CommercialValidationError('Invalid IANA time zone.');
  }
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    throw new CommercialValidationError(`Unsupported time zone "${tz}". Use a valid IANA time zone (e.g. "UTC", "America/New_York").`);
  }
}

function normalizeReminderDaysArray(
  days: number[],
  options: { min: number; max: number; fieldName: string }
): number[] {
  if (!Array.isArray(days) || days.length > 10) {
    throw new CommercialValidationError(`${options.fieldName} must contain at most 10 day intervals.`);
  }
  const clean = new Set<number>();
  for (const d of days) {
    if (!Number.isInteger(d) || d < options.min || d > options.max) {
      throw new CommercialValidationError(
        `${options.fieldName} values must be integers between ${options.min} and ${options.max}.`
      );
    }
    clean.add(d);
  }
  return Array.from(clean).sort((a, b) => b - a);
}

export interface CommercialBackupSnapshot {
  schemaVersion: '1.0' | '2.0' | '3.0' | '4.0';
  exportedAt: string;
  checksumSha256: string;
  tables: {
    subscriptionPlans: Array<typeof subscriptionPlans.$inferSelect>;
    users: Array<typeof commercialUsers.$inferSelect>;
    accountTokens?: Array<typeof accountTokens.$inferSelect>;
    travellerProfiles: Array<typeof travellerProfiles.$inferSelect>;
    savedTrips: Array<typeof savedTrips.$inferSelect>;
    savedTripTravellers?: Array<typeof savedTripTravellers.$inferSelect>;
    savedTripDestinations?: Array<typeof savedTripDestinations.$inferSelect>;
    notificationPreferences: Array<typeof notificationPreferences.$inferSelect>;
    expiryReminders?: Array<typeof expiryReminders.$inferSelect>;
    verifiedRuleChangeEvents?: Array<typeof verifiedRuleChangeEvents.$inferSelect>;
    userNotifications?: Array<typeof userNotifications.$inferSelect>;
    notificationDeliveries?: Array<typeof notificationDeliveries.$inferSelect>;
    userSubscriptions: Array<typeof userSubscriptions.$inferSelect>;
    paymentWebhookEvents: Array<typeof paymentWebhookEvents.$inferSelect>;
    affiliatePartners: Array<typeof affiliatePartners.$inferSelect>;
    affiliateCampaigns?: Array<typeof affiliateCampaigns.$inferSelect>;
    affiliateLinks?: Array<typeof affiliateLinks.$inferSelect>;
    affiliateClicks: Array<typeof affiliateClicks.$inferSelect>;
    affiliateConversions?: Array<typeof affiliateConversions.$inferSelect>;
    b2bClients: Array<typeof b2bClients.$inferSelect>;
    b2bApiKeys: Array<typeof b2bApiKeys.$inferSelect>;
    b2bUsageLogs: Array<typeof b2bUsageLogs.$inferSelect>;
    commercialAuditLogs: Array<typeof commercialAuditLogs.$inferSelect>;
  };
}

export interface PostgresCommercialRepositoryOptions {
  database?: typeof defaultDb;
  poolFactory?: typeof createPool;
  apiKeyPepper?: string;
  credentialCipher?: AffiliateCredentialCipher;
  nowProvider?: () => Date;
}

export class PostgresCommercialRepository {
  private readonly db: typeof defaultDb;
  private readonly apiKeyPepper: string;
  private readonly credentialCipher: AffiliateCredentialCipher;
  private readonly adapterRegistry = new AffiliateAdapterRegistry();
  private readonly nowProvider: () => Date;

  constructor(options: PostgresCommercialRepositoryOptions = {}) {
    this.db = options.database ?? defaultDb;
    this.apiKeyPepper =
      options.apiKeyPepper ??
      process.env['B2B_API_KEY_PEPPER'] ??
      crypto.randomBytes(32).toString('hex');
    this.credentialCipher = options.credentialCipher ?? new AffiliateCredentialCipher();
    this.nowProvider = options.nowProvider ?? (() => new Date());
  }

  private nowDate(): Date {
    return this.nowProvider();
  }

  private wrapDbError(context: string, error: unknown): never {
    if (
      error instanceof CommercialValidationError ||
      error instanceof CommercialAccessError ||
      error instanceof CommercialNotFoundError
    ) {
      throw error;
    }
    console.error(`[CommercialDB] ${context}:`, error);
    throw new CommercialDatabaseError('Commercial database operation failed.', {
      cause: error,
    });
  }

  async seedSubscriptionPlans(stripePriceIds?: Partial<Record<SubscriptionPlanCode, string | null>>): Promise<void> {
    try {
      const plans = Object.values(SUBSCRIPTION_PLAN_CATALOG);
      for (const plan of plans) {
        const mappedStripePrice =
          stripePriceIds?.[plan.planCode] ??
          (plan.planCode === 'plus'
            ? (process.env['STRIPE_TEST_PRICE_PLUS'] ?? null)
            : plan.planCode === 'pro_traveller'
              ? (process.env['STRIPE_TEST_PRICE_PRO'] ?? null)
              : null);
        await this.db
          .insert(subscriptionPlans)
          .values({
            planCode: plan.planCode,
            displayName: plan.displayName,
            monthlyPriceCents: plan.monthlyPriceCents,
            currency: plan.currency,
            stripePriceId: mappedStripePrice,
            entitlementsJson: plan,
            updatedAt: this.nowDate(),
          })
          .onConflictDoUpdate({
            target: subscriptionPlans.planCode,
            set: {
              displayName: plan.displayName,
              monthlyPriceCents: plan.monthlyPriceCents,
              currency: plan.currency,
              stripePriceId: mappedStripePrice,
              entitlementsJson: plan,
              updatedAt: this.nowDate(),
            },
          });
      }
    } catch (error) {
      this.wrapDbError('seedSubscriptionPlans', error);
    }
  }

  async recordAudit(entry: {
    actorType: 'user' | 'b2b_client' | 'webhook' | 'system' | 'admin';
    actorId: string;
    action: CommercialAuditAction;
    targetType: string;
    targetId: string;
    ipHash?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.db.insert(commercialAuditLogs).values({
        auditId: crypto.randomUUID(),
        actorType: entry.actorType,
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        ipHash: entry.ipHash ?? null,
        metadata: entry.metadata ?? {},
        createdAt: this.nowDate(),
      });
    } catch (error) {
      this.wrapDbError('recordAudit', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Users (Firebase Auth Upsert + Local Staging Password, Verification & Sessions)
  // ---------------------------------------------------------------------------

  async upsertFirebaseUser(
    firebaseUid: string,
    email: string,
    role: CommercialActorRole = 'user',
    options: { displayName?: string | null; emailVerified?: boolean } = {}
  ): Promise<CommercialUserRecord> {
    const cleanEmail = EmailSchema.parse(email);
    const now = this.nowDate();
    try {
      const existing = await this.db
        .select()
        .from(commercialUsers)
        .where(eq(commercialUsers.firebaseUid, firebaseUid))
        .limit(1);

      if (existing[0]) {
        const shouldVerify = Boolean(options.emailVerified && !existing[0].emailVerified);
        const [updated] = await this.db
          .update(commercialUsers)
          .set({
            email: cleanEmail,
            lastLoginAt: now,
            ...(existing[0].displayName ? {} : { displayName: options.displayName ?? null }),
            ...(shouldVerify ? { emailVerified: true, emailVerifiedAt: now } : {}),
            updatedAt: now,
          })
          .where(eq(commercialUsers.firebaseUid, firebaseUid))
          .returning();
        return this.toUserRecord(updated);
      }

      // Safely link an existing verified-email local account only when Firebase confirms emailVerified
      if (options.emailVerified) {
        const byEmail = await this.db
          .select()
          .from(commercialUsers)
          .where(and(eq(commercialUsers.email, cleanEmail), eq(commercialUsers.accountStatus, 'active')))
          .limit(1);
        if (byEmail[0] && !byEmail[0].firebaseUid) {
          const [linked] = await this.db
            .update(commercialUsers)
            .set({
              firebaseUid,
              emailVerified: true,
              emailVerifiedAt: byEmail[0].emailVerifiedAt ?? now,
              lastLoginAt: now,
              ...(byEmail[0].displayName ? {} : { displayName: options.displayName ?? null }),
              updatedAt: now,
            })
            .where(eq(commercialUsers.userId, byEmail[0].userId))
            .returning();
          return this.toUserRecord(linked);
        }
      }

      const userId = crypto.randomUUID();
      const [inserted] = await this.db
        .insert(commercialUsers)
        .values({
          userId,
          firebaseUid,
          email: cleanEmail,
          displayName: options.displayName ? options.displayName.trim().slice(0, 80) : null,
          passwordHash: null,
          emailVerified: Boolean(options.emailVerified),
          emailVerifiedAt: options.emailVerified ? now : null,
          lastLoginAt: now,
          role,
          accountStatus: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: commercialUsers.firebaseUid,
          set: { email: cleanEmail, lastLoginAt: now, updatedAt: now },
        })
        .returning();

      await this.db
        .insert(notificationPreferences)
        .values({
          userId: inserted.userId,
          emailVerifiedForAlerts: Boolean(options.emailVerified),
          updatedAt: now,
        })
        .onConflictDoNothing();

      await this.recordAudit({
        actorType: 'user',
        actorId: inserted.userId,
        action: 'user.registered',
        targetType: 'user',
        targetId: inserted.userId,
        metadata: { authSource: 'firebase', role },
      });

      return this.toUserRecord(inserted);
    } catch (error) {
      this.wrapDbError('upsertFirebaseUser', error);
    }
  }

  async registerUser(input: {
    email: string;
    password: string;
    displayName?: string | null;
    preferredCurrency?: string;
    role?: CommercialActorRole;
  }): Promise<CommercialUserRecord> {
    assertNoSensitivePii(input, 'registerUser');
    const emailCheck = EmailSchema.safeParse(input.email);
    if (!emailCheck.success) {
      throw new CommercialValidationError('Valid email address is required.');
    }
    if (!input.password || input.password.length < 10) {
      throw new CommercialValidationError('Password must be at least 10 characters.');
    }
    const displayName = input.displayName
      ? z.string().trim().min(1).max(80).parse(input.displayName)
      : null;
    const preferredCurrency = input.preferredCurrency
      ? CurrencyCodeSchema.parse(input.preferredCurrency)
      : 'USD';
    const role: CommercialActorRole = input.role ?? 'user';

    try {
      const existing = await this.db
        .select({ userId: commercialUsers.userId })
        .from(commercialUsers)
        .where(eq(commercialUsers.email, emailCheck.data))
        .limit(1);
      if (existing[0]) {
        throw new CommercialValidationError('An account with this email already exists.');
      }

      const now = this.nowDate();
      const userId = crypto.randomUUID();
      const [inserted] = await this.db
        .insert(commercialUsers)
        .values({
          userId,
          firebaseUid: null,
          email: emailCheck.data,
          displayName,
          preferredCurrency,
          passwordHash: hashPassword(input.password),
          emailVerified: false,
          lastLoginAt: now,
          role,
          accountStatus: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await this.db
        .insert(notificationPreferences)
        .values({ userId, updatedAt: now })
        .onConflictDoNothing();

      await this.recordAudit({
        actorType: 'user',
        actorId: userId,
        action: 'user.registered',
        targetType: 'user',
        targetId: userId,
        metadata: { role },
      });

      return this.toUserRecord(inserted);
    } catch (error) {
      this.wrapDbError('registerUser', error);
    }
  }

  async authenticateUser(email: string, password: string): Promise<CommercialUserRecord> {
    const emailCheck = EmailSchema.safeParse(email);
    if (!emailCheck.success) {
      throw new CommercialAccessError('Invalid credentials.', 401);
    }
    try {
      const rows = await this.db
        .select()
        .from(commercialUsers)
        .where(eq(commercialUsers.email, emailCheck.data))
        .limit(1);
      const user = rows[0];
      if (!user || user.accountStatus !== 'active') {
        throw new CommercialAccessError('Invalid credentials.', 401);
      }
      if (!verifyPassword(password, user.passwordHash)) {
        throw new CommercialAccessError('Invalid credentials.', 401);
      }
      const now = this.nowDate();
      const [updated] = await this.db
        .update(commercialUsers)
        .set({ lastLoginAt: now, updatedAt: now })
        .where(eq(commercialUsers.userId, user.userId))
        .returning();
      await this.recordAudit({
        actorType: 'user',
        actorId: user.userId,
        action: 'user.logged_in',
        targetType: 'user',
        targetId: user.userId,
      });
      return this.toUserRecord(updated);
    } catch (error) {
      this.wrapDbError('authenticateUser', error);
    }
  }

  async getActiveUserWithSecurityState(userId: string): Promise<{
    user: CommercialUserRecord;
    sessionRevokedBefore: Date | null;
    firebaseUid: string | null;
  }> {
    try {
      const rows = await this.db
        .select()
        .from(commercialUsers)
        .where(and(eq(commercialUsers.userId, userId), eq(commercialUsers.accountStatus, 'active')))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('User account not found.');
      }
      return {
        user: this.toUserRecord(rows[0]),
        sessionRevokedBefore: rows[0].sessionRevokedBefore ?? null,
        firebaseUid: rows[0].firebaseUid ?? null,
      };
    } catch (error) {
      this.wrapDbError('getActiveUserWithSecurityState', error);
    }
  }

  async getActiveUserById(userId: string): Promise<CommercialUserRecord> {
    const state = await this.getActiveUserWithSecurityState(userId);
    return state.user;
  }

  async updateUserProfile(
    actingUserId: string,
    patch: {
      displayName?: string | null;
      preferredCurrency?: string;
      defaultPurposeOfTravel?: TravelPurposeScope;
      defaultPassportCode?: string | null;
      defaultResidenceCode?: string | null;
    }
  ): Promise<CommercialUserRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(patch, 'updateUserProfile');

    const updateSet: Partial<typeof commercialUsers.$inferInsert> = {
      updatedAt: this.nowDate(),
    };

    if (patch.displayName !== undefined) {
      updateSet.displayName =
        patch.displayName === null || patch.displayName.trim() === ''
          ? null
          : z.string().trim().min(1).max(80).parse(patch.displayName);
    }
    if (patch.preferredCurrency !== undefined) {
      updateSet.preferredCurrency = CurrencyCodeSchema.parse(patch.preferredCurrency);
    }
    if (patch.defaultPurposeOfTravel !== undefined) {
      updateSet.defaultPurposeOfTravel = TravelPurposeSchema.parse(patch.defaultPurposeOfTravel);
    }
    if (patch.defaultPassportCode !== undefined) {
      updateSet.defaultPassportCode = patch.defaultPassportCode
        ? IsoCountryCodeSchema.parse(patch.defaultPassportCode)
        : null;
    }
    if (patch.defaultResidenceCode !== undefined) {
      updateSet.defaultResidenceCode = patch.defaultResidenceCode
        ? IsoCountryCodeSchema.parse(patch.defaultResidenceCode)
        : null;
    }

    try {
      const [updated] = await this.db
        .update(commercialUsers)
        .set(updateSet)
        .where(and(eq(commercialUsers.userId, actingUserId), eq(commercialUsers.accountStatus, 'active')))
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'user.profile_updated',
        targetType: 'user',
        targetId: actingUserId,
      });

      return this.toUserRecord(updated);
    } catch (error) {
      this.wrapDbError('updateUserProfile', error);
    }
  }

  async revokeUserSessions(actingUserId: string): Promise<{ firebaseUid: string | null }> {
    const state = await this.getActiveUserWithSecurityState(actingUserId);
    const now = this.nowDate();
    try {
      await this.db
        .update(commercialUsers)
        .set({ sessionRevokedBefore: now, updatedAt: now })
        .where(eq(commercialUsers.userId, actingUserId));

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'user.logged_out',
        targetType: 'user',
        targetId: actingUserId,
      });

      return { firebaseUid: state.firebaseUid };
    } catch (error) {
      this.wrapDbError('revokeUserSessions', error);
    }
  }

  async issueAccountToken(
    email: string,
    tokenType: 'email_verification' | 'password_reset',
    ttlMinutes = 30
  ): Promise<
    | { issued: false }
    | { issued: true; userId: string; email: string; rawToken: string; expiresAt: string }
  > {
    const emailCheck = EmailSchema.safeParse(email);
    if (!emailCheck.success) {
      return { issued: false };
    }

    try {
      const rows = await this.db
        .select()
        .from(commercialUsers)
        .where(and(eq(commercialUsers.email, emailCheck.data), eq(commercialUsers.accountStatus, 'active')))
        .limit(1);
      const user = rows[0];
      if (!user) {
        return { issued: false };
      }

      const rawToken = `vg_tok_${crypto.randomBytes(32).toString('base64url')}`;
      const tokenHash = hashAccountToken(rawToken);
      const now = this.nowDate();
      const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);

      await this.db.transaction(async (tx) => {
        await tx
          .update(accountTokens)
          .set({ usedAt: now })
          .where(
            and(
              eq(accountTokens.userId, user.userId),
              eq(accountTokens.tokenType, tokenType),
              isNull(accountTokens.usedAt)
            )
          );

        await tx.insert(accountTokens).values({
          tokenId: crypto.randomUUID(),
          userId: user.userId,
          tokenType,
          tokenHash,
          expiresAt,
          createdAt: now,
        });
      });

      if (tokenType === 'password_reset') {
        await this.recordAudit({
          actorType: 'user',
          actorId: user.userId,
          action: 'user.password_reset_requested',
          targetType: 'user',
          targetId: user.userId,
        });
      }

      return {
        issued: true,
        userId: user.userId,
        email: user.email,
        rawToken,
        expiresAt: expiresAt.toISOString(),
      };
    } catch (error) {
      this.wrapDbError('issueAccountToken', error);
    }
  }

  async confirmEmailVerificationToken(rawToken: string): Promise<CommercialUserRecord> {
    const trimmed = z.string().trim().min(10).max(256).parse(rawToken);
    const tokenHash = hashAccountToken(trimmed);
    const now = this.nowDate();

    try {
      return await this.db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(accountTokens)
          .where(
            and(
              eq(accountTokens.tokenHash, tokenHash),
              eq(accountTokens.tokenType, 'email_verification'),
              isNull(accountTokens.usedAt)
            )
          )
          .limit(1);
        const tokenRow = rows[0];
        if (!tokenRow || tokenRow.expiresAt.getTime() <= now.getTime()) {
          throw new CommercialValidationError('Invalid or expired verification token.');
        }

        await tx
          .update(accountTokens)
          .set({ usedAt: now })
          .where(eq(accountTokens.tokenId, tokenRow.tokenId));

        const [updated] = await tx
          .update(commercialUsers)
          .set({ emailVerified: true, emailVerifiedAt: now, updatedAt: now })
          .where(
            and(
              eq(commercialUsers.userId, tokenRow.userId),
              eq(commercialUsers.accountStatus, 'active')
            )
          )
          .returning();

        if (!updated) {
          throw new CommercialNotFoundError('User account not found.');
        }

        await tx
          .update(notificationPreferences)
          .set({ emailVerifiedForAlerts: true, updatedAt: now })
          .where(eq(notificationPreferences.userId, updated.userId));

        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'user',
          actorId: updated.userId,
          action: 'user.email_verified',
          targetType: 'user',
          targetId: updated.userId,
          metadata: {},
          createdAt: now,
        });

        return this.toUserRecord(updated);
      });
    } catch (error) {
      this.wrapDbError('confirmEmailVerificationToken', error);
    }
  }

  async confirmPasswordResetToken(
    rawToken: string,
    newPassword: string
  ): Promise<CommercialUserRecord> {
    const trimmed = z.string().trim().min(10).max(256).parse(rawToken);
    if (!newPassword || newPassword.length < 10) {
      throw new CommercialValidationError('Password must be at least 10 characters.');
    }
    const tokenHash = hashAccountToken(trimmed);
    const now = this.nowDate();

    try {
      return await this.db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(accountTokens)
          .where(
            and(
              eq(accountTokens.tokenHash, tokenHash),
              eq(accountTokens.tokenType, 'password_reset'),
              isNull(accountTokens.usedAt)
            )
          )
          .limit(1);
        const tokenRow = rows[0];
        if (!tokenRow || tokenRow.expiresAt.getTime() <= now.getTime()) {
          throw new CommercialValidationError('Invalid or expired password recovery token.');
        }

        await tx
          .update(accountTokens)
          .set({ usedAt: now })
          .where(eq(accountTokens.tokenId, tokenRow.tokenId));

        const [updated] = await tx
          .update(commercialUsers)
          .set({
            passwordHash: hashPassword(newPassword),
            sessionRevokedBefore: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(commercialUsers.userId, tokenRow.userId),
              eq(commercialUsers.accountStatus, 'active')
            )
          )
          .returning();

        if (!updated) {
          throw new CommercialNotFoundError('User account not found.');
        }

        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'user',
          actorId: updated.userId,
          action: 'user.password_reset_completed',
          targetType: 'user',
          targetId: updated.userId,
          metadata: { sessionsRevoked: true },
          createdAt: now,
        });

        return this.toUserRecord(updated);
      });
    } catch (error) {
      this.wrapDbError('confirmPasswordResetToken', error);
    }
  }

  private toUserRecord(row: typeof commercialUsers.$inferSelect): CommercialUserRecord {
    return {
      userId: row.userId,
      email: row.email,
      displayName: row.displayName ?? null,
      preferredCurrency: row.preferredCurrency ?? 'USD',
      defaultPurposeOfTravel:
        (row.defaultPurposeOfTravel as TravelPurposeScope) ?? 'short_term_tourism_visitor',
      defaultPassportCode: row.defaultPassportCode ?? null,
      defaultResidenceCode: row.defaultResidenceCode ?? null,
      emailVerified: Boolean(row.emailVerified),
      emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
      lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      role: row.role as CommercialActorRole,
      accountStatus: row.accountStatus as 'active' | 'deleted',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Traveller & Family Profiles (Ownership Enforced + Strict PII Guard)
  // ---------------------------------------------------------------------------

  async saveTravellerProfile(
    actingUserId: string,
    input: {
      profileId?: string;
      label: string;
      relationship?: TravellerRelationship;
      citizenshipCode?: string;
      passportCode?: string;
      passportValidity?: PassportValidityProfile | null;
      residenceCode?: string | null;
      residencePermit?: ResidencePermitProfile | null;
      additionalDocuments?: AdditionalTravelDocument[];
      purposeOfTravel?: TravelPurposeScope;
      preferredCurrency?: string;
      isPrimary?: boolean;
      defaultPreferences?: TravellerDefaultPreferences;
    }
  ): Promise<TravellerProfileRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(input, 'travellerProfile');
    const rawCitizenship = input.citizenshipCode ?? input.passportCode;
    if (!rawCitizenship) {
      throw new CommercialValidationError('Passport citizenshipCode is required.');
    }
    const citizenship = IsoCountryCodeSchema.parse(rawCitizenship);
    const residence = input.residenceCode ? IsoCountryCodeSchema.parse(input.residenceCode) : null;
    const label = z.string().trim().min(1).max(80).parse(input.label);
    const relationship: TravellerRelationship = input.relationship
      ? RelationshipSchema.parse(input.relationship)
      : 'self';
    const purposeOfTravel: TravelPurposeScope = input.purposeOfTravel
      ? TravelPurposeSchema.parse(input.purposeOfTravel)
      : 'short_term_tourism_visitor';
    const preferredCurrency = input.preferredCurrency
      ? CurrencyCodeSchema.parse(input.preferredCurrency)
      : 'USD';
    const defaultPreferences: TravellerDefaultPreferences = input.defaultPreferences
      ? {
          notes: input.defaultPreferences.notes
            ? z.string().trim().max(500).parse(input.defaultPreferences.notes)
            : null,
          defaultStayDays:
            input.defaultPreferences.defaultStayDays != null
              ? z.number().int().min(1).max(365).parse(input.defaultPreferences.defaultStayDays)
              : null,
        }
      : {};

    const entitlements = (await this.resolveUserEntitlements(actingUserId)).entitlements;
    const now = this.nowDate();

    try {
      if (input.profileId) {
        const existing = await this.db
          .select()
          .from(travellerProfiles)
          .where(eq(travellerProfiles.profileId, input.profileId))
          .limit(1);
        if (!existing[0]) {
          throw new CommercialNotFoundError('Traveller profile not found.');
        }
        if (existing[0].userId !== actingUserId) {
          throw new CommercialAccessError('Forbidden: cannot modify another user profile.', 403);
        }

        const updated = await this.db.transaction(async (tx) => {
          if (input.isPrimary === true) {
            await tx
              .update(travellerProfiles)
              .set({ isPrimary: false, updatedAt: now })
              .where(eq(travellerProfiles.userId, actingUserId));
          }
          const [row] = await tx
            .update(travellerProfiles)
            .set({
              label,
              relationship: input.relationship ? relationship : existing[0].relationship,
              citizenshipCode: citizenship,
              passportValidityJson:
                input.passportValidity !== undefined
                  ? input.passportValidity
                  : existing[0].passportValidityJson,
              residenceCode:
                input.residenceCode !== undefined ? residence : existing[0].residenceCode,
              residencePermitJson:
                input.residencePermit !== undefined
                  ? input.residencePermit
                  : existing[0].residencePermitJson,
              additionalDocumentsJson:
                input.additionalDocuments !== undefined
                  ? input.additionalDocuments
                  : existing[0].additionalDocumentsJson,
              purposeOfTravel: input.purposeOfTravel
                ? purposeOfTravel
                : (existing[0].purposeOfTravel as TravelPurposeScope),
              preferredCurrency: input.preferredCurrency
                ? preferredCurrency
                : existing[0].preferredCurrency,
              isPrimary: input.isPrimary ?? existing[0].isPrimary,
              defaultPreferencesJson: input.defaultPreferences
                ? (defaultPreferences as Record<string, unknown>)
                : (existing[0].defaultPreferencesJson as Record<string, unknown>),
              updatedAt: now,
            })
            .where(
              and(
                eq(travellerProfiles.profileId, input.profileId!),
                eq(travellerProfiles.userId, actingUserId)
              )
            )
            .returning();
          return row;
        });

        await this.recordAudit({
          actorType: 'user',
          actorId: actingUserId,
          action: 'profile.saved',
          targetType: 'traveller_profile',
          targetId: updated.profileId,
          metadata: { citizenshipCode: citizenship, relationship: updated.relationship, updated: true },
        });

        return this.toProfileRecord(updated);
      }

      const existingCount = await this.db
        .select({ profileId: travellerProfiles.profileId, isPrimary: travellerProfiles.isPrimary })
        .from(travellerProfiles)
        .where(eq(travellerProfiles.userId, actingUserId));
      if (existingCount.length >= entitlements.maxSavedProfiles) {
        throw new CommercialAccessError(
          `Plan limit reached: maxSavedProfiles=${entitlements.maxSavedProfiles}.`,
          403
        );
      }

      const shouldBePrimary =
        input.isPrimary === true ||
        (input.isPrimary === undefined && existingCount.length === 0 && relationship === 'self');

      const created = await this.db.transaction(async (tx) => {
        if (shouldBePrimary) {
          await tx
            .update(travellerProfiles)
            .set({ isPrimary: false, updatedAt: now })
            .where(eq(travellerProfiles.userId, actingUserId));
        }
        const [row] = await tx
          .insert(travellerProfiles)
          .values({
            profileId: crypto.randomUUID(),
            userId: actingUserId,
            label,
            relationship,
            citizenshipCode: citizenship,
            passportValidityJson: input.passportValidity ?? null,
            residenceCode: residence,
            residencePermitJson: input.residencePermit ?? null,
            additionalDocumentsJson: input.additionalDocuments ?? [],
            purposeOfTravel,
            preferredCurrency,
            isPrimary: shouldBePrimary,
            defaultPreferencesJson: defaultPreferences as Record<string, unknown>,
            createdAt: now,
            updatedAt: now,
          } as any)
          .returning();
        return row;
      });

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'profile.saved',
        targetType: 'traveller_profile',
        targetId: created.profileId,
        metadata: { citizenshipCode: citizenship, relationship: created.relationship },
      });

      return this.toProfileRecord(created);
    } catch (error) {
      this.wrapDbError('saveTravellerProfile', error);
    }
  }

  async listTravellerProfilesForUser(actingUserId: string): Promise<TravellerProfileRecord[]> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(travellerProfiles)
        .where(eq(travellerProfiles.userId, actingUserId))
        .orderBy(desc(travellerProfiles.isPrimary), asc(travellerProfiles.createdAt));
      return rows.map((r) => this.toProfileRecord(r));
    } catch (error) {
      this.wrapDbError('listTravellerProfilesForUser', error);
    }
  }

  async getTravellerProfileByIdForUser(
    actingUserId: string,
    profileId: string
  ): Promise<TravellerProfileRecord> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(travellerProfiles)
        .where(eq(travellerProfiles.profileId, profileId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('Traveller profile not found.');
      }
      if (rows[0].userId !== actingUserId) {
        throw new CommercialAccessError('Forbidden: cross-user traveller profile access denied.', 403);
      }
      return this.toProfileRecord(rows[0]);
    } catch (error) {
      this.wrapDbError('getTravellerProfileByIdForUser', error);
    }
  }

  async deleteTravellerProfileForUser(actingUserId: string, profileId: string): Promise<void> {
    const profile = await this.getTravellerProfileByIdForUser(actingUserId, profileId);
    const now = this.nowDate();
    try {
      await this.db.transaction(async (tx) => {
        const userTrips = await tx
          .select()
          .from(savedTrips)
          .where(eq(savedTrips.userId, actingUserId));

        for (const trip of userTrips) {
          const ids = Array.isArray(trip.travellerProfileIds) ? trip.travellerProfileIds : [];
          if (ids.includes(profile.profileId)) {
            await tx
              .update(savedTrips)
              .set({
                travellerProfileIds: ids.filter((id) => id !== profile.profileId),
                updatedAt: now,
              })
              .where(eq(savedTrips.tripId, trip.tripId));
          }
        }

        await tx
          .delete(travellerProfiles)
          .where(
            and(
              eq(travellerProfiles.profileId, profile.profileId),
              eq(travellerProfiles.userId, actingUserId)
            )
          );

        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'user',
          actorId: actingUserId,
          action: 'profile.deleted',
          targetType: 'traveller_profile',
          targetId: profile.profileId,
          metadata: { relationship: profile.relationship },
          createdAt: now,
        });
      });
    } catch (error) {
      this.wrapDbError('deleteTravellerProfileForUser', error);
    }
  }

  private toProfileRecord(row: typeof travellerProfiles.$inferSelect): TravellerProfileRecord {
    return {
      profileId: row.profileId,
      userId: row.userId,
      label: row.label,
      relationship: (row.relationship as TravellerRelationship) ?? 'self',
      citizenshipCode: row.citizenshipCode,
      passportValidity: (row.passportValidityJson as PassportValidityProfile | null) ?? null,
      residenceCode: row.residenceCode,
      residencePermit: (row.residencePermitJson as ResidencePermitProfile | null) ?? null,
      additionalDocuments:
        (row.additionalDocumentsJson as AdditionalTravelDocument[]) ?? [],
      purposeOfTravel: row.purposeOfTravel as TravelPurposeScope,
      preferredCurrency: row.preferredCurrency ?? 'USD',
      isPrimary: Boolean(row.isPrimary),
      defaultPreferences: (row.defaultPreferencesJson as TravellerDefaultPreferences) ?? {},
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Saved Trips (Multi-Destination, Multi-Traveller, Relational + Snapshot Diff)
  // ---------------------------------------------------------------------------

  private async validateTripTravellerIds(
    actingUserId: string,
    travellerProfileIds: string[]
  ): Promise<TravellerProfileRecord[]> {
    const uniqueIds = Array.from(new Set(travellerProfileIds));
    if (uniqueIds.length === 0) return [];
    const uuidSchema = z.string().uuid();
    for (const id of uniqueIds) {
      if (!uuidSchema.safeParse(id).success) {
        throw new CommercialValidationError(`Invalid traveller profile ID "${id}".`);
      }
    }
    const rows = await this.db
      .select()
      .from(travellerProfiles)
      .where(inArray(travellerProfiles.profileId, uniqueIds));

    if (rows.length !== uniqueIds.length) {
      throw new CommercialNotFoundError('One or more traveller profiles were not found.');
    }
    for (const row of rows) {
      if (row.userId !== actingUserId) {
        throw new CommercialAccessError(
          'Forbidden: cannot attach another user traveller profile to a trip.',
          403
        );
      }
    }
    const byId = new Map(rows.map((r) => [r.profileId, this.toProfileRecord(r)]));
    return uniqueIds.map((id) => byId.get(id)!);
  }

  async createSavedTrip(
    actingUserId: string,
    input: {
      title: string;
      originCode?: string | null;
      passportCode?: string;
      residenceCode?: string | null;
      destinationCodes: string[];
      travellerProfileIds?: string[];
      plannedStayDays?: number | null;
      departureWindowStart?: string | null;
      departureDate?: string | null;
      returnDate?: string | null;
      notes?: string | null;
      savedEligibilitySnapshot?: SavedTripEligibilitySnapshot | null;
    }
  ): Promise<SavedTripRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(input, 'savedTrip');
    const title = z.string().trim().min(1).max(120).parse(input.title);
    const originCode = input.originCode ? IsoCountryCodeSchema.parse(input.originCode) : null;
    const rawDestinations = z.array(IsoCountryCodeSchema).min(1).max(50).parse(input.destinationCodes);
    const destinationCodes = Array.from(new Set(rawDestinations));

    const travellerProfileIds = Array.from(new Set(input.travellerProfileIds ?? []));
    const attachedProfiles = await this.validateTripTravellerIds(actingUserId, travellerProfileIds);

    const resolvedPassportCode = input.passportCode
      ? IsoCountryCodeSchema.parse(input.passportCode)
      : attachedProfiles[0]?.citizenshipCode;
    if (!resolvedPassportCode) {
      throw new CommercialValidationError(
        'Trip requires passportCode or at least one attached traveller profile.'
      );
    }
    const residenceCode =
      input.residenceCode !== undefined
        ? input.residenceCode
          ? IsoCountryCodeSchema.parse(input.residenceCode)
          : null
        : (attachedProfiles[0]?.residenceCode ?? null);

    const departureDate = input.departureDate ? IsoDateSchema.parse(input.departureDate) : null;
    const returnDate = input.returnDate ? IsoDateSchema.parse(input.returnDate) : null;
    if (departureDate && returnDate && returnDate < departureDate) {
      throw new CommercialValidationError('returnDate must be on or after departureDate.');
    }

    let plannedStayDays = input.plannedStayDays ?? null;
    if (plannedStayDays !== null) {
      plannedStayDays = z.number().int().min(1).max(365).parse(plannedStayDays);
    } else if (departureDate && returnDate) {
      plannedStayDays = computeStayDaysInclusive(departureDate, returnDate);
    }

    const notes = input.notes ? z.string().trim().max(1000).parse(input.notes) : null;
    const entitlements = (await this.resolveUserEntitlements(actingUserId)).entitlements;

    try {
      const currentTrips = await this.listSavedTripsForUser(actingUserId);
      if (currentTrips.length >= entitlements.maxSavedTrips) {
        throw new CommercialAccessError(
          `Plan limit reached: maxSavedTrips=${entitlements.maxSavedTrips}.`,
          403
        );
      }

      const now = this.nowDate();
      const tripId = crypto.randomUUID();
      const created = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(savedTrips)
          .values({
            tripId,
            userId: actingUserId,
            title,
            originCode,
            passportCode: resolvedPassportCode,
            residenceCode,
            destinationCodes,
            travellerProfileIds,
            plannedStayDays,
            departureWindowStart: input.departureWindowStart ?? departureDate ?? null,
            departureDate,
            returnDate,
            notes,
            lastEvaluatedAt: input.savedEligibilitySnapshot
              ? new Date(input.savedEligibilitySnapshot.evaluatedAt)
              : null,
            lastDatasetVersion: input.savedEligibilitySnapshot?.datasetVersion ?? null,
            savedEligibilitySnapshotJson: input.savedEligibilitySnapshot ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        for (const profileId of travellerProfileIds) {
          await tx
            .insert(savedTripTravellers)
            .values({ tripId, profileId, createdAt: now })
            .onConflictDoNothing();
        }
        for (let idx = 0; idx < destinationCodes.length; idx++) {
          await tx
            .insert(savedTripDestinations)
            .values({
              tripId,
              destinationCode: destinationCodes[idx],
              sortOrder: idx,
              createdAt: now,
            })
            .onConflictDoNothing();
        }

        return row;
      });

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'trip.saved',
        targetType: 'saved_trip',
        targetId: created.tripId,
        metadata: {
          destinationCount: destinationCodes.length,
          travellerCount: travellerProfileIds.length,
        },
      });

      return this.toTripRecord(created);
    } catch (error) {
      this.wrapDbError('createSavedTrip', error);
    }
  }

  async listSavedTripsForUser(actingUserId: string): Promise<SavedTripRecord[]> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(savedTrips)
        .where(eq(savedTrips.userId, actingUserId))
        .orderBy(sql`${savedTrips.departureDate} ASC NULLS LAST`, desc(savedTrips.createdAt));
      return rows.map((r) => this.toTripRecord(r));
    } catch (error) {
      this.wrapDbError('listSavedTripsForUser', error);
    }
  }

  async getSavedTripByIdForUser(actingUserId: string, tripId: string): Promise<SavedTripRecord> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(savedTrips)
        .where(eq(savedTrips.tripId, tripId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('Saved trip not found.');
      }
      if (rows[0].userId !== actingUserId) {
        throw new CommercialAccessError('Forbidden: cross-user trip access denied.', 403);
      }
      return this.toTripRecord(rows[0]);
    } catch (error) {
      this.wrapDbError('getSavedTripByIdForUser', error);
    }
  }

  async updateSavedTripForUser(
    actingUserId: string,
    tripId: string,
    patch: {
      title?: string;
      originCode?: string | null;
      passportCode?: string;
      residenceCode?: string | null;
      destinationCodes?: string[];
      travellerProfileIds?: string[];
      plannedStayDays?: number | null;
      departureWindowStart?: string | null;
      departureDate?: string | null;
      returnDate?: string | null;
      tripStatus?: SavedTripStatus;
      notes?: string | null;
    }
  ): Promise<SavedTripRecord> {
    const existing = await this.getSavedTripByIdForUser(actingUserId, tripId);
    assertNoSensitivePii(patch, 'updateSavedTrip');

    const title =
      patch.title !== undefined ? z.string().trim().min(1).max(120).parse(patch.title) : existing.title;
    const originCode =
      patch.originCode !== undefined
        ? patch.originCode
          ? IsoCountryCodeSchema.parse(patch.originCode)
          : null
        : existing.originCode;
    const destinationCodes =
      patch.destinationCodes !== undefined
        ? Array.from(new Set(z.array(IsoCountryCodeSchema).min(1).max(50).parse(patch.destinationCodes)))
        : existing.destinationCodes;

    const travellerProfileIds =
      patch.travellerProfileIds !== undefined
        ? Array.from(new Set(patch.travellerProfileIds))
        : existing.travellerProfileIds;
    const attachedProfiles = await this.validateTripTravellerIds(actingUserId, travellerProfileIds);

    const passportCode = patch.passportCode
      ? IsoCountryCodeSchema.parse(patch.passportCode)
      : attachedProfiles[0]?.citizenshipCode ?? existing.passportCode;
    const residenceCode =
      patch.residenceCode !== undefined
        ? patch.residenceCode
          ? IsoCountryCodeSchema.parse(patch.residenceCode)
          : null
        : existing.residenceCode;

    const departureDate =
      patch.departureDate !== undefined
        ? patch.departureDate
          ? IsoDateSchema.parse(patch.departureDate)
          : null
        : existing.departureDate;
    const returnDate =
      patch.returnDate !== undefined
        ? patch.returnDate
          ? IsoDateSchema.parse(patch.returnDate)
          : null
        : existing.returnDate;
    if (departureDate && returnDate && returnDate < departureDate) {
      throw new CommercialValidationError('returnDate must be on or after departureDate.');
    }

    let plannedStayDays =
      patch.plannedStayDays !== undefined
        ? patch.plannedStayDays !== null
          ? z.number().int().min(1).max(365).parse(patch.plannedStayDays)
          : null
        : existing.plannedStayDays;
    if (
      patch.plannedStayDays === undefined &&
      (patch.departureDate !== undefined || patch.returnDate !== undefined) &&
      departureDate &&
      returnDate
    ) {
      plannedStayDays = computeStayDaysInclusive(departureDate, returnDate) ?? plannedStayDays;
    }

    const notes =
      patch.notes !== undefined
        ? patch.notes
          ? z.string().trim().max(1000).parse(patch.notes)
          : null
        : existing.notes;
    const tripStatus: SavedTripStatus =
      patch.tripStatus !== undefined
        ? z.enum(['active', 'cancelled']).parse(patch.tripStatus)
        : (existing.tripStatus ?? 'active');
    const now = this.nowDate();

    try {
      const updated = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(savedTrips)
          .set({
            title,
            originCode,
            passportCode,
            residenceCode,
            destinationCodes,
            travellerProfileIds,
            plannedStayDays,
            departureWindowStart:
              patch.departureWindowStart !== undefined
                ? patch.departureWindowStart
                : (departureDate ?? existing.departureWindowStart),
            departureDate,
            returnDate,
            tripStatus,
            notes,
            updatedAt: now,
          })
          .where(and(eq(savedTrips.tripId, tripId), eq(savedTrips.userId, actingUserId)))
          .returning();

        if (patch.travellerProfileIds !== undefined) {
          await tx.delete(savedTripTravellers).where(eq(savedTripTravellers.tripId, tripId));
          for (const profileId of travellerProfileIds) {
            await tx
              .insert(savedTripTravellers)
              .values({ tripId, profileId, createdAt: now })
              .onConflictDoNothing();
          }
        }

        if (patch.destinationCodes !== undefined) {
          await tx.delete(savedTripDestinations).where(eq(savedTripDestinations.tripId, tripId));
          for (let idx = 0; idx < destinationCodes.length; idx++) {
            await tx
              .insert(savedTripDestinations)
              .values({
                tripId,
                destinationCode: destinationCodes[idx],
                sortOrder: idx,
                createdAt: now,
              })
              .onConflictDoNothing();
          }
        }

        return row;
      });

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'trip.updated',
        targetType: 'saved_trip',
        targetId: updated.tripId,
        metadata: {
          destinationCount: destinationCodes.length,
          travellerCount: travellerProfileIds.length,
        },
      });

      return this.toTripRecord(updated);
    } catch (error) {
      this.wrapDbError('updateSavedTripForUser', error);
    }
  }

  async saveTripEligibilitySnapshot(
    actingUserId: string,
    tripId: string,
    snapshot: SavedTripEligibilitySnapshot,
    changesCount: number
  ): Promise<SavedTripRecord> {
    await this.getSavedTripByIdForUser(actingUserId, tripId);
    const now = this.nowDate();
    try {
      const [updated] = await this.db
        .update(savedTrips)
        .set({
          lastEvaluatedAt: new Date(snapshot.evaluatedAt),
          lastDatasetVersion: snapshot.datasetVersion,
          savedEligibilitySnapshotJson: snapshot,
          updatedAt: now,
        })
        .where(and(eq(savedTrips.tripId, tripId), eq(savedTrips.userId, actingUserId)))
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'trip.rechecked',
        targetType: 'saved_trip',
        targetId: tripId,
        metadata: {
          datasetVersion: snapshot.datasetVersion,
          travellerCount: snapshot.byTraveller.length,
          changesCount,
        },
      });

      return this.toTripRecord(updated);
    } catch (error) {
      this.wrapDbError('saveTripEligibilitySnapshot', error);
    }
  }

  async deleteSavedTripForUser(actingUserId: string, tripId: string): Promise<void> {
    const trip = await this.getSavedTripByIdForUser(actingUserId, tripId);
    try {
      await this.db
        .delete(savedTrips)
        .where(and(eq(savedTrips.tripId, trip.tripId), eq(savedTrips.userId, actingUserId)));
      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'trip.deleted',
        targetType: 'saved_trip',
        targetId: trip.tripId,
      });
    } catch (error) {
      this.wrapDbError('deleteSavedTripForUser', error);
    }
  }

  private toTripRecord(row: typeof savedTrips.$inferSelect): SavedTripRecord {
    return {
      tripId: row.tripId,
      userId: row.userId,
      title: row.title,
      originCode: row.originCode ?? null,
      passportCode: row.passportCode,
      residenceCode: row.residenceCode,
      destinationCodes: row.destinationCodes,
      travellerProfileIds: Array.isArray(row.travellerProfileIds) ? row.travellerProfileIds : [],
      plannedStayDays: row.plannedStayDays,
      departureWindowStart: row.departureWindowStart,
      departureDate: row.departureDate ?? null,
      returnDate: row.returnDate ?? null,
      tripStatus: (row.tripStatus as SavedTripStatus) ?? 'active',
      notes: row.notes,
      lastEvaluatedAt: row.lastEvaluatedAt ? row.lastEvaluatedAt.toISOString() : null,
      lastDatasetVersion: row.lastDatasetVersion ?? null,
      savedEligibilitySnapshot:
        (row.savedEligibilitySnapshotJson as SavedTripEligibilitySnapshot | null) ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toNotificationPrefRecord(
    row: typeof notificationPreferences.$inferSelect
  ): NotificationPreferenceRecord {
    return {
      userId: row.userId,
      inAppEnabled: row.inAppEnabled,
      emailEnabled: row.emailEnabled,
      ruleChangeAlertsEnabled: row.ruleChangeAlertsEnabled,
      savedTripAlertsEnabled: row.savedTripAlertsEnabled,
      tripRemindersEnabled: row.tripRemindersEnabled,
      passportExpiryRemindersEnabled: row.passportExpiryRemindersEnabled,
      visaExpiryRemindersEnabled: row.visaExpiryRemindersEnabled,
      tripReminderDays: Array.isArray(row.tripReminderDays)
        ? row.tripReminderDays
        : [30, 14, 7, 3, 1],
      expiryReminderDays: Array.isArray(row.expiryReminderDays)
        ? row.expiryReminderDays
        : [180, 90, 60, 30],
      timezone: row.timezone || 'UTC',
      quietHoursEnabled: row.quietHoursEnabled,
      quietHoursStart: row.quietHoursStart ?? null,
      quietHoursEnd: row.quietHoursEnd ?? null,
      marketingOptIn: row.marketingOptIn,
      emailVerifiedForAlerts: row.emailVerifiedForAlerts,
      consentRecordedAt: row.consentRecordedAt ? row.consentRecordedAt.toISOString() : null,
      unsubscribedAt: row.unsubscribedAt ? row.unsubscribedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getNotificationPreferences(actingUserId: string): Promise<NotificationPreferenceRecord> {
    const user = await this.getActiveUserById(actingUserId);
    const now = this.nowDate();
    try {
      const existing = await this.db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, actingUserId))
        .limit(1);
      if (existing[0]) {
        return this.toNotificationPrefRecord(existing[0]);
      }
      const [inserted] = await this.db
        .insert(notificationPreferences)
        .values({
          userId: actingUserId,
          emailVerifiedForAlerts: Boolean(user.emailVerified),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: notificationPreferences.userId,
          set: { updatedAt: now },
        })
        .returning();
      return this.toNotificationPrefRecord(inserted);
    } catch (error) {
      this.wrapDbError('getNotificationPreferences', error);
    }
  }

  async updateNotificationPreferences(
    actingUserId: string,
    patch: {
      inAppEnabled?: boolean;
      emailEnabled?: boolean;
      ruleChangeAlertsEnabled?: boolean;
      savedTripAlertsEnabled?: boolean;
      tripRemindersEnabled?: boolean;
      passportExpiryRemindersEnabled?: boolean;
      visaExpiryRemindersEnabled?: boolean;
      tripReminderDays?: number[];
      expiryReminderDays?: number[];
      timezone?: string;
      quietHoursEnabled?: boolean;
      quietHoursStart?: string | null;
      quietHoursEnd?: string | null;
      marketingOptIn?: boolean;
      unsubscribeAll?: boolean;
    }
  ): Promise<NotificationPreferenceRecord> {
    const user = await this.getActiveUserById(actingUserId);
    const now = this.nowDate();
    try {
      const currentRows = await this.db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, actingUserId))
        .limit(1);
      const current = currentRows[0];

      const timezone =
        patch.timezone !== undefined
          ? validateIanaTimezone(patch.timezone)
          : (current?.timezone ?? 'UTC');

      const tripReminderDays =
        patch.tripReminderDays !== undefined
          ? normalizeReminderDaysArray(patch.tripReminderDays, {
              min: 0,
              max: 365,
              fieldName: 'tripReminderDays',
            })
          : (current?.tripReminderDays ?? [30, 14, 7, 3, 1]);

      const expiryReminderDays =
        patch.expiryReminderDays !== undefined
          ? normalizeReminderDaysArray(patch.expiryReminderDays, {
              min: 1,
              max: 365,
              fieldName: 'expiryReminderDays',
            })
          : (current?.expiryReminderDays ?? [180, 90, 60, 30]);

      const quietHoursEnabled = patch.quietHoursEnabled ?? current?.quietHoursEnabled ?? false;
      const quietHoursStart =
        patch.quietHoursStart !== undefined
          ? patch.quietHoursStart
            ? TimeHHMMSchema.parse(patch.quietHoursStart)
            : null
          : (current?.quietHoursStart ?? null);
      const quietHoursEnd =
        patch.quietHoursEnd !== undefined
          ? patch.quietHoursEnd
            ? TimeHHMMSchema.parse(patch.quietHoursEnd)
            : null
          : (current?.quietHoursEnd ?? null);

      if (quietHoursEnabled && (!quietHoursStart || !quietHoursEnd)) {
        throw new CommercialValidationError(
          'quietHoursStart and quietHoursEnd (HH:MM) are required when quiet hours are enabled.'
        );
      }

      const nextEmailEnabled = patch.unsubscribeAll
        ? false
        : (patch.emailEnabled ?? current?.emailEnabled ?? false);
      const nextRuleChange = patch.ruleChangeAlertsEnabled ?? current?.ruleChangeAlertsEnabled ?? true;
      const nextSavedTrip = patch.savedTripAlertsEnabled ?? current?.savedTripAlertsEnabled ?? true;
      const nextTripRem = patch.tripRemindersEnabled ?? current?.tripRemindersEnabled ?? true;
      const nextPassportRem =
        patch.passportExpiryRemindersEnabled ?? current?.passportExpiryRemindersEnabled ?? true;
      const nextVisaRem =
        patch.visaExpiryRemindersEnabled ?? current?.visaExpiryRemindersEnabled ?? true;
      const nextMarketing = patch.unsubscribeAll
        ? false
        : (patch.marketingOptIn ?? current?.marketingOptIn ?? false);

      const emailOptInRequested =
        !patch.unsubscribeAll && (patch.emailEnabled === true || patch.marketingOptIn === true);

      const nextValues = {
        userId: actingUserId,
        inAppEnabled: patch.inAppEnabled ?? current?.inAppEnabled ?? true,
        emailEnabled: nextEmailEnabled,
        ruleChangeAlertsEnabled: nextRuleChange,
        savedTripAlertsEnabled: nextSavedTrip,
        tripRemindersEnabled: nextTripRem,
        passportExpiryRemindersEnabled: nextPassportRem,
        visaExpiryRemindersEnabled: nextVisaRem,
        tripReminderDays,
        expiryReminderDays,
        timezone,
        quietHoursEnabled,
        quietHoursStart,
        quietHoursEnd,
        marketingOptIn: nextMarketing,
        emailVerifiedForAlerts: current?.emailVerifiedForAlerts ?? Boolean(user.emailVerified),
        consentRecordedAt: emailOptInRequested ? now : (current?.consentRecordedAt ?? null),
        unsubscribedAt: patch.unsubscribeAll || patch.emailEnabled === false
          ? now
          : patch.emailEnabled === true
            ? null
            : (current?.unsubscribedAt ?? null),
        updatedAt: now,
      };

      const [saved] = await this.db
        .insert(notificationPreferences)
        .values(nextValues)
        .onConflictDoUpdate({
          target: notificationPreferences.userId,
          set: nextValues,
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: patch.unsubscribeAll ? 'notifications.unsubscribed' : 'notifications.updated',
        targetType: 'notification_preferences',
        targetId: actingUserId,
        metadata: {
          inAppEnabled: saved.inAppEnabled,
          emailEnabled: saved.emailEnabled,
          ruleChangeAlertsEnabled: saved.ruleChangeAlertsEnabled,
          savedTripAlertsEnabled: saved.savedTripAlertsEnabled,
          tripRemindersEnabled: saved.tripRemindersEnabled,
          passportExpiryRemindersEnabled: saved.passportExpiryRemindersEnabled,
          visaExpiryRemindersEnabled: saved.visaExpiryRemindersEnabled,
          unsubscribed: Boolean(patch.unsubscribeAll),
        },
      });

      return this.toNotificationPrefRecord(saved);
    } catch (error) {
      this.wrapDbError('updateNotificationPreferences', error);
    }
  }

  private toExpiryReminderRecord(
    row: typeof expiryReminders.$inferSelect
  ): ExpiryReminderRecord {
    return {
      expiryId: row.expiryId,
      userId: row.userId,
      profileId: row.profileId ?? null,
      documentKind: row.documentKind as ExpiryDocumentKind,
      label: row.label,
      countryCode: row.countryCode ?? null,
      expiryDate: row.expiryDate,
      reminderDays: Array.isArray(row.reminderDays) ? row.reminderDays : [180, 90, 60, 30],
      notes: row.notes ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listExpiryRemindersForUser(actingUserId: string): Promise<ExpiryReminderRecord[]> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(expiryReminders)
        .where(eq(expiryReminders.userId, actingUserId))
        .orderBy(asc(expiryReminders.expiryDate), desc(expiryReminders.createdAt));
      return rows.map((r) => this.toExpiryReminderRecord(r));
    } catch (error) {
      this.wrapDbError('listExpiryRemindersForUser', error);
    }
  }

  async saveExpiryReminder(
    actingUserId: string,
    input: {
      expiryId?: string;
      profileId?: string | null;
      documentKind: ExpiryDocumentKind;
      label: string;
      countryCode?: string | null;
      expiryDate: string;
      reminderDays?: number[];
      notes?: string | null;
    }
  ): Promise<ExpiryReminderRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(input, 'saveExpiryReminder');

    const documentKind = z.enum(['passport', 'visa']).parse(input.documentKind);
    const label = z.string().trim().min(1).max(80).parse(input.label);
    const expiryDate = IsoDateSchema.parse(input.expiryDate);
    const countryCode = input.countryCode
      ? IsoCountryCodeSchema.parse(input.countryCode)
      : null;
    const notes = input.notes ? z.string().trim().max(240).parse(input.notes) : null;
    if (
      /(passport\s*number|visa\s*number|passport\s*scan|date\s*of\s*birth|\bdob\b|\bssn\b)/i.test(
        `${label} ${notes ?? ''}`
      )
    ) {
      throw new CommercialValidationError(
        'Do not enter passport numbers, visa numbers, document scans, or birthdates. Store only expiry date and non-sensitive label.'
      );
    }

    const reminderDays = input.reminderDays
      ? normalizeReminderDaysArray(input.reminderDays, {
          min: 1,
          max: 365,
          fieldName: 'reminderDays',
        })
      : [180, 90, 60, 30];

    let profileId: string | null = input.profileId ?? null;
    if (profileId) {
      await this.getTravellerProfileByIdForUser(actingUserId, profileId);
    }

    const now = this.nowDate();
    try {
      let expiryId = input.expiryId;
      if (expiryId) {
        const existing = await this.db
          .select()
          .from(expiryReminders)
          .where(eq(expiryReminders.expiryId, expiryId))
          .limit(1);
        if (!existing[0]) {
          throw new CommercialNotFoundError('Expiry reminder not found.');
        }
        if (existing[0].userId !== actingUserId) {
          throw new CommercialAccessError('Forbidden: cross-user expiry reminder access denied.', 403);
        }
      } else {
        expiryId = crypto.randomUUID();
      }

      const [saved] = await this.db
        .insert(expiryReminders)
        .values({
          expiryId,
          userId: actingUserId,
          profileId,
          documentKind,
          label,
          countryCode,
          expiryDate,
          reminderDays,
          notes,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: expiryReminders.expiryId,
          set: {
            profileId,
            documentKind,
            label,
            countryCode,
            expiryDate,
            reminderDays,
            notes,
            updatedAt: now,
          },
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'notifications.expiry_saved',
        targetType: 'expiry_reminder',
        targetId: saved.expiryId,
        metadata: {
          documentKind: saved.documentKind,
          hasProfileLink: Boolean(saved.profileId),
          countryCode: saved.countryCode,
        },
      });

      return this.toExpiryReminderRecord(saved);
    } catch (error) {
      this.wrapDbError('saveExpiryReminder', error);
    }
  }

  async deleteExpiryReminderForUser(actingUserId: string, expiryId: string): Promise<void> {
    await this.getActiveUserById(actingUserId);
    try {
      const existing = await this.db
        .select()
        .from(expiryReminders)
        .where(eq(expiryReminders.expiryId, expiryId))
        .limit(1);
      if (!existing[0]) {
        throw new CommercialNotFoundError('Expiry reminder not found.');
      }
      if (existing[0].userId !== actingUserId) {
        throw new CommercialAccessError('Forbidden: cross-user expiry reminder deletion denied.', 403);
      }

      await this.db
        .delete(expiryReminders)
        .where(and(eq(expiryReminders.expiryId, expiryId), eq(expiryReminders.userId, actingUserId)));

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'notifications.expiry_deleted',
        targetType: 'expiry_reminder',
        targetId: expiryId,
        metadata: { documentKind: existing[0].documentKind },
      });
    } catch (error) {
      this.wrapDbError('deleteExpiryReminderForUser', error);
    }
  }

  async exportUserData(actingUserId: string): Promise<AccountExportPayload> {
    const user = await this.getActiveUserById(actingUserId);
    try {
      const [profiles, trips, prefRows, expiryRows, notificationRows, subRows, ent] =
        await Promise.all([
          this.listTravellerProfilesForUser(actingUserId),
          this.listSavedTripsForUser(actingUserId),
          this.db
            .select()
            .from(notificationPreferences)
            .where(eq(notificationPreferences.userId, actingUserId))
            .limit(1),
          this.listExpiryRemindersForUser(actingUserId),
          this.db
            .select()
            .from(userNotifications)
            .where(eq(userNotifications.userId, actingUserId))
            .orderBy(desc(userNotifications.createdAt))
            .limit(200),
          this.db
            .select()
            .from(userSubscriptions)
            .where(eq(userSubscriptions.userId, actingUserId))
            .orderBy(desc(userSubscriptions.updatedAt)),
          this.resolveUserEntitlements(actingUserId),
        ]);

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'user.exported',
        targetType: 'user',
        targetId: actingUserId,
      });

      const pref = prefRows[0];
      return {
        exportedAt: this.nowDate().toISOString(),
        user,
        travellerProfiles: profiles,
        savedTrips: trips,
        notificationPreferences: pref ? this.toNotificationPrefRecord(pref) : null,
        expiryReminders: expiryRows,
        notifications: notificationRows.map((n) => ({
          notificationId: n.notificationId,
          userId: n.userId,
          category: n.category as UserNotificationRecord['category'],
          title: n.title,
          message: n.message,
          destinationCode: n.destinationCode ?? null,
          tripId: n.tripId ?? null,
          profileId: n.profileId ?? null,
          expiryReminderId: n.expiryReminderId ?? null,
          ruleEventId: n.ruleEventId ?? null,
          sourceUrl: n.sourceUrl ?? null,
          sourceAuthority: n.sourceAuthority ?? null,
          isRead: n.isRead,
          readAt: n.readAt ? n.readAt.toISOString() : null,
          metadata: (n.metadataJson ?? {}) as NotificationMetadata,
          createdAt: n.createdAt.toISOString(),
        })),
        subscriptions: subRows.map((s) => this.toSubscriptionRecord(s)),
        effectiveEntitlements: ent,
      };
    } catch (error) {
      this.wrapDbError('exportUserData', error);
    }
  }

  /**
   * Deletes user row inside PostgreSQL transaction, validating cascade deletion across
   * profiles, saved trips, preferences, tokens, and B2B clients while preserving
   * anonymized affiliate click records (user_id SET NULL) and billing/refund compliance audit trail.
   */
  async deleteUserAccount(actingUserId: string): Promise<{ hadActivePaidSubscription: boolean }> {
    await this.getActiveUserById(actingUserId);
    try {
      const latestSub = await this.getLatestSubscriptionForUser(actingUserId);
      const hadActivePaidSubscription = Boolean(
        latestSub &&
          latestSub.planCode !== 'free' &&
          latestSub.status === 'active' &&
          !latestSub.cancelAtPeriodEnd
      );
      const now = this.nowDate();
      await this.db.transaction(async (tx) => {
        if (latestSub) {
          await tx.insert(commercialAuditLogs).values({
            auditId: crypto.randomUUID(),
            actorType: 'system',
            actorId: 'billing_compliance',
            action: 'subscription.canceled',
            targetType: 'subscription',
            targetId: latestSub.subscriptionId,
            metadata: {
              reason: 'account_deleted_by_user',
              planCode: latestSub.planCode,
              provider: latestSub.provider,
              providerCustomerId: latestSub.providerCustomerId,
              providerSubscriptionId: latestSub.providerSubscriptionId,
              compliancePreserved: true,
            },
            createdAt: now,
          });
        }
        await tx.delete(commercialUsers).where(eq(commercialUsers.userId, actingUserId));
        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'user',
          actorId: actingUserId,
          action: 'user.deleted',
          targetType: 'user',
          targetId: actingUserId,
          metadata: {
            hardCascadeDeleted: true,
            hadActivePaidSubscription,
            billingComplianceAuditPreserved: Boolean(latestSub),
          },
          createdAt: now,
        });
      });
      return { hadActivePaidSubscription };
    } catch (error) {
      this.wrapDbError('deleteUserAccount', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Subscriptions, Entitlement Resolution & Webhook Ledger
  // ---------------------------------------------------------------------------

  async resolveUserEntitlements(userId: string): Promise<ResolvedUserEntitlements> {
    const nowDate = this.nowDate();
    const nowMs = nowDate.getTime();
    const nowIso = nowDate.toISOString();

    try {
      const rows = await this.db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, userId))
        .orderBy(desc(userSubscriptions.updatedAt))
        .limit(1);

      const latest = rows[0];
      if (!latest) {
        return {
          userId,
          effectivePlanCode: 'free',
          subscriptionStatus: 'none',
          entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
          downgradedToFreeReason: null,
          evaluatedAt: nowIso,
        };
      }

      if (latest.refundedAt) {
        return {
          userId,
          effectivePlanCode: 'free',
          subscriptionStatus: latest.status as SubscriptionStatus,
          entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
          downgradedToFreeReason: 'subscription_refunded',
          evaluatedAt: nowIso,
        };
      }

      const periodEndMs = latest.currentPeriodEnd.getTime();
      const planCode = latest.planCode as SubscriptionPlanCode;

      if (latest.status === 'active') {
        if (nowMs <= periodEndMs) {
          return {
            userId,
            effectivePlanCode: planCode,
            subscriptionStatus: 'active',
            entitlements: SUBSCRIPTION_PLAN_CATALOG[planCode],
            downgradedToFreeReason: null,
            evaluatedAt: nowIso,
          };
        }
        return {
          userId,
          effectivePlanCode: 'free',
          subscriptionStatus: 'expired',
          entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
          downgradedToFreeReason: 'subscription_period_elapsed',
          evaluatedAt: nowIso,
        };
      }

      if (latest.status === 'canceled') {
        if (latest.cancelAtPeriodEnd && nowMs <= periodEndMs) {
          return {
            userId,
            effectivePlanCode: planCode,
            subscriptionStatus: 'canceled',
            entitlements: SUBSCRIPTION_PLAN_CATALOG[planCode],
            downgradedToFreeReason: null,
            evaluatedAt: nowIso,
          };
        }
        return {
          userId,
          effectivePlanCode: 'free',
          subscriptionStatus: 'canceled',
          entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
          downgradedToFreeReason: 'subscription_canceled',
          evaluatedAt: nowIso,
        };
      }

      if (latest.status === 'past_due') {
        const graceMs = latest.graceUntil ? latest.graceUntil.getTime() : NaN;
        if (Number.isFinite(graceMs) && nowMs <= graceMs) {
          return {
            userId,
            effectivePlanCode: planCode,
            subscriptionStatus: 'past_due',
            entitlements: SUBSCRIPTION_PLAN_CATALOG[planCode],
            downgradedToFreeReason: null,
            evaluatedAt: nowIso,
          };
        }
        return {
          userId,
          effectivePlanCode: 'free',
          subscriptionStatus: 'past_due',
          entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
          downgradedToFreeReason: 'payment_failed_grace_expired',
          evaluatedAt: nowIso,
        };
      }

      return {
        userId,
        effectivePlanCode: 'free',
        subscriptionStatus: latest.status as SubscriptionStatus,
        entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
        downgradedToFreeReason:
          latest.status === 'expired' ? 'subscription_expired' : 'subscription_incomplete',
        evaluatedAt: nowIso,
      };
    } catch (error) {
      this.wrapDbError('resolveUserEntitlements', error);
    }
  }

  async getLatestSubscriptionForUser(userId: string): Promise<SubscriptionRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, userId))
        .orderBy(desc(userSubscriptions.updatedAt))
        .limit(1);
      return rows[0] ? this.toSubscriptionRecord(rows[0]) : null;
    } catch (error) {
      this.wrapDbError('getLatestSubscriptionForUser', error);
    }
  }

  async upsertSubscriptionFromWebhook(input: {
    provider: PaymentProviderName;
    providerEventId: string;
    eventType: string;
    payloadSha256: string;
    userId: string;
    planCode: SubscriptionPlanCode;
    status: SubscriptionStatus;
    providerCustomerId?: string | null;
    providerSubscriptionId?: string | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
    graceUntil?: Date | null;
    lastInvoiceId?: string | null;
    refundedAt?: Date | null;
    auditAction: CommercialAuditAction;
  }): Promise<{ duplicate: boolean; subscription: SubscriptionRecord | null }> {
    const now = this.nowDate();
    try {
      return await this.db.transaction(async (tx) => {
        const insertedLedger = await tx
          .insert(paymentWebhookEvents)
          .values({
            eventPk: crypto.randomUUID(),
            provider: input.provider,
            providerEventId: input.providerEventId,
            eventType: input.eventType,
            signatureVerified: true,
            payloadSha256: input.payloadSha256,
            processingStatus: 'processed',
            processedAt: now,
          })
          .onConflictDoNothing({
            target: [paymentWebhookEvents.provider, paymentWebhookEvents.providerEventId],
          })
          .returning();

        if (!insertedLedger[0]) {
          await tx.insert(commercialAuditLogs).values({
            auditId: crypto.randomUUID(),
            actorType: 'webhook',
            actorId: input.provider,
            action: 'webhook.duplicate_ignored',
            targetType: 'payment_webhook',
            targetId: input.providerEventId,
            metadata: { eventType: input.eventType },
            createdAt: now,
          });
          const currentRows = await tx
            .select()
            .from(userSubscriptions)
            .where(eq(userSubscriptions.userId, input.userId))
            .orderBy(desc(userSubscriptions.updatedAt))
            .limit(1);
          return {
            duplicate: true,
            subscription: currentRows[0] ? this.toSubscriptionRecord(currentRows[0]) : null,
          };
        }

        await this.ensurePlanExistsInTx(tx, input.planCode, now);

        const existing = input.providerSubscriptionId
          ? await tx
              .select()
              .from(userSubscriptions)
              .where(eq(userSubscriptions.providerSubscriptionId, input.providerSubscriptionId))
              .limit(1)
          : await tx
              .select()
              .from(userSubscriptions)
              .where(eq(userSubscriptions.userId, input.userId))
              .orderBy(desc(userSubscriptions.updatedAt))
              .limit(1);

        let saved: typeof userSubscriptions.$inferSelect;
        if (existing[0]) {
          const [updated] = await tx
            .update(userSubscriptions)
            .set({
              planCode: input.planCode,
              provider: input.provider,
              providerCustomerId: input.providerCustomerId ?? existing[0].providerCustomerId,
              providerSubscriptionId:
                input.providerSubscriptionId ?? existing[0].providerSubscriptionId,
              status: input.status,
              currentPeriodStart: input.currentPeriodStart,
              currentPeriodEnd: input.currentPeriodEnd,
              cancelAtPeriodEnd: input.cancelAtPeriodEnd,
              graceUntil: input.graceUntil ?? null,
              lastInvoiceId: input.lastInvoiceId ?? existing[0].lastInvoiceId,
              refundedAt: input.refundedAt ?? existing[0].refundedAt,
              updatedAt: now,
            })
            .where(eq(userSubscriptions.subscriptionId, existing[0].subscriptionId))
            .returning();
          saved = updated;
        } else {
          const [inserted] = await tx
            .insert(userSubscriptions)
            .values({
              subscriptionId: crypto.randomUUID(),
              userId: input.userId,
              planCode: input.planCode,
              provider: input.provider,
              providerCustomerId: input.providerCustomerId ?? null,
              providerSubscriptionId: input.providerSubscriptionId ?? null,
              status: input.status,
              currentPeriodStart: input.currentPeriodStart,
              currentPeriodEnd: input.currentPeriodEnd,
              cancelAtPeriodEnd: input.cancelAtPeriodEnd,
              graceUntil: input.graceUntil ?? null,
              lastInvoiceId: input.lastInvoiceId ?? null,
              refundedAt: input.refundedAt ?? null,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          saved = inserted;
        }

        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'webhook',
          actorId: input.provider,
          action: input.auditAction,
          targetType: 'subscription',
          targetId: saved.subscriptionId,
          metadata: {
            providerEventId: input.providerEventId,
            eventType: input.eventType,
            status: saved.status,
            planCode: saved.planCode,
            refundedAt: saved.refundedAt ? saved.refundedAt.toISOString() : null,
          },
          createdAt: now,
        });

        return { duplicate: false, subscription: this.toSubscriptionRecord(saved) };
      });
    } catch (error) {
      this.wrapDbError('upsertSubscriptionFromWebhook', error);
    }
  }

  async upsertSubscriptionState(input: {
    userId: string;
    planCode: SubscriptionPlanCode;
    status: SubscriptionStatus;
    provider?: PaymentProviderName;
    providerCustomerId?: string | null;
    providerSubscriptionId?: string | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd?: boolean;
    graceUntil?: Date | null;
    lastInvoiceId?: string | null;
    refundedAt?: Date | null;
  }): Promise<SubscriptionRecord> {
    const now = this.nowDate();
    try {
      return await this.db.transaction(async (tx) => {
        await this.ensurePlanExistsInTx(tx, input.planCode, now);
        const existing = await tx
          .select()
          .from(userSubscriptions)
          .where(eq(userSubscriptions.userId, input.userId))
          .orderBy(desc(userSubscriptions.updatedAt))
          .limit(1);

        let saved: typeof userSubscriptions.$inferSelect;
        if (existing[0]) {
          const [updated] = await tx
            .update(userSubscriptions)
            .set({
              planCode: input.planCode,
              provider: input.provider ?? existing[0].provider,
              providerCustomerId: input.providerCustomerId ?? existing[0].providerCustomerId,
              providerSubscriptionId: input.providerSubscriptionId ?? existing[0].providerSubscriptionId,
              status: input.status,
              currentPeriodStart: input.currentPeriodStart,
              currentPeriodEnd: input.currentPeriodEnd,
              cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? existing[0].cancelAtPeriodEnd,
              graceUntil: input.graceUntil ?? null,
              lastInvoiceId: input.lastInvoiceId ?? existing[0].lastInvoiceId,
              refundedAt: input.refundedAt ?? existing[0].refundedAt,
              updatedAt: now,
            })
            .where(eq(userSubscriptions.subscriptionId, existing[0].subscriptionId))
            .returning();
          saved = updated;
        } else {
          const [inserted] = await tx
            .insert(userSubscriptions)
            .values({
              subscriptionId: crypto.randomUUID(),
              userId: input.userId,
              planCode: input.planCode,
              provider: input.provider ?? 'stripe',
              providerCustomerId: input.providerCustomerId ?? null,
              providerSubscriptionId: input.providerSubscriptionId ?? null,
              status: input.status,
              currentPeriodStart: input.currentPeriodStart,
              currentPeriodEnd: input.currentPeriodEnd,
              cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
              graceUntil: input.graceUntil ?? null,
              lastInvoiceId: input.lastInvoiceId ?? null,
              refundedAt: input.refundedAt ?? null,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          saved = inserted;
        }
        return this.toSubscriptionRecord(saved);
      });
    } catch (error) {
      this.wrapDbError('upsertSubscriptionState', error);
    }
  }

  private async ensurePlanExistsInTx(
    tx: Parameters<Parameters<typeof defaultDb.transaction>[0]>[0],
    planCode: SubscriptionPlanCode,
    now: Date
  ): Promise<void> {
    const plan = SUBSCRIPTION_PLAN_CATALOG[planCode];
    await tx
      .insert(subscriptionPlans)
      .values({
        planCode: plan.planCode,
        displayName: plan.displayName,
        monthlyPriceCents: plan.monthlyPriceCents,
        currency: plan.currency,
        stripePriceId: null,
        entitlementsJson: plan,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: subscriptionPlans.planCode });
  }

  private toSubscriptionRecord(row: typeof userSubscriptions.$inferSelect): SubscriptionRecord {
    return {
      subscriptionId: row.subscriptionId,
      userId: row.userId,
      planCode: row.planCode as SubscriptionPlanCode,
      provider: row.provider as PaymentProviderName | 'manual',
      providerCustomerId: row.providerCustomerId,
      providerSubscriptionId: row.providerSubscriptionId,
      status: row.status as SubscriptionStatus,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      cancelAtPeriodEnd: row.cancelAtPeriodEnd,
      graceUntil: row.graceUntil ? row.graceUntil.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // B2B Clients, Hashed API Keys, Scope Guard & Usage Metering (PostgreSQL)
  // ---------------------------------------------------------------------------

  async createB2BClient(input: {
    ownerUserId: string;
    companyName: string;
    billingEmail: string;
    planTier: B2BPlanTier;
    monthlyQuota?: number;
    perMinuteLimit?: number;
  }): Promise<B2BClientRecord> {
    await this.getActiveUserById(input.ownerUserId);
    const email = EmailSchema.parse(input.billingEmail);
    const companyName = z.string().trim().min(2).max(120).parse(input.companyName);
    const tierDefaults: Record<B2BPlanTier, { quota: number; perMin: number }> = {
      b2b_starter: { quota: 25_000, perMin: 60 },
      b2b_growth: { quota: 250_000, perMin: 300 },
      b2b_enterprise: { quota: 2_500_000, perMin: 1500 },
    };
    const defaults = tierDefaults[input.planTier];
    const now = this.nowDate();
    try {
      const [created] = await this.db
        .insert(b2bClients)
        .values({
          clientId: crypto.randomUUID(),
          ownerUserId: input.ownerUserId,
          companyName,
          billingEmail: email,
          planTier: input.planTier,
          monthlyQuota: input.monthlyQuota ?? defaults.quota,
          perMinuteLimit: input.perMinuteLimit ?? defaults.perMin,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: input.ownerUserId,
        action: 'b2b.client_created',
        targetType: 'b2b_client',
        targetId: created.clientId,
        metadata: { planTier: created.planTier },
      });

      return this.toB2BClientRecord(created);
    } catch (error) {
      this.wrapDbError('createB2BClient', error);
    }
  }

  async issueB2BApiKey(
    actingUserId: string,
    input: {
      clientId: string;
      label: string;
      scopes?: B2BApiScope[];
      expiresAt?: string | null;
    }
  ): Promise<B2BApiKeyIssueResult> {
    const client = await this.requireB2BClientOwnedBy(actingUserId, input.clientId);
    if (client.status !== 'active') {
      throw new CommercialAccessError('B2B client account is not active.', 403);
    }

    const prefixSegment = crypto.randomBytes(4).toString('hex');
    const secretSegment = crypto.randomBytes(24).toString('base64url');
    const rawApiKey = `vg_live_${prefixSegment}_${secretSegment}`;
    const keyPrefix = `vg_live_${prefixSegment}`;
    const keyHash = hashApiKey(rawApiKey, this.apiKeyPepper);
    const scopes = input.scopes ?? ['eligibility:read', 'destinations:read'];
    const now = this.nowDate();

    try {
      const [created] = await this.db
        .insert(b2bApiKeys)
        .values({
          keyId: crypto.randomUUID(),
          clientId: client.clientId,
          label: z.string().trim().min(1).max(80).parse(input.label),
          keyPrefix,
          keyHash,
          scopes,
          status: 'active',
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          createdAt: now,
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'b2b.key_issued',
        targetType: 'b2b_api_key',
        targetId: created.keyId,
        metadata: { clientId: client.clientId, keyPrefix, scopes },
      });

      return {
        keyRecord: this.toApiKeyRecord(created),
        rawApiKey,
      };
    } catch (error) {
      this.wrapDbError('issueB2BApiKey', error);
    }
  }

  async rotateB2BApiKey(actingUserId: string, existingKeyId: string): Promise<B2BApiKeyIssueResult> {
    try {
      const rows = await this.db
        .select()
        .from(b2bApiKeys)
        .where(eq(b2bApiKeys.keyId, existingKeyId))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        throw new CommercialNotFoundError('API key not found.');
      }
      await this.requireB2BClientOwnedBy(actingUserId, existing.clientId);
      if (existing.status === 'revoked') {
        throw new CommercialAccessError('Cannot rotate an already revoked API key.', 400);
      }

      await this.db
        .update(b2bApiKeys)
        .set({ status: 'rotated', revokedAt: this.nowDate() })
        .where(eq(b2bApiKeys.keyId, existingKeyId));

      const issued = await this.issueB2BApiKey(actingUserId, {
        clientId: existing.clientId,
        label: `${existing.label} (rotated)`,
        scopes: existing.scopes as B2BApiScope[],
        expiresAt: existing.expiresAt ? existing.expiresAt.toISOString() : null,
      });

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'b2b.key_rotated',
        targetType: 'b2b_api_key',
        targetId: existing.keyId,
        metadata: { replacementKeyId: issued.keyRecord.keyId },
      });

      return issued;
    } catch (error) {
      this.wrapDbError('rotateB2BApiKey', error);
    }
  }

  async revokeB2BApiKey(actingUserId: string, keyId: string): Promise<B2BApiKeyRecord> {
    try {
      const rows = await this.db
        .select()
        .from(b2bApiKeys)
        .where(eq(b2bApiKeys.keyId, keyId))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        throw new CommercialNotFoundError('API key not found.');
      }
      await this.requireB2BClientOwnedBy(actingUserId, existing.clientId);

      const [updated] = await this.db
        .update(b2bApiKeys)
        .set({ status: 'revoked', revokedAt: this.nowDate() })
        .where(eq(b2bApiKeys.keyId, keyId))
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'b2b.key_revoked',
        targetType: 'b2b_api_key',
        targetId: keyId,
        metadata: { clientId: existing.clientId },
      });

      return this.toApiKeyRecord(updated);
    } catch (error) {
      this.wrapDbError('revokeB2BApiKey', error);
    }
  }

  async listB2BApiKeys(actingUserId: string, clientId: string): Promise<B2BApiKeyRecord[]> {
    await this.requireB2BClientOwnedBy(actingUserId, clientId);
    try {
      const rows = await this.db
        .select()
        .from(b2bApiKeys)
        .where(eq(b2bApiKeys.clientId, clientId));
      return rows.map((r) => this.toApiKeyRecord(r));
    } catch (error) {
      this.wrapDbError('listB2BApiKeys', error);
    }
  }

  async authenticateB2BApiKey(
    rawApiKey: string,
    requiredScope: B2BApiScope,
    requestPath = '/api/v1/eligibility/evaluate'
  ): Promise<{ client: B2BClientRecord; key: B2BApiKeyRecord }> {
    if (requestPath.startsWith('/api/admin')) {
      await this.recordAudit({
        actorType: 'b2b_client',
        actorId: 'api_key_guard',
        action: 'b2b.unauthorized_scope_blocked',
        targetType: 'admin_route',
        targetId: requestPath,
        metadata: { reason: 'b2b_keys_cannot_access_admin_routes' },
      });
      throw new CommercialAccessError(
        'Forbidden: B2B API keys cannot access administrator governance endpoints.',
        403
      );
    }

    const keyHash = hashApiKey(rawApiKey, this.apiKeyPepper);
    try {
      const rows = await this.db
        .select()
        .from(b2bApiKeys)
        .where(eq(b2bApiKeys.keyHash, keyHash))
        .limit(1);
      const storedKey = rows[0];
      if (!storedKey) {
        throw new CommercialAccessError('Invalid B2B API key.', 401);
      }
      if (storedKey.status !== 'active') {
        throw new CommercialAccessError(`API key is ${storedKey.status}.`, 401);
      }
      if (storedKey.expiresAt && storedKey.expiresAt.getTime() <= this.nowDate().getTime()) {
        throw new CommercialAccessError('API key has expired.', 401);
      }

      const clientRows = await this.db
        .select()
        .from(b2bClients)
        .where(eq(b2bClients.clientId, storedKey.clientId))
        .limit(1);
      const client = clientRows[0];
      if (!client || client.status !== 'active') {
        throw new CommercialAccessError('B2B client account is suspended or closed.', 403);
      }
      if (!storedKey.scopes.includes(requiredScope)) {
        throw new CommercialAccessError(
          `API key lacks required scope "${requiredScope}".`,
          403
        );
      }

      return {
        client: this.toB2BClientRecord(client),
        key: this.toApiKeyRecord(storedKey),
      };
    } catch (error) {
      this.wrapDbError('authenticateB2BApiKey', error);
    }
  }

  async evaluateB2BApiRequest(
    rawApiKey: string,
    request: {
      endpoint: string;
      method: 'GET' | 'POST';
      requiredScope: B2BApiScope;
      requestUnits?: number;
      latencyMs?: number;
    }
  ): Promise<{
    allowed: boolean;
    statusCode: 200 | 429;
    clientId: string;
    usageSummary: B2BUsageSummary;
    reason: string;
  }> {
    const { client, key } = await this.authenticateB2BApiKey(
      rawApiKey,
      request.requiredScope,
      request.endpoint
    );

    const nowDate = this.nowDate();
    const billingPeriodMonth = monthKeyFromDate(nowDate);
    const units = request.requestUnits ?? 1;
    const oneMinuteAgo = new Date(nowDate.getTime() - 60_000);

    try {
      const [monthAgg] = await this.db
        .select({
          total: sql<number>`COALESCE(SUM(${b2bUsageLogs.requestUnits}), 0)::int`,
        })
        .from(b2bUsageLogs)
        .where(
          and(
            eq(b2bUsageLogs.clientId, client.clientId),
            eq(b2bUsageLogs.billingPeriodMonth, billingPeriodMonth),
            eq(b2bUsageLogs.statusCode, 200)
          )
        );
      const currentMonthUsed = monthAgg?.total ?? 0;

      const [minuteAgg] = await this.db
        .select({
          count: sql<number>`COUNT(*)::int`,
        })
        .from(b2bUsageLogs)
        .where(
          and(
            eq(b2bUsageLogs.clientId, client.clientId),
            eq(b2bUsageLogs.statusCode, 200),
            gte(b2bUsageLogs.createdAt, oneMinuteAgo)
          )
        );
      const lastMinuteCount = minuteAgg?.count ?? 0;

      if (lastMinuteCount + 1 > client.perMinuteLimit) {
        await this.db.insert(b2bUsageLogs).values({
          usageId: crypto.randomUUID(),
          clientId: client.clientId,
          keyId: key.keyId,
          endpoint: request.endpoint,
          method: request.method,
          statusCode: 429,
          requestUnits: 0,
          latencyMs: request.latencyMs ?? 1,
          billingPeriodMonth,
          createdAt: nowDate,
        });
        await this.recordAudit({
          actorType: 'b2b_client',
          actorId: client.clientId,
          action: 'b2b.quota_exceeded',
          targetType: 'rate_limit',
          targetId: client.clientId,
          metadata: { limitType: 'per_minute', perMinuteLimit: client.perMinuteLimit },
        });
        return {
          allowed: false,
          statusCode: 429,
          clientId: client.clientId,
          usageSummary: await this.getB2BUsageSummary(client.ownerUserId, client.clientId),
          reason: 'Per-minute B2B rate limit exceeded.',
        };
      }

      if (currentMonthUsed + units > client.monthlyQuota) {
        await this.db.insert(b2bUsageLogs).values({
          usageId: crypto.randomUUID(),
          clientId: client.clientId,
          keyId: key.keyId,
          endpoint: request.endpoint,
          method: request.method,
          statusCode: 429,
          requestUnits: 0,
          latencyMs: request.latencyMs ?? 1,
          billingPeriodMonth,
          createdAt: nowDate,
        });
        await this.recordAudit({
          actorType: 'b2b_client',
          actorId: client.clientId,
          action: 'b2b.quota_exceeded',
          targetType: 'monthly_quota',
          targetId: client.clientId,
          metadata: { limitType: 'monthly', monthlyQuota: client.monthlyQuota },
        });
        return {
          allowed: false,
          statusCode: 429,
          clientId: client.clientId,
          usageSummary: await this.getB2BUsageSummary(client.ownerUserId, client.clientId),
          reason: 'Monthly B2B API quota exceeded.',
        };
      }

      await this.db
        .update(b2bApiKeys)
        .set({ lastUsedAt: nowDate })
        .where(eq(b2bApiKeys.keyId, key.keyId));

      await this.db.insert(b2bUsageLogs).values({
        usageId: crypto.randomUUID(),
        clientId: client.clientId,
        keyId: key.keyId,
        endpoint: request.endpoint,
        method: request.method,
        statusCode: 200,
        requestUnits: units,
        latencyMs: request.latencyMs ?? 5,
        billingPeriodMonth,
        createdAt: nowDate,
      });

      return {
        allowed: true,
        statusCode: 200,
        clientId: client.clientId,
        usageSummary: await this.getB2BUsageSummary(client.ownerUserId, client.clientId),
        reason: 'Authorized and metered.',
      };
    } catch (error) {
      this.wrapDbError('evaluateB2BApiRequest', error);
    }
  }

  async getB2BUsageSummary(actingUserId: string, clientId: string): Promise<B2BUsageSummary> {
    const client = await this.requireB2BClientOwnedBy(actingUserId, clientId);
    const billingPeriodMonth = monthKeyFromDate(this.nowDate());
    try {
      const [monthAgg] = await this.db
        .select({
          total: sql<number>`COALESCE(SUM(${b2bUsageLogs.requestUnits}), 0)::int`,
        })
        .from(b2bUsageLogs)
        .where(
          and(
            eq(b2bUsageLogs.clientId, clientId),
            eq(b2bUsageLogs.billingPeriodMonth, billingPeriodMonth),
            eq(b2bUsageLogs.statusCode, 200)
          )
        );
      const [keyAgg] = await this.db
        .select({
          activeCount: sql<number>`COUNT(*)::int`,
        })
        .from(b2bApiKeys)
        .where(and(eq(b2bApiKeys.clientId, clientId), eq(b2bApiKeys.status, 'active')));

      const usedUnits = monthAgg?.total ?? 0;
      return {
        clientId,
        billingPeriodMonth,
        monthlyQuota: client.monthlyQuota,
        usedUnits,
        remainingUnits: Math.max(0, client.monthlyQuota - usedUnits),
        perMinuteLimit: client.perMinuteLimit,
        activeKeysCount: keyAgg?.activeCount ?? 0,
      };
    } catch (error) {
      this.wrapDbError('getB2BUsageSummary', error);
    }
  }

  private async requireB2BClientOwnedBy(
    actingUserId: string,
    clientId: string
  ): Promise<B2BClientRecord> {
    await this.getActiveUserById(actingUserId);
    try {
      const rows = await this.db
        .select()
        .from(b2bClients)
        .where(eq(b2bClients.clientId, clientId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('B2B client not found.');
      }
      if (rows[0].ownerUserId !== actingUserId) {
        throw new CommercialAccessError('Forbidden: cross-tenant B2B client access denied.', 403);
      }
      return this.toB2BClientRecord(rows[0]);
    } catch (error) {
      this.wrapDbError('requireB2BClientOwnedBy', error);
    }
  }

  private toB2BClientRecord(row: typeof b2bClients.$inferSelect): B2BClientRecord {
    return {
      clientId: row.clientId,
      ownerUserId: row.ownerUserId,
      companyName: row.companyName,
      billingEmail: row.billingEmail,
      planTier: row.planTier as B2BPlanTier,
      monthlyQuota: row.monthlyQuota,
      perMinuteLimit: row.perMinuteLimit,
      status: row.status as 'active' | 'suspended' | 'closed',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toApiKeyRecord(row: typeof b2bApiKeys.$inferSelect): B2BApiKeyRecord {
    return {
      keyId: row.keyId,
      clientId: row.clientId,
      label: row.label,
      keyPrefix: row.keyPrefix,
      scopes: [...(row.scopes as B2BApiScope[])],
      status: row.status as 'active' | 'rotated' | 'revoked',
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Commercial Phase 4: Affiliate Registry, Campaigns, Links, Conversions & Reports
  // ---------------------------------------------------------------------------

  private isPartnerPubliclyActive(partner: {
    approvalStatus: string;
    isActive: boolean;
  }): boolean {
    return (
      partner.isActive &&
      (partner.approvalStatus === 'approved' || partner.approvalStatus === 'active')
    );
  }

  private toAffiliatePartnerRecord(
    row: typeof affiliatePartners.$inferSelect
  ): AffiliatePartnerRecord {
    return {
      partnerId: row.partnerId,
      partnerName: row.partnerName,
      productCategory: row.productCategory as AffiliateProductCategory,
      approvalStatus: row.approvalStatus as AffiliatePartnerApprovalStatus,
      permittedProducts: [...(row.permittedProducts ?? [])],
      affiliateUrlTemplate: row.affiliateUrlTemplate,
      trackingParams: { ...(row.trackingParams ?? {}) },
      disclosureText: row.disclosureText,
      geoAvailability: [...(row.geoAvailability ?? [])],
      commissionRateInfo: row.commissionRateInfo ?? null,
      isActive: row.isActive,
      affiliateNetwork: row.affiliateNetwork ?? null,
      websiteUrl: row.websiteUrl ?? null,
      affiliateProgramUrl: row.affiliateProgramUrl ?? null,
      approvedDestinationMarkets: [...(row.approvedDestinationMarkets ?? row.geoAvailability ?? [])],
      supportedCurrencies: [...(row.supportedCurrencies ?? ['USD'])],
      commissionModel: row.commissionModel ?? null,
      attributionWindowDays: row.attributionWindowDays ?? null,
      trackingRequirements: row.trackingRequirements ?? null,
      approvedDomains: [...(row.approvedDomains ?? [])],
      isTestPartner: row.isTestPartner,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAffiliateCampaignRecord(
    row: typeof affiliateCampaigns.$inferSelect
  ): AffiliateCampaignRecord {
    return {
      campaignId: row.campaignId,
      partnerId: row.partnerId,
      campaignName: row.campaignName,
      productCategory: row.productCategory as AffiliateProductCategory,
      destinationMarkets: [...(row.destinationMarkets ?? [])],
      status: row.status as AffiliateCampaignStatus,
      startsAt: row.startsAt ? row.startsAt.toISOString() : null,
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      notes: row.notes ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAffiliateLinkRecord(row: typeof affiliateLinks.$inferSelect): AffiliateLinkRecord {
    return {
      linkId: row.linkId,
      partnerId: row.partnerId,
      campaignId: row.campaignId ?? null,
      linkLabel: row.linkLabel,
      productCategory: row.productCategory as AffiliateProductCategory,
      targetUrlTemplate: row.targetUrlTemplate,
      destinationCodes: [...(row.destinationCodes ?? [])],
      trackingParams: { ...(row.trackingParams ?? {}) },
      status: row.status as AffiliateLinkStatus,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAffiliateConversionRecord(
    row: typeof affiliateConversions.$inferSelect
  ): AffiliateConversionRecord {
    return {
      conversionId: row.conversionId,
      partnerId: row.partnerId,
      clickId: row.clickId ?? null,
      clickToken: row.clickToken ?? null,
      externalEventId: row.externalEventId,
      eventType: row.eventType as AffiliateConversionEventType,
      commissionStatus: row.commissionStatus as AffiliateCommissionStatus,
      grossAmountCents: row.grossAmountCents ?? null,
      commissionAmountCents: row.commissionAmountCents,
      currency: row.currency,
      destinationCode: row.destinationCode ?? null,
      productCategory: row.productCategory as AffiliateProductCategory,
      signatureVerified: row.signatureVerified,
      occurredAt: row.occurredAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async registerAffiliatePartner(
    input: {
      partnerId: string;
      partnerName: string;
      productCategory: AffiliateProductCategory;
      approvalStatus?: AffiliatePartnerApprovalStatus;
      permittedProducts?: string[];
      affiliateUrlTemplate: string;
      trackingParams?: Record<string, string>;
      disclosureText: string;
      geoAvailability?: string[];
      commissionRateInfo?: string | null;
      isActive?: boolean;
      affiliateNetwork?: string | null;
      websiteUrl?: string | null;
      affiliateProgramUrl?: string | null;
      approvedDestinationMarkets?: string[];
      supportedCurrencies?: string[];
      commissionModel?: string | null;
      attributionWindowDays?: number | null;
      trackingRequirements?: string | null;
      approvedDomains?: string[];
      isTestPartner?: boolean;
    },
    actorId = 'admin'
  ): Promise<AffiliatePartnerRecord> {
    const partnerId = z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Partner ID must use alphanumeric, underscore, or hyphen chars.')
      .parse(input.partnerId);
    const partnerName = z.string().trim().min(2).max(120).parse(input.partnerName);
    const templateUrl = z.string().trim().url().parse(input.affiliateUrlTemplate);
    if (input.websiteUrl) {
      assertSafeHttpsAffiliateUrl(input.websiteUrl);
    }
    if (input.affiliateProgramUrl) {
      assertSafeHttpsAffiliateUrl(input.affiliateProgramUrl);
    }
    const approvedDomains = deriveApprovedDomainsFromPartnerUrls(
      [templateUrl, input.websiteUrl, input.affiliateProgramUrl],
      input.approvedDomains ?? []
    );
    assertSafeHttpsAffiliateUrl(templateUrl.replace(/\{destinationCode\}/g, 'US'), approvedDomains);

    const disclosureText = z.string().trim().min(10).max(400).parse(input.disclosureText);
    const approvalStatus = input.approvalStatus ?? 'pending_approval';
    const isActive =
      input.isActive === true && (approvalStatus === 'approved' || approvalStatus === 'active');
    const markets = (input.approvedDestinationMarkets ?? input.geoAvailability ?? []).map((c) =>
      IsoCountryCodeSchema.parse(c)
    );
    const nowDate = this.nowDate();

    try {
      const [inserted] = await this.db
        .insert(affiliatePartners)
        .values({
          partnerId,
          partnerName,
          productCategory: input.productCategory,
          approvalStatus,
          permittedProducts: input.permittedProducts ?? [],
          affiliateUrlTemplate: templateUrl,
          trackingParams: input.trackingParams ?? {},
          disclosureText,
          geoAvailability: markets,
          commissionRateInfo: input.commissionRateInfo ?? null,
          isActive,
          affiliateNetwork: input.affiliateNetwork ?? 'direct',
          websiteUrl: input.websiteUrl ?? null,
          affiliateProgramUrl: input.affiliateProgramUrl ?? null,
          approvedDestinationMarkets: markets,
          supportedCurrencies: (input.supportedCurrencies ?? ['USD']).map((c) =>
            CurrencyCodeSchema.parse(c)
          ),
          commissionModel: input.commissionModel ?? null,
          attributionWindowDays: input.attributionWindowDays ?? null,
          trackingRequirements: input.trackingRequirements ?? null,
          approvedDomains,
          isTestPartner: input.isTestPartner ?? false,
          createdAt: nowDate,
          updatedAt: nowDate,
        })
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.partner_registered',
        targetType: 'affiliate_partner',
        targetId: partnerId,
        metadata: { approvalStatus, isActive, isTestPartner: Boolean(input.isTestPartner) },
      });

      return this.toAffiliatePartnerRecord(inserted!);
    } catch (error) {
      this.wrapDbError('registerAffiliatePartner', error);
    }
  }

  async updateAffiliatePartner(
    partnerId: string,
    patch: {
      partnerName?: string;
      productCategory?: AffiliateProductCategory;
      approvalStatus?: AffiliatePartnerApprovalStatus;
      permittedProducts?: string[];
      affiliateUrlTemplate?: string;
      trackingParams?: Record<string, string>;
      disclosureText?: string;
      geoAvailability?: string[];
      commissionRateInfo?: string | null;
      isActive?: boolean;
      affiliateNetwork?: string | null;
      websiteUrl?: string | null;
      affiliateProgramUrl?: string | null;
      approvedDestinationMarkets?: string[];
      supportedCurrencies?: string[];
      commissionModel?: string | null;
      attributionWindowDays?: number | null;
      trackingRequirements?: string | null;
      approvedDomains?: string[];
      isTestPartner?: boolean;
    },
    actorId = 'admin'
  ): Promise<AffiliatePartnerRecord> {
    const existing = await this.getAffiliatePartnerById(partnerId);
    const nextUrl = patch.affiliateUrlTemplate ?? existing.affiliateUrlTemplate;
    const nextWebsiteUrl = patch.websiteUrl !== undefined ? patch.websiteUrl : existing.websiteUrl;
    const nextProgramUrl =
      patch.affiliateProgramUrl !== undefined
        ? patch.affiliateProgramUrl
        : existing.affiliateProgramUrl;

    if (nextWebsiteUrl) assertSafeHttpsAffiliateUrl(nextWebsiteUrl);
    if (nextProgramUrl) assertSafeHttpsAffiliateUrl(nextProgramUrl);

    const nextDomains =
      patch.approvedDomains !== undefined
        ? normalizeApprovedDomainList(patch.approvedDomains)
        : deriveApprovedDomainsFromPartnerUrls(
            [nextUrl, nextWebsiteUrl, nextProgramUrl],
            existing.approvedDomains ?? []
          );
    assertSafeHttpsAffiliateUrl(nextUrl.replace(/\{destinationCode\}/g, 'US'), nextDomains);

    const nextStatus = patch.approvalStatus ?? existing.approvalStatus;
    const desiredActive = patch.isActive !== undefined ? patch.isActive : existing.isActive;
    const nextActive =
      desiredActive && (nextStatus === 'approved' || nextStatus === 'active');

    const marketsRaw =
      patch.approvedDestinationMarkets ?? patch.geoAvailability ?? existing.approvedDestinationMarkets;
    const nextMarkets = (marketsRaw ?? []).map((c) => IsoCountryCodeSchema.parse(c));

    try {
      const [updated] = await this.db
        .update(affiliatePartners)
        .set({
          partnerName: patch.partnerName ? z.string().trim().min(2).max(120).parse(patch.partnerName) : existing.partnerName,
          productCategory: patch.productCategory ?? existing.productCategory,
          approvalStatus: nextStatus,
          permittedProducts: patch.permittedProducts ?? existing.permittedProducts,
          affiliateUrlTemplate: nextUrl,
          trackingParams: patch.trackingParams ?? existing.trackingParams,
          disclosureText: patch.disclosureText
            ? z.string().trim().min(10).max(400).parse(patch.disclosureText)
            : existing.disclosureText,
          geoAvailability: nextMarkets,
          commissionRateInfo:
            patch.commissionRateInfo !== undefined
              ? patch.commissionRateInfo
              : existing.commissionRateInfo,
          isActive: nextActive,
          affiliateNetwork:
            patch.affiliateNetwork !== undefined
              ? patch.affiliateNetwork
              : existing.affiliateNetwork ?? null,
          websiteUrl: nextWebsiteUrl ?? null,
          affiliateProgramUrl: nextProgramUrl ?? null,
          approvedDestinationMarkets: nextMarkets,
          supportedCurrencies: patch.supportedCurrencies
            ? patch.supportedCurrencies.map((c) => CurrencyCodeSchema.parse(c))
            : (existing.supportedCurrencies ?? ['USD']),
          commissionModel:
            patch.commissionModel !== undefined ? patch.commissionModel : existing.commissionModel ?? null,
          attributionWindowDays:
            patch.attributionWindowDays !== undefined
              ? patch.attributionWindowDays
              : existing.attributionWindowDays ?? null,
          trackingRequirements:
            patch.trackingRequirements !== undefined
              ? patch.trackingRequirements
              : existing.trackingRequirements ?? null,
          approvedDomains: nextDomains,
          isTestPartner:
            patch.isTestPartner !== undefined
              ? patch.isTestPartner
              : Boolean(existing.isTestPartner),
          updatedAt: this.nowDate(),
        })
        .where(eq(affiliatePartners.partnerId, partnerId))
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.partner_updated',
        targetType: 'affiliate_partner',
        targetId: partnerId,
        metadata: { approvalStatus: nextStatus, isActive: nextActive },
      });

      return this.toAffiliatePartnerRecord(updated!);
    } catch (error) {
      this.wrapDbError('updateAffiliatePartner', error);
    }
  }

  async getAffiliatePartnerById(partnerId: string): Promise<AffiliatePartnerRecord> {
    try {
      const rows = await this.db
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.partnerId, partnerId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('Affiliate partner not found.');
      }
      return this.toAffiliatePartnerRecord(rows[0]);
    } catch (error) {
      this.wrapDbError('getAffiliatePartnerById', error);
    }
  }

  async listAffiliatePartners(options?: {
    includeUnapproved?: boolean;
    destinationCode?: string;
    productCategory?: AffiliateProductCategory;
  }): Promise<AffiliatePartnerRecord[]> {
    try {
      const rows = await this.db
        .select()
        .from(affiliatePartners)
        .orderBy(asc(affiliatePartners.partnerName));
      const dest = options?.destinationCode?.trim().toUpperCase();
      return rows
        .map((r) => this.toAffiliatePartnerRecord(r))
        .filter((partner) => {
          if (!options?.includeUnapproved && !this.isPartnerPubliclyActive(partner)) {
            return false;
          }
          if (options?.productCategory && partner.productCategory !== options.productCategory) {
            return false;
          }
          const markets =
            partner.approvedDestinationMarkets && partner.approvedDestinationMarkets.length > 0
              ? partner.approvedDestinationMarkets
              : partner.geoAvailability;
          if (dest && markets.length > 0 && !markets.includes(dest)) {
            return false;
          }
          return true;
        });
    } catch (error) {
      this.wrapDbError('listAffiliatePartners', error);
    }
  }

  async upsertAffiliatePartnerCredentials(
    partnerId: string,
    input: {
      keyLabel: string;
      webhookSecret?: string | null;
      apiKey?: string | null;
    },
    actorId = 'admin'
  ): Promise<AffiliatePartnerCredentialSummary> {
    await this.getAffiliatePartnerById(partnerId);
    const keyLabel = z.string().trim().min(1).max(80).parse(input.keyLabel);
    if (!input.webhookSecret?.trim() && !input.apiKey?.trim()) {
      throw new CommercialValidationError(
        'Provide at least a webhook secret or API key to encrypt and store.'
      );
    }

    const encrypted = this.credentialCipher.encrypt({
      webhookSecret: input.webhookSecret ?? null,
      apiKey: input.apiKey ?? null,
    });
    const nowDate = this.nowDate();

    try {
      const existing = await this.db
        .select()
        .from(affiliatePartnerCredentials)
        .where(eq(affiliatePartnerCredentials.partnerId, partnerId))
        .limit(1);

      let row: typeof affiliatePartnerCredentials.$inferSelect;
      if (existing[0]) {
        const [updated] = await this.db
          .update(affiliatePartnerCredentials)
          .set({
            keyLabel,
            encryptedPayload: encrypted.encryptedPayload,
            encryptionIv: encrypted.encryptionIv,
            encryptionTag: encrypted.encryptionTag,
            encryptionKeyVersion: encrypted.encryptionKeyVersion,
            hasWebhookSecret: encrypted.hasWebhookSecret,
            hasApiKey: encrypted.hasApiKey,
            updatedAt: nowDate,
          })
          .where(eq(affiliatePartnerCredentials.partnerId, partnerId))
          .returning();
        row = updated!;
      } else {
        const [inserted] = await this.db
          .insert(affiliatePartnerCredentials)
          .values({
            credentialId: crypto.randomUUID(),
            partnerId,
            keyLabel,
            encryptedPayload: encrypted.encryptedPayload,
            encryptionIv: encrypted.encryptionIv,
            encryptionTag: encrypted.encryptionTag,
            encryptionKeyVersion: encrypted.encryptionKeyVersion,
            hasWebhookSecret: encrypted.hasWebhookSecret,
            hasApiKey: encrypted.hasApiKey,
            updatedAt: nowDate,
          })
          .returning();
        row = inserted!;
      }

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.partner_credentials_updated',
        targetType: 'affiliate_partner',
        targetId: partnerId,
        metadata: {
          keyLabel,
          hasWebhookSecret: encrypted.hasWebhookSecret,
          hasApiKey: encrypted.hasApiKey,
          encryptionKeyVersion: encrypted.encryptionKeyVersion,
        },
      });

      return {
        credentialId: row.credentialId,
        partnerId: row.partnerId,
        keyLabel: row.keyLabel,
        hasWebhookSecret: row.hasWebhookSecret,
        hasApiKey: row.hasApiKey,
        encryptionKeyVersion: row.encryptionKeyVersion,
        updatedAt: row.updatedAt.toISOString(),
      };
    } catch (error) {
      this.wrapDbError('upsertAffiliatePartnerCredentials', error);
    }
  }

  async listAffiliatePartnerCredentialSummaries(): Promise<AffiliatePartnerCredentialSummary[]> {
    try {
      const rows = await this.db.select().from(affiliatePartnerCredentials);
      return rows.map((row) => ({
        credentialId: row.credentialId,
        partnerId: row.partnerId,
        keyLabel: row.keyLabel,
        hasWebhookSecret: row.hasWebhookSecret,
        hasApiKey: row.hasApiKey,
        encryptionKeyVersion: row.encryptionKeyVersion,
        updatedAt: row.updatedAt.toISOString(),
      }));
    } catch (error) {
      this.wrapDbError('listAffiliatePartnerCredentialSummaries', error);
    }
  }

  async createAffiliateCampaign(
    input: {
      partnerId: string;
      campaignName: string;
      productCategory?: AffiliateProductCategory;
      destinationMarkets?: string[];
      status?: AffiliateCampaignStatus;
      startsAt?: string | null;
      endsAt?: string | null;
      notes?: string | null;
    },
    actorId = 'admin'
  ): Promise<AffiliateCampaignRecord> {
    const partner = await this.getAffiliatePartnerById(input.partnerId);
    const campaignName = z.string().trim().min(2).max(120).parse(input.campaignName);
    const startsAt = input.startsAt ? new Date(input.startsAt) : null;
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (startsAt && endsAt && endsAt.getTime() < startsAt.getTime()) {
      throw new CommercialValidationError('Campaign end timestamp cannot precede start timestamp.');
    }

    const nowDate = this.nowDate();
    try {
      const [inserted] = await this.db
        .insert(affiliateCampaigns)
        .values({
          campaignId: crypto.randomUUID(),
          partnerId: partner.partnerId,
          campaignName,
          productCategory: input.productCategory ?? partner.productCategory,
          destinationMarkets: (input.destinationMarkets ?? []).map((c) =>
            IsoCountryCodeSchema.parse(c)
          ),
          status: input.status ?? 'draft',
          startsAt,
          endsAt,
          notes: input.notes?.trim() ?? null,
          createdAt: nowDate,
          updatedAt: nowDate,
        })
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.campaign_saved',
        targetType: 'affiliate_campaign',
        targetId: inserted!.campaignId,
        metadata: { partnerId: partner.partnerId, status: inserted!.status },
      });

      return this.toAffiliateCampaignRecord(inserted!);
    } catch (error) {
      this.wrapDbError('createAffiliateCampaign', error);
    }
  }

  async updateAffiliateCampaign(
    campaignId: string,
    patch: {
      campaignName?: string;
      status?: AffiliateCampaignStatus;
      destinationMarkets?: string[];
      startsAt?: string | null;
      endsAt?: string | null;
      notes?: string | null;
    },
    actorId = 'admin'
  ): Promise<AffiliateCampaignRecord> {
    try {
      const rows = await this.db
        .select()
        .from(affiliateCampaigns)
        .where(eq(affiliateCampaigns.campaignId, campaignId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('Affiliate campaign not found.');
      }
      const existing = rows[0];
      const nextStart =
        patch.startsAt !== undefined ? (patch.startsAt ? new Date(patch.startsAt) : null) : existing.startsAt;
      const nextEnd =
        patch.endsAt !== undefined ? (patch.endsAt ? new Date(patch.endsAt) : null) : existing.endsAt;
      if (nextStart && nextEnd && nextEnd.getTime() < nextStart.getTime()) {
        throw new CommercialValidationError('Campaign end timestamp cannot precede start timestamp.');
      }

      const [updated] = await this.db
        .update(affiliateCampaigns)
        .set({
          campaignName: patch.campaignName
            ? z.string().trim().min(2).max(120).parse(patch.campaignName)
            : existing.campaignName,
          status: patch.status ?? existing.status,
          destinationMarkets: patch.destinationMarkets
            ? patch.destinationMarkets.map((c) => IsoCountryCodeSchema.parse(c))
            : existing.destinationMarkets,
          startsAt: nextStart,
          endsAt: nextEnd,
          notes: patch.notes !== undefined ? patch.notes : existing.notes,
          updatedAt: this.nowDate(),
        })
        .where(eq(affiliateCampaigns.campaignId, campaignId))
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.campaign_saved',
        targetType: 'affiliate_campaign',
        targetId: campaignId,
        metadata: { status: updated!.status },
      });

      return this.toAffiliateCampaignRecord(updated!);
    } catch (error) {
      this.wrapDbError('updateAffiliateCampaign', error);
    }
  }

  async listAffiliateCampaigns(partnerId?: string): Promise<AffiliateCampaignRecord[]> {
    try {
      const rows = partnerId
        ? await this.db
            .select()
            .from(affiliateCampaigns)
            .where(eq(affiliateCampaigns.partnerId, partnerId))
            .orderBy(desc(affiliateCampaigns.createdAt))
        : await this.db
            .select()
            .from(affiliateCampaigns)
            .orderBy(desc(affiliateCampaigns.createdAt));
      return rows.map((r) => this.toAffiliateCampaignRecord(r));
    } catch (error) {
      this.wrapDbError('listAffiliateCampaigns', error);
    }
  }

  async createAffiliateLink(
    input: {
      partnerId: string;
      campaignId?: string | null;
      linkLabel: string;
      productCategory?: AffiliateProductCategory;
      targetUrlTemplate: string;
      destinationCodes?: string[];
      trackingParams?: Record<string, string>;
      status?: AffiliateLinkStatus;
      expiresAt?: string | null;
    },
    actorId = 'admin'
  ): Promise<AffiliateLinkRecord> {
    const partner = await this.getAffiliatePartnerById(input.partnerId);
    const targetUrl = z.string().trim().url().parse(input.targetUrlTemplate);
    const approvedDomains =
      partner.approvedDomains && partner.approvedDomains.length > 0
        ? partner.approvedDomains
        : deriveApprovedDomainsFromPartnerUrls([partner.affiliateUrlTemplate, partner.websiteUrl]);
    assertSafeHttpsAffiliateUrl(targetUrl.replace(/\{destinationCode\}/g, 'US'), approvedDomains);

    if (input.campaignId) {
      const campRows = await this.db
        .select()
        .from(affiliateCampaigns)
        .where(eq(affiliateCampaigns.campaignId, input.campaignId))
        .limit(1);
      if (!campRows[0] || campRows[0].partnerId !== partner.partnerId) {
        throw new CommercialValidationError('Campaign does not belong to the specified partner.');
      }
    }

    const nowDate = this.nowDate();
    try {
      const [inserted] = await this.db
        .insert(affiliateLinks)
        .values({
          linkId: crypto.randomUUID(),
          partnerId: partner.partnerId,
          campaignId: input.campaignId ?? null,
          linkLabel: z.string().trim().min(2).max(120).parse(input.linkLabel),
          productCategory: input.productCategory ?? partner.productCategory,
          targetUrlTemplate: targetUrl,
          destinationCodes: (input.destinationCodes ?? []).map((c) => IsoCountryCodeSchema.parse(c)),
          trackingParams: input.trackingParams ?? {},
          status: input.status ?? 'active',
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          createdAt: nowDate,
          updatedAt: nowDate,
        })
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.link_saved',
        targetType: 'affiliate_link',
        targetId: inserted!.linkId,
        metadata: { partnerId: partner.partnerId, status: inserted!.status },
      });

      return this.toAffiliateLinkRecord(inserted!);
    } catch (error) {
      this.wrapDbError('createAffiliateLink', error);
    }
  }

  async updateAffiliateLink(
    linkId: string,
    patch: {
      linkLabel?: string;
      targetUrlTemplate?: string;
      destinationCodes?: string[];
      trackingParams?: Record<string, string>;
      status?: AffiliateLinkStatus;
      expiresAt?: string | null;
    },
    actorId = 'admin'
  ): Promise<AffiliateLinkRecord> {
    try {
      const rows = await this.db
        .select()
        .from(affiliateLinks)
        .where(eq(affiliateLinks.linkId, linkId))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('Affiliate link not found.');
      }
      const existing = rows[0];
      const partner = await this.getAffiliatePartnerById(existing.partnerId);
      const nextUrl = patch.targetUrlTemplate ?? existing.targetUrlTemplate;
      const approvedDomains =
        partner.approvedDomains && partner.approvedDomains.length > 0
          ? partner.approvedDomains
          : deriveApprovedDomainsFromPartnerUrls([partner.affiliateUrlTemplate, partner.websiteUrl]);
      assertSafeHttpsAffiliateUrl(nextUrl.replace(/\{destinationCode\}/g, 'US'), approvedDomains);

      const [updated] = await this.db
        .update(affiliateLinks)
        .set({
          linkLabel: patch.linkLabel ? z.string().trim().min(2).max(120).parse(patch.linkLabel) : existing.linkLabel,
          targetUrlTemplate: nextUrl,
          destinationCodes: patch.destinationCodes
            ? patch.destinationCodes.map((c) => IsoCountryCodeSchema.parse(c))
            : existing.destinationCodes,
          trackingParams: patch.trackingParams ?? existing.trackingParams,
          status: patch.status ?? existing.status,
          expiresAt:
            patch.expiresAt !== undefined
              ? patch.expiresAt
                ? new Date(patch.expiresAt)
                : null
              : existing.expiresAt,
          updatedAt: this.nowDate(),
        })
        .where(eq(affiliateLinks.linkId, linkId))
        .returning();

      await this.recordAudit({
        actorType: 'admin',
        actorId,
        action: 'affiliate.link_saved',
        targetType: 'affiliate_link',
        targetId: linkId,
        metadata: { status: updated!.status },
      });

      return this.toAffiliateLinkRecord(updated!);
    } catch (error) {
      this.wrapDbError('updateAffiliateLink', error);
    }
  }

  async listAffiliateLinks(partnerId?: string): Promise<AffiliateLinkRecord[]> {
    try {
      const rows = partnerId
        ? await this.db
            .select()
            .from(affiliateLinks)
            .where(eq(affiliateLinks.partnerId, partnerId))
            .orderBy(desc(affiliateLinks.createdAt))
        : await this.db.select().from(affiliateLinks).orderBy(desc(affiliateLinks.createdAt));
      return rows.map((r) => this.toAffiliateLinkRecord(r));
    } catch (error) {
      this.wrapDbError('listAffiliateLinks', error);
    }
  }

  async listApprovedAffiliateOffers(filter?: {
    destinationCode?: string;
    productCategory?: AffiliateProductCategory;
  }): Promise<AffiliateOfferView[]> {
    const dest = filter?.destinationCode?.trim().toUpperCase();
    const partners = await this.listAffiliatePartners({
      includeUnapproved: false,
      destinationCode: dest,
      productCategory: filter?.productCategory,
    });
    if (partners.length === 0) return [];

    const nowMs = this.nowDate().getTime();
    const partnerIds = partners.map((p) => p.partnerId);
    const linkRows = await this.db
      .select()
      .from(affiliateLinks)
      .where(inArray(affiliateLinks.partnerId, partnerIds));

    return partners.map((partner) => {
      const matchingLink = linkRows.find((lnk) => {
        if (lnk.partnerId !== partner.partnerId || lnk.status !== 'active') return false;
        if (lnk.expiresAt && lnk.expiresAt.getTime() <= nowMs) return false;
        if (dest && lnk.destinationCodes.length > 0 && !lnk.destinationCodes.includes(dest)) {
          return false;
        }
        return true;
      });
      const targetId = matchingLink?.linkId ?? partner.partnerId;
      const destQuery = dest ? `?destinationCode=${encodeURIComponent(dest)}` : '';
      return {
        partnerId: partner.partnerId,
        partnerName: partner.partnerName,
        productCategory: partner.productCategory,
        disclosureText: partner.disclosureText,
        permittedProducts: partner.permittedProducts,
        commissionRateInfo: partner.commissionRateInfo,
        clickPath: '/api/affiliates/click',
        linkId: matchingLink?.linkId ?? null,
        campaignId: matchingLink?.campaignId ?? null,
        redirectPath: `/api/affiliate/redirect/${encodeURIComponent(targetId)}${destQuery}`,
        affiliateNetwork: partner.affiliateNetwork ?? null,
        isTestPartner: Boolean(partner.isTestPartner),
      };
    });
  }

  async recordAffiliateClick(req: AffiliateClickRequest): Promise<AffiliateClickRecord> {
    const partner = await this.getAffiliatePartnerById(req.partnerId);
    if (!this.isPartnerPubliclyActive(partner)) {
      throw new CommercialAccessError(
        'Affiliate partner is not approved or active for click redirection.',
        403
      );
    }

    const destinationCode = IsoCountryCodeSchema.parse(req.destinationCode);
    const nowDate = this.nowDate();
    let urlTemplate = partner.affiliateUrlTemplate;
    let trackingParams = { ...partner.trackingParams };
    let linkId: string | null = req.linkId ?? null;
    let campaignId: string | null = req.campaignId ?? null;

    if (linkId) {
      const linkRows = await this.db
        .select()
        .from(affiliateLinks)
        .where(eq(affiliateLinks.linkId, linkId))
        .limit(1);
      const link = linkRows[0];
      if (!link || link.partnerId !== partner.partnerId) {
        throw new CommercialNotFoundError('Affiliate link not found for this partner.');
      }
      if (link.status !== 'active') {
        throw new CommercialAccessError(`Affiliate link is ${link.status}.`, 403);
      }
      if (link.expiresAt && link.expiresAt.getTime() <= nowDate.getTime()) {
        throw new CommercialAccessError('Affiliate link has expired.', 403);
      }
      urlTemplate = link.targetUrlTemplate;
      trackingParams = { ...trackingParams, ...(link.trackingParams ?? {}) };
      campaignId = link.campaignId ?? campaignId;
    }

    if (campaignId) {
      const campRows = await this.db
        .select()
        .from(affiliateCampaigns)
        .where(eq(affiliateCampaigns.campaignId, campaignId))
        .limit(1);
      const camp = campRows[0];
      if (camp) {
        if (camp.status !== 'active') {
          throw new CommercialAccessError(`Affiliate campaign is ${camp.status}.`, 403);
        }
        if (camp.startsAt && camp.startsAt.getTime() > nowDate.getTime()) {
          throw new CommercialAccessError('Affiliate campaign has not started yet.', 403);
        }
        if (camp.endsAt && camp.endsAt.getTime() <= nowDate.getTime()) {
          throw new CommercialAccessError('Affiliate campaign has ended.', 403);
        }
      }
    }

    const approvedDomains =
      partner.approvedDomains && partner.approvedDomains.length > 0
        ? partner.approvedDomains
        : deriveApprovedDomainsFromPartnerUrls([partner.affiliateUrlTemplate, partner.websiteUrl]);

    const clickToken = `vgclk_${crypto.randomBytes(12).toString('hex')}`;
    const adapter = this.adapterRegistry.resolveAdapter(
      partner.affiliateNetwork,
      Boolean(partner.isTestPartner)
    );
    const resolvedRedirectUrl = adapter.buildOutboundUrl({
      urlTemplate,
      destinationCode,
      clickToken,
      trackingParams,
      approvedDomains,
    });

    const sanitizedSessionHash =
      req.consentGranted === false ? null : (req.sessionAnonHash ?? null);

    try {
      const [inserted] = await this.db
        .insert(affiliateClicks)
        .values({
          clickId: crypto.randomUUID(),
          partnerId: partner.partnerId,
          linkId,
          campaignId,
          userId: req.userId ?? null,
          sessionAnonHash: sanitizedSessionHash,
          consentGranted: req.consentGranted ?? false,
          destinationCode,
          eligibilityCategorySnapshot: req.eligibilityCategorySnapshot,
          clickToken,
          resolvedRedirectUrl,
          referrerSurface: req.referrerSurface,
          createdAt: nowDate,
        })
        .returning();

      await this.recordAudit({
        actorType: req.userId ? 'user' : 'system',
        actorId: req.userId ?? sanitizedSessionHash ?? 'anonymous',
        action: 'affiliate.click_recorded',
        targetType: 'affiliate_partner',
        targetId: partner.partnerId,
        metadata: {
          destinationCode,
          eligibilityCategorySnapshot: req.eligibilityCategorySnapshot,
          clickToken,
          linkId,
        },
      });

      return {
        clickId: inserted!.clickId,
        partnerId: inserted!.partnerId,
        linkId: inserted!.linkId ?? null,
        campaignId: inserted!.campaignId ?? null,
        userId: inserted!.userId ?? null,
        sessionAnonHash: inserted!.sessionAnonHash ?? null,
        consentGranted: inserted!.consentGranted,
        destinationCode: inserted!.destinationCode,
        eligibilityCategorySnapshot: inserted!.eligibilityCategorySnapshot as VisaCategory,
        clickToken: inserted!.clickToken,
        resolvedRedirectUrl: inserted!.resolvedRedirectUrl,
        disclosureText: partner.disclosureText,
        referrerSurface: inserted!.referrerSurface,
        createdAt: inserted!.createdAt.toISOString(),
      };
    } catch (error) {
      this.wrapDbError('recordAffiliateClick', error);
    }
  }

  async resolveRedirectByTargetId(input: {
    targetId: string;
    destinationCode?: string;
    eligibilityCategorySnapshot?: VisaCategory;
    referrerSurface?: 'country_detail_panel' | 'trip_planner' | 'saved_trips' | 'resources_drawer';
    userId?: string | null;
    sessionAnonHash?: string | null;
    consentGranted?: boolean;
  }): Promise<AffiliateClickRecord> {
    const trimmedTarget = input.targetId.trim();
    if (!trimmedTarget) {
      throw new CommercialValidationError('Affiliate redirect identifier is required.');
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmedTarget);

    let partnerId = trimmedTarget;
    let linkId: string | null = null;
    let campaignId: string | null = null;

    if (isUuid) {
      const linkRows = await this.db
        .select()
        .from(affiliateLinks)
        .where(eq(affiliateLinks.linkId, trimmedTarget))
        .limit(1);
      if (!linkRows[0]) {
        throw new CommercialNotFoundError('Affiliate redirect link not found.');
      }
      partnerId = linkRows[0].partnerId;
      linkId = linkRows[0].linkId;
      campaignId = linkRows[0].campaignId ?? null;
    }

    const click = await this.recordAffiliateClick({
      partnerId,
      linkId,
      campaignId,
      destinationCode: input.destinationCode?.trim().toUpperCase() || 'US',
      eligibilityCategorySnapshot: input.eligibilityCategorySnapshot ?? 'unknown',
      referrerSurface: input.referrerSurface ?? 'country_detail_panel',
      userId: input.userId ?? null,
      sessionAnonHash: input.sessionAnonHash ?? null,
      consentGranted: input.consentGranted ?? false,
    });

    await this.recordAudit({
      actorType: input.userId ? 'user' : 'system',
      actorId: input.userId ?? click.sessionAnonHash ?? 'anonymous',
      action: 'affiliate.redirect_issued',
      targetType: linkId ? 'affiliate_link' : 'affiliate_partner',
      targetId: linkId ?? partnerId,
      metadata: { clickToken: click.clickToken, destinationCode: click.destinationCode },
    });

    return click;
  }

  async ingestAffiliateConversion(input: {
    partnerId: string;
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    payload: AffiliateConversionPostbackPayload;
  }): Promise<{
    accepted: boolean;
    duplicate: boolean;
    signatureVerified: boolean;
    conversion: AffiliateConversionRecord | null;
    reason: string;
  }> {
    const partner = await this.getAffiliatePartnerById(input.partnerId);
    const externalEventId = z
      .string()
      .trim()
      .min(2)
      .max(128)
      .parse(input.payload.externalEventId);

    const credRows = await this.db
      .select()
      .from(affiliatePartnerCredentials)
      .where(eq(affiliatePartnerCredentials.partnerId, partner.partnerId))
      .limit(1);

    let configuredSecret: string | null = null;
    if (credRows[0] && credRows[0].hasWebhookSecret) {
      const decrypted = this.credentialCipher.decrypt({
        encryptedPayload: credRows[0].encryptedPayload,
        encryptionIv: credRows[0].encryptionIv,
        encryptionTag: credRows[0].encryptionTag,
      });
      configuredSecret = decrypted.webhookSecret ?? null;
    } else if (process.env['AFFILIATE_WEBHOOK_SECRET']) {
      configuredSecret = process.env['AFFILIATE_WEBHOOK_SECRET'];
    }

    const adapter = this.adapterRegistry.resolveAdapter(
      partner.affiliateNetwork,
      Boolean(partner.isTestPartner)
    );
    const signatureVerified = adapter.verifyPostbackSignature({
      rawBody: input.rawBody,
      signatureHeader: input.signatureHeader,
      secret: configuredSecret,
    });

    if (configuredSecret && !signatureVerified) {
      await this.recordAudit({
        actorType: 'webhook',
        actorId: partner.partnerId,
        action: 'affiliate.conversion_signature_rejected',
        targetType: 'affiliate_partner',
        targetId: partner.partnerId,
        metadata: { externalEventId },
      });
      return {
        accepted: false,
        duplicate: false,
        signatureVerified: false,
        conversion: null,
        reason: 'Invalid or missing affiliate conversion webhook HMAC signature.',
      };
    }

    const existingRows = await this.db
      .select()
      .from(affiliateConversions)
      .where(
        and(
          eq(affiliateConversions.partnerId, partner.partnerId),
          eq(affiliateConversions.externalEventId, externalEventId)
        )
      )
      .limit(1);

    if (existingRows[0]) {
      await this.recordAudit({
        actorType: 'webhook',
        actorId: partner.partnerId,
        action: 'affiliate.conversion_duplicate_ignored',
        targetType: 'affiliate_conversion',
        targetId: existingRows[0].conversionId,
        metadata: { externalEventId },
      });
      return {
        accepted: true,
        duplicate: true,
        signatureVerified,
        conversion: this.toAffiliateConversionRecord(existingRows[0]),
        reason: 'Duplicate affiliate conversion event ignored idempotently.',
      };
    }

    let matchedClickId: string | null = null;
    let resolvedDestCode = input.payload.destinationCode
      ? IsoCountryCodeSchema.parse(input.payload.destinationCode)
      : null;

    if (input.payload.clickToken?.trim()) {
      const clickRows = await this.db
        .select()
        .from(affiliateClicks)
        .where(
          and(
            eq(affiliateClicks.partnerId, partner.partnerId),
            eq(affiliateClicks.clickToken, input.payload.clickToken.trim())
          )
        )
        .limit(1);
      if (clickRows[0]) {
        matchedClickId = clickRows[0].clickId;
        resolvedDestCode = resolvedDestCode ?? clickRows[0].destinationCode;
      }
    }

    const lifecycle = adapter.normalizeCommissionLifecycle({
      eventType: input.payload.eventType,
      requestedStatus: input.payload.commissionStatus,
      commissionAmountCents: input.payload.commissionAmountCents,
    });

    const payloadSha256 = crypto
      .createHash('sha256')
      .update(typeof input.rawBody === 'string' ? input.rawBody : input.rawBody.toString('utf8'))
      .digest('hex');

    const nowDate = this.nowDate();
    const occurredAt = input.payload.occurredAt ? new Date(input.payload.occurredAt) : nowDate;
    const currency = input.payload.currency
      ? CurrencyCodeSchema.parse(input.payload.currency)
      : 'USD';

    try {
      const [inserted] = await this.db
        .insert(affiliateConversions)
        .values({
          conversionId: crypto.randomUUID(),
          partnerId: partner.partnerId,
          clickId: matchedClickId,
          clickToken: input.payload.clickToken?.trim() ?? null,
          externalEventId,
          eventType: lifecycle.eventType,
          commissionStatus: lifecycle.commissionStatus,
          grossAmountCents: input.payload.grossAmountCents ?? null,
          commissionAmountCents: lifecycle.commissionAmountCents,
          currency,
          destinationCode: resolvedDestCode,
          productCategory: partner.productCategory,
          signatureVerified,
          payloadSha256,
          occurredAt,
          createdAt: nowDate,
          updatedAt: nowDate,
        })
        .returning();

      await this.recordAudit({
        actorType: 'webhook',
        actorId: partner.partnerId,
        action: 'affiliate.conversion_recorded',
        targetType: 'affiliate_conversion',
        targetId: inserted!.conversionId,
        metadata: {
          externalEventId,
          eventType: lifecycle.eventType,
          commissionStatus: lifecycle.commissionStatus,
          commissionAmountCents: lifecycle.commissionAmountCents,
          signatureVerified,
        },
      });

      return {
        accepted: true,
        duplicate: false,
        signatureVerified,
        conversion: this.toAffiliateConversionRecord(inserted!),
        reason: 'Affiliate conversion event ingested.',
      };
    } catch (error) {
      // Handle concurrent unique constraint race cleanly
      const raceExisting = await this.db
        .select()
        .from(affiliateConversions)
        .where(
          and(
            eq(affiliateConversions.partnerId, partner.partnerId),
            eq(affiliateConversions.externalEventId, externalEventId)
          )
        )
        .limit(1);
      if (raceExisting[0]) {
        return {
          accepted: true,
          duplicate: true,
          signatureVerified,
          conversion: this.toAffiliateConversionRecord(raceExisting[0]),
          reason: 'Duplicate affiliate conversion event ignored idempotently.',
        };
      }
      this.wrapDbError('ingestAffiliateConversion', error);
    }
  }

  async getAffiliateReportingSummary(options?: {
    dateFrom?: string | null;
    dateTo?: string | null;
  }): Promise<AffiliateReportingSummary> {
    const fromDate = options?.dateFrom ? new Date(`${options.dateFrom.slice(0, 10)}T00:00:00.000Z`) : null;
    const toDate = options?.dateTo ? new Date(`${options.dateTo.slice(0, 10)}T23:59:59.999Z`) : null;

    try {
      const [partnersRows, campaignsRows, linksRows, clickRows, convRows] = await Promise.all([
        this.db.select().from(affiliatePartners),
        this.db.select().from(affiliateCampaigns),
        this.db.select().from(affiliateLinks),
        this.db.select().from(affiliateClicks),
        this.db.select().from(affiliateConversions).orderBy(desc(affiliateConversions.occurredAt)),
      ]);

      const partnerById = new Map(partnersRows.map((p) => [p.partnerId, p]));

      const inDateRange = (dt: Date): boolean => {
        const ms = dt.getTime();
        if (fromDate && ms < fromDate.getTime()) return false;
        if (toDate && ms > toDate.getTime()) return false;
        return true;
      };

      const filteredClicks = clickRows.filter((c) => inDateRange(c.createdAt));
      const filteredConversions = convRows.filter((c) => inDateRange(c.occurredAt));

      const emptyRow = (key: string, label: string): AffiliateRevenueBreakdownRow => ({
        key,
        label,
        clickCount: 0,
        conversionCount: 0,
        reversalCount: 0,
        estimatedCommissionCents: 0,
        pendingCommissionCents: 0,
        confirmedCommissionCents: 0,
        reversedCommissionCents: 0,
        paidCommissionCents: 0,
      });

      const byPartnerMap = new Map<string, AffiliateRevenueBreakdownRow>();
      const byCategoryMap = new Map<string, AffiliateRevenueBreakdownRow>();
      const byDestinationMap = new Map<string, AffiliateRevenueBreakdownRow>();

      const getBucket = (
        map: Map<string, AffiliateRevenueBreakdownRow>,
        key: string,
        label: string
      ): AffiliateRevenueBreakdownRow => {
        let bucket = map.get(key);
        if (!bucket) {
          bucket = emptyRow(key, label);
          map.set(key, bucket);
        }
        return bucket;
      };

      for (const p of partnersRows) {
        getBucket(byPartnerMap, p.partnerId, p.partnerName);
      }

      for (const click of filteredClicks) {
        const partner = partnerById.get(click.partnerId);
        const category = partner?.productCategory ?? 'unknown';
        getBucket(byPartnerMap, click.partnerId, partner?.partnerName ?? click.partnerId).clickCount += 1;
        getBucket(byCategoryMap, category, category).clickCount += 1;
        getBucket(byDestinationMap, click.destinationCode, click.destinationCode).clickCount += 1;
      }

      let estimatedCommissionCents = 0;
      let pendingCommissionCents = 0;
      let confirmedCommissionCents = 0;
      let reversedCommissionCents = 0;
      let paidCommissionCents = 0;
      let totalConversions = 0;
      let totalReversals = 0;

      for (const conv of filteredConversions) {
        const partner = partnerById.get(conv.partnerId);
        const destKey = conv.destinationCode ?? 'UNSPECIFIED';
        const partnerBucket = getBucket(
          byPartnerMap,
          conv.partnerId,
          partner?.partnerName ?? conv.partnerId
        );
        const categoryBucket = getBucket(byCategoryMap, conv.productCategory, conv.productCategory);
        const destBucket = getBucket(byDestinationMap, destKey, destKey);

        const applyMetrics = (b: AffiliateRevenueBreakdownRow) => {
          if (conv.commissionStatus === 'reversed' || conv.eventType === 'reversal') {
            b.reversalCount += 1;
            b.reversedCommissionCents += conv.commissionAmountCents;
          } else {
            if (conv.eventType === 'conversion') {
              b.conversionCount += 1;
            }
            if (conv.commissionStatus === 'estimated') {
              b.estimatedCommissionCents += conv.commissionAmountCents;
            } else if (conv.commissionStatus === 'pending') {
              b.pendingCommissionCents += conv.commissionAmountCents;
            } else if (conv.commissionStatus === 'confirmed') {
              b.confirmedCommissionCents += conv.commissionAmountCents;
            } else if (conv.commissionStatus === 'paid') {
              b.paidCommissionCents += conv.commissionAmountCents;
            }
          }
        };

        applyMetrics(partnerBucket);
        applyMetrics(categoryBucket);
        applyMetrics(destBucket);

        if (conv.commissionStatus === 'reversed' || conv.eventType === 'reversal') {
          totalReversals += 1;
          reversedCommissionCents += conv.commissionAmountCents;
        } else {
          if (conv.eventType === 'conversion') totalConversions += 1;
          if (conv.commissionStatus === 'estimated') estimatedCommissionCents += conv.commissionAmountCents;
          else if (conv.commissionStatus === 'pending') pendingCommissionCents += conv.commissionAmountCents;
          else if (conv.commissionStatus === 'confirmed') confirmedCommissionCents += conv.commissionAmountCents;
          else if (conv.commissionStatus === 'paid') paidCommissionCents += conv.commissionAmountCents;
        }
      }

      const activeApprovedPartners = partnersRows.filter((p) =>
        this.isPartnerPubliclyActive(p)
      ).length;

      return {
        generatedAt: this.nowDate().toISOString(),
        dateFrom: options?.dateFrom ?? null,
        dateTo: options?.dateTo ?? null,
        currency: 'USD',
        totals: {
          totalPartners: partnersRows.length,
          activeApprovedPartners,
          totalCampaigns: campaignsRows.length,
          totalLinks: linksRows.length,
          totalClicks: filteredClicks.length,
          totalConversions,
          totalReversals,
          estimatedCommissionCents,
          pendingCommissionCents,
          confirmedCommissionCents,
          reversedCommissionCents,
          paidCommissionCents,
        },
        byPartner: Array.from(byPartnerMap.values()).sort(
          (a, b) => b.confirmedCommissionCents + b.clickCount - (a.confirmedCommissionCents + a.clickCount)
        ),
        byCategory: Array.from(byCategoryMap.values()).sort((a, b) => b.clickCount - a.clickCount),
        byDestination: Array.from(byDestinationMap.values())
          .sort((a, b) => b.clickCount - a.clickCount)
          .slice(0, 30),
        recentConversions: filteredConversions
          .slice(0, 50)
          .map((c) => this.toAffiliateConversionRecord(c)),
      };
    } catch (error) {
      this.wrapDbError('getAffiliateReportingSummary', error);
    }
  }

  async getCommercialAuditLogs(limit = 100): Promise<CommercialAuditLogEntry[]> {
    try {
      const rows = await this.db
        .select()
        .from(commercialAuditLogs)
        .orderBy(desc(commercialAuditLogs.createdAt))
        .limit(limit);
      return rows.map((r) => ({
        auditId: r.auditId,
        actorType: r.actorType as CommercialAuditLogEntry['actorType'],
        actorId: r.actorId,
        action: r.action as CommercialAuditAction,
        targetType: r.targetType,
        targetId: r.targetId,
        ipHash: r.ipHash,
        metadata: r.metadata,
        createdAt: r.createdAt.toISOString(),
      }));
    } catch (error) {
      this.wrapDbError('getCommercialAuditLogs', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Staging Logical Backup & Restoration Verification
  // ---------------------------------------------------------------------------

  async exportCommercialBackupSnapshot(): Promise<CommercialBackupSnapshot> {
    try {
      const tables = {
        subscriptionPlans: await this.db.select().from(subscriptionPlans),
        users: await this.db.select().from(commercialUsers),
        accountTokens: await this.db.select().from(accountTokens),
        travellerProfiles: await this.db.select().from(travellerProfiles),
        savedTrips: await this.db.select().from(savedTrips),
        savedTripTravellers: await this.db.select().from(savedTripTravellers),
        savedTripDestinations: await this.db.select().from(savedTripDestinations),
        notificationPreferences: await this.db.select().from(notificationPreferences),
        expiryReminders: await this.db.select().from(expiryReminders),
        verifiedRuleChangeEvents: await this.db.select().from(verifiedRuleChangeEvents),
        userNotifications: await this.db.select().from(userNotifications),
        notificationDeliveries: await this.db.select().from(notificationDeliveries),
        userSubscriptions: await this.db.select().from(userSubscriptions),
        paymentWebhookEvents: await this.db.select().from(paymentWebhookEvents),
        affiliatePartners: await this.db.select().from(affiliatePartners),
        affiliateCampaigns: await this.db.select().from(affiliateCampaigns),
        affiliateLinks: await this.db.select().from(affiliateLinks),
        affiliateClicks: await this.db.select().from(affiliateClicks),
        affiliateConversions: await this.db.select().from(affiliateConversions),
        b2bClients: await this.db.select().from(b2bClients),
        b2bApiKeys: await this.db.select().from(b2bApiKeys),
        b2bUsageLogs: await this.db.select().from(b2bUsageLogs),
        commercialAuditLogs: await this.db.select().from(commercialAuditLogs),
      };
      const checksumSha256 = crypto
        .createHash('sha256')
        .update(JSON.stringify(tables))
        .digest('hex');

      return {
        schemaVersion: '4.0',
        exportedAt: this.nowDate().toISOString(),
        checksumSha256,
        tables,
      };
    } catch (error) {
      this.wrapDbError('exportCommercialBackupSnapshot', error);
    }
  }

  async restoreCommercialBackupSnapshot(snapshot: CommercialBackupSnapshot): Promise<{
    verifiedChecksum: boolean;
    restoredCounts: Record<string, number>;
  }> {
    const computedChecksum = crypto
      .createHash('sha256')
      .update(JSON.stringify(snapshot.tables))
      .digest('hex');
    if (computedChecksum !== snapshot.checksumSha256) {
      throw new CommercialValidationError('Backup checksum verification failed.');
    }

    const hydrateDates = <T extends Record<string, unknown>>(
      row: T,
      dateKeys: string[]
    ): T => {
      const clone: Record<string, unknown> = { ...row };
      for (const k of dateKeys) {
        if (typeof clone[k] === 'string') {
          clone[k] = new Date(clone[k] as string);
        }
      }
      return clone as T;
    };

    try {
      const restoredCounts: Record<string, number> = {};
      await this.db.transaction(async (tx) => {
        for (const p of snapshot.tables.subscriptionPlans) {
          await tx
            .insert(subscriptionPlans)
            .values(hydrateDates(p, ['updatedAt']))
            .onConflictDoUpdate({
              target: subscriptionPlans.planCode,
              set: hydrateDates(p, ['updatedAt']),
            });
        }
        restoredCounts.subscriptionPlans = snapshot.tables.subscriptionPlans.length;

        for (const u of snapshot.tables.users) {
          await tx
            .insert(commercialUsers)
            .values(
              hydrateDates(u, [
                'emailVerifiedAt',
                'lastLoginAt',
                'sessionRevokedBefore',
                'createdAt',
                'updatedAt',
                'deletedAt',
              ])
            )
            .onConflictDoUpdate({
              target: commercialUsers.userId,
              set: hydrateDates(u, [
                'emailVerifiedAt',
                'lastLoginAt',
                'sessionRevokedBefore',
                'createdAt',
                'updatedAt',
                'deletedAt',
              ]),
            });
        }
        restoredCounts.users = snapshot.tables.users.length;

        for (const tok of snapshot.tables.accountTokens ?? []) {
          await tx
            .insert(accountTokens)
            .values(hydrateDates(tok, ['expiresAt', 'usedAt', 'createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.accountTokens = snapshot.tables.accountTokens?.length ?? 0;

        for (const tp of snapshot.tables.travellerProfiles) {
          await tx
            .insert(travellerProfiles)
            .values(hydrateDates(tp, ['createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: travellerProfiles.profileId,
              set: hydrateDates(tp, ['createdAt', 'updatedAt']),
            });
        }
        restoredCounts.travellerProfiles = snapshot.tables.travellerProfiles.length;

        for (const st of snapshot.tables.savedTrips) {
          await tx
            .insert(savedTrips)
            .values(hydrateDates(st, ['lastEvaluatedAt', 'createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: savedTrips.tripId,
              set: hydrateDates(st, ['lastEvaluatedAt', 'createdAt', 'updatedAt']),
            });
        }
        restoredCounts.savedTrips = snapshot.tables.savedTrips.length;

        for (const stt of snapshot.tables.savedTripTravellers ?? []) {
          await tx
            .insert(savedTripTravellers)
            .values(hydrateDates(stt, ['createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.savedTripTravellers = snapshot.tables.savedTripTravellers?.length ?? 0;

        for (const std of snapshot.tables.savedTripDestinations ?? []) {
          await tx
            .insert(savedTripDestinations)
            .values(hydrateDates(std, ['createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.savedTripDestinations = snapshot.tables.savedTripDestinations?.length ?? 0;

        for (const np of snapshot.tables.notificationPreferences) {
          await tx
            .insert(notificationPreferences)
            .values(hydrateDates(np, ['consentRecordedAt', 'unsubscribedAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: notificationPreferences.userId,
              set: hydrateDates(np, ['consentRecordedAt', 'unsubscribedAt', 'updatedAt']),
            });
        }
        restoredCounts.notificationPreferences = snapshot.tables.notificationPreferences.length;

        for (const exp of snapshot.tables.expiryReminders ?? []) {
          await tx
            .insert(expiryReminders)
            .values(hydrateDates(exp, ['createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: expiryReminders.expiryId,
              set: hydrateDates(exp, ['createdAt', 'updatedAt']),
            });
        }
        restoredCounts.expiryReminders = snapshot.tables.expiryReminders?.length ?? 0;

        for (const ev of snapshot.tables.verifiedRuleChangeEvents ?? []) {
          await tx
            .insert(verifiedRuleChangeEvents)
            .values(hydrateDates(ev, ['publishedAt', 'createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.verifiedRuleChangeEvents =
          snapshot.tables.verifiedRuleChangeEvents?.length ?? 0;

        for (const notif of snapshot.tables.userNotifications ?? []) {
          await tx
            .insert(userNotifications)
            .values(hydrateDates(notif, ['readAt', 'createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.userNotifications = snapshot.tables.userNotifications?.length ?? 0;

        for (const deliv of snapshot.tables.notificationDeliveries ?? []) {
          await tx
            .insert(notificationDeliveries)
            .values(
              hydrateDates(deliv, [
                'nextRetryAt',
                'lastAttemptAt',
                'sentAt',
                'createdAt',
                'updatedAt',
              ])
            )
            .onConflictDoNothing();
        }
        restoredCounts.notificationDeliveries =
          snapshot.tables.notificationDeliveries?.length ?? 0;

        for (const sub of snapshot.tables.userSubscriptions) {
          await tx
            .insert(userSubscriptions)
            .values(
              hydrateDates(sub, [
                'currentPeriodStart',
                'currentPeriodEnd',
                'graceUntil',
                'refundedAt',
                'createdAt',
                'updatedAt',
              ])
            )
            .onConflictDoUpdate({
              target: userSubscriptions.subscriptionId,
              set: hydrateDates(sub, [
                'currentPeriodStart',
                'currentPeriodEnd',
                'graceUntil',
                'refundedAt',
                'createdAt',
                'updatedAt',
              ]),
            });
        }
        restoredCounts.userSubscriptions = snapshot.tables.userSubscriptions.length;

        for (const wh of snapshot.tables.paymentWebhookEvents) {
          await tx
            .insert(paymentWebhookEvents)
            .values(hydrateDates(wh, ['processedAt']))
            .onConflictDoNothing();
        }
        restoredCounts.paymentWebhookEvents = snapshot.tables.paymentWebhookEvents.length;

        for (const ap of snapshot.tables.affiliatePartners) {
          await tx
            .insert(affiliatePartners)
            .values(hydrateDates(ap, ['createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: affiliatePartners.partnerId,
              set: hydrateDates(ap, ['createdAt', 'updatedAt']),
            });
        }
        restoredCounts.affiliatePartners = snapshot.tables.affiliatePartners.length;

        for (const camp of snapshot.tables.affiliateCampaigns ?? []) {
          await tx
            .insert(affiliateCampaigns)
            .values(hydrateDates(camp, ['startsAt', 'endsAt', 'createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: affiliateCampaigns.campaignId,
              set: hydrateDates(camp, ['startsAt', 'endsAt', 'createdAt', 'updatedAt']),
            });
        }
        restoredCounts.affiliateCampaigns = snapshot.tables.affiliateCampaigns?.length ?? 0;

        for (const lnk of snapshot.tables.affiliateLinks ?? []) {
          await tx
            .insert(affiliateLinks)
            .values(hydrateDates(lnk, ['expiresAt', 'createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: affiliateLinks.linkId,
              set: hydrateDates(lnk, ['expiresAt', 'createdAt', 'updatedAt']),
            });
        }
        restoredCounts.affiliateLinks = snapshot.tables.affiliateLinks?.length ?? 0;

        for (const ac of snapshot.tables.affiliateClicks) {
          await tx
            .insert(affiliateClicks)
            .values(hydrateDates(ac, ['createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.affiliateClicks = snapshot.tables.affiliateClicks.length;

        for (const conv of snapshot.tables.affiliateConversions ?? []) {
          await tx
            .insert(affiliateConversions)
            .values(hydrateDates(conv, ['occurredAt', 'createdAt', 'updatedAt']))
            .onConflictDoNothing();
        }
        restoredCounts.affiliateConversions = snapshot.tables.affiliateConversions?.length ?? 0;

        for (const bc of snapshot.tables.b2bClients) {
          await tx
            .insert(b2bClients)
            .values(hydrateDates(bc, ['createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: b2bClients.clientId,
              set: hydrateDates(bc, ['createdAt', 'updatedAt']),
            });
        }
        restoredCounts.b2bClients = snapshot.tables.b2bClients.length;

        for (const bk of snapshot.tables.b2bApiKeys) {
          await tx
            .insert(b2bApiKeys)
            .values(hydrateDates(bk, ['expiresAt', 'lastUsedAt', 'createdAt', 'revokedAt']))
            .onConflictDoUpdate({
              target: b2bApiKeys.keyId,
              set: hydrateDates(bk, ['expiresAt', 'lastUsedAt', 'createdAt', 'revokedAt']),
            });
        }
        restoredCounts.b2bApiKeys = snapshot.tables.b2bApiKeys.length;

        for (const bu of snapshot.tables.b2bUsageLogs) {
          await tx
            .insert(b2bUsageLogs)
            .values(hydrateDates(bu, ['createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.b2bUsageLogs = snapshot.tables.b2bUsageLogs.length;
      });

      return {
        verifiedChecksum: true,
        restoredCounts,
      };
    } catch (error) {
      this.wrapDbError('restoreCommercialBackupSnapshot', error);
    }
  }
}
