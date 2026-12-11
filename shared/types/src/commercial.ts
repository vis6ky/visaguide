import type {
  AdditionalTravelDocument,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
  VisaCategory,
} from './eligibility.js';

export type CommercialActorRole = 'user' | 'b2b_customer';

export type SubscriptionPlanCode = 'free' | 'plus' | 'pro_traveller';

export type SubscriptionStatus =
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'expired'
  | 'incomplete';

export type PaymentProviderName = 'stripe' | 'paddle';

export type AffiliatePartnerApprovalStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'active'
  | 'paused'
  | 'suspended'
  | 'rejected'
  | 'terminated';

export type AffiliateProductCategory =
  | 'evisa_service'
  | 'travel_insurance'
  | 'flights'
  | 'hotels'
  | 'esim'
  | 'airport_transfer'
  | 'activities';

export type B2BPlanTier = 'b2b_starter' | 'b2b_growth' | 'b2b_enterprise';

export type B2BClientStatus = 'active' | 'suspended' | 'closed';

export type B2BApiKeyStatus = 'active' | 'rotated' | 'revoked';

export type B2BApiScope =
  | 'eligibility:read'
  | 'destinations:read'
  | 'rules:metadata:read'
  | 'usage:read';

export type CommercialAuditAction =
  | 'user.registered'
  | 'user.logged_in'
  | 'user.logged_out'
  | 'user.profile_updated'
  | 'user.email_verified'
  | 'user.password_reset_requested'
  | 'user.password_reset_completed'
  | 'user.exported'
  | 'user.deleted'
  | 'profile.saved'
  | 'profile.deleted'
  | 'trip.saved'
  | 'trip.updated'
  | 'trip.rechecked'
  | 'trip.deleted'
  | 'notifications.updated'
  | 'notifications.unsubscribed'
  | 'notifications.expiry_saved'
  | 'notifications.expiry_deleted'
  | 'notifications.generated'
  | 'notifications.delivery_retried'
  | 'subscription.updated'
  | 'subscription.payment_failed'
  | 'subscription.canceled'
  | 'subscription.expired'
  | 'webhook.processed'
  | 'webhook.signature_rejected'
  | 'webhook.duplicate_ignored'
  | 'affiliate.partner_registered'
  | 'affiliate.partner_updated'
  | 'affiliate.partner_credentials_updated'
  | 'affiliate.campaign_saved'
  | 'affiliate.link_saved'
  | 'affiliate.click_recorded'
  | 'affiliate.redirect_issued'
  | 'affiliate.conversion_recorded'
  | 'affiliate.conversion_duplicate_ignored'
  | 'affiliate.conversion_signature_rejected'
  | 'b2b.client_created'
  | 'b2b.key_issued'
  | 'b2b.key_rotated'
  | 'b2b.key_revoked'
  | 'b2b.quota_exceeded'
  | 'b2b.unauthorized_scope_blocked';

export type TravellerRelationship = 'self' | 'spouse' | 'child' | 'other';

export type SavedTripStatus = 'active' | 'cancelled';

export type NotificationCategory =
  | 'visa_rule_change'
  | 'saved_destination_update'
  | 'trip_reminder'
  | 'passport_expiry'
  | 'visa_expiry';

export type NotificationDeliveryChannel = 'in_app' | 'email';

export type NotificationDeliveryStatus =
  | 'pending'
  | 'deferred_quiet_hours'
  | 'sent'
  | 'failed'
  | 'skipped_unconfigured'
  | 'skipped_unsubscribed'
  | 'skipped_disabled';

export type ExpiryDocumentKind = 'passport' | 'visa';

export interface TravellerDefaultPreferences {
  notes?: string | null;
  defaultStayDays?: number | null;
}

export interface PlanEntitlements {
  planCode: SubscriptionPlanCode;
  displayName: string;
  monthlyPriceCents: number;
  currency: 'USD';
  coreEligibilityMapFree: true;
  sourceProvenanceVisible: true;
  maxSavedProfiles: number;
  maxSavedTrips: number;
  ruleChangeAlertsEnabled: boolean;
  multiDestinationCompareLimit: number;
  adFreeExperience: boolean;
  priorityAlertFrequency: 'none' | 'weekly_digest' | 'real_time';
}

