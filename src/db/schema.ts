import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Visaguide Commercial PostgreSQL Schema (Staging & Commercial Domain Only)
// Strictly isolated from visa eligibility rules (backend/data/rules/**) and VisaGovernanceStore.

export const commercialUsers = pgTable(
  'commercial_users',
  {
    userId: uuid('user_id').primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    displayName: text('display_name'),
    preferredCurrency: text('preferred_currency').notNull().default('USD'),
    defaultPurposeOfTravel: text('default_purpose_of_travel')
      .notNull()
      .default('short_term_tourism_visitor'),
    defaultPassportCode: text('default_passport_code'),
    defaultResidenceCode: text('default_residence_code'),
    emailVerified: boolean('email_verified').notNull().default(false),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    sessionRevokedBefore: timestamp('session_revoked_before', { withTimezone: true }),
    role: text('role').notNull().default('user'),
    accountStatus: text('account_status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    check('chk_commercial_users_role', sql`${table.role} IN ('user', 'b2b_customer')`),
    check(
      'chk_commercial_users_status',
      sql`${table.accountStatus} IN ('active', 'deleted')`
    ),
    index('idx_commercial_users_email_active').on(table.email, table.accountStatus),
  ]
);

export const accountTokens = pgTable(
  'commercial_account_tokens',
  {
    tokenId: uuid('token_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    tokenType: text('token_type').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_commercial_account_tokens_type',
      sql`${table.tokenType} IN ('email_verification', 'password_reset')`
    ),
    index('idx_commercial_account_tokens_user_type').on(
      table.userId,
      table.tokenType,
      table.expiresAt
    ),
  ]
);

export const travellerProfiles = pgTable(
  'commercial_traveller_profiles',
  {
    profileId: uuid('profile_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    relationship: text('relationship').notNull().default('self'),
    citizenshipCode: text('citizenship_code').notNull(),
    passportValidityJson: jsonb('passport_validity_json'),
    residenceCode: text('residence_code'),
    residencePermitJson: jsonb('residence_permit_json'),
    additionalDocumentsJson: jsonb('additional_documents_json').notNull().default([]),
    purposeOfTravel: text('purpose_of_travel')
      .notNull()
      .default('short_term_tourism_visitor'),
    preferredCurrency: text('preferred_currency').notNull().default('USD'),
    isPrimary: boolean('is_primary').notNull().default(false),
    defaultPreferencesJson: jsonb('default_preferences_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_traveller_profiles_label_len',
      sql`char_length(${table.label}) BETWEEN 1 AND 80`
    ),
    check(
      'chk_traveller_profiles_relationship',
      sql`${table.relationship} IN ('self', 'spouse', 'child', 'other')`
    ),
    check(
      'chk_traveller_profiles_no_sensitive_pii',
      sql`NOT (
        COALESCE(${table.passportValidityJson}::text, '') ~* '"(passport_?number|passport_?scan|national_?id|date_?of_?birth|dob|card_?number|pan|cvv|cvc|ssn)"'
        OR COALESCE(${table.residencePermitJson}::text, '') ~* '"(passport_?number|passport_?scan|national_?id|date_?of_?birth|dob|card_?number|pan|cvv|cvc|ssn)"'
        OR COALESCE(${table.additionalDocumentsJson}::text, '') ~* '"(passport_?number|passport_?scan|national_?id|date_?of_?birth|dob|card_?number|pan|cvv|cvc|ssn)"'
        OR COALESCE(${table.defaultPreferencesJson}::text, '') ~* '"(passport_?number|passport_?scan|national_?id|date_?of_?birth|dob|card_?number|pan|cvv|cvc|ssn)"'
      )`
    ),
    index('idx_commercial_traveller_profiles_user').on(table.userId),
  ]
);

export const savedTrips = pgTable(
  'commercial_saved_trips',
  {
    tripId: uuid('trip_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    originCode: text('origin_code'),
    passportCode: text('passport_code').notNull(),
    residenceCode: text('residence_code'),
    destinationCodes: jsonb('destination_codes').$type<string[]>().notNull().default([]),
    travellerProfileIds: jsonb('traveller_profile_ids')
      .$type<string[]>()
      .notNull()
      .default([]),
    plannedStayDays: integer('planned_stay_days'),
    departureWindowStart: text('departure_window_start'),
    departureDate: text('departure_date'),
    returnDate: text('return_date'),
    tripStatus: text('trip_status').notNull().default('active'),
    notes: text('notes'),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    lastDatasetVersion: text('last_dataset_version'),
    savedEligibilitySnapshotJson: jsonb('saved_eligibility_snapshot_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_saved_trips_stay_days',
      sql`${table.plannedStayDays} IS NULL OR (${table.plannedStayDays} >= 1 AND ${table.plannedStayDays} <= 365)`
    ),
    check(
      'chk_saved_trips_date_order',
      sql`${table.departureDate} IS NULL OR ${table.returnDate} IS NULL OR ${table.returnDate} >= ${table.departureDate}`
    ),
    check(
      'chk_saved_trips_status',
      sql`${table.tripStatus} IN ('active', 'cancelled')`
    ),
    index('idx_commercial_saved_trips_user_created').on(table.userId, table.createdAt),
    index('idx_commercial_saved_trips_user_departure').on(table.userId, table.departureDate),
  ]
);

export const savedTripTravellers = pgTable(
  'commercial_saved_trip_travellers',
  {
    tripId: uuid('trip_id')
      .notNull()
      .references(() => savedTrips.tripId, { onDelete: 'cascade' }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => travellerProfiles.profileId, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tripId, table.profileId], name: 'pk_commercial_saved_trip_travellers' }),
    index('idx_commercial_saved_trip_travellers_profile').on(table.profileId),
  ]
);

export const savedTripDestinations = pgTable(
  'commercial_saved_trip_destinations',
  {
    tripId: uuid('trip_id')
      .notNull()
      .references(() => savedTrips.tripId, { onDelete: 'cascade' }),
    destinationCode: text('destination_code').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.tripId, table.destinationCode],
      name: 'pk_commercial_saved_trip_destinations',
    }),
    index('idx_commercial_saved_trip_destinations_order').on(table.tripId, table.sortOrder),
  ]
);

