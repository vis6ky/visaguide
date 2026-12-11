import crypto from 'node:crypto';
import { z } from 'zod';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  type AccountExportPayload,
  type AffiliateClickRecord,
  type AffiliateClickRequest,
  type AffiliateOfferView,
  type AffiliatePartnerApprovalStatus,
  type AffiliatePartnerRecord,
  type AffiliateProductCategory,
  type B2BApiKeyIssueResult,
  type B2BApiKeyRecord,
  type B2BApiScope,
  type B2BClientRecord,
  type B2BPlanTier,
  type B2BUsageLogRecord,
  type B2BUsageSummary,
  type CommercialActorRole,
  type CommercialAuditAction,
  type CommercialAuditLogEntry,
  type CommercialUserRecord,
  type NotificationPreferenceRecord,
  type PaymentProviderName,
  type PaymentWebhookPayload,
  type PaymentWebhookProcessResult,
  type ResolvedUserEntitlements,
  type SavedTripRecord,
  type SubscriptionPlanCode,
  type SubscriptionRecord,
  type TravellerProfileRecord,
  type TravellerRelationship,
  type TravellerDefaultPreferences,
} from '@visaguide/shared-types';
import type {
  AdditionalTravelDocument,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
} from '@visaguide/shared-types';
import {
  assertSafeHttpsAffiliateUrl,
  deriveApprovedDomainsFromPartnerUrls,
  resolveAffiliateRedirectUrl,
} from './affiliateAdapter.ts';

const FORBIDDEN_PII_KEY_PATTERN =
  /^(passport_?number|visa_?number|passport_?scan|visa_?scan|passport_?photo|visa_?photo|passport_?image|visa_?image|document_?upload|document_?scan|file_?data|national_?id|id_?number|date_?of_?birth|birth_?date|dob|card_?number|credit_?card|pan|cvv|cvc|ssn|tax_?id)$/i;

const FORBIDDEN_UPLOAD_DATA_URI_PATTERN = /^data:(image|application\/pdf|application\/octet-stream)/i;

export class CommercialValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'CommercialValidationError';
  }
}

export class CommercialAccessError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'CommercialAccessError';
    this.statusCode = statusCode;
  }
}

export class CommercialNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'CommercialNotFoundError';
  }
}

const EmailSchema = z.string().trim().toLowerCase().email().max(254);
const IsoCountryCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}(-[A-Z0-9]{2,4})?$/);

const PaymentWebhookPayloadSchema = z.object({
  provider: z.enum(['stripe', 'paddle']),
  providerEventId: z.string().trim().min(3).max(128),
  eventType: z.enum([
    'invoice.payment_succeeded',
    'invoice.payment_failed',
    'customer.subscription.updated',
    'customer.subscription.deleted',
  ]),
  occurredAt: z.string().datetime(),
  userId: z.string().trim().min(1).max(128),
  providerCustomerId: z.string().trim().max(128).nullable().optional(),
  providerSubscriptionId: z.string().trim().max(128).nullable().optional(),
  planCode: z.enum(['free', 'plus', 'pro_traveller']),
  currentPeriodStart: z.string().datetime().optional(),
  currentPeriodEnd: z.string().datetime().optional(),
  graceUntil: z.string().datetime().nullable().optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
});

export function assertNoSensitivePii(value: unknown, pathLabel = 'payload'): void {
  if (typeof value === 'string') {
    if (FORBIDDEN_UPLOAD_DATA_URI_PATTERN.test(value.trim())) {
      throw new CommercialValidationError(
        `Document or image upload payload at ${pathLabel} is strictly prohibited by Visaguide privacy policy.`
      );
    }
    return;
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoSensitivePii(value[i], `${pathLabel}[${i}]`);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_PII_KEY_PATTERN.test(key)) {
      throw new CommercialValidationError(
        `Sensitive PII field "${key}" at ${pathLabel} is strictly prohibited by Visaguide privacy policy.`
      );
    }
    assertNoSensitivePii(nested, `${pathLabel}.${key}`);
  }
}

export function computeWebhookHmacSignature(
  rawBody: Buffer | string,
  webhookSecret: string
): string {
  if (!webhookSecret) {
    throw new Error('Webhook secret must be configured.');
  }
  const buf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  return crypto.createHmac('sha256', webhookSecret).update(buf).digest('hex');
}

export function verifyWebhookHmacSignature(
  rawBody: Buffer | string,
  providedSignatureHex: string | undefined | null,
  webhookSecret: string
): boolean {
  if (!providedSignatureHex || !webhookSecret) {
    return false;
  }
  const normalized = providedSignatureHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    return false;
  }
  const expectedHex = computeWebhookHmacSignature(rawBody, webhookSecret);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(normalized, 'hex');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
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
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export interface CommercialStoreOptions {
  apiKeyPepper?: string;
  webhookSecrets?: Partial<Record<PaymentProviderName, string>>;
  nowProvider?: () => Date;
}

interface StoredUserInternal extends CommercialUserRecord {
  passwordHash: string;
}

interface StoredB2BApiKeyInternal extends B2BApiKeyRecord {
  keyHash: string;
}

interface StoredWebhookLedgerEntry {
  provider: PaymentProviderName;
  providerEventId: string;
  payloadSha256: string;
  processingStatus: 'processed' | 'ignored_duplicate' | 'rejected_signature';
  processedAt: string;
}

export class CommercialFoundationStore {
  private readonly users = new Map<string, StoredUserInternal>();
  private readonly userEmailIndex = new Map<string, string>();
  private readonly profiles = new Map<string, TravellerProfileRecord>();
  private readonly trips = new Map<string, SavedTripRecord>();
  private readonly notificationPrefs = new Map<string, NotificationPreferenceRecord>();
  private readonly subscriptions = new Map<string, SubscriptionRecord>();
  private readonly webhookLedger = new Map<string, StoredWebhookLedgerEntry>();
  private readonly affiliatePartners = new Map<string, AffiliatePartnerRecord>();
  private readonly affiliateClicks: AffiliateClickRecord[] = [];
  private readonly b2bClients = new Map<string, B2BClientRecord>();
  private readonly b2bKeysById = new Map<string, StoredB2BApiKeyInternal>();
  private readonly b2bKeyIdByHash = new Map<string, string>();
  private readonly b2bUsageLogs: B2BUsageLogRecord[] = [];
  private readonly auditLogs: CommercialAuditLogEntry[] = [];

