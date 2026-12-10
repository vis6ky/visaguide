import crypto from 'node:crypto';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  type AccountExportPayload,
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
  type NotificationPreferenceRecord,
  type PaymentProviderName,
  type ResolvedUserEntitlements,
  type SavedTripRecord,
  type SubscriptionPlanCode,
  type SubscriptionRecord,
  type SubscriptionStatus,
  type TravellerProfileRecord,
} from '@visaguide/shared-types';
import type {
  AdditionalTravelDocument,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
} from '@visaguide/shared-types';
import { db as defaultDb, type createPool } from '../../../src/db/index.ts';
import {
  affiliateClicks,
  affiliatePartners,
  b2bApiKeys,
  b2bClients,
  b2bUsageLogs,
  commercialAuditLogs,
  commercialUsers,
  notificationPreferences,
  paymentWebhookEvents,
  savedTrips,
  subscriptionPlans,
  travellerProfiles,
  userSubscriptions,
} from '../../../src/db/schema.ts';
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

export interface CommercialBackupSnapshot {
  schemaVersion: '1.0';
  exportedAt: string;
  checksumSha256: string;
  tables: {
    subscriptionPlans: Array<typeof subscriptionPlans.$inferSelect>;
    users: Array<typeof commercialUsers.$inferSelect>;
    travellerProfiles: Array<typeof travellerProfiles.$inferSelect>;
    savedTrips: Array<typeof savedTrips.$inferSelect>;
    notificationPreferences: Array<typeof notificationPreferences.$inferSelect>;
    userSubscriptions: Array<typeof userSubscriptions.$inferSelect>;
    paymentWebhookEvents: Array<typeof paymentWebhookEvents.$inferSelect>;
    affiliatePartners: Array<typeof affiliatePartners.$inferSelect>;
    affiliateClicks: Array<typeof affiliateClicks.$inferSelect>;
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
  nowProvider?: () => Date;
}

export class PostgresCommercialRepository {
  private readonly db: typeof defaultDb;
  private readonly apiKeyPepper: string;
  private readonly nowProvider: () => Date;