export const notificationPreferences = pgTable('commercial_notification_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
  inAppEnabled: boolean('in_app_enabled').notNull().default(true),
  emailEnabled: boolean('email_enabled').notNull().default(false),
  ruleChangeAlertsEnabled: boolean('rule_change_alerts_enabled').notNull().default(true),
  savedTripAlertsEnabled: boolean('saved_trip_alerts_enabled').notNull().default(true),
  tripRemindersEnabled: boolean('trip_reminders_enabled').notNull().default(true),
  passportExpiryRemindersEnabled: boolean('passport_expiry_reminders_enabled')
    .notNull()
    .default(true),
  visaExpiryRemindersEnabled: boolean('visa_expiry_reminders_enabled').notNull().default(true),
  tripReminderDays: jsonb('trip_reminder_days')
    .$type<number[]>()
    .notNull()
    .default([30, 14, 7, 3, 1]),
  expiryReminderDays: jsonb('expiry_reminder_days')
    .$type<number[]>()
    .notNull()
    .default([180, 90, 60, 30]),
  timezone: text('timezone').notNull().default('UTC'),
  quietHoursEnabled: boolean('quiet_hours_enabled').notNull().default(false),
  quietHoursStart: text('quiet_hours_start'),
  quietHoursEnd: text('quiet_hours_end'),
  marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
  emailVerifiedForAlerts: boolean('email_verified_for_alerts').notNull().default(false),
  consentRecordedAt: timestamp('consent_recorded_at', { withTimezone: true }),
  unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const expiryReminders = pgTable(
  'commercial_expiry_reminders',
  {
    expiryId: uuid('expiry_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => travellerProfiles.profileId, {
      onDelete: 'set null',
    }),
    documentKind: text('document_kind').notNull(),
    label: text('label').notNull(),
    countryCode: text('country_code'),
    expiryDate: text('expiry_date').notNull(),
    reminderDays: jsonb('reminder_days')
      .$type<number[]>()
      .notNull()
      .default([180, 90, 60, 30]),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_expiry_reminders_kind',
      sql`${table.documentKind} IN ('passport', 'visa')`
    ),
    check(
      'chk_expiry_reminders_date_iso',
      sql`${table.expiryDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`
    ),
    check(
      'chk_expiry_reminders_no_sensitive_pii',
      sql`NOT (
        COALESCE(${table.label}, '') ~* '(passport_?number|visa_?number|passport_?scan|national_?id|date_?of_?birth|dob|ssn|cvv)'
        OR COALESCE(${table.notes}, '') ~* '(passport_?number|visa_?number|passport_?scan|national_?id|date_?of_?birth|dob|ssn|cvv)'
      )`
    ),
    index('idx_commercial_expiry_reminders_user').on(table.userId, table.expiryDate),
  ]
);