  private readonly apiKeyPepper: string;
  private readonly webhookSecrets: Partial<Record<PaymentProviderName, string>>;
  private readonly nowProvider: () => Date;

  constructor(options: CommercialStoreOptions = {}) {
    this.apiKeyPepper =
      options.apiKeyPepper ??
      process.env.B2B_API_KEY_PEPPER ??
      crypto.randomBytes(32).toString('hex');
    this.webhookSecrets = options.webhookSecrets ?? {};
    this.nowProvider = options.nowProvider ?? (() => new Date());
  }

  private nowIso(): string {
    return this.nowProvider().toISOString();
  }

  private recordAudit(entry: Omit<CommercialAuditLogEntry, 'auditId' | 'createdAt'>): void {
    this.auditLogs.push({
      auditId: crypto.randomUUID(),
      createdAt: this.nowIso(),
      ...entry,
    });
  }

  // ---------------------------------------------------------------------------
  // 1. User Accounts & Authentication (Separate from Admin Governance Auth)
  // ---------------------------------------------------------------------------

  registerUser(input: {
    email: string;
    password: string;
    role?: CommercialActorRole;
  }): CommercialUserRecord {
    const emailCheck = EmailSchema.safeParse(input.email);
    if (!emailCheck.success) {
      throw new CommercialValidationError('Valid email address is required.');
    }
    if (!input.password || input.password.length < 10) {
      throw new CommercialValidationError('Password must be at least 10 characters.');
    }
    const role: CommercialActorRole = input.role ?? 'user';
    if (this.userEmailIndex.has(emailCheck.data)) {
      throw new CommercialValidationError('An account with this email already exists.');
    }

    const now = this.nowIso();
    const userId = crypto.randomUUID();
    const internal: StoredUserInternal = {
      userId,
      email: emailCheck.data,
      passwordHash: hashPassword(input.password),
      role,
      accountStatus: 'active',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.users.set(userId, internal);
    this.userEmailIndex.set(emailCheck.data, userId);

    this.notificationPrefs.set(userId, {
      userId,
      inAppEnabled: true,
      emailEnabled: false,
      ruleChangeAlertsEnabled: true,
      savedTripAlertsEnabled: true,
      tripRemindersEnabled: true,
      passportExpiryRemindersEnabled: true,
      visaExpiryRemindersEnabled: true,
      tripReminderDays: [30, 14, 7, 3, 1],
      expiryReminderDays: [180, 90, 60, 30],
      timezone: 'UTC',
      quietHoursEnabled: false,
      quietHoursStart: null,
      quietHoursEnd: null,
      marketingOptIn: false,
      emailVerifiedForAlerts: false,
      consentRecordedAt: null,
      unsubscribedAt: null,
      updatedAt: now,
    });

    this.recordAudit({
      actorType: 'user',
      actorId: userId,
      action: 'user.registered',
      targetType: 'user',
      targetId: userId,
      ipHash: null,
      metadata: { role },
    });

    return this.toPublicUser(internal);
  }

  authenticateUser(email: string, password: string): CommercialUserRecord {
    const emailCheck = EmailSchema.safeParse(email);
    if (!emailCheck.success) {
      throw new CommercialAccessError('Invalid credentials.', 401);
    }
    const userId = this.userEmailIndex.get(emailCheck.data);
    if (!userId) {
      throw new CommercialAccessError('Invalid credentials.', 401);
    }
    const stored = this.users.get(userId);
    if (!stored || stored.accountStatus !== 'active') {
      throw new CommercialAccessError('Invalid credentials.', 401);
    }
    if (!verifyPassword(password, stored.passwordHash)) {
      throw new CommercialAccessError('Invalid credentials.', 401);
    }
    return this.toPublicUser(stored);
  }

  private requireActiveUser(userId: string): StoredUserInternal {
    const user = this.users.get(userId);
    if (!user || user.accountStatus !== 'active') {
      throw new CommercialNotFoundError('User account not found.');
    }
    return user;
  }

  private toPublicUser(user: StoredUserInternal): CommercialUserRecord {
    return {
      userId: user.userId,
      email: user.email,
      role: user.role,
      accountStatus: user.accountStatus,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      deletedAt: user.deletedAt,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Traveller Profiles & Saved Trips (Strict Ownership + Zero Sensitive PII)
  // ---------------------------------------------------------------------------

  saveTravellerProfile(
    actingUserId: string,
    input: {
      profileId?: string;
      label: string;
      relationship?: TravellerRelationship;
      citizenshipCode: string;
      passportValidity?: PassportValidityProfile | null;
      residenceCode?: string | null;
      residencePermit?: ResidencePermitProfile | null;
      additionalDocuments?: AdditionalTravelDocument[];
      purposeOfTravel?: TravelPurposeScope;
      preferredCurrency?: string;
      isPrimary?: boolean;
      defaultPreferences?: TravellerDefaultPreferences;
    }
  ): TravellerProfileRecord {
    this.requireActiveUser(actingUserId);
    assertNoSensitivePii(input, 'travellerProfile');

    const citizenship = IsoCountryCodeSchema.parse(input.citizenshipCode);
    const residence = input.residenceCode ? IsoCountryCodeSchema.parse(input.residenceCode) : null;
    const label = z.string().trim().min(1).max(80).parse(input.label);
    const entitlements = this.resolveUserEntitlements(actingUserId).entitlements;

    if (input.profileId) {
      const existing = this.profiles.get(input.profileId);
      if (!existing) {
        throw new CommercialNotFoundError('Traveller profile not found.');
      }
      if (existing.userId !== actingUserId) {
        throw new CommercialAccessError('Forbidden: cannot modify another user profile.', 403);
      }
      const updated: TravellerProfileRecord = {
        ...existing,
        label,
        citizenshipCode: citizenship,
        passportValidity: input.passportValidity ?? null,
        residenceCode: residence,
        residencePermit: input.residencePermit ?? null,
        additionalDocuments: input.additionalDocuments ?? [],
        purposeOfTravel: input.purposeOfTravel ?? 'short_term_tourism_visitor',
        updatedAt: this.nowIso(),
      };
      this.profiles.set(updated.profileId, updated);
      return updated;
    }

    const userProfiles = this.listTravellerProfilesForUser(actingUserId);
    if (userProfiles.length >= entitlements.maxSavedProfiles) {
      throw new CommercialAccessError(
        `Plan limit reached: maxSavedProfiles=${entitlements.maxSavedProfiles}.`,
        403
      );
    }

    const now = this.nowIso();
    const created: TravellerProfileRecord = {
      profileId: crypto.randomUUID(),
      userId: actingUserId,
      label,
      relationship: input.relationship ?? 'self',
      citizenshipCode: citizenship,
      passportValidity: input.passportValidity ?? null,
      residenceCode: residence,
      residencePermit: input.residencePermit ?? null,
      additionalDocuments: input.additionalDocuments ?? [],
      purposeOfTravel: input.purposeOfTravel ?? 'short_term_tourism_visitor',
      preferredCurrency: input.preferredCurrency ?? 'USD',
      isPrimary: input.isPrimary ?? false,
      defaultPreferences: input.defaultPreferences ?? {},
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.set(created.profileId, created);

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'profile.saved',
      targetType: 'traveller_profile',
      targetId: created.profileId,
      ipHash: null,
      metadata: { citizenshipCode: citizenship },
    });

    return created;
  }

  listTravellerProfilesForUser(actingUserId: string): TravellerProfileRecord[] {
    this.requireActiveUser(actingUserId);
    return Array.from(this.profiles.values()).filter((p) => p.userId === actingUserId);
  }

  createSavedTrip(
    actingUserId: string,
    input: {
      title: string;
      originCode?: string | null;
      passportCode: string;
      residenceCode?: string | null;
      destinationCodes: string[];
      travellerProfileIds?: string[];
      plannedStayDays?: number | null;
      departureWindowStart?: string | null;
      departureDate?: string | null;
      returnDate?: string | null;
      notes?: string | null;
    }
  ): SavedTripRecord {
    this.requireActiveUser(actingUserId);
    assertNoSensitivePii(input, 'savedTrip');

    const title = z.string().trim().min(1).max(120).parse(input.title);
    const passportCode = IsoCountryCodeSchema.parse(input.passportCode);
    const residenceCode = input.residenceCode ? IsoCountryCodeSchema.parse(input.residenceCode) : null;
    const destinationCodes = z
      .array(IsoCountryCodeSchema)
      .min(1)
      .max(50)
      .parse(input.destinationCodes);

    const entitlements = this.resolveUserEntitlements(actingUserId).entitlements;
    const currentTrips = this.listSavedTripsForUser(actingUserId);
    if (currentTrips.length >= entitlements.maxSavedTrips) {
      throw new CommercialAccessError(
        `Plan limit reached: maxSavedTrips=${entitlements.maxSavedTrips}.`,
        403
      );
    }

    const now = this.nowIso();
    const record: SavedTripRecord = {
      tripId: crypto.randomUUID(),
      userId: actingUserId,
      title,
      originCode: input.originCode ?? null,
      passportCode,
      residenceCode,
      destinationCodes,
      travellerProfileIds: input.travellerProfileIds ?? [],
      plannedStayDays: input.plannedStayDays ?? null,
      departureWindowStart: input.departureWindowStart ?? null,
      departureDate: input.departureDate ?? null,
      returnDate: input.returnDate ?? null,
      notes: input.notes ?? null,
      lastEvaluatedAt: null,
      lastDatasetVersion: null,
      savedEligibilitySnapshot: null,
      createdAt: now,
      updatedAt: now,
    };
    this.trips.set(record.tripId, record);

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'trip.saved',
      targetType: 'saved_trip',
      targetId: record.tripId,
      ipHash: null,
      metadata: { destinationCount: destinationCodes.length },
    });

    return record;
  }

