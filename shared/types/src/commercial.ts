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
  | 'pending_approval'
  | 'approved'
  | 'suspended'
  | 'rejected';

export type AffiliateProductCategory =
  | 'evisa_service'
  | 'travel_insurance'
  | 'flights'
  | 'hotels'
  | 'esim'
  | 'airport_transfer';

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
  | 'subscription.updated'
  | 'subscription.payment_failed'
  | 'subscription.canceled'
  | 'subscription.expired'
  | 'webhook.processed'
  | 'webhook.signature_rejected'
  | 'webhook.duplicate_ignored'
  | 'affiliate.partner_registered'
  | 'affiliate.click_recorded'
  | 'b2b.client_created'
  | 'b2b.key_issued'
  | 'b2b.key_rotated'
  | 'b2b.key_revoked'
  | 'b2b.quota_exceeded'
  | 'b2b.unauthorized_scope_blocked';

export type TravellerRelationship = 'self' | 'spouse' | 'child' | 'other';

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
  ruleChangeAlertsEnabled: boolean;
  savedTripAlertsEnabled: boolean;
  marketingOptIn: boolean;
  emailVerifiedForAlerts: boolean;
  consentRecordedAt: string | null;
  unsubscribedAt: string | null;
  updatedAt: string;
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
}

export interface AffiliateClickRequest {
  partnerId: string;
  destinationCode: string;
  eligibilityCategorySnapshot: VisaCategory;
  referrerSurface: 'country_detail_panel' | 'trip_planner' | 'resources_drawer';
  userId?: string | null;
  sessionAnonHash?: string | null;
}

export interface AffiliateClickRecord {
  clickId: string;
  partnerId: string;
  userId: string | null;
  sessionAnonHash: string | null;
  destinationCode: string;
  eligibilityCategorySnapshot: VisaCategory;
  clickToken: string;
  resolvedRedirectUrl: string;
  disclosureText: string;
  referrerSurface: string;
  createdAt: string;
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
  subscriptions: SubscriptionRecord[];
  effectiveEntitlements: ResolvedUserEntitlements;
}
