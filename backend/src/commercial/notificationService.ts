import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type {
  AdminNotificationReportSummary,
  ExpiryDocumentKind,
  GovernanceLayer,
  NotificationCategory,
  NotificationDeliveryChannel,
  NotificationDeliveryRecord,
  NotificationDeliveryStatus,
  NotificationJobRunResult,
  NotificationMetadata,
  NotificationPreferenceRecord,
  UserNotificationRecord,
  VerifiedRuleChangeEventRecord,
} from '@visaguide/shared-types';
import { db as defaultDb } from '../../../src/db/index.ts';
import {
  commercialAuditLogs,
  commercialUsers,
  expiryReminders,
  notificationDeliveries,
  notificationPreferences,
  savedTrips,
  travellerProfiles,
  userNotifications,
  verifiedRuleChangeEvents,
} from '../../../src/db/schema.ts';
import {
  CommercialAccessError,
  CommercialNotFoundError,
  CommercialValidationError,
} from './commercialStore.ts';
import {
  buildTransactionalNotificationEmail,
  createNotificationEmailProviderFromEnv,
  type NotificationEmailProvider,
} from './notificationEmailProvider.ts';
import type { PostgresCommercialRepository } from './postgresCommercialRepository.ts';

const DEFAULT_PRE_DEPARTURE_DISCLAIMER =
  'Visa and entry rules can change at short notice. Confirm official entry requirements with the destination government, embassy, or airline before departure.';

const EXPIRY_REMINDER_DISCLAIMER =
  'Voluntary document expiry reminder based on the date you entered. Separate from destination-specific minimum passport validity requirements.';

export interface PublishRuleChangeEventInput {
  sourceVersionRef: string;
  ruleId: string;
  layer: GovernanceLayer;
  passportCode: string | null;
  issuingJurisdiction: string | null;
  destinationCode: string;
  previousCategory: string | null;
  newCategory: string;
  previousMaxStayDays?: number | null;
  newMaxStayDays?: number | null;
  datasetVersionId: string;
  verificationDate: string;
  effectiveDate?: string | null;
  sourceAuthority: string;
  sourceUrl: string;
  changeSummary: string;
  publishedAt: string;
}

export interface NotificationIntelligenceServiceOptions {
  database?: typeof defaultDb;
  repository: PostgresCommercialRepository;
  emailProvider?: NotificationEmailProvider;
  unsubscribeSecret?: string;
  publicBaseUrl?: string;
  nowProvider?: () => Date;
}

function getLocalDateAndMinutes(now: Date, timezone: string): {
  localIsoDate: string;
  minutesOfDay: number;
} {
  let tz = 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(now);
    tz = timezone;
  } catch {
    tz = 'UTC';
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = map.year ?? '1970';
  const month = map.month ?? '01';
  const day = map.day ?? '01';
  const hour = Number(map.hour ?? '0');
  const minute = Number(map.minute ?? '0');
  return {
    localIsoDate: `${year}-${month}-${day}`,
    minutesOfDay: (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0),
  };
}