export const SUBSCRIPTION_PLAN_CATALOG: Record<SubscriptionPlanCode, PlanEntitlements> = {
  free: {
    planCode: 'free',
    displayName: 'Free Explorer',
    monthlyPriceCents: 0,
    currency: 'USD',
    coreEligibilityMapFree: true,
    sourceProvenanceVisible: true,
    maxSavedProfiles: 1,
    maxSavedTrips: 3,
    ruleChangeAlertsEnabled: false,
    multiDestinationCompareLimit: 3,
    adFreeExperience: false,
    priorityAlertFrequency: 'none',
  },
  plus: {
    planCode: 'plus',
    displayName: 'Plus',
    monthlyPriceCents: 499,
    currency: 'USD',
    coreEligibilityMapFree: true,
    sourceProvenanceVisible: true,
    maxSavedProfiles: 5,
    maxSavedTrips: 25,
    ruleChangeAlertsEnabled: true,
    multiDestinationCompareLimit: 15,
    adFreeExperience: true,
    priorityAlertFrequency: 'weekly_digest',
  },
  pro_traveller: {
    planCode: 'pro_traveller',
    displayName: 'Pro Traveller',
    monthlyPriceCents: 999,
    currency: 'USD',
    coreEligibilityMapFree: true,
    sourceProvenanceVisible: true,
    maxSavedProfiles: 15,
    maxSavedTrips: 100,
    ruleChangeAlertsEnabled: true,
    multiDestinationCompareLimit: 50,
    adFreeExperience: true,
    priorityAlertFrequency: 'real_time',
  },
};