export const verifiedRuleChangeEvents = pgTable(
  'commercial_verified_rule_change_events',
  {
    eventId: uuid('event_id').primaryKey(),
    sourceVersionRef: text('source_version_ref').notNull().unique(),
    ruleId: text('rule_id').notNull(),
    layer: text('layer').notNull(),
    passportCode: text('passport_code'),
    issuingJurisdiction: text('issuing_jurisdiction'),
    destinationCode: text('destination_code').notNull(),
    previousCategory: text('previous_category'),
    newCategory: text('new_category').notNull(),
    previousMaxStayDays: integer('previous_max_stay_days'),
    newMaxStayDays: integer('new_max_stay_days'),
    datasetVersionId: text('dataset_version_id').notNull(),
    verificationDate: text('verification_date').notNull(),
    effectiveDate: text('effective_date'),
    sourceAuthority: text('source_authority').notNull(),
    sourceUrl: text('source_url').notNull(),
    changeSummary: text('change_summary').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_verified_rule_event_layer',
      sql`${table.layer} IN ('passport', 'residence', 'third_country_visa')`
    ),
    index('idx_commercial_verified_rule_events_dest').on(
      table.destinationCode,
      table.publishedAt
    ),
  ]
);

export const userNotifications = pgTable(
  'commercial_notifications',
  {
    notificationId: uuid('notification_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    destinationCode: text('destination_code'),
    tripId: uuid('trip_id').references(() => savedTrips.tripId, { onDelete: 'set null' }),
    profileId: uuid('profile_id').references(() => travellerProfiles.profileId, {
      onDelete: 'set null',
    }),
    expiryReminderId: uuid('expiry_reminder_id').references(() => expiryReminders.expiryId, {
      onDelete: 'set null',
    }),
    ruleEventId: uuid('rule_event_id').references(() => verifiedRuleChangeEvents.eventId, {
      onDelete: 'set null',
    }),
    sourceUrl: text('source_url'),
    sourceAuthority: text('source_authority'),
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at', { withTimezone: true }),
    metadataJson: jsonb('metadata_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_commercial_notifications_user_dedupe').on(table.userId, table.dedupeKey),
    check(
      'chk_commercial_notifications_category',
      sql`${table.category} IN ('visa_rule_change', 'saved_destination_update', 'trip_reminder', 'passport_expiry', 'visa_expiry')`
    ),
    index('idx_commercial_notifications_user_created').on(
      table.userId,
      table.isRead,
      table.createdAt
    ),
  ]
);

export const notificationDeliveries = pgTable(
  'commercial_notification_deliveries',
  {
    deliveryId: uuid('delivery_id').primaryKey(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => userNotifications.notificationId, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    status: text('status').notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    providerName: text('provider_name'),
    providerMessageId: text('provider_message_id'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_commercial_notification_deliveries_channel').on(
      table.notificationId,
      table.channel
    ),
    check(
      'chk_notification_delivery_channel',
      sql`${table.channel} IN ('in_app', 'email')`
    ),
    check(
      'chk_notification_delivery_status',
      sql`${table.status} IN ('pending', 'deferred_quiet_hours', 'sent', 'failed', 'skipped_unconfigured', 'skipped_unsubscribed', 'skipped_disabled')`
    ),
    index('idx_commercial_notification_deliveries_retry').on(
      table.channel,
      table.status,
      table.nextRetryAt
    ),
    index('idx_commercial_notification_deliveries_user').on(table.userId, table.createdAt),
  ]
);

export const subscriptionPlans = pgTable(
  'commercial_subscription_plans',
  {
    planCode: text('plan_code').primaryKey(),
    displayName: text('display_name').notNull(),
    monthlyPriceCents: integer('monthly_price_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    stripePriceId: text('stripe_price_id'),
    entitlementsJson: jsonb('entitlements_json').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_subscription_plans_code',
      sql`${table.planCode} IN ('free', 'plus', 'pro_traveller')`
    ),
    check('chk_subscription_plans_price', sql`${table.monthlyPriceCents} >= 0`),
  ]
);

export const userSubscriptions = pgTable(
  'commercial_user_subscriptions',
  {
    subscriptionId: uuid('subscription_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    planCode: text('plan_code')
      .notNull()
      .references(() => subscriptionPlans.planCode),
    provider: text('provider').notNull(),
    providerCustomerId: text('provider_customer_id'),
    providerSubscriptionId: text('provider_subscription_id').unique(),
    status: text('status').notNull(),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    graceUntil: timestamp('grace_until', { withTimezone: true }),
    lastInvoiceId: text('last_invoice_id'),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_user_subscriptions_provider',
      sql`${table.provider} IN ('stripe', 'paddle', 'manual')`
    ),
    check(
      'chk_user_subscriptions_status',
      sql`${table.status} IN ('active', 'past_due', 'canceled', 'expired', 'incomplete')`
    ),
    check(
      'chk_user_subscriptions_period_order',
      sql`${table.currentPeriodEnd} >= ${table.currentPeriodStart}`
    ),
    index('idx_commercial_user_subscriptions_user_status').on(
      table.userId,
      table.status,
      table.currentPeriodEnd
    ),
    index('idx_commercial_user_subscriptions_customer').on(table.providerCustomerId),
  ]
);

export const paymentWebhookEvents = pgTable(
  'commercial_payment_webhook_events',
  {
    eventPk: uuid('event_pk').primaryKey(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    eventType: text('event_type').notNull(),
    signatureVerified: boolean('signature_verified').notNull(),
    payloadSha256: text('payload_sha256').notNull(),
    processingStatus: text('processing_status').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_commercial_webhook_provider_event').on(
      table.provider,
      table.providerEventId
    ),
    check(
      'chk_webhook_provider',
      sql`${table.provider} IN ('stripe', 'paddle')`
    ),
    check(
      'chk_webhook_processing_status',
      sql`${table.processingStatus} IN ('processed', 'ignored_duplicate', 'rejected_signature', 'failed')`
    ),
    index('idx_commercial_webhook_processed_at').on(table.processedAt),
  ]
);

export const affiliatePartners = pgTable(
  'commercial_affiliate_partners',
  {
    partnerId: text('partner_id').primaryKey(),
    partnerName: text('partner_name').notNull(),
    productCategory: text('product_category').notNull(),
    approvalStatus: text('approval_status').notNull().default('pending_approval'),
    permittedProducts: jsonb('permitted_products').$type<string[]>().notNull().default([]),
    affiliateUrlTemplate: text('affiliate_url_template').notNull(),
    trackingParams: jsonb('tracking_params')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    disclosureText: text('disclosure_text').notNull(),
    geoAvailability: jsonb('geo_availability').$type<string[]>().notNull().default([]),
    commissionRateInfo: text('commission_rate_info'),
    isActive: boolean('is_active').notNull().default(false),
    affiliateNetwork: text('affiliate_network'),
    websiteUrl: text('website_url'),
    affiliateProgramUrl: text('affiliate_program_url'),
    approvedDestinationMarkets: jsonb('approved_destination_markets')
      .$type<string[]>()
      .notNull()
      .default([]),
    supportedCurrencies: jsonb('supported_currencies')
      .$type<string[]>()
      .notNull()
      .default(['USD']),
    commissionModel: text('commission_model'),
    attributionWindowDays: integer('attribution_window_days'),
    trackingRequirements: text('tracking_requirements'),
    approvedDomains: jsonb('approved_domains').$type<string[]>().notNull().default([]),
    isTestPartner: boolean('is_test_partner').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_affiliate_partner_approval_status',
      sql`${table.approvalStatus} IN ('draft', 'pending_approval', 'approved', 'active', 'paused', 'suspended', 'rejected', 'terminated')`
    ),
    check(
      'chk_affiliate_https_url',
      sql`${table.affiliateUrlTemplate} ~ '^https://'`
    ),
    check(
      'chk_affiliate_website_https',
      sql`${table.websiteUrl} IS NULL OR ${table.websiteUrl} ~ '^https://'`
    ),
    check(
      'chk_affiliate_program_https',
      sql`${table.affiliateProgramUrl} IS NULL OR ${table.affiliateProgramUrl} ~ '^https://'`
    ),
  ]
);

export const affiliateCampaigns = pgTable(
  'commercial_affiliate_campaigns',
  {
    campaignId: uuid('campaign_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    campaignName: text('campaign_name').notNull(),
    productCategory: text('product_category').notNull(),
    destinationMarkets: jsonb('destination_markets').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('draft'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_affiliate_campaign_status',
      sql`${table.status} IN ('draft', 'active', 'paused', 'archived')`
    ),
    index('idx_commercial_affiliate_campaigns_partner').on(table.partnerId, table.status),
  ]
);

export const affiliateLinks = pgTable(
  'commercial_affiliate_links',
  {
    linkId: uuid('link_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id').references(() => affiliateCampaigns.campaignId, {
      onDelete: 'set null',
    }),
    linkLabel: text('link_label').notNull(),
    productCategory: text('product_category').notNull(),
    targetUrlTemplate: text('target_url_template').notNull(),
    destinationCodes: jsonb('destination_codes').$type<string[]>().notNull().default([]),
    trackingParams: jsonb('tracking_params')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    status: text('status').notNull().default('active'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_affiliate_link_status',
      sql`${table.status} IN ('active', 'paused', 'expired', 'revoked')`
    ),
    check(
      'chk_affiliate_link_https',
      sql`${table.targetUrlTemplate} ~ '^https://'`
    ),
    index('idx_commercial_affiliate_links_partner').on(table.partnerId, table.status),
  ]
);

export const affiliateClicks = pgTable(
  'commercial_affiliate_clicks',
  {
    clickId: uuid('click_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    linkId: uuid('link_id').references(() => affiliateLinks.linkId, {
      onDelete: 'set null',
    }),
    campaignId: uuid('campaign_id').references(() => affiliateCampaigns.campaignId, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id').references(() => commercialUsers.userId, {
      onDelete: 'set null',
    }),
    sessionAnonHash: text('session_anon_hash'),
    consentGranted: boolean('consent_granted').notNull().default(false),
    destinationCode: text('destination_code').notNull(),
    eligibilityCategorySnapshot: text('eligibility_category_snapshot').notNull(),
    clickToken: text('click_token').notNull().unique(),
    resolvedRedirectUrl: text('resolved_redirect_url').notNull(),
    referrerSurface: text('referrer_surface').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_affiliate_click_https',
      sql`${table.resolvedRedirectUrl} ~ '^https://'`
    ),
    index('idx_commercial_affiliate_clicks_partner_created').on(
      table.partnerId,
      table.createdAt
    ),
  ]
);

