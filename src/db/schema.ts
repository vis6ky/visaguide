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
  ruleChangeAlertsEnabled: boolean('rule_change_alerts_enabled').notNull().default(false),
  savedTripAlertsEnabled: boolean('saved_trip_alerts_enabled').notNull().default(false),
  marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
  emailVerifiedForAlerts: boolean('email_verified_for_alerts').notNull().default(false),
  consentRecordedAt: timestamp('consent_recorded_at', { withTimezone: true }),
  unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_affiliate_approval_status',
      sql`${table.approvalStatus} IN ('pending_approval', 'approved', 'suspended', 'rejected')`
    ),
    check(
      'chk_affiliate_https_url',
      sql`${table.affiliateUrlTemplate} ~ '^https://'`
    ),
  ]
);

export const affiliateClicks = pgTable(
  'commercial_affiliate_clicks',
  {
    clickId: uuid('click_id').primaryKey(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => affiliatePartners.partnerId, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => commercialUsers.userId, {
      onDelete: 'set null',
    }),
    sessionAnonHash: text('session_anon_hash'),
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