  constructor(options: PostgresCommercialRepositoryOptions = {}) {
    this.db = options.database ?? defaultDb;
    this.apiKeyPepper =
      options.apiKeyPepper ??
      process.env['B2B_API_KEY_PEPPER'] ??
      crypto.randomBytes(32).toString('hex');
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
  // Users (Firebase Auth Upsert + Local Staging Password Support)
  // ---------------------------------------------------------------------------

  async upsertFirebaseUser(
    firebaseUid: string,
    email: string,
    role: CommercialActorRole = 'user'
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
        const [updated] = await this.db
          .update(commercialUsers)
          .set({ email: cleanEmail, updatedAt: now })
          .where(eq(commercialUsers.firebaseUid, firebaseUid))
          .returning();
        return this.toUserRecord(updated);
      }

      const userId = crypto.randomUUID();
      const [inserted] = await this.db
        .insert(commercialUsers)
        .values({
          userId,
          firebaseUid,
          email: cleanEmail,
          passwordHash: null,
          role,
          accountStatus: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: commercialUsers.firebaseUid,
          set: { email: cleanEmail, updatedAt: now },
        })
        .returning();

      await this.db
        .insert(notificationPreferences)
        .values({ userId: inserted.userId, updatedAt: now })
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
    role?: CommercialActorRole;
  }): Promise<CommercialUserRecord> {
    const emailCheck = EmailSchema.safeParse(input.email);
    if (!emailCheck.success) {
      throw new CommercialValidationError('Valid email address is required.');
    }
    if (!input.password || input.password.length < 10) {
      throw new CommercialValidationError('Password must be at least 10 characters.');
    }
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
          passwordHash: hashPassword(input.password),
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
      return this.toUserRecord(user);
    } catch (error) {
      this.wrapDbError('authenticateUser', error);
    }
  }

  async getActiveUserById(userId: string): Promise<CommercialUserRecord> {
    try {
      const rows = await this.db
        .select()
        .from(commercialUsers)
        .where(and(eq(commercialUsers.userId, userId), eq(commercialUsers.accountStatus, 'active')))
        .limit(1);
      if (!rows[0]) {
        throw new CommercialNotFoundError('User account not found.');
      }
      return this.toUserRecord(rows[0]);
    } catch (error) {
      this.wrapDbError('getActiveUserById', error);
    }
  }

  private toUserRecord(row: typeof commercialUsers.$inferSelect): CommercialUserRecord {
    return {
      userId: row.userId,
      email: row.email,
      role: row.role as CommercialActorRole,
      accountStatus: row.accountStatus as 'active' | 'deleted',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Traveller Profiles & Saved Trips (Ownership Enforced + PII Guard)
  // ---------------------------------------------------------------------------

  async saveTravellerProfile(
    actingUserId: string,
    input: {
      profileId?: string;
      label: string;
      citizenshipCode: string;
      passportValidity?: PassportValidityProfile | null;
      residenceCode?: string | null;
      residencePermit?: ResidencePermitProfile | null;
      additionalDocuments?: AdditionalTravelDocument[];
      purposeOfTravel?: TravelPurposeScope;
    }
  ): Promise<TravellerProfileRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(input, 'travellerProfile');
    const citizenship = IsoCountryCodeSchema.parse(input.citizenshipCode);
    const residence = input.residenceCode ? IsoCountryCodeSchema.parse(input.residenceCode) : null;
    const label = z.string().trim().min(1).max(80).parse(input.label);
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
        const [updated] = await this.db
          .update(travellerProfiles)
          .set({
            label,
            citizenshipCode: citizenship,
            passportValidityJson: input.passportValidity ?? null,
            residenceCode: residence,
            residencePermitJson: input.residencePermit ?? null,
            additionalDocumentsJson: input.additionalDocuments ?? [],
            purposeOfTravel: input.purposeOfTravel ?? 'short_term_tourism_visitor',
            updatedAt: now,
          })
          .where(
            and(
              eq(travellerProfiles.profileId, input.profileId),
              eq(travellerProfiles.userId, actingUserId)
            )
          )
          .returning();
        return this.toProfileRecord(updated);
      }

      const existingCount = await this.db
        .select({ profileId: travellerProfiles.profileId })
        .from(travellerProfiles)
        .where(eq(travellerProfiles.userId, actingUserId));
      if (existingCount.length >= entitlements.maxSavedProfiles) {
        throw new CommercialAccessError(
          `Plan limit reached: maxSavedProfiles=${entitlements.maxSavedProfiles}.`,
          403
        );
      }

      const [created] = await this.db
        .insert(travellerProfiles)
        .values({
          profileId: crypto.randomUUID(),
          userId: actingUserId,
          label,
          citizenshipCode: citizenship,
          passportValidityJson: input.passportValidity ?? null,
          residenceCode: residence,
          residencePermitJson: input.residencePermit ?? null,
          additionalDocumentsJson: input.additionalDocuments ?? [],
          purposeOfTravel: input.purposeOfTravel ?? 'short_term_tourism_visitor',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'profile.saved',
        targetType: 'traveller_profile',
        targetId: created.profileId,
        metadata: { citizenshipCode: citizenship },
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
        .where(eq(travellerProfiles.userId, actingUserId));
      return rows.map((r) => this.toProfileRecord(r));
    } catch (error) {
      this.wrapDbError('listTravellerProfilesForUser', error);
    }
  }

  private toProfileRecord(row: typeof travellerProfiles.$inferSelect): TravellerProfileRecord {
    return {
      profileId: row.profileId,
      userId: row.userId,
      label: row.label,
      citizenshipCode: row.citizenshipCode,
      passportValidity: (row.passportValidityJson as PassportValidityProfile | null) ?? null,
      residenceCode: row.residenceCode,
      residencePermit: (row.residencePermitJson as ResidencePermitProfile | null) ?? null,
      additionalDocuments:
        (row.additionalDocumentsJson as AdditionalTravelDocument[]) ?? [],
      purposeOfTravel: row.purposeOfTravel as TravelPurposeScope,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createSavedTrip(
    actingUserId: string,
    input: {
      title: string;
      passportCode: string;
      residenceCode?: string | null;
      destinationCodes: string[];
      plannedStayDays?: number | null;
      departureWindowStart?: string | null;
      notes?: string | null;
    }
  ): Promise<SavedTripRecord> {
    await this.getActiveUserById(actingUserId);
    assertNoSensitivePii(input, 'savedTrip');
    const title = z.string().trim().min(1).max(120).parse(input.title);
    const passportCode = IsoCountryCodeSchema.parse(input.passportCode);
    const residenceCode = input.residenceCode ? IsoCountryCodeSchema.parse(input.residenceCode) : null;
    const destinationCodes = z.array(IsoCountryCodeSchema).min(1).max(50).parse(input.destinationCodes);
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
      const [created] = await this.db
        .insert(savedTrips)
        .values({
          tripId: crypto.randomUUID(),
          userId: actingUserId,
          title,
          passportCode,
          residenceCode,
          destinationCodes,
          plannedStayDays: input.plannedStayDays ?? null,
          departureWindowStart: input.departureWindowStart ?? null,
          notes: input.notes ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await this.recordAudit({
        actorType: 'user',
        actorId: actingUserId,
        action: 'trip.saved',
        targetType: 'saved_trip',
        targetId: created.tripId,
        metadata: { destinationCount: destinationCodes.length },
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
        .orderBy(desc(savedTrips.createdAt));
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
      passportCode: row.passportCode,
      residenceCode: row.residenceCode,
      destinationCodes: row.destinationCodes,
      plannedStayDays: row.plannedStayDays,
      departureWindowStart: row.departureWindowStart,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async updateNotificationPreferences(
    actingUserId: string,
    patch: {
      ruleChangeAlertsEnabled?: boolean;
      savedTripAlertsEnabled?: boolean;
      marketingOptIn?: boolean;
      unsubscribeAll?: boolean;
    }
  ): Promise<NotificationPreferenceRecord> {
    await this.getActiveUserById(actingUserId);
    if (patch.ruleChangeAlertsEnabled || patch.savedTripAlertsEnabled) {
      const ent = (await this.resolveUserEntitlements(actingUserId)).entitlements;
      if (!ent.ruleChangeAlertsEnabled) {
        throw new CommercialAccessError(
          'Automated rule-change email alerts require Plus or Pro Traveller plan.',
          403
        );
      }
    }

    const now = this.nowDate();
    try {
      const currentRows = await this.db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, actingUserId))
        .limit(1);
      const current = currentRows[0];

      const nextValues = {
        userId: actingUserId,
        ruleChangeAlertsEnabled: patch.unsubscribeAll
          ? false
          : (patch.ruleChangeAlertsEnabled ?? current?.ruleChangeAlertsEnabled ?? false),
        savedTripAlertsEnabled: patch.unsubscribeAll
          ? false
          : (patch.savedTripAlertsEnabled ?? current?.savedTripAlertsEnabled ?? false),
        marketingOptIn: patch.unsubscribeAll
          ? false
          : (patch.marketingOptIn ?? current?.marketingOptIn ?? false),
        emailVerifiedForAlerts: current?.emailVerifiedForAlerts ?? false,
        consentRecordedAt:
          !patch.unsubscribeAll &&
          (patch.ruleChangeAlertsEnabled || patch.savedTripAlertsEnabled || patch.marketingOptIn)
            ? now
            : (current?.consentRecordedAt ?? null),
        unsubscribedAt: patch.unsubscribeAll ? now : (current?.unsubscribedAt ?? null),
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
        action: 'notifications.updated',
        targetType: 'notification_preferences',
        targetId: actingUserId,
        metadata: {
          ruleChangeAlertsEnabled: saved.ruleChangeAlertsEnabled,
          savedTripAlertsEnabled: saved.savedTripAlertsEnabled,
          unsubscribed: Boolean(patch.unsubscribeAll),
        },
      });

      return {
        userId: saved.userId,
        ruleChangeAlertsEnabled: saved.ruleChangeAlertsEnabled,
        savedTripAlertsEnabled: saved.savedTripAlertsEnabled,
        marketingOptIn: saved.marketingOptIn,
        emailVerifiedForAlerts: saved.emailVerifiedForAlerts,
        consentRecordedAt: saved.consentRecordedAt ? saved.consentRecordedAt.toISOString() : null,
        unsubscribedAt: saved.unsubscribedAt ? saved.unsubscribedAt.toISOString() : null,
        updatedAt: saved.updatedAt.toISOString(),
      };
    } catch (error) {
      this.wrapDbError('updateNotificationPreferences', error);
    }
  }

  async exportUserData(actingUserId: string): Promise<AccountExportPayload> {
    const user = await this.getActiveUserById(actingUserId);
    try {
      const [profiles, trips, prefRows, subRows, ent] = await Promise.all([
        this.listTravellerProfilesForUser(actingUserId),
        this.listSavedTripsForUser(actingUserId),
        this.db
          .select()
          .from(notificationPreferences)
          .where(eq(notificationPreferences.userId, actingUserId))
          .limit(1),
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
        notificationPreferences: pref
          ? {
              userId: pref.userId,
              ruleChangeAlertsEnabled: pref.ruleChangeAlertsEnabled,
              savedTripAlertsEnabled: pref.savedTripAlertsEnabled,
              marketingOptIn: pref.marketingOptIn,
              emailVerifiedForAlerts: pref.emailVerifiedForAlerts,
              consentRecordedAt: pref.consentRecordedAt
                ? pref.consentRecordedAt.toISOString()
                : null,
              unsubscribedAt: pref.unsubscribedAt ? pref.unsubscribedAt.toISOString() : null,
              updatedAt: pref.updatedAt.toISOString(),
            }
          : null,
        subscriptions: subRows.map((s) => this.toSubscriptionRecord(s)),
        effectiveEntitlements: ent,
      };
    } catch (error) {
      this.wrapDbError('exportUserData', error);
    }
  }

  /**
   * Deletes user row inside PostgreSQL transaction, validating cascade deletion across
   * profiles, saved trips, preferences, subscriptions, and B2B clients while preserving
   * anonymized affiliate click records (user_id SET NULL).
   */
  async deleteUserAccount(actingUserId: string): Promise<void> {
    await this.getActiveUserById(actingUserId);
    try {
      await this.db.transaction(async (tx) => {
        await tx.delete(commercialUsers).where(eq(commercialUsers.userId, actingUserId));
        await tx.insert(commercialAuditLogs).values({
          auditId: crypto.randomUUID(),
          actorType: 'user',
          actorId: actingUserId,
          action: 'user.deleted',
          targetType: 'user',
          targetId: actingUserId,
          metadata: { hardCascadeDeleted: true },
          createdAt: this.nowDate(),
        });
      });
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
        travellerProfiles: await this.db.select().from(travellerProfiles),
        savedTrips: await this.db.select().from(savedTrips),
        notificationPreferences: await this.db.select().from(notificationPreferences),
        userSubscriptions: await this.db.select().from(userSubscriptions),
        paymentWebhookEvents: await this.db.select().from(paymentWebhookEvents),
        affiliatePartners: await this.db.select().from(affiliatePartners),
        affiliateClicks: await this.db.select().from(affiliateClicks),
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
        schemaVersion: '1.0',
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
            .values(hydrateDates(u, ['createdAt', 'updatedAt', 'deletedAt']))
            .onConflictDoUpdate({
              target: commercialUsers.userId,
              set: hydrateDates(u, ['createdAt', 'updatedAt', 'deletedAt']),
            });
        }
        restoredCounts.users = snapshot.tables.users.length;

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
            .values(hydrateDates(st, ['createdAt', 'updatedAt']))
            .onConflictDoUpdate({
              target: savedTrips.tripId,
              set: hydrateDates(st, ['createdAt', 'updatedAt']),
            });
        }
        restoredCounts.savedTrips = snapshot.tables.savedTrips.length;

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

        for (const ac of snapshot.tables.affiliateClicks) {
          await tx
            .insert(affiliateClicks)
            .values(hydrateDates(ac, ['createdAt']))
            .onConflictDoNothing();
        }
        restoredCounts.affiliateClicks = snapshot.tables.affiliateClicks.length;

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