export const affiliateConversions = pgTable(
  'commercial_affiliate_conversions',
  {
    conversionId: uuid('conversion_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    clickId: uuid('click_id').references(() => affiliateClicks.clickId, {
      onDelete: 'set null',
    }),
    clickToken: text('click_token'),
    externalEventId: text('external_event_id').notNull(),
    eventType: text('event_type').notNull(),
    commissionStatus: text('commission_status').notNull(),
    grossAmountCents: integer('gross_amount_cents'),
    commissionAmountCents: integer('commission_amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    destinationCode: text('destination_code'),
    productCategory: text('product_category').notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    payloadSha256: text('payload_sha256').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_affiliate_conversions_partner_event').on(
      table.partnerId,
      table.externalEventId
    ),
    check(
      'chk_affiliate_conversion_event_type',
      sql`${table.eventType} IN ('click', 'referral', 'conversion', 'reversal', 'commission_adjustment')`
    ),
    check(
      'chk_affiliate_commission_status',
      sql`${table.commissionStatus} IN ('estimated', 'pending', 'confirmed', 'reversed', 'paid')`
    ),
    index('idx_commercial_affiliate_conversions_partner_occurred').on(
      table.partnerId,
      table.occurredAt
    ),
  ]
);

export const affiliatePartnerCredentials = pgTable(
  'commercial_affiliate_partner_credentials',
  {
    credentialId: uuid('credential_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .unique()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    keyLabel: text('key_label').notNull(),
    encryptedPayload: text('encrypted_payload').notNull(),
    encryptionIv: text('encryption_iv').notNull(),
    encryptionTag: text('encryption_tag').notNull(),
    encryptionKeyVersion: text('encryption_key_version').notNull().default('v1'),
    hasWebhookSecret: boolean('has_webhook_secret').notNull().default(false),
    hasApiKey: boolean('has_api_key').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  }
);

export const b2bClients = pgTable(
  'commercial_b2b_clients',
  {
    clientId: uuid('client_id').primaryKey(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => commercialUsers.userId, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    billingEmail: text('billing_email').notNull(),
    planTier: text('plan_tier').notNull(),
    monthlyQuota: integer('monthly_quota').notNull(),
    perMinuteLimit: integer('per_minute_limit').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_b2b_clients_tier',
      sql`${table.planTier} IN ('b2b_starter', 'b2b_growth', 'b2b_enterprise')`
    ),
    check('chk_b2b_clients_quota', sql`${table.monthlyQuota} > 0 AND ${table.perMinuteLimit} > 0`),
    index('idx_commercial_b2b_clients_owner').on(table.ownerUserId),
  ]
);

export const b2bApiKeys = pgTable(
  'commercial_b2b_api_keys',
  {
    keyId: uuid('key_id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => b2bClients.clientId, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default(['eligibility:read', 'destinations:read']),
    status: text('status').notNull().default('active'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'chk_b2b_api_keys_status',
      sql`${table.status} IN ('active', 'rotated', 'revoked')`
    ),
    index('idx_commercial_b2b_keys_client_status').on(table.clientId, table.status),
  ]
);

export const b2bUsageLogs = pgTable(
  'commercial_b2b_usage_logs',
  {
    usageId: uuid('usage_id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => b2bClients.clientId, { onDelete: 'cascade' }),
    keyId: uuid('key_id').references(() => b2bApiKeys.keyId, { onDelete: 'set null' }),
    endpoint: text('endpoint').notNull(),
    method: text('method').notNull(),
    statusCode: integer('status_code').notNull(),
    requestUnits: integer('request_units').notNull().default(1),
    latencyMs: integer('latency_ms').notNull().default(0),
    billingPeriodMonth: text('billing_period_month').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_commercial_b2b_usage_client_month').on(
      table.clientId,
      table.billingPeriodMonth,
      table.createdAt
    ),
  ]
);

export const commercialAuditLogs = pgTable(
  'commercial_audit_logs',
  {
    auditId: uuid('audit_id').primaryKey(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    ipHash: text('ip_hash'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_audit_actor_type',
      sql`${table.actorType} IN ('user', 'b2b_client', 'webhook', 'system', 'admin')`
    ),
    index('idx_commercial_audit_created').on(table.createdAt),
    index('idx_commercial_audit_actor').on(table.actorType, table.actorId, table.createdAt),
  ]
);