function parseMinutesHHMM(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinQuietHours(
  minutesOfDay: number,
  quietHoursEnabled: boolean,
  quietStart: string | null,
  quietEnd: string | null
): boolean {
  if (!quietHoursEnabled) return false;
  const start = parseMinutesHHMM(quietStart);
  const end = parseMinutesHHMM(quietEnd);
  if (start === null || end === null || start === end) return false;
  if (start < end) {
    return minutesOfDay >= start && minutesOfDay < end;
  }
  // Overnight quiet window (e.g., 22:00 to 07:00)
  return minutesOfDay >= start || minutesOfDay < end;
}

function diffIsoDays(targetIsoDate: string, currentIsoDate: string): number {
  const targetMs = Date.parse(`${targetIsoDate}T00:00:00Z`);
  const currentMs = Date.parse(`${currentIsoDate}T00:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(currentMs)) {
    return Number.NaN;
  }
  return Math.round((targetMs - currentMs) / 86_400_000);
}

export function selectSmallestMatchingMilestone(
  daysUntil: number,
  configuredDays: readonly number[]
): number | null {
  if (!Number.isFinite(daysUntil) || daysUntil < 0) return null;
  const sortedAsc = Array.from(new Set(configuredDays))
    .filter((d) => Number.isInteger(d) && d >= 0)
    .sort((a, b) => a - b);
  for (const threshold of sortedAsc) {
    if (daysUntil <= threshold) {
      return threshold;
    }
  }
  return null;
}

function humanizeCategory(cat: string | null | undefined): string {
  if (!cat) return 'unknown';
  return cat.replace(/_/g, ' ');
}

export class NotificationIntelligenceService {
  private readonly db: typeof defaultDb;
  private readonly repository: PostgresCommercialRepository;
  private emailProvider: NotificationEmailProvider;
  private readonly unsubscribeSecret: string;
  private readonly publicBaseUrl: string;
  private readonly nowProvider: () => Date;

  constructor(options: NotificationIntelligenceServiceOptions) {
    this.db = options.database ?? defaultDb;
    this.repository = options.repository;
    this.emailProvider = options.emailProvider ?? createNotificationEmailProviderFromEnv();
    this.unsubscribeSecret =
      options.unsubscribeSecret ??
      process.env.NOTIFICATION_UNSUBSCRIBE_SECRET ??
      process.env.USER_SESSION_SECRET ??
      crypto.createHash('sha256').update(process.env.VISA_ADMIN_TOKEN || 'visaguide-notif-dev-secret').digest('hex');
    this.publicBaseUrl = (
      options.publicBaseUrl ??
      process.env.APP_URL ??
      process.env.CORS_ALLOWED_ORIGINS?.split(',')[0] ??
      'https://visaguide.vis6ky.com'
    ).replace(/\/+$/, '');
    this.nowProvider = options.nowProvider ?? (() => new Date());
  }

  public setEmailProvider(provider: NotificationEmailProvider): void {
    this.emailProvider = provider;
  }

  public getEmailProviderStatus() {
    return this.emailProvider.getStatusSummary();
  }

  public createUnsubscribeToken(userId: string): string {
    const payload = Buffer.from(
      JSON.stringify({
        uid: userId,
        exp: Math.floor(this.nowProvider().getTime() / 1000) + 90 * 24 * 3600,
      }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.unsubscribeSecret)
      .update(payload, 'utf8')
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  public verifyUnsubscribeToken(token: string): string {
    const parts = token.trim().split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new CommercialValidationError('Invalid unsubscribe token format.');
    }
    const [payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.unsubscribeSecret)
      .update(payloadB64, 'utf8')
      .digest('base64url');
    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new CommercialAccessError('Invalid or tampered unsubscribe token.', 403);
    }
    let decoded: { uid?: unknown; exp?: unknown };
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
        uid?: unknown;
        exp?: unknown;
      };
    } catch {
      throw new CommercialValidationError('Malformed unsubscribe token payload.');
    }
    if (typeof decoded.uid !== 'string' || typeof decoded.exp !== 'number') {
      throw new CommercialValidationError('Invalid unsubscribe token claims.');
    }
    const nowSec = Math.floor(this.nowProvider().getTime() / 1000);
    if (decoded.exp < nowSec) {
      throw new CommercialAccessError('Unsubscribe token has expired.', 403);
    }
    return decoded.uid;
  }

  public async unsubscribeViaToken(token: string): Promise<NotificationPreferenceRecord> {
    const userId = this.verifyUnsubscribeToken(token);
    const updated = await this.repository.updateNotificationPreferences(userId, {
      emailEnabled: false,
      marketingOptIn: false,
      unsubscribeAll: true,
    });
    const now = this.nowProvider();
    await this.db
      .update(notificationDeliveries)
      .set({
        status: 'skipped_unsubscribed',
        nextRetryAt: null,
        lastError: 'User unsubscribed from email alerts.',
        updatedAt: now,
      })
      .where(
        and(
          eq(notificationDeliveries.userId, userId),
          eq(notificationDeliveries.channel, 'email'),
          inArray(notificationDeliveries.status, ['pending', 'deferred_quiet_hours', 'failed'])
        )
      );
    return updated;
  }

  private toNotificationRecord(
    row: typeof userNotifications.$inferSelect
  ): UserNotificationRecord {
    return {
      notificationId: row.notificationId,
      userId: row.userId,
      category: row.category as NotificationCategory,
      title: row.title,
      message: row.message,
      destinationCode: row.destinationCode ?? null,
      tripId: row.tripId ?? null,
      profileId: row.profileId ?? null,
      expiryReminderId: row.expiryReminderId ?? null,
      ruleEventId: row.ruleEventId ?? null,
      sourceUrl: row.sourceUrl ?? null,
      sourceAuthority: row.sourceAuthority ?? null,
      isRead: row.isRead,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      metadata: (row.metadataJson ?? {}) as NotificationMetadata,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toDeliveryRecord(
    row: typeof notificationDeliveries.$inferSelect
  ): NotificationDeliveryRecord {
    return {
      deliveryId: row.deliveryId,
      notificationId: row.notificationId,
      userId: row.userId,
      channel: row.channel as NotificationDeliveryChannel,
      status: row.status as NotificationDeliveryStatus,
      attemptCount: row.attemptCount,
      maxAttempts: row.maxAttempts,
      nextRetryAt: row.nextRetryAt ? row.nextRetryAt.toISOString() : null,
      lastAttemptAt: row.lastAttemptAt ? row.lastAttemptAt.toISOString() : null,
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      providerName: row.providerName ?? null,
      providerMessageId: row.providerMessageId ?? null,
      lastError: row.lastError ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toVerifiedEventRecord(
    row: typeof verifiedRuleChangeEvents.$inferSelect
  ): VerifiedRuleChangeEventRecord {
    return {
      eventId: row.eventId,
      sourceVersionRef: row.sourceVersionRef,
      ruleId: row.ruleId,
      layer: row.layer as GovernanceLayer,
      passportCode: row.passportCode ?? null,
      issuingJurisdiction: row.issuingJurisdiction ?? null,
      destinationCode: row.destinationCode,
      previousCategory: row.previousCategory ?? null,
      newCategory: row.newCategory,
      previousMaxStayDays: row.previousMaxStayDays ?? null,
      newMaxStayDays: row.newMaxStayDays ?? null,
      datasetVersionId: row.datasetVersionId,
      verificationDate: row.verificationDate,
      effectiveDate: row.effectiveDate ?? null,
      sourceAuthority: row.sourceAuthority,
      sourceUrl: row.sourceUrl,
      changeSummary: row.changeSummary,
      publishedAt: row.publishedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async enqueueNotificationWithDeliveries(params: {
    userId: string;
    category: NotificationCategory;
    dedupeKey: string;
    title: string;
    message: string;
    destinationCode?: string | null;
    tripId?: string | null;
    profileId?: string | null;
    expiryReminderId?: string | null;
    ruleEventId?: string | null;
    sourceUrl?: string | null;
    sourceAuthority?: string | null;
    metadata: NotificationMetadata;
    prefs: {
      inAppEnabled: boolean;
      emailEnabled: boolean;
      unsubscribedAt: Date | null;
      consentRecordedAt: Date | null;
    };
    now?: Date;
  }): Promise<UserNotificationRecord | null> {
    const now = params.now ?? this.nowProvider();
    const notificationId = crypto.randomUUID();
    const insertedRows = await this.db
      .insert(userNotifications)
      .values({
        notificationId,
        userId: params.userId,
        category: params.category,
        dedupeKey: params.dedupeKey,
        title: params.title,
        message: params.message,
        destinationCode: params.destinationCode ?? null,
        tripId: params.tripId ?? null,
        profileId: params.profileId ?? null,
        expiryReminderId: params.expiryReminderId ?? null,
        ruleEventId: params.ruleEventId ?? null,
        sourceUrl: params.sourceUrl ?? null,
        sourceAuthority: params.sourceAuthority ?? null,
        isRead: false,
        readAt: null,
        metadataJson: params.metadata as Record<string, unknown>,
        createdAt: now,
      })
      .onConflictDoNothing({
        target: [userNotifications.userId, userNotifications.dedupeKey],
      })
      .returning();

    if (!insertedRows[0]) {
      return null;
    }

    const notification = this.toNotificationRecord(insertedRows[0]);
    const inAppStatus: NotificationDeliveryStatus = params.prefs.inAppEnabled
      ? 'sent'
      : 'skipped_disabled';

    const unsubscribedActive =
      params.prefs.unsubscribedAt !== null &&
      (!params.prefs.consentRecordedAt ||
        params.prefs.unsubscribedAt >= params.prefs.consentRecordedAt);

    let emailStatus: NotificationDeliveryStatus;
    let emailError: string | null = null;
    if (!params.prefs.emailEnabled) {
      emailStatus = 'skipped_disabled';
    } else if (unsubscribedActive) {
      emailStatus = 'skipped_unsubscribed';
    } else if (!this.emailProvider.isConfigured()) {
      emailStatus = 'skipped_unconfigured';
      emailError = 'External email provider is not configured in this environment.';
    } else {
      emailStatus = 'pending';
    }

    await this.db
      .insert(notificationDeliveries)
      .values([
        {
          deliveryId: crypto.randomUUID(),
          notificationId: notification.notificationId,
          userId: params.userId,
          channel: 'in_app',
          status: inAppStatus,
          attemptCount: inAppStatus === 'sent' ? 1 : 0,
          maxAttempts: 1,
          lastAttemptAt: inAppStatus === 'sent' ? now : null,
          sentAt: inAppStatus === 'sent' ? now : null,
          providerName: 'visaguide_in_app',
          createdAt: now,
          updatedAt: now,
        },
        {
          deliveryId: crypto.randomUUID(),
          notificationId: notification.notificationId,
          userId: params.userId,
          channel: 'email',
          status: emailStatus,
          attemptCount: 0,
          maxAttempts: 3,
          nextRetryAt: emailStatus === 'pending' ? now : null,
          providerName: this.emailProvider.providerName,
          lastError: emailError,
          createdAt: now,
          updatedAt: now,
        },
      ])
      .onConflictDoNothing();

    await this.db.insert(commercialAuditLogs).values({
      auditId: crypto.randomUUID(),
      actorType: 'system',
      actorId: 'notification_engine',
      action: 'notifications.generated',
      targetType: 'notification',
      targetId: notification.notificationId,
      metadata: {
        userId: params.userId,
        category: params.category,
        destinationCode: params.destinationCode ?? null,
        inAppStatus,
        emailStatus,
      },
      createdAt: now,
    });

    return notification;
  }

  /**
   * Consumes ONLY verified, published governance rule updates and creates deduplicated alerts
   * for users with matching active saved trips/destinations.
   */
  public async recordPublishedRuleChange(input: PublishRuleChangeEventInput): Promise<{
    event: VerifiedRuleChangeEventRecord;
    notificationsCreated: number;
  }> {
    const now = this.nowProvider();
    const publishedAtDate = new Date(input.publishedAt);
    const safePublishedAt = Number.isFinite(publishedAtDate.getTime()) ? publishedAtDate : now;

    const insertedEvent = await this.db
      .insert(verifiedRuleChangeEvents)
      .values({
        eventId: crypto.randomUUID(),
        sourceVersionRef: input.sourceVersionRef,
        ruleId: input.ruleId,
        layer: input.layer,
        passportCode: input.passportCode ? input.passportCode.toUpperCase() : null,
        issuingJurisdiction: input.issuingJurisdiction
          ? input.issuingJurisdiction.toUpperCase()
          : null,
        destinationCode: input.destinationCode.toUpperCase(),
        previousCategory: input.previousCategory,
        newCategory: input.newCategory,
        previousMaxStayDays: input.previousMaxStayDays ?? null,
        newMaxStayDays: input.newMaxStayDays ?? null,
        datasetVersionId: input.datasetVersionId,
        verificationDate: input.verificationDate,
        effectiveDate: input.effectiveDate ?? null,
        sourceAuthority: input.sourceAuthority,
        sourceUrl: input.sourceUrl,
        changeSummary: input.changeSummary,
        publishedAt: safePublishedAt,
        createdAt: now,
      })
      .onConflictDoNothing({ target: verifiedRuleChangeEvents.sourceVersionRef })
      .returning();

    let eventRow = insertedEvent[0];
    if (!eventRow) {
      const existing = await this.db
        .select()
        .from(verifiedRuleChangeEvents)
        .where(eq(verifiedRuleChangeEvents.sourceVersionRef, input.sourceVersionRef))
        .limit(1);
      eventRow = existing[0];
    }

    const event = this.toVerifiedEventRecord(eventRow);
    const createdCount = await this.fanoutRuleChangeEvent(event, { now });
    return { event, notificationsCreated: createdCount };
  }

  private async fanoutRuleChangeEvent(
    event: VerifiedRuleChangeEventRecord,
    options: { now?: Date } = {}
  ): Promise<number> {
    const now = options.now ?? this.nowProvider();
    // Load active saved trips whose destination_codes include this destination
    const candidateTrips = await this.db
      .select({
        trip: savedTrips,
        userStatus: commercialUsers.accountStatus,
      })
      .from(savedTrips)
      .innerJoin(commercialUsers, eq(savedTrips.userId, commercialUsers.userId))
      .where(
        and(
          eq(commercialUsers.accountStatus, 'active'),
          eq(savedTrips.tripStatus, 'active')
        )
      );

    const matchingTripsByUser = new Map<string, Array<typeof savedTrips.$inferSelect>>();
    const allUserIds = new Set<string>();
    for (const row of candidateTrips) {
      const dests = Array.isArray(row.trip.destinationCodes) ? row.trip.destinationCodes : [];
      if (!dests.includes(event.destinationCode)) continue;
      allUserIds.add(row.trip.userId);
      const list = matchingTripsByUser.get(row.trip.userId) ?? [];
      list.push(row.trip);
      matchingTripsByUser.set(row.trip.userId, list);
    }

    if (allUserIds.size === 0) return 0;

    const userIdList = Array.from(allUserIds);
    const [prefRows, profileRows] = await Promise.all([
      this.db
        .select()
        .from(notificationPreferences)
        .where(inArray(notificationPreferences.userId, userIdList)),
      this.db
        .select()
        .from(travellerProfiles)
        .where(inArray(travellerProfiles.userId, userIdList)),
    ]);

    const prefsByUser = new Map(prefRows.map((p) => [p.userId, p]));
    const profilesById = new Map(profileRows.map((p) => [p.profileId, p]));

    let createdCount = 0;

    for (const [userId, trips] of matchingTripsByUser.entries()) {
      const matchedTrip = trips.find((t) => {
        if (event.layer === 'passport') {
          if (!event.passportCode) return true;
          if (t.passportCode === event.passportCode) return true;
          const attachedIds = Array.isArray(t.travellerProfileIds) ? t.travellerProfileIds : [];
          return attachedIds.some(
            (pid) => profilesById.get(pid)?.citizenshipCode === event.passportCode
          );
        }
        if (event.layer === 'residence') {
          if (!event.issuingJurisdiction) return true;
          if (t.residenceCode === event.issuingJurisdiction) return true;
          const attachedIds = Array.isArray(t.travellerProfileIds) ? t.travellerProfileIds : [];
          return attachedIds.some(
            (pid) => profilesById.get(pid)?.residenceCode === event.issuingJurisdiction
          );
        }
        return true;
      });

      if (!matchedTrip) continue;

      const pref = prefsByUser.get(userId);
      const ruleAlertsEnabled = pref ? pref.ruleChangeAlertsEnabled : true;
      const savedAlertsEnabled = pref ? pref.savedTripAlertsEnabled : true;
      if (!ruleAlertsEnabled && !savedAlertsEnabled) {
        continue;
      }

      const inAppEnabled = pref ? pref.inAppEnabled : true;
      const emailEnabled = pref ? pref.emailEnabled : false;
      if (!inAppEnabled && !emailEnabled) {
        continue;
      }

      const category: NotificationCategory = ruleAlertsEnabled
        ? 'visa_rule_change'
        : 'saved_destination_update';

      const prevLabel = humanizeCategory(event.previousCategory);
      const newLabel = humanizeCategory(event.newCategory);
      const stayNote =
        event.newMaxStayDays !== null && event.newMaxStayDays !== undefined
          ? ` (max stay ${event.newMaxStayDays} days)`
          : '';
      const corridorLabel =
        event.layer === 'passport' && event.passportCode
          ? `${event.passportCode} passport -> ${event.destinationCode}`
          : event.layer === 'residence' && event.issuingJurisdiction
            ? `${event.issuingJurisdiction} residence -> ${event.destinationCode}`
            : `Travel rule -> ${event.destinationCode}`;

      const title = `Verified visa rule update: ${event.destinationCode} (${prevLabel} -> ${newLabel})`;
      const message = `${corridorLabel} changed from ${prevLabel} to ${newLabel}${stayNote} under trip "${matchedTrip.title}". Verified on ${event.verificationDate}${event.effectiveDate ? ` (effective ${event.effectiveDate})` : ''}. Source: ${event.sourceAuthority}. ${DEFAULT_PRE_DEPARTURE_DISCLAIMER}`;

      const created = await this.enqueueNotificationWithDeliveries({
        userId,
        category,
        dedupeKey: `rule:${event.sourceVersionRef}`,
        title,
        message,
        destinationCode: event.destinationCode,
        tripId: matchedTrip.tripId,
        sourceUrl: event.sourceUrl,
        sourceAuthority: event.sourceAuthority,
        metadata: {
          layer: event.layer,
          passportCode: event.passportCode,
          issuingJurisdiction: event.issuingJurisdiction,
          previousCategory: event.previousCategory,
          newCategory: event.newCategory,
          previousMaxStayDays: event.previousMaxStayDays,
          newMaxStayDays: event.newMaxStayDays,
          verificationDate: event.verificationDate,
          effectiveDate: event.effectiveDate,
          sourceAuthority: event.sourceAuthority,
          sourceUrl: event.sourceUrl,
          ruleVersionId: event.sourceVersionRef,
          datasetVersionId: event.datasetVersionId,
          disclaimer: DEFAULT_PRE_DEPARTURE_DISCLAIMER,
        },
        prefs: {
          inAppEnabled,
          emailEnabled,
          unsubscribedAt: pref?.unsubscribedAt ?? null,
          consentRecordedAt: pref?.consentRecordedAt ?? null,
        },
        now,
      });
      if (created) {
        createdCount += 1;
      }
    }

    return createdCount;
  }

  public async evaluateUpcomingTripReminders(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? this.nowProvider();
    const rows = await this.db
      .select({
        trip: savedTrips,
        pref: notificationPreferences,
      })
      .from(savedTrips)
      .innerJoin(commercialUsers, eq(savedTrips.userId, commercialUsers.userId))
      .leftJoin(notificationPreferences, eq(savedTrips.userId, notificationPreferences.userId))
      .where(
        and(
          eq(commercialUsers.accountStatus, 'active'),
          eq(savedTrips.tripStatus, 'active'),
          sql`${savedTrips.departureDate} IS NOT NULL`
        )
      );

    let createdCount = 0;

    for (const { trip, pref } of rows) {
      if (!trip.departureDate) continue;
      const tripRemindersEnabled = pref ? pref.tripRemindersEnabled : true;
      const savedTripAlertsEnabled = pref ? pref.savedTripAlertsEnabled : true;
      if (!tripRemindersEnabled || !savedTripAlertsEnabled) continue;

      const inAppEnabled = pref ? pref.inAppEnabled : true;
      const emailEnabled = pref ? pref.emailEnabled : false;
      if (!inAppEnabled && !emailEnabled) continue;

      const timezone = pref?.timezone || 'UTC';
      const { localIsoDate } = getLocalDateAndMinutes(now, timezone);
      const daysUntil = diffIsoDays(trip.departureDate, localIsoDate);
      const configuredDays =
        pref && Array.isArray(pref.tripReminderDays) ? pref.tripReminderDays : [30, 14, 7, 3, 1];
      const milestone = selectSmallestMatchingMilestone(daysUntil, configuredDays);
      if (milestone === null) continue;

      const primaryDest =
        Array.isArray(trip.destinationCodes) && trip.destinationCodes.length > 0
          ? trip.destinationCodes[0]
          : null;
      const destList =
        Array.isArray(trip.destinationCodes) && trip.destinationCodes.length > 0
          ? trip.destinationCodes.join(', ')
          : 'your saved destination';

      const timingLabel =
        daysUntil === 0
          ? 'today'
          : daysUntil === 1
            ? 'tomorrow (1 day remaining)'
            : `in ${daysUntil} days`;

      const title = `Upcoming trip reminder: ${trip.title} departs ${timingLabel}`;
      const message = `Your trip "${trip.title}" to ${destList} is scheduled for ${trip.departureDate} (${daysUntil} day${daysUntil === 1 ? '' : 's'} remaining, ${milestone}-day preparation window). Re-check destination visa rules and verify your travel documents before departure. ${DEFAULT_PRE_DEPARTURE_DISCLAIMER}`;

      const created = await this.enqueueNotificationWithDeliveries({
        userId: trip.userId,
        category: 'trip_reminder',
        dedupeKey: `trip:${trip.tripId}:${trip.departureDate}:m${milestone}`,
        title,
        message,
        destinationCode: primaryDest,
        tripId: trip.tripId,
        metadata: {
          departureDate: trip.departureDate,
          daysUntil,
          disclaimer: DEFAULT_PRE_DEPARTURE_DISCLAIMER,
        },
        prefs: {
          inAppEnabled,
          emailEnabled,
          unsubscribedAt: pref?.unsubscribedAt ?? null,
          consentRecordedAt: pref?.consentRecordedAt ?? null,
        },
        now,
      });
      if (created) createdCount += 1;
    }

    return createdCount;
  }

  public async evaluateExpiryReminders(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? this.nowProvider();
    const rows = await this.db
      .select({
        reminder: expiryReminders,
        pref: notificationPreferences,
        profileLabel: travellerProfiles.label,
      })
      .from(expiryReminders)
      .innerJoin(commercialUsers, eq(expiryReminders.userId, commercialUsers.userId))
      .leftJoin(notificationPreferences, eq(expiryReminders.userId, notificationPreferences.userId))
      .leftJoin(travellerProfiles, eq(expiryReminders.profileId, travellerProfiles.profileId))
      .where(eq(commercialUsers.accountStatus, 'active'));

    let createdCount = 0;

    for (const { reminder, pref, profileLabel } of rows) {
      const kind = reminder.documentKind as ExpiryDocumentKind;
      const enabled =
        kind === 'passport'
          ? (pref ? pref.passportExpiryRemindersEnabled : true)
          : (pref ? pref.visaExpiryRemindersEnabled : true);
      if (!enabled) continue;

      const inAppEnabled = pref ? pref.inAppEnabled : true;
      const emailEnabled = pref ? pref.emailEnabled : false;
      if (!inAppEnabled && !emailEnabled) continue;

      const timezone = pref?.timezone || 'UTC';
      const { localIsoDate } = getLocalDateAndMinutes(now, timezone);
      const daysUntil = diffIsoDays(reminder.expiryDate, localIsoDate);
      const intervals =
        Array.isArray(reminder.reminderDays) && reminder.reminderDays.length > 0
          ? reminder.reminderDays
          : (pref && Array.isArray(pref.expiryReminderDays)
              ? pref.expiryReminderDays
              : [180, 90, 60, 30]);
      const milestone = selectSmallestMatchingMilestone(daysUntil, intervals);
      if (milestone === null) continue;

      const category: NotificationCategory =
        kind === 'passport' ? 'passport_expiry' : 'visa_expiry';
      const kindTitle = kind === 'passport' ? 'Passport' : 'Visa';
      const profileSuffix = profileLabel ? ` for ${profileLabel}` : '';
      const title = `${kindTitle} expiry reminder: ${reminder.label}${profileSuffix} (${daysUntil}d left)`;
      const message = `Your ${kind} "${reminder.label}"${profileSuffix} has a voluntarily recorded expiry date of ${reminder.expiryDate} (${daysUntil} day${daysUntil === 1 ? '' : 's'} remaining, ${milestone}-day alert). ${EXPIRY_REMINDER_DISCLAIMER}`;

      const created = await this.enqueueNotificationWithDeliveries({
        userId: reminder.userId,
        category,
        dedupeKey: `expiry:${reminder.expiryId}:${reminder.expiryDate}:m${milestone}`,
        title,
        message,
        destinationCode: reminder.countryCode ?? null,
        profileId: reminder.profileId ?? null,
        expiryReminderId: reminder.expiryId,
        metadata: {
          expiryDate: reminder.expiryDate,
          daysUntil,
          travellerProfileId: reminder.profileId ?? null,
          travellerLabel: profileLabel ?? null,
          disclaimer: EXPIRY_REMINDER_DISCLAIMER,
        },
        prefs: {
          inAppEnabled,
          emailEnabled,
          unsubscribedAt: pref?.unsubscribedAt ?? null,
          consentRecordedAt: pref?.consentRecordedAt ?? null,
        },
      });
      if (created) createdCount += 1;
    }

    return createdCount;
  }

  public async processPendingDeliveries(options: {
    now?: Date;
    limit?: number;
  } = {}): Promise<{
    processed: number;
    sent: number;
    deferredQuietHours: number;
    failed: number;
    skippedUnconfigured: number;
  }> {
    const now = options.now ?? this.nowProvider();
    const limit = options.limit ?? 50;

    const rows = await this.db
      .select({
        delivery: notificationDeliveries,
        notification: userNotifications,
        user: commercialUsers,
        pref: notificationPreferences,
      })
      .from(notificationDeliveries)
      .innerJoin(
        userNotifications,
        eq(notificationDeliveries.notificationId, userNotifications.notificationId)
      )
      .innerJoin(commercialUsers, eq(notificationDeliveries.userId, commercialUsers.userId))
      .leftJoin(
        notificationPreferences,
        eq(notificationDeliveries.userId, notificationPreferences.userId)
      )
      .where(
        and(
          eq(notificationDeliveries.channel, 'email'),
          eq(commercialUsers.accountStatus, 'active'),
          inArray(notificationDeliveries.status, ['pending', 'deferred_quiet_hours', 'failed']),
          sql`${notificationDeliveries.attemptCount} < ${notificationDeliveries.maxAttempts}`,
          or(
            isNull(notificationDeliveries.nextRetryAt),
            lte(notificationDeliveries.nextRetryAt, now)
          )
        )
      )
      .orderBy(notificationDeliveries.createdAt)
      .limit(limit);

    let processed = 0;
    let sent = 0;
    let deferredQuietHours = 0;
    let failed = 0;
    let skippedUnconfigured = 0;

    for (const row of rows) {
      processed += 1;
      const { delivery, notification, user, pref } = row;

      const emailEnabled = pref ? pref.emailEnabled : false;
      const unsubscribedActive = Boolean(
        pref?.unsubscribedAt && (!pref.consentRecordedAt || pref.unsubscribedAt >= pref.consentRecordedAt)
      );

      if (!emailEnabled) {
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'skipped_disabled',
            nextRetryAt: null,
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
        continue;
      }

      if (unsubscribedActive) {
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'skipped_unsubscribed',
            nextRetryAt: null,
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
        continue;
      }

      if (!this.emailProvider.isConfigured()) {
        skippedUnconfigured += 1;
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'skipped_unconfigured',
            providerName: this.emailProvider.providerName,
            nextRetryAt: null,
            lastError: 'Email delivery provider is not configured in this environment.',
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
        continue;
      }

      const timezone = pref?.timezone || 'UTC';
      const { minutesOfDay } = getLocalDateAndMinutes(now, timezone);
      if (
        isWithinQuietHours(
          minutesOfDay,
          Boolean(pref?.quietHoursEnabled),
          pref?.quietHoursStart ?? null,
          pref?.quietHoursEnd ?? null
        )
      ) {
        deferredQuietHours += 1;
        const nextCheck = new Date(now.getTime() + 60 * 60_000);
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'deferred_quiet_hours',
            nextRetryAt: nextCheck,
            lastError: `Deferred during user quiet hours (${pref?.quietHoursStart}-${pref?.quietHoursEnd} ${timezone}).`,
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
        continue;
      }

      const unsubscribeToken = this.createUnsubscribeToken(user.userId);
      const unsubscribeUrl = `${this.publicBaseUrl}/api/notifications/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
      const meta = (notification.metadataJson ?? {}) as NotificationMetadata;
      const emailMessage = buildTransactionalNotificationEmail({
        notificationId: notification.notificationId,
        userId: user.userId,
        toEmail: user.email,
        category: notification.category as NotificationCategory,
        title: notification.title,
        message: notification.message,
        sourceAuthority: notification.sourceAuthority,
        sourceUrl: notification.sourceUrl,
        disclaimer: meta.disclaimer ?? DEFAULT_PRE_DEPARTURE_DISCLAIMER,
        unsubscribeUrl,
      });

      const sendResult = await this.emailProvider.sendEmail(emailMessage);
      const nextAttemptCount = delivery.attemptCount + 1;

      if (sendResult.status === 'sent') {
        sent += 1;
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'sent',
            attemptCount: nextAttemptCount,
            lastAttemptAt: now,
            sentAt: now,
            nextRetryAt: null,
            providerName: sendResult.providerName,
            providerMessageId: sendResult.providerMessageId,
            lastError: null,
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
      } else if (sendResult.status === 'unconfigured') {
        skippedUnconfigured += 1;
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'skipped_unconfigured',
            providerName: sendResult.providerName,
            nextRetryAt: null,
            lastError: sendResult.error,
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
      } else {
        failed += 1;
        const canRetry = nextAttemptCount < delivery.maxAttempts;
        const backoffMs = Math.min(60, Math.pow(2, nextAttemptCount)) * 60_000;
        const nextRetryAt = canRetry ? new Date(now.getTime() + backoffMs) : null;
        await this.db
          .update(notificationDeliveries)
          .set({
            status: 'failed',
            attemptCount: nextAttemptCount,
            lastAttemptAt: now,
            nextRetryAt,
            providerName: sendResult.providerName,
            lastError: sendResult.error ?? 'Email delivery failed.',
            updatedAt: now,
          })
          .where(eq(notificationDeliveries.deliveryId, delivery.deliveryId));
      }
    }

    return {
      processed,
      sent,
      deferredQuietHours,
      failed,
      skippedUnconfigured,
    };
  }

  public async runIntelligenceCycle(options: { now?: Date } = {}): Promise<NotificationJobRunResult> {
    const now = options.now ?? this.nowProvider();
    const tripRemindersCreated = await this.evaluateUpcomingTripReminders({ now });
    const expiryRemindersCreated = await this.evaluateExpiryReminders({ now });
    const deliveryStats = await this.processPendingDeliveries({ now });

    return {
      ranAt: now.toISOString(),
      evaluationDate: now.toISOString().slice(0, 10),
      ruleEventsProcessed: 0,
      ruleNotificationsCreated: 0,
      tripRemindersCreated,
      expiryRemindersCreated,
      deliveriesProcessed: deliveryStats.processed,
      deliveriesSent: deliveryStats.sent,
      deliveriesDeferredQuietHours: deliveryStats.deferredQuietHours,
      deliveriesFailed: deliveryStats.failed,
      deliveriesSkippedUnconfigured: deliveryStats.skippedUnconfigured,
    };
  }

  public async retryDeliveryById(
    deliveryId: string,
    adminActor: string
  ): Promise<NotificationDeliveryRecord> {
    const now = this.nowProvider();
    const existingRows = await this.db
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.deliveryId, deliveryId))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      throw new CommercialNotFoundError('Notification delivery record not found.');
    }
    if (existing.channel !== 'email') {
      throw new CommercialValidationError('Only email channel deliveries support retry.');
    }

    const nextMax =
      existing.attemptCount >= existing.maxAttempts
        ? existing.attemptCount + 1
        : existing.maxAttempts;

    await this.db
      .update(notificationDeliveries)
      .set({
        status: 'pending',
        maxAttempts: nextMax,
        nextRetryAt: now,
        updatedAt: now,
      })
      .where(eq(notificationDeliveries.deliveryId, deliveryId));

    await this.processPendingDeliveries({ now, limit: 25 });

    const updatedRows = await this.db
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.deliveryId, deliveryId))
      .limit(1);

    await this.db.insert(commercialAuditLogs).values({
      auditId: crypto.randomUUID(),
      actorType: 'admin',
      actorId: adminActor,
      action: 'notifications.delivery_retried',
      targetType: 'notification_delivery',
      targetId: deliveryId,
      metadata: {
        resultingStatus: updatedRows[0]?.status ?? 'unknown',
      },
      createdAt: now,
    });

    return this.toDeliveryRecord(updatedRows[0]);
  }

  public async listUserNotifications(
    actingUserId: string,
    options: {
      category?: NotificationCategory | null;
      unreadOnly?: boolean;
      limit?: number;
      offset?: number;
    } = {}
  ): Promise<{
    notifications: UserNotificationRecord[];
    totalCount: number;
    unreadCount: number;
  }> {
    await this.repository.getActiveUserById(actingUserId);
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const offset = Math.max(options.offset ?? 0, 0);

    const conditions = [eq(userNotifications.userId, actingUserId)];
    if (options.category) {
      conditions.push(eq(userNotifications.category, options.category));
    }
    if (options.unreadOnly) {
      conditions.push(eq(userNotifications.isRead, false));
    }

    const [rows, countRows, unreadRows] = await Promise.all([
      this.db
        .select()
        .from(userNotifications)
        .where(and(...conditions))
        .orderBy(desc(userNotifications.createdAt))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(userNotifications)
        .where(and(...conditions)),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(userNotifications)
        .where(
          and(eq(userNotifications.userId, actingUserId), eq(userNotifications.isRead, false))
        ),
    ]);

    return {
      notifications: rows.map((r) => this.toNotificationRecord(r)),
      totalCount: Number(countRows[0]?.count ?? 0),
      unreadCount: Number(unreadRows[0]?.count ?? 0),
    };
  }

  public async getUnreadCount(actingUserId: string): Promise<number> {
    await this.repository.getActiveUserById(actingUserId);
    const rows = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, actingUserId), eq(userNotifications.isRead, false)));
    return Number(rows[0]?.count ?? 0);
  }

  public async markNotificationRead(
    actingUserId: string,
    notificationId: string,
    isRead = true
  ): Promise<UserNotificationRecord> {
    await this.repository.getActiveUserById(actingUserId);
    const existing = await this.db
      .select()
      .from(userNotifications)
      .where(eq(userNotifications.notificationId, notificationId))
      .limit(1);
    if (!existing[0]) {
      throw new CommercialNotFoundError('Notification not found.');
    }
    if (existing[0].userId !== actingUserId) {
      throw new CommercialAccessError('Forbidden: cross-user notification access denied.', 403);
    }

    const now = this.nowProvider();
    const [updated] = await this.db
      .update(userNotifications)
      .set({
        isRead,
        readAt: isRead ? now : null,
      })
      .where(
        and(
          eq(userNotifications.notificationId, notificationId),
          eq(userNotifications.userId, actingUserId)
        )
      )
      .returning();

    return this.toNotificationRecord(updated);
  }

  public async markAllNotificationsRead(actingUserId: string): Promise<{ markedCount: number }> {
    await this.repository.getActiveUserById(actingUserId);
    const now = this.nowProvider();
    const updated = await this.db
      .update(userNotifications)
      .set({ isRead: true, readAt: now })
      .where(and(eq(userNotifications.userId, actingUserId), eq(userNotifications.isRead, false)))
      .returning({ notificationId: userNotifications.notificationId });
    return { markedCount: updated.length };
  }

  public async deleteUserNotification(
    actingUserId: string,
    notificationId: string
  ): Promise<void> {
    await this.repository.getActiveUserById(actingUserId);
    const existing = await this.db
      .select()
      .from(userNotifications)
      .where(eq(userNotifications.notificationId, notificationId))
      .limit(1);
    if (!existing[0]) {
      throw new CommercialNotFoundError('Notification not found.');
    }
    if (existing[0].userId !== actingUserId) {
      throw new CommercialAccessError('Forbidden: cross-user notification deletion denied.', 403);
    }
    await this.db
      .delete(userNotifications)
      .where(
        and(
          eq(userNotifications.notificationId, notificationId),
          eq(userNotifications.userId, actingUserId)
        )
      );
  }

  public async getAdminNotificationReport(): Promise<AdminNotificationReportSummary> {
    const now = this.nowProvider();
    const [notifRows, deliveryRows, ruleEventRows, expiryCountRows] = await Promise.all([
      this.db
        .select({
          category: userNotifications.category,
          isRead: userNotifications.isRead,
        })
        .from(userNotifications),
      this.db
        .select({
          delivery: notificationDeliveries,
          category: userNotifications.category,
          title: userNotifications.title,
          destinationCode: userNotifications.destinationCode,
        })
        .from(notificationDeliveries)
        .innerJoin(
          userNotifications,
          eq(notificationDeliveries.notificationId, userNotifications.notificationId)
        )
        .orderBy(desc(notificationDeliveries.updatedAt))
        .limit(100),
      this.db
        .select()
        .from(verifiedRuleChangeEvents)
        .orderBy(desc(verifiedRuleChangeEvents.publishedAt))
        .limit(25),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(expiryReminders),
    ]);

    const categoryStats = new Map<NotificationCategory, { total: number; unread: number }>();
    const allCategories: NotificationCategory[] = [
      'visa_rule_change',
      'saved_destination_update',
      'trip_reminder',
      'passport_expiry',
      'visa_expiry',
    ];
    for (const c of allCategories) {
      categoryStats.set(c, { total: 0, unread: 0 });
    }
    let unreadNotifications = 0;
    for (const r of notifRows) {
      const cat = r.category as NotificationCategory;
      const entry = categoryStats.get(cat) ?? { total: 0, unread: 0 };
      entry.total += 1;
      if (!r.isRead) {
        entry.unread += 1;
        unreadNotifications += 1;
      }
      categoryStats.set(cat, entry);
    }

    const allDeliveries = await this.db.select().from(notificationDeliveries);
    let inAppSent = 0;
    let emailSent = 0;
    let emailPending = 0;
    let emailDeferredQuietHours = 0;
    let emailFailed = 0;
    let emailSkippedUnconfigured = 0;
    let totalRetryAttempts = 0;

    for (const d of allDeliveries) {
      if (d.channel === 'in_app' && d.status === 'sent') inAppSent += 1;
      if (d.channel === 'email') {
        if (d.attemptCount > 1) totalRetryAttempts += d.attemptCount - 1;
        if (d.status === 'sent') emailSent += 1;
        else if (d.status === 'pending') emailPending += 1;
        else if (d.status === 'deferred_quiet_hours') emailDeferredQuietHours += 1;
        else if (d.status === 'failed') emailFailed += 1;
        else if (d.status === 'skipped_unconfigured') emailSkippedUnconfigured += 1;
      }
    }

    return {
      generatedAt: now.toISOString(),
      emailProviderStatus: this.emailProvider.getStatusSummary(),
      totals: {
        totalNotifications: notifRows.length,
        unreadNotifications,
        inAppSent,
        emailSent,
        emailPending,
        emailDeferredQuietHours,
        emailFailed,
        emailSkippedUnconfigured,
        totalRetryAttempts,
        verifiedRuleEventsCount: ruleEventRows.length,
        activeExpiryRemindersCount: Number(expiryCountRows[0]?.count ?? 0),
      },
      byCategory: allCategories.map((c) => ({
        category: c,
        total: categoryStats.get(c)?.total ?? 0,
        unread: categoryStats.get(c)?.unread ?? 0,
      })),
      recentRuleEvents: ruleEventRows.map((ev) => this.toVerifiedEventRecord(ev)),
      recentDeliveries: deliveryRows.map((r) => ({
        ...this.toDeliveryRecord(r.delivery),
        category: r.category as NotificationCategory,
        title: r.title,
        destinationCode: r.destinationCode ?? null,
      })),
    };
  }
}