export interface CommercialUserRecord {
  userId: string;
  email: string;
  displayName?: string | null;
  preferredCurrency?: string;
  defaultPurposeOfTravel?: TravelPurposeScope;
  defaultPassportCode?: string | null;
  defaultResidenceCode?: string | null;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  lastLoginAt?: string | null;
  role: CommercialActorRole;
  accountStatus: 'active' | 'deleted';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TravellerProfileRecord {
  profileId: string;
  userId: string;
  label: string;
  relationship: TravellerRelationship;
  citizenshipCode: string;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments: AdditionalTravelDocument[];
  purposeOfTravel: TravelPurposeScope;
  preferredCurrency: string;
  isPrimary: boolean;
  defaultPreferences: TravellerDefaultPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface SavedTripDestinationSnapshot {
  destinationCode: string;
  category: VisaCategory;
  confidenceStatus: string;
  freshnessStatus: string;
  maxStayDays: number | null;
  eligibilityBasis: string;
  appliedBenefitLayer: string;
  qualifyingDocumentLabel: string | null;
  stayPeriodNotes: string | null;
  unknownReason?: string | null;
  unknownExplanation?: string | null;
  sources: Array<{
    sourceId: string;
    sourceName: string;
    url: string;
    tier: number;
  }>;
}

export interface SavedTripTravellerEvaluation {
  profileId: string;
  label: string;
  relationship: TravellerRelationship;
  citizenshipCode: string;
  residenceCode: string | null;
  purposeOfTravel: TravelPurposeScope;
  results: SavedTripDestinationSnapshot[];
}

export interface SavedTripEligibilitySnapshot {
  evaluatedAt: string;
  datasetVersion: string;
  byTraveller: SavedTripTravellerEvaluation[];
}

export interface SavedTripCategoryChange {
  profileId: string;
  travellerLabel: string;
  destinationCode: string;
  previousCategory: VisaCategory | null;
  currentCategory: VisaCategory;
  previousMaxStayDays: number | null;
  currentMaxStayDays: number | null;
  previousConfidenceStatus: string | null;
  currentConfidenceStatus: string;
}

export interface SavedTripRecord {
  tripId: string;
  userId: string;
  title: string;
  originCode: string | null;
  passportCode: string;
  residenceCode: string | null;
  destinationCodes: string[];
  travellerProfileIds: string[];
  plannedStayDays: number | null;
  departureWindowStart: string | null;
  departureDate: string | null;
  returnDate: string | null;
  tripStatus?: SavedTripStatus;
  notes: string | null;
  lastEvaluatedAt: string | null;
  lastDatasetVersion: string | null;
  savedEligibilitySnapshot: SavedTripEligibilitySnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedTripRecheckResponse {
  trip: SavedTripRecord;
  snapshot: SavedTripEligibilitySnapshot;
  previousSnapshot: SavedTripEligibilitySnapshot | null;
  changesDetected: SavedTripCategoryChange[];
}

export interface NotificationPreferenceRecord {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  ruleChangeAlertsEnabled: boolean;
  savedTripAlertsEnabled: boolean;
  tripRemindersEnabled: boolean;
  passportExpiryRemindersEnabled: boolean;
  visaExpiryRemindersEnabled: boolean;
  tripReminderDays: number[];
  expiryReminderDays: number[];
  timezone: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  marketingOptIn: boolean;
  emailVerifiedForAlerts: boolean;
  consentRecordedAt: string | null;
  unsubscribedAt: string | null;
  updatedAt: string;
}

export interface NotificationMetadata {
  layer?: 'passport' | 'residence' | 'third_country_visa';
  passportCode?: string | null;
  issuingJurisdiction?: string | null;
  previousCategory?: string | null;
  newCategory?: string | null;
  previousMaxStayDays?: number | null;
  newMaxStayDays?: number | null;
  verificationDate?: string | null;
  effectiveDate?: string | null;
  sourceAuthority?: string | null;
  sourceUrl?: string | null;
  ruleVersionId?: string | null;
  datasetVersionId?: string | null;
  departureDate?: string | null;
  expiryDate?: string | null;
  daysUntil?: number | null;
  travellerProfileId?: string | null;
  travellerLabel?: string | null;
  disclaimer?: string | null;
  emailSubject?: string | null;
}

export interface UserNotificationRecord {
  notificationId: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  destinationCode: string | null;
  tripId: string | null;
  profileId: string | null;
  expiryReminderId: string | null;
  ruleEventId: string | null;
  sourceUrl: string | null;
  sourceAuthority: string | null;
  isRead: boolean;
  readAt: string | null;
  metadata: NotificationMetadata;
  createdAt: string;
}

export interface NotificationDeliveryRecord {
  deliveryId: string;
  notificationId: string;
  userId: string;
  channel: NotificationDeliveryChannel;
  status: NotificationDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastAttemptAt: string | null;
  sentAt: string | null;
  providerName: string | null;
  providerMessageId: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpiryReminderRecord {
  expiryId: string;
  userId: string;
  profileId: string | null;
  documentKind: ExpiryDocumentKind;
  label: string;
  countryCode: string | null;
  expiryDate: string;
  reminderDays: number[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerifiedRuleChangeEventRecord {
  eventId: string;
  sourceVersionRef: string;
  ruleId: string;
  layer: 'passport' | 'residence' | 'third_country_visa';
  passportCode: string | null;
  issuingJurisdiction: string | null;
  destinationCode: string;
  previousCategory: string | null;
  newCategory: string;
  previousMaxStayDays: number | null;
  newMaxStayDays: number | null;
  datasetVersionId: string;
  verificationDate: string;
  effectiveDate: string | null;
  sourceAuthority: string;
  sourceUrl: string;
  changeSummary: string;
  publishedAt: string;
  createdAt: string;
}

export interface NotificationJobRunResult {
  ranAt: string;
  evaluationDate: string;
  ruleEventsProcessed: number;
  ruleNotificationsCreated: number;
  tripRemindersCreated: number;
  expiryRemindersCreated: number;
  deliveriesProcessed: number;
  deliveriesSent: number;
  deliveriesDeferredQuietHours: number;
  deliveriesFailed: number;
  deliveriesSkippedUnconfigured: number;
}

export interface AdminNotificationReportSummary {
  generatedAt: string;
  emailProviderStatus: {
    configured: boolean;
    providerName: string;
    detail: string;
  };
  totals: {
    totalNotifications: number;
    unreadNotifications: number;
    inAppSent: number;
    emailSent: number;
    emailPending: number;
    emailDeferredQuietHours: number;
    emailFailed: number;
    emailSkippedUnconfigured: number;
    totalRetryAttempts: number;
    verifiedRuleEventsCount: number;
    activeExpiryRemindersCount: number;
  };
  byCategory: Array<{
    category: NotificationCategory;
    total: number;
    unread: number;
  }>;
  recentRuleEvents: VerifiedRuleChangeEventRecord[];
  recentDeliveries: Array<
    NotificationDeliveryRecord & {
      category: NotificationCategory;
      title: string;
      destinationCode: string | null;
    }
  >;
}

export interface SubscriptionRecord {
  subscriptionId: string;
  userId: string;
  planCode: SubscriptionPlanCode;
  provider: PaymentProviderName | 'manual';
  providerCustomerId: string | null;
  providerSubscriptionId: string | null;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  graceUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResolvedUserEntitlements {
  userId: string;
  effectivePlanCode: SubscriptionPlanCode;
  subscriptionStatus: SubscriptionStatus | 'none';
  entitlements: PlanEntitlements;
  downgradedToFreeReason: string | null;
  evaluatedAt: string;
}

export interface PaymentWebhookPayload {
  provider: PaymentProviderName;
  providerEventId: string;
  eventType:
    | 'invoice.payment_succeeded'
    | 'invoice.payment_failed'
    | 'customer.subscription.updated'
    | 'customer.subscription.deleted';
  occurredAt: string;
  userId: string;
  providerCustomerId?: string | null;
  providerSubscriptionId?: string | null;
  planCode: SubscriptionPlanCode;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  graceUntil?: string | null;
  cancelAtPeriodEnd?: boolean;
}

export interface PaymentWebhookProcessResult {
  accepted: boolean;
  duplicate: boolean;
  signatureVerified: boolean;
  providerEventId: string;
  effectiveSubscriptionStatus: SubscriptionStatus | null;
  effectivePlanCode: SubscriptionPlanCode | null;
  reason: string;
}

export interface AffiliatePartnerRecord {
  partnerId: string;
  partnerName: string;
  productCategory: AffiliateProductCategory;
  approvalStatus: AffiliatePartnerApprovalStatus;
  permittedProducts: string[];
  affiliateUrlTemplate: string;
  trackingParams: Record<string, string>;
  disclosureText: string;
  geoAvailability: string[];
  commissionRateInfo: string | null;
  isActive: boolean;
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
  createdAt: string;
  updatedAt: string;
}

export interface AffiliateOfferView {
  partnerId: string;
  partnerName: string;
  productCategory: AffiliateProductCategory;
  disclosureText: string;
  permittedProducts: string[];
  commissionRateInfo: string | null;
  clickPath: string;
  linkId?: string | null;
  campaignId?: string | null;
  redirectPath?: string;
  affiliateNetwork?: string | null;
  isTestPartner?: boolean;
}

export type AffiliateCampaignStatus = 'draft' | 'active' | 'paused' | 'archived';

export interface AffiliateCampaignRecord {
  campaignId: string;
  partnerId: string;
  campaignName: string;
  productCategory: AffiliateProductCategory;
  destinationMarkets: string[];
  status: AffiliateCampaignStatus;
  startsAt: string | null;
  endsAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AffiliateLinkStatus = 'active' | 'paused' | 'expired' | 'revoked';

export interface AffiliateLinkRecord {
  linkId: string;
  partnerId: string;
  campaignId: string | null;
  linkLabel: string;
  productCategory: AffiliateProductCategory;
  targetUrlTemplate: string;
  destinationCodes: string[];
  trackingParams: Record<string, string>;
  status: AffiliateLinkStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AffiliateClickRequest {
  partnerId: string;
  linkId?: string | null;
  campaignId?: string | null;
  destinationCode: string;
  eligibilityCategorySnapshot: VisaCategory;
  referrerSurface: 'country_detail_panel' | 'trip_planner' | 'saved_trips' | 'resources_drawer';
  userId?: string | null;
  sessionAnonHash?: string | null;
  consentGranted?: boolean;
}

export interface AffiliateClickRecord {
  clickId: string;
  partnerId: string;
  linkId?: string | null;
  campaignId?: string | null;
  userId: string | null;
  sessionAnonHash: string | null;
  consentGranted?: boolean;
  destinationCode: string;
  eligibilityCategorySnapshot: VisaCategory;
  clickToken: string;
  resolvedRedirectUrl: string;
  disclosureText: string;
  referrerSurface: string;
  createdAt: string;
}

export type AffiliateConversionEventType =
  | 'click'
  | 'referral'
  | 'conversion'
  | 'reversal'
  | 'commission_adjustment';

export type AffiliateCommissionStatus =
  | 'estimated'
  | 'pending'
  | 'confirmed'
  | 'reversed'
  | 'paid';

export interface AffiliateConversionRecord {
  conversionId: string;
  partnerId: string;
  clickId: string | null;
  clickToken: string | null;
  externalEventId: string;
  eventType: AffiliateConversionEventType;
  commissionStatus: AffiliateCommissionStatus;
  grossAmountCents: number | null;
  commissionAmountCents: number;
  currency: string;
  destinationCode: string | null;
  productCategory: AffiliateProductCategory;
  signatureVerified: boolean;
  occurredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AffiliateConversionPostbackPayload {
  externalEventId: string;
  eventType: AffiliateConversionEventType;
  clickToken?: string | null;
  commissionStatus?: AffiliateCommissionStatus;
  grossAmountCents?: number | null;
  commissionAmountCents: number;
  currency?: string;
  destinationCode?: string | null;
  occurredAt?: string;
}

export interface AffiliatePartnerCredentialSummary {
  credentialId: string;
  partnerId: string;
  keyLabel: string;
  hasWebhookSecret: boolean;
  hasApiKey: boolean;
  encryptionKeyVersion: string;
  updatedAt: string;
}

export interface AffiliateRevenueBreakdownRow {
  key: string;
  label: string;
  clickCount: number;
  conversionCount: number;
  reversalCount: number;
  estimatedCommissionCents: number;
  pendingCommissionCents: number;
  confirmedCommissionCents: number;
  reversedCommissionCents: number;
  paidCommissionCents: number;
}

export interface AffiliateReportingSummary {
  generatedAt: string;
  dateFrom: string | null;
  dateTo: string | null;
  currency: string;
  totals: {
    totalPartners: number;
    activeApprovedPartners: number;
    totalCampaigns: number;
    totalLinks: number;
    totalClicks: number;
    totalConversions: number;
    totalReversals: number;
    estimatedCommissionCents: number;
    pendingCommissionCents: number;
    confirmedCommissionCents: number;
    reversedCommissionCents: number;
    paidCommissionCents: number;
  };
  byPartner: AffiliateRevenueBreakdownRow[];
  byCategory: AffiliateRevenueBreakdownRow[];
  byDestination: AffiliateRevenueBreakdownRow[];
  recentConversions: AffiliateConversionRecord[];
}

export interface B2BClientRecord {
  clientId: string;
  ownerUserId: string;
  companyName: string;
  billingEmail: string;
  planTier: B2BPlanTier;
  monthlyQuota: number;
  perMinuteLimit: number;
  status: B2BClientStatus;
  createdAt: string;
  updatedAt: string;
}

export interface B2BApiKeyRecord {
  keyId: string;
  clientId: string;
  label: string;
  keyPrefix: string;
  scopes: B2BApiScope[];
  status: B2BApiKeyStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface B2BApiKeyIssueResult {
  keyRecord: B2BApiKeyRecord;
  /** Returned exactly once upon issuance/rotation; never stored or retrievable in plain text afterwards. */
  rawApiKey: string;
}

export interface B2BUsageLogRecord {
  usageId: string;
  clientId: string;
  keyId: string | null;
  endpoint: string;
  method: string;
  statusCode: number;
  requestUnits: number;
  latencyMs: number;
  billingPeriodMonth: string;
  createdAt: string;
}

export interface B2BUsageSummary {
  clientId: string;
  billingPeriodMonth: string;
  monthlyQuota: number;
  usedUnits: number;
  remainingUnits: number;
  perMinuteLimit: number;
  activeKeysCount: number;
}

export interface CommercialAuditLogEntry {
  auditId: string;
  actorType: 'user' | 'b2b_client' | 'webhook' | 'system' | 'admin';
  actorId: string;
  action: CommercialAuditAction;
  targetType: string;
  targetId: string;
  ipHash: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AccountExportPayload {
  exportedAt: string;
  user: CommercialUserRecord;
  travellerProfiles: TravellerProfileRecord[];
  savedTrips: SavedTripRecord[];
  notificationPreferences: NotificationPreferenceRecord | null;
  expiryReminders?: ExpiryReminderRecord[];
  notifications?: UserNotificationRecord[];
  subscriptions: SubscriptionRecord[];
  effectiveEntitlements: ResolvedUserEntitlements;
}