  listSavedTripsForUser(actingUserId: string): SavedTripRecord[] {
    this.requireActiveUser(actingUserId);
    return Array.from(this.trips.values()).filter((t) => t.userId === actingUserId);
  }

  getSavedTripByIdForUser(actingUserId: string, tripId: string): SavedTripRecord {
    this.requireActiveUser(actingUserId);
    const trip = this.trips.get(tripId);
    if (!trip) {
      throw new CommercialNotFoundError('Saved trip not found.');
    }
    if (trip.userId !== actingUserId) {
      throw new CommercialAccessError('Forbidden: cross-user trip access denied.', 403);
    }
    return trip;
  }

  deleteSavedTripForUser(actingUserId: string, tripId: string): void {
    const trip = this.getSavedTripByIdForUser(actingUserId, tripId);
    this.trips.delete(trip.tripId);
    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'trip.deleted',
      targetType: 'saved_trip',
      targetId: trip.tripId,
      ipHash: null,
      metadata: {},
    });
  }

  updateNotificationPreferences(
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
  ): NotificationPreferenceRecord {
    this.requireActiveUser(actingUserId);
    const current = this.notificationPrefs.get(actingUserId);
    const now = this.nowIso();

    const updated: NotificationPreferenceRecord = {
      userId: actingUserId,
      inAppEnabled: patch.inAppEnabled ?? current?.inAppEnabled ?? true,
      emailEnabled: patch.unsubscribeAll
        ? false
        : (patch.emailEnabled ?? current?.emailEnabled ?? false),
      ruleChangeAlertsEnabled: patch.unsubscribeAll
        ? false
        : (patch.ruleChangeAlertsEnabled ?? current?.ruleChangeAlertsEnabled ?? true),
      savedTripAlertsEnabled: patch.unsubscribeAll
        ? false
        : (patch.savedTripAlertsEnabled ?? current?.savedTripAlertsEnabled ?? true),
      tripRemindersEnabled: patch.unsubscribeAll
        ? false
        : (patch.tripRemindersEnabled ?? current?.tripRemindersEnabled ?? true),
      passportExpiryRemindersEnabled: patch.unsubscribeAll
        ? false
        : (patch.passportExpiryRemindersEnabled ?? current?.passportExpiryRemindersEnabled ?? true),
      visaExpiryRemindersEnabled: patch.unsubscribeAll
        ? false
        : (patch.visaExpiryRemindersEnabled ?? current?.visaExpiryRemindersEnabled ?? true),
      tripReminderDays: patch.tripReminderDays ?? current?.tripReminderDays ?? [30, 14, 7, 3, 1],
      expiryReminderDays: patch.expiryReminderDays ?? current?.expiryReminderDays ?? [180, 90, 60, 30],
      timezone: patch.timezone ?? current?.timezone ?? 'UTC',
      quietHoursEnabled: patch.quietHoursEnabled ?? current?.quietHoursEnabled ?? false,
      quietHoursStart: patch.quietHoursStart !== undefined ? patch.quietHoursStart : (current?.quietHoursStart ?? null),
      quietHoursEnd: patch.quietHoursEnd !== undefined ? patch.quietHoursEnd : (current?.quietHoursEnd ?? null),
      marketingOptIn: patch.unsubscribeAll
        ? false
        : (patch.marketingOptIn ?? current?.marketingOptIn ?? false),
      emailVerifiedForAlerts: current?.emailVerifiedForAlerts ?? false,
      consentRecordedAt:
        !patch.unsubscribeAll &&
        (patch.emailEnabled || patch.ruleChangeAlertsEnabled || patch.savedTripAlertsEnabled || patch.marketingOptIn)
          ? now
          : (current?.consentRecordedAt ?? null),
      unsubscribedAt: patch.unsubscribeAll ? now : (current?.unsubscribedAt ?? null),
      updatedAt: now,
    };

    this.notificationPrefs.set(actingUserId, updated);
    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'notifications.updated',
      targetType: 'notification_preferences',
      targetId: actingUserId,
      ipHash: null,
      metadata: {
        ruleChangeAlertsEnabled: updated.ruleChangeAlertsEnabled,
        savedTripAlertsEnabled: updated.savedTripAlertsEnabled,
        emailEnabled: updated.emailEnabled,
        unsubscribed: Boolean(patch.unsubscribeAll),
      },
    });
    return updated;
  }

  exportUserData(actingUserId: string): AccountExportPayload {
    const user = this.requireActiveUser(actingUserId);
    const payload: AccountExportPayload = {
      exportedAt: this.nowIso(),
      user: this.toPublicUser(user),
      travellerProfiles: this.listTravellerProfilesForUser(actingUserId),
      savedTrips: this.listSavedTripsForUser(actingUserId),
      notificationPreferences: this.notificationPrefs.get(actingUserId) ?? null,
      subscriptions: Array.from(this.subscriptions.values()).filter(
        (s) => s.userId === actingUserId
      ),
      effectiveEntitlements: this.resolveUserEntitlements(actingUserId),
    };

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'user.exported',
      targetType: 'user',
      targetId: actingUserId,
      ipHash: null,
      metadata: {},
    });

    return payload;
  }

  deleteUserAccount(actingUserId: string): void {
    const user = this.requireActiveUser(actingUserId);
    const now = this.nowIso();

    for (const [profileId, profile] of this.profiles.entries()) {
      if (profile.userId === actingUserId) this.profiles.delete(profileId);
    }
    for (const [tripId, trip] of this.trips.entries()) {
      if (trip.userId === actingUserId) this.trips.delete(tripId);
    }
    this.notificationPrefs.delete(actingUserId);
    for (const [subId, sub] of this.subscriptions.entries()) {
      if (sub.userId === actingUserId) this.subscriptions.delete(subId);
    }
    for (const click of this.affiliateClicks) {
      if (click.userId === actingUserId) {
        click.userId = null;
      }
    }

    this.userEmailIndex.delete(user.email);
    user.accountStatus = 'deleted';
    user.email = `deleted+${user.userId}@redacted.local`;
    user.deletedAt = now;
    user.updatedAt = now;

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'user.deleted',
      targetType: 'user',
      targetId: actingUserId,
      ipHash: null,
      metadata: {},
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Subscriptions, Server-Side Entitlements & Idempotent Webhooks
  // ---------------------------------------------------------------------------

  resolveUserEntitlements(userId: string): ResolvedUserEntitlements {
    const nowMs = this.nowProvider().getTime();
    const nowIso = new Date(nowMs).toISOString();

    const userSubs = Array.from(this.subscriptions.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

    const latest = userSubs[0];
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

    const periodEndMs = Date.parse(latest.currentPeriodEnd);

    if (latest.status === 'active') {
      if (Number.isFinite(periodEndMs) && nowMs <= periodEndMs) {
        return {
          userId,
          effectivePlanCode: latest.planCode,
          subscriptionStatus: 'active',
          entitlements: SUBSCRIPTION_PLAN_CATALOG[latest.planCode],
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
      if (latest.cancelAtPeriodEnd && Number.isFinite(periodEndMs) && nowMs <= periodEndMs) {
        return {
          userId,
          effectivePlanCode: latest.planCode,
          subscriptionStatus: 'canceled',
          entitlements: SUBSCRIPTION_PLAN_CATALOG[latest.planCode],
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
      const graceMs = latest.graceUntil ? Date.parse(latest.graceUntil) : NaN;
      if (Number.isFinite(graceMs) && nowMs <= graceMs) {
        return {
          userId,
          effectivePlanCode: latest.planCode,
          subscriptionStatus: 'past_due',
          entitlements: SUBSCRIPTION_PLAN_CATALOG[latest.planCode],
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
      subscriptionStatus: latest.status,
      entitlements: SUBSCRIPTION_PLAN_CATALOG.free,
      downgradedToFreeReason:
        latest.status === 'expired' ? 'subscription_expired' : 'subscription_incomplete',
      evaluatedAt: nowIso,
    };
  }

  processPaymentWebhook(input: {
    provider: PaymentProviderName;
    rawBody: Buffer | string;
    signatureHeader: string | undefined | null;
  }): PaymentWebhookProcessResult {
    const secret = this.webhookSecrets[input.provider];
    if (!secret) {
      throw new CommercialAccessError(
        `Webhook secret for provider "${input.provider}" is not configured.`,
        503
      );
    }

    const rawBuf =
      typeof input.rawBody === 'string' ? Buffer.from(input.rawBody, 'utf8') : input.rawBody;
    const payloadSha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');

    const signatureValid = verifyWebhookHmacSignature(rawBuf, input.signatureHeader, secret);
    if (!signatureValid) {
      this.recordAudit({
        actorType: 'webhook',
        actorId: input.provider,
        action: 'webhook.signature_rejected',
        targetType: 'payment_webhook',
        targetId: payloadSha256,
        ipHash: null,
        metadata: { provider: input.provider },
      });
      return {
        accepted: false,
        duplicate: false,
        signatureVerified: false,
        providerEventId: 'untrusted',
        effectiveSubscriptionStatus: null,
        effectivePlanCode: null,
        reason: 'Invalid webhook HMAC signature.',
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBuf.toString('utf8'));
    } catch {
      throw new CommercialValidationError('Malformed webhook JSON payload.');
    }

    assertNoSensitivePii(parsedJson, 'webhookPayload');
    const event: PaymentWebhookPayload = PaymentWebhookPayloadSchema.parse(parsedJson);
    if (event.provider !== input.provider) {
      throw new CommercialValidationError('Webhook provider mismatch.');
    }

    const dedupeKey = `${event.provider}:${event.providerEventId}`;
    if (this.webhookLedger.has(dedupeKey)) {
      this.recordAudit({
        actorType: 'webhook',
        actorId: event.provider,
        action: 'webhook.duplicate_ignored',
        targetType: 'payment_webhook',
        targetId: event.providerEventId,
        ipHash: null,
        metadata: { eventType: event.eventType },
      });
      const currentEnt = this.resolveUserEntitlements(event.userId);
      return {
        accepted: true,
        duplicate: true,
        signatureVerified: true,
        providerEventId: event.providerEventId,
        effectiveSubscriptionStatus:
          currentEnt.subscriptionStatus === 'none' ? null : currentEnt.subscriptionStatus,
        effectivePlanCode: currentEnt.effectivePlanCode,
        reason: 'Duplicate webhook event ignored idempotently.',
      };
    }

    const now = this.nowIso();
    const existingSub = Array.from(this.subscriptions.values()).find(
      (s) =>
        s.userId === event.userId &&
        (event.providerSubscriptionId
          ? s.providerSubscriptionId === event.providerSubscriptionId
          : true)
    );

    const periodStart = event.currentPeriodStart ?? existingSub?.currentPeriodStart ?? now;
    const periodEnd =
      event.currentPeriodEnd ??
      existingSub?.currentPeriodEnd ??
      new Date(this.nowProvider().getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    let nextStatus = existingSub?.status ?? 'active';
    let nextPlan: SubscriptionPlanCode = event.planCode;
    let cancelAtPeriodEnd = event.cancelAtPeriodEnd ?? existingSub?.cancelAtPeriodEnd ?? false;
    let graceUntil = event.graceUntil ?? null;
    let auditAction: CommercialAuditAction = 'subscription.updated';

    switch (event.eventType) {
      case 'invoice.payment_succeeded':
        nextStatus = 'active';
        cancelAtPeriodEnd = false;
        graceUntil = null;
        auditAction = 'subscription.updated';
        break;
      case 'invoice.payment_failed':
        nextStatus = 'past_due';
        auditAction = 'subscription.payment_failed';
        break;
      case 'customer.subscription.updated':
        nextStatus = existingSub?.status ?? 'active';
        auditAction = 'subscription.updated';
        break;
      case 'customer.subscription.deleted':
        nextStatus = 'canceled';
        cancelAtPeriodEnd = false;
        nextPlan = 'free';
        auditAction = 'subscription.canceled';
        break;
    }

    const updatedSub: SubscriptionRecord = {
      subscriptionId: existingSub?.subscriptionId ?? crypto.randomUUID(),
      userId: event.userId,
      planCode: nextPlan,
      provider: event.provider,
      providerCustomerId: event.providerCustomerId ?? existingSub?.providerCustomerId ?? null,
      providerSubscriptionId:
        event.providerSubscriptionId ?? existingSub?.providerSubscriptionId ?? null,
      status: nextStatus,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd,
      graceUntil,
      createdAt: existingSub?.createdAt ?? now,
      updatedAt: now,
    };

    this.subscriptions.set(updatedSub.subscriptionId, updatedSub);
    this.webhookLedger.set(dedupeKey, {
      provider: event.provider,
      providerEventId: event.providerEventId,
      payloadSha256,
      processingStatus: 'processed',
      processedAt: now,
    });

    this.recordAudit({
      actorType: 'webhook',
      actorId: event.provider,
      action: auditAction,
      targetType: 'subscription',
      targetId: updatedSub.subscriptionId,
      ipHash: null,
      metadata: {
        providerEventId: event.providerEventId,
        eventType: event.eventType,
        status: nextStatus,
        planCode: nextPlan,
      },
    });

    const resolved = this.resolveUserEntitlements(event.userId);
    return {
      accepted: true,
      duplicate: false,
      signatureVerified: true,
      providerEventId: event.providerEventId,
      effectiveSubscriptionStatus: updatedSub.status,
      effectivePlanCode: resolved.effectivePlanCode,
      reason: 'Webhook verified and processed.',
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Affiliate Partners & Neutral Click Attribution (Zero Eligibility Influence)
  // ---------------------------------------------------------------------------

  registerAffiliatePartner(input: {
    partnerId: string;
    partnerName: string;
    productCategory: AffiliateProductCategory;
    approvalStatus?: AffiliatePartnerApprovalStatus;
    permittedProducts: string[];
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
  }): AffiliatePartnerRecord {
    const templateUrl = z.string().url().parse(input.affiliateUrlTemplate);
    if (!templateUrl.startsWith('https://')) {
      throw new CommercialValidationError('Affiliate URL template must use HTTPS.');
    }
    const approvedDomains = deriveApprovedDomainsFromPartnerUrls(
      [templateUrl, input.websiteUrl, input.affiliateProgramUrl],
      input.approvedDomains ?? []
    );
    assertSafeHttpsAffiliateUrl(templateUrl.replace(/\{destinationCode\}/g, 'US'), approvedDomains);
    if (input.websiteUrl) {
      assertSafeHttpsAffiliateUrl(input.websiteUrl);
    }
    if (input.affiliateProgramUrl) {
      assertSafeHttpsAffiliateUrl(input.affiliateProgramUrl);
    }
    const disclosureText = z.string().trim().min(10).max(300).parse(input.disclosureText);

    const now = this.nowIso();
    const record: AffiliatePartnerRecord = {
      partnerId: z.string().trim().min(2).max(64).parse(input.partnerId),
      partnerName: z.string().trim().min(2).max(120).parse(input.partnerName),
      productCategory: input.productCategory,
      approvalStatus: input.approvalStatus ?? 'pending_approval',
      permittedProducts: input.permittedProducts,
      affiliateUrlTemplate: templateUrl,
      trackingParams: input.trackingParams ?? {},
      disclosureText,
      geoAvailability: input.geoAvailability ?? input.approvedDestinationMarkets ?? [],
      commissionRateInfo: input.commissionRateInfo ?? null,
      isActive: input.isActive ?? false,
      affiliateNetwork: input.affiliateNetwork ?? 'direct',
      websiteUrl: input.websiteUrl ?? null,
      affiliateProgramUrl: input.affiliateProgramUrl ?? null,
      approvedDestinationMarkets: input.approvedDestinationMarkets ?? input.geoAvailability ?? [],
      supportedCurrencies: input.supportedCurrencies ?? ['USD'],
      commissionModel: input.commissionModel ?? null,
      attributionWindowDays: input.attributionWindowDays ?? null,
      trackingRequirements: input.trackingRequirements ?? null,
      approvedDomains,
      isTestPartner: input.isTestPartner ?? false,
      createdAt: now,
      updatedAt: now,
    };

    this.affiliatePartners.set(record.partnerId, record);
    this.recordAudit({
      actorType: 'admin',
      actorId: 'commercial_registry',
      action: 'affiliate.partner_registered',
      targetType: 'affiliate_partner',
      targetId: record.partnerId,
      ipHash: null,
      metadata: {
        approvalStatus: record.approvalStatus,
        isActive: record.isActive,
      },
    });
    return record;
  }

  listApprovedAffiliateOffers(filter?: {
    destinationCode?: string;
    productCategory?: AffiliateProductCategory;
  }): AffiliateOfferView[] {
    const dest = filter?.destinationCode?.trim().toUpperCase();
    return Array.from(this.affiliatePartners.values())
      .filter((partner) => {
        const isPubliclyApproved =
          partner.approvalStatus === 'approved' || partner.approvalStatus === 'active';
        if (!isPubliclyApproved || !partner.isActive) return false;
        if (filter?.productCategory && partner.productCategory !== filter.productCategory) {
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
      })
      .map((partner) => ({
        partnerId: partner.partnerId,
        partnerName: partner.partnerName,
        productCategory: partner.productCategory,
        disclosureText: partner.disclosureText,
        permittedProducts: partner.permittedProducts,
        commissionRateInfo: partner.commissionRateInfo,
        clickPath: `/api/affiliates/click`,
        redirectPath: `/api/affiliate/redirect/${encodeURIComponent(partner.partnerId)}`,
        affiliateNetwork: partner.affiliateNetwork ?? null,
        isTestPartner: Boolean(partner.isTestPartner),
      }));
  }

  recordAffiliateClick(req: AffiliateClickRequest): AffiliateClickRecord {
    const partner = this.affiliatePartners.get(req.partnerId);
    if (!partner) {
      throw new CommercialNotFoundError('Affiliate partner not found.');
    }
    const isPubliclyApproved =
      partner.approvalStatus === 'approved' || partner.approvalStatus === 'active';
    if (!isPubliclyApproved || !partner.isActive) {
      throw new CommercialAccessError(
        'Affiliate partner is not approved or active for click redirection.',
        403
      );
    }

    const destinationCode = IsoCountryCodeSchema.parse(req.destinationCode);
    const clickToken = `vgclk_${crypto.randomBytes(12).toString('hex')}`;
    const resolvedRedirectUrl = resolveAffiliateRedirectUrl({
      urlTemplate: partner.affiliateUrlTemplate,
      destinationCode,
      clickToken,
      trackingParams: partner.trackingParams,
      approvedDomains: partner.approvedDomains,
    });

    const record: AffiliateClickRecord = {
      clickId: crypto.randomUUID(),
      partnerId: partner.partnerId,
      linkId: req.linkId ?? null,
      campaignId: req.campaignId ?? null,
      userId: req.userId ?? null,
      sessionAnonHash: req.consentGranted === false ? null : (req.sessionAnonHash ?? null),
      consentGranted: req.consentGranted ?? false,
      destinationCode,
      eligibilityCategorySnapshot: req.eligibilityCategorySnapshot,
      clickToken,
      resolvedRedirectUrl,
      disclosureText: partner.disclosureText,
      referrerSurface: req.referrerSurface,
      createdAt: this.nowIso(),
    };
    this.affiliateClicks.push(record);

    this.recordAudit({
      actorType: req.userId ? 'user' : 'system',
      actorId: req.userId ?? record.sessionAnonHash ?? 'anonymous',
      action: 'affiliate.click_recorded',
      targetType: 'affiliate_partner',
      targetId: partner.partnerId,
      ipHash: null,
      metadata: {
        destinationCode,
        eligibilityCategorySnapshot: req.eligibilityCategorySnapshot,
        clickToken,
      },
    });

    return record;
  }

  listAffiliateClicks(): AffiliateClickRecord[] {
    return [...this.affiliateClicks];
  }

  // ---------------------------------------------------------------------------
  // 5. B2B API Clients, Hashed API Keys, Scope Guard & Usage Metering
  // ---------------------------------------------------------------------------

  createB2BClient(input: {
    ownerUserId: string;
    companyName: string;
    billingEmail: string;
    planTier: B2BPlanTier;
    monthlyQuota?: number;
    perMinuteLimit?: number;
  }): B2BClientRecord {
    this.requireActiveUser(input.ownerUserId);
    const email = EmailSchema.parse(input.billingEmail);
    const companyName = z.string().trim().min(2).max(120).parse(input.companyName);

    const tierDefaults: Record<B2BPlanTier, { quota: number; perMin: number }> = {
      b2b_starter: { quota: 25_000, perMin: 60 },
      b2b_growth: { quota: 250_000, perMin: 300 },
      b2b_enterprise: { quota: 2_500_000, perMin: 1500 },
    };
    const defaults = tierDefaults[input.planTier];
    const now = this.nowIso();
    const client: B2BClientRecord = {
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
    };
    this.b2bClients.set(client.clientId, client);

    this.recordAudit({
      actorType: 'user',
      actorId: input.ownerUserId,
      action: 'b2b.client_created',
      targetType: 'b2b_client',
      targetId: client.clientId,
      ipHash: null,
      metadata: { planTier: client.planTier },
    });

    return client;
  }

  issueB2BApiKey(
    actingUserId: string,
    input: {
      clientId: string;
      label: string;
      scopes?: B2BApiScope[];
      expiresAt?: string | null;
    }
  ): B2BApiKeyIssueResult {
    const client = this.requireB2BClientOwnedBy(actingUserId, input.clientId);
    if (client.status !== 'active') {
      throw new CommercialAccessError('B2B client account is not active.', 403);
    }

    const prefixSegment = crypto.randomBytes(4).toString('hex');
    const secretSegment = crypto.randomBytes(24).toString('base64url');
    const rawApiKey = `vg_live_${prefixSegment}_${secretSegment}`;
    const keyPrefix = `vg_live_${prefixSegment}`;
    const keyHash = hashApiKey(rawApiKey, this.apiKeyPepper);

    const now = this.nowIso();
    const internal: StoredB2BApiKeyInternal = {
      keyId: crypto.randomUUID(),
      clientId: client.clientId,
      label: z.string().trim().min(1).max(80).parse(input.label),
      keyPrefix,
      keyHash,
      scopes: input.scopes ?? ['eligibility:read', 'destinations:read'],
      status: 'active',
      expiresAt: input.expiresAt ?? null,
      lastUsedAt: null,
      createdAt: now,
      revokedAt: null,
    };

    this.b2bKeysById.set(internal.keyId, internal);
    this.b2bKeyIdByHash.set(keyHash, internal.keyId);

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'b2b.key_issued',
      targetType: 'b2b_api_key',
      targetId: internal.keyId,
      ipHash: null,
      metadata: { clientId: client.clientId, keyPrefix, scopes: internal.scopes },
    });

    return {
      keyRecord: this.toPublicApiKey(internal),
      rawApiKey,
    };
  }

  rotateB2BApiKey(actingUserId: string, existingKeyId: string): B2BApiKeyIssueResult {
    const existing = this.b2bKeysById.get(existingKeyId);
    if (!existing) {
      throw new CommercialNotFoundError('API key not found.');
    }
    this.requireB2BClientOwnedBy(actingUserId, existing.clientId);
    if (existing.status === 'revoked') {
      throw new CommercialAccessError('Cannot rotate an already revoked API key.', 400);
    }

    const now = this.nowIso();
    existing.status = 'rotated';
    existing.revokedAt = now;

    const issued = this.issueB2BApiKey(actingUserId, {
      clientId: existing.clientId,
      label: `${existing.label} (rotated)`,
      scopes: [...existing.scopes],
      expiresAt: existing.expiresAt,
    });

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'b2b.key_rotated',
      targetType: 'b2b_api_key',
      targetId: existing.keyId,
      ipHash: null,
      metadata: { replacementKeyId: issued.keyRecord.keyId },
    });

    return issued;
  }

  revokeB2BApiKey(actingUserId: string, keyId: string): B2BApiKeyRecord {
    const existing = this.b2bKeysById.get(keyId);
    if (!existing) {
      throw new CommercialNotFoundError('API key not found.');
    }
    this.requireB2BClientOwnedBy(actingUserId, existing.clientId);
    existing.status = 'revoked';
    existing.revokedAt = this.nowIso();

    this.recordAudit({
      actorType: 'user',
      actorId: actingUserId,
      action: 'b2b.key_revoked',
      targetType: 'b2b_api_key',
      targetId: keyId,
      ipHash: null,
      metadata: { clientId: existing.clientId },
    });

    return this.toPublicApiKey(existing);
  }

  listB2BApiKeys(actingUserId: string, clientId: string): B2BApiKeyRecord[] {
    this.requireB2BClientOwnedBy(actingUserId, clientId);
    return Array.from(this.b2bKeysById.values())
      .filter((k) => k.clientId === clientId)
      .map((k) => this.toPublicApiKey(k));
  }

  /**
   * Authenticates a B2B API key, strictly blocking admin governance endpoints,
   * revoked/rotated/expired keys, and missing scopes.
   */
  authenticateB2BApiKey(
    rawApiKey: string,
    requiredScope: B2BApiScope,
    requestPath = '/api/v1/eligibility/evaluate'
  ): { client: B2BClientRecord; key: B2BApiKeyRecord } {
    if (requestPath.startsWith('/api/admin')) {
      this.recordAudit({
        actorType: 'b2b_client',
        actorId: 'api_key_guard',
        action: 'b2b.unauthorized_scope_blocked',
        targetType: 'admin_route',
        targetId: requestPath,
        ipHash: null,
        metadata: { reason: 'b2b_keys_cannot_access_admin_routes' },
      });
      throw new CommercialAccessError(
        'Forbidden: B2B API keys cannot access administrator governance endpoints.',
        403
      );
    }

    const keyHash = hashApiKey(rawApiKey, this.apiKeyPepper);
    const keyId = this.b2bKeyIdByHash.get(keyHash);
    if (!keyId) {
      throw new CommercialAccessError('Invalid B2B API key.', 401);
    }

    const storedKey = this.b2bKeysById.get(keyId);
    if (!storedKey) {
      throw new CommercialAccessError('Invalid B2B API key.', 401);
    }
    if (storedKey.status !== 'active') {
      throw new CommercialAccessError(`API key is ${storedKey.status}.`, 401);
    }
    if (storedKey.expiresAt && Date.parse(storedKey.expiresAt) <= this.nowProvider().getTime()) {
      throw new CommercialAccessError('API key has expired.', 401);
    }

    const client = this.b2bClients.get(storedKey.clientId);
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
      client,
      key: this.toPublicApiKey(storedKey),
    };
  }

  evaluateB2BApiRequest(
    rawApiKey: string,
    request: {
      endpoint: string;
      method: 'GET' | 'POST';
      requiredScope: B2BApiScope;
      requestUnits?: number;
      latencyMs?: number;
    }
  ): {
    allowed: boolean;
    statusCode: 200 | 429;
    clientId: string;
    usageSummary: B2BUsageSummary;
    reason: string;
  } {
    const { client, key } = this.authenticateB2BApiKey(
      rawApiKey,
      request.requiredScope,
      request.endpoint
    );

    const nowDate = this.nowProvider();
    const nowMs = nowDate.getTime();
    const billingPeriodMonth = monthKeyFromDate(nowDate);
    const units = request.requestUnits ?? 1;

    const currentMonthUsed = this.b2bUsageLogs
      .filter(
        (log) =>
          log.clientId === client.clientId &&
          log.billingPeriodMonth === billingPeriodMonth &&
          log.statusCode === 200
      )
      .reduce((acc, log) => acc + log.requestUnits, 0);

    const oneMinuteAgoMs = nowMs - 60_000;
    const lastMinuteCount = this.b2bUsageLogs.filter(
      (log) =>
        log.clientId === client.clientId &&
        log.statusCode === 200 &&
        Date.parse(log.createdAt) >= oneMinuteAgoMs
    ).length;

    if (lastMinuteCount + 1 > client.perMinuteLimit) {
      this.b2bUsageLogs.push({
        usageId: crypto.randomUUID(),
        clientId: client.clientId,
        keyId: key.keyId,
        endpoint: request.endpoint,
        method: request.method,
        statusCode: 429,
        requestUnits: 0,
        latencyMs: request.latencyMs ?? 1,
        billingPeriodMonth,
        createdAt: nowDate.toISOString(),
      });
      this.recordAudit({
        actorType: 'b2b_client',
        actorId: client.clientId,
        action: 'b2b.quota_exceeded',
        targetType: 'rate_limit',
        targetId: client.clientId,
        ipHash: null,
        metadata: { limitType: 'per_minute', perMinuteLimit: client.perMinuteLimit },
      });
      return {
        allowed: false,
        statusCode: 429,
        clientId: client.clientId,
        usageSummary: this.getB2BUsageSummary(client.ownerUserId, client.clientId),
        reason: 'Per-minute B2B rate limit exceeded.',
      };
    }

    if (currentMonthUsed + units > client.monthlyQuota) {
      this.b2bUsageLogs.push({
        usageId: crypto.randomUUID(),
        clientId: client.clientId,
        keyId: key.keyId,
        endpoint: request.endpoint,
        method: request.method,
        statusCode: 429,
        requestUnits: 0,
        latencyMs: request.latencyMs ?? 1,
        billingPeriodMonth,
        createdAt: nowDate.toISOString(),
      });
      this.recordAudit({
        actorType: 'b2b_client',
        actorId: client.clientId,
        action: 'b2b.quota_exceeded',
        targetType: 'monthly_quota',
        targetId: client.clientId,
        ipHash: null,
        metadata: { limitType: 'monthly', monthlyQuota: client.monthlyQuota },
      });
      return {
        allowed: false,
        statusCode: 429,
        clientId: client.clientId,
        usageSummary: this.getB2BUsageSummary(client.ownerUserId, client.clientId),
        reason: 'Monthly B2B API quota exceeded.',
      };
    }

    const storedKey = this.b2bKeysById.get(key.keyId);
    if (storedKey) {
      storedKey.lastUsedAt = nowDate.toISOString();
    }

    this.b2bUsageLogs.push({
      usageId: crypto.randomUUID(),
      clientId: client.clientId,
      keyId: key.keyId,
      endpoint: request.endpoint,
      method: request.method,
      statusCode: 200,
      requestUnits: units,
      latencyMs: request.latencyMs ?? 5,
      billingPeriodMonth,
      createdAt: nowDate.toISOString(),
    });

    return {
      allowed: true,
      statusCode: 200,
      clientId: client.clientId,
      usageSummary: this.getB2BUsageSummary(client.ownerUserId, client.clientId),
      reason: 'Authorized and metered.',
    };
  }

  getB2BUsageSummary(actingUserId: string, clientId: string): B2BUsageSummary {
    const client = this.requireB2BClientOwnedBy(actingUserId, clientId);
    const billingPeriodMonth = monthKeyFromDate(this.nowProvider());
    const usedUnits = this.b2bUsageLogs
      .filter(
        (log) =>
          log.clientId === clientId &&
          log.billingPeriodMonth === billingPeriodMonth &&
          log.statusCode === 200
      )
      .reduce((acc, log) => acc + log.requestUnits, 0);
    const activeKeysCount = Array.from(this.b2bKeysById.values()).filter(
      (k) => k.clientId === clientId && k.status === 'active'
    ).length;

    return {
      clientId,
      billingPeriodMonth,
      monthlyQuota: client.monthlyQuota,
      usedUnits,
      remainingUnits: Math.max(0, client.monthlyQuota - usedUnits),
      perMinuteLimit: client.perMinuteLimit,
      activeKeysCount,
    };
  }

  private requireB2BClientOwnedBy(actingUserId: string, clientId: string): B2BClientRecord {
    this.requireActiveUser(actingUserId);
    const client = this.b2bClients.get(clientId);
    if (!client) {
      throw new CommercialNotFoundError('B2B client not found.');
    }
    if (client.ownerUserId !== actingUserId) {
      throw new CommercialAccessError('Forbidden: cross-tenant B2B client access denied.', 403);
    }
    return client;
  }

  private toPublicApiKey(stored: StoredB2BApiKeyInternal): B2BApiKeyRecord {
    return {
      keyId: stored.keyId,
      clientId: stored.clientId,
      label: stored.label,
      keyPrefix: stored.keyPrefix,
      scopes: [...stored.scopes],
      status: stored.status,
      expiresAt: stored.expiresAt,
      lastUsedAt: stored.lastUsedAt,
      createdAt: stored.createdAt,
      revokedAt: stored.revokedAt,
    };
  }

  getCommercialAuditLogs(): CommercialAuditLogEntry[] {
    return [...this.auditLogs];
  }
}
