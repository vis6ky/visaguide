export type VisaCategory =
  | 'visa_free'
  | 'visa_held'
  | 'visa_on_arrival'
  | 'evisa'
  | 'eta'
  | 'more_information_required'
  | 'visa_required'
  | 'no_admission'
  | 'unknown';

export type ConfidenceStatus =
  | 'verified_official'
  | 'partially_verified'
  | 'secondary_source_only'
  | 'unverified'
  | 'expired'
  | 'conflicting';

export type EligibilityBasis =
  | 'passport_only'
  | 'residence_only'
  | 'both'
  | 'document_only'
  | 'visa_held'
  | 'passport_and_document'
  | 'residence_and_document'
  | 'combined'
  | 'unknown';

export type AppliedBenefitLayer =
  | 'passport'
  | 'residence'
  | 'third_country_visa'
  | 'multiple'
  | 'none';

export type CombinedReasonCode =
  | 'PASSPORT_VERIFIED_BASELINE'
  | 'PASSPORT_VISA_REQUIRED'
  | 'PASSPORT_NO_ADMISSION'
  | 'PASSPORT_PLANNED_STAY_EXCEEDED'
  | 'PASSPORT_MORE_INFO_REQUIRED'
  | 'PASSPORT_UNKNOWN_PRESERVED'
  | 'RESIDENCE_UPGRADE_APPLIED'
  | 'RESIDENCE_CO_EQUAL_PATHWAY'
  | 'RESIDENCE_REJECTED_EXPIRED_OR_INVALID'
  | 'RESIDENCE_REJECTED_UNVERIFIED_OR_SECONDARY'
  | 'RESIDENCE_NEEDS_MORE_INFO'
  | 'RESIDENCE_PLANNED_STAY_EXCEEDED'
  | 'THIRD_COUNTRY_VISA_UPGRADE_APPLIED'
  | 'THIRD_COUNTRY_VISA_HELD_DIRECT'
  | 'THIRD_COUNTRY_VISA_CO_EQUAL_PATHWAY'
  | 'THIRD_COUNTRY_VISA_REJECTED_EXPIRED_OR_INVALID'
  | 'THIRD_COUNTRY_VISA_REJECTED_UNVERIFIED_OR_SECONDARY'
  | 'THIRD_COUNTRY_VISA_NEEDS_MORE_INFO'
  | 'THIRD_COUNTRY_VISA_PLANNED_STAY_EXCEEDED'
  | 'MULTIPLE_INDEPENDENT_PATHWAYS'
  | 'CONFLICTING_RULE_UNKNOWN'
  | 'CONFLICTING_SECONDARY_LAYER_PASSPORT_PRESERVED'
  | 'ASSUMED_SIX_MONTH_VALIDITY'
  | 'USER_PROVIDED_EXPIRY';

export type UnknownReasonCategory =
  | 'no_citizenship_selected'
  | 'no_rule_available'
  | 'destination_not_covered_by_source'
  | 'secondary_source_only'
  | 'rule_exists_unverified'
  | 'source_unavailable'
  | 'expired_rule'
  | 'conflicting_rules'
  | 'jurisdiction_mismatch'
  | 'validation_rejected'
  | 'not_connected_to_engine'
  | 'other_technical_error';

export type SourceTier = 1 | 2 | 3;

export type UpdateCadence = 'daily' | 'weekly' | 'monthly';

export type SourceHealthStatus = 'active' | 'unavailable' | 'rate_limited';

export type DataFreshnessStatus =
  | 'recently_verified'
  | 'verification_due'
  | 'stale'
  | 'update_detected_pending_validation'
  | 'unverified'
  | 'source_unavailable'
  | 'no_data_available';

export type RuleSourceType =
  | 'official_gov'
  | 'official_embassy'
  | 'intergovernmental'
  | 'gov_advisory'
  | 'designated_provider'
  | 'secondary_source'
  | 'mit_open_dataset';

export type StayDurationUnit = 'days' | 'months' | 'unlimited' | 'unspecified';

export type TravelPurposeScope = 'short_term_tourism_visitor';

export type EligibilityPhaseMode =
  | 'phase1_passport_only'
  | 'phase2_passport_and_residence'
  | 'phase3_third_country_visas'
  | 'combined';

export interface RuleEntryConditions {
  passportValidity?: string | null;
  returnOnwardTicket?: boolean | null;
  accommodationOrFunds?: boolean | null;
  priorAuthorizationRequired?: boolean | null;
}

export interface RuleSourceRef {
  sourceId: string;
  authorityName: string;
  sourceType: RuleSourceType;
  url: string;
  retrievedAt: string;
  publishedAt?: string | null;
}

export interface RuleProvenance {
  tier: SourceTier;
  provider: string;
  methodology: string;
  license?: string | null;
}

export interface PassportRuleRecord {
  ruleId: string;
  passportCode: string;
  destinationCode: string;
  rawRequirement: string;
  proposedCategory: VisaCategory;
  category: VisaCategory;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  purposeOfTravel?: TravelPurposeScope;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  entryConditions?: RuleEntryConditions | null;
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  lastChangedAt?: string | null;
  datasetVersion?: string | null;
  provenance?: RuleProvenance | null;
  verificationCycleDays?: number | null;
  recognizedThirdCountryBenefits?: string[];
  residenceExemptions?: string[];
  notes: string | null;
}

export interface UpstreamDatasetMetadata {
  name: string;
  repositoryUrl: string;
  commitSha: string;
  commitDate: string;
  license: string;
}

export interface PassportRuleBundle {
  schemaVersion: '1.0';
  passportCode: string;
  generatedAt: string;
  datasetVersion?: string;
  upstreamDataset: UpstreamDatasetMetadata;
  rules: PassportRuleRecord[];
}

export type GovernanceLayer = 'passport' | 'residence' | 'third_country_visa';

export type OfficialSourceCategory =
  | 'immigration_authority'
  | 'foreign_ministry'
  | 'embassy_consulate'
  | 'border_authority'
  | 'intergovernmental'
  | 'designated_portal'
  | 'reference_dataset';

export type SourceRetrievalMethod =
  | 'http_get_normalized_html'
  | 'http_get_json'
  | 'manual_review_required'
  | 'git_release_sync';

export type SourceReliabilityClassification =
  | 'tier1_authoritative_gov'
  | 'tier2_official_advisory_or_designated'
  | 'tier3_secondary_or_seed';

export type SourceMonitoringStatus =
  | 'scheduled_active'
  | 'paused_manual_review'
  | 'unavailable_backoff'
  | 'rate_limited_backoff'
  | 'robots_restricted';

export interface SourceRegistryRecord {
  sourceId: string;
  authorityName: string;
  tier: SourceTier;
  sourceType: RuleSourceType;
  url: string;
  license: string;
  updateFrequency: UpdateCadence;
  status: SourceHealthStatus;
  lastCheckedAt: string | null;
  contentHash: string | null;
  etag?: string | null;
  httpStatus?: number | null;
  failureCount: number;
  lastError?: string | null;
  notes?: string | null;
  /** Phase 5 expanded official source registry metadata */
  countryOrJurisdiction?: string;
  sourceCategory?: OfficialSourceCategory;
  sourceLanguage?: string;
  supportedLayers?: GovernanceLayer[];
  associatedDestinations?: string[];
  lastSuccessfulRetrieval?: string | null;
  normalizedContentHash?: string | null;
  lastNormalizedSnapshot?: string | null;
  previousNormalizedSnapshot?: string | null;
  retrievalMethod?: SourceRetrievalMethod;
  reliabilityClassification?: SourceReliabilityClassification;
  monitoringStatus?: SourceMonitoringStatus;
  knownAccessRestrictions?: string | null;
  verificationNotes?: string | null;
  robotsDisallowedPaths?: string[];
  nextEligibleCheckAt?: string | null;
}

export interface SourceRegistryBundle {
  schemaVersion: '1.0';
  generatedAt: string;
  sources: SourceRegistryRecord[];
}

export type ChangeClassification =
  | 'no_meaningful_change'
  | 'possible_eligibility_change'
  | 'stay_duration_change'
  | 'visa_category_change'
  | 'document_validity_change'
  | 'residence_condition_change'
  | 'third_country_visa_recognition_change'
  | 'source_unavailable'
  | 'source_superseded'
  | 'potential_contradiction';

export interface SourceChangeDetectionRecord {
  detectionId: string;
  sourceId: string;
  sourceUrl: string;
  authorityName: string;
  detectedAt: string;
  classification: ChangeClassification;
  previousRawHash: string | null;
  newRawHash: string | null;
  previousNormalizedHash: string | null;
  newNormalizedHash: string | null;
  previousSnapshotExcerpt?: string | null;
  newSnapshotExcerpt?: string | null;
  affectedDestinations: string[];
  affectedRuleIds: string[];
  affectedLayers: GovernanceLayer[];
  httpStatus: number | null;
  summary: string;
  linkedUpdateId?: string | null;
}

export type RuleApprovalWorkflowStatus =
  | 'detected'
  | 'pending_validation'
  | 'pending_review'
  | 'under_verification'
  | 'approved'
  | 'rejected'
  | 'deferred'
  | 'published'
  | 'superseded';

export interface ImmutableRuleVersionRecord {
  ruleVersionId: string;
  ruleId: string;
  layer: GovernanceLayer;
  passportCode?: string | null;
  issuingJurisdiction?: string | null;
  destinationCode: string;
  versionNumber: number;
  previousVersionRef: string | null;
  newVersionRef: string | null;
  datasetVersionId: string;
  sourceEvidence: RuleSourceRef[];
  effectiveDate: string;
  retrievalDate: string;
  verificationDate: string | null;
  changeDescription: string;
  approvalStatus: 'approved' | 'published' | 'superseded' | 'rejected' | 'rolled_back';
  approvingAuthority: string;
  reasonForModification: string;
  createdAt: string;
  ruleSnapshot: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord;
}

export interface RuleVersionDiffField {
  field: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface RuleVersionComparison {
  ruleId: string;
  fromVersion: ImmutableRuleVersionRecord;
  toVersion: ImmutableRuleVersionRecord;
  fields: RuleVersionDiffField[];
}

export interface RuleVersionSnapshot {
  versionId: string;
  createdAt: string;
  author: string;
  summary: string;
  totalRules: number;
  verifiedCount: number;
  passportCodesUpdated: string[];
  ruleOverrides?: Record<string, PassportRuleRecord>;
  residenceOverrides?: Record<string, ResidenceRuleRecord>;
  documentOverrides?: Record<string, DocumentRuleRecord>;
}

export interface UpdateImpactAnalysis {
  updateId?: string | null;
  layer: GovernanceLayer;
  destinationCode: string;
  affectedPassports: string[];
  affectedPassportCount: number;
  affectedResidenceProfiles: string[];
  affectedThirdCountryVisaProfiles: string[];
  affectedEligibilityPathways: GovernanceLayer[];
  oldClassification: VisaCategory | 'none';
  proposedClassification: VisaCategory;
  oldMaxStayDays: number | null;
  proposedMaxStayDays: number | null;
  oldConfidenceStatus: ConfidenceStatus | 'missing';
  proposedConfidenceStatus: ConfidenceStatus;
  estimatedCounterDeltas: Partial<Record<VisaCategory, number>>;
  requiresCacheInvalidation: boolean;
  calculatedAt: string;
  notes: string[];
}

export interface PendingRuleUpdate {
  updateId: string;
  layer?: GovernanceLayer;
  ruleId?: string | null;
  passportCode: string | null;
  issuingJurisdiction?: string | null;
  destinationCode: string;
  detectedAt: string;
  sourceId: string;
  sourceUrl: string;
  classification?: ChangeClassification;
  previousCategory: VisaCategory;
  proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
  proposedMaxStayDays: number | null;
  proposedConditions: string[];
  proposedNotes: string | null;
  evidenceSummary: string;
  contentHash: string | null;
  normalizedContentHash?: string | null;
  detectionId?: string | null;
  status: RuleApprovalWorkflowStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedBy?: string | null;
  publishedAt?: string | null;
  publishedVersionId?: string | null;
  reviewNotes?: string | null;
  deferReason?: string | null;
  impactSummary?: UpdateImpactAnalysis | null;
  /** Optional Layer 2 (Residence) structured fields */
  acceptedPermitTypes?: ResidencePermitType[];
  requiredStatusCategories?: ResidenceStatusCategory[] | null;
  recognizedResidenceCategory?: string | null;
  minPermitValidityDays?: number | null;
  minPermitValidityNotes?: string | null;
  /** Optional Layer 3 (Third-Country Visa / Document) structured fields */
  acceptedDocumentCategories?: AdditionalDocumentCategory[];
  acceptedIssuingJurisdictions?: string[];
  recognizedDocumentCategory?: string | null;
  requiredEntryAllowances?: DocumentEntryAllowance[] | null;
  requiresPreviouslyUsed?: boolean;
  disallowsTransitOnly?: boolean;
  requiresPhysicalDocument?: boolean;
  minDocumentValidityDays?: number | null;
  minDocumentValidityNotes?: string | null;
  requiredResidenceJurisdictions?: string[] | null;
  /** Shared Layer 2 / Layer 3 citizenship scope overrides */
  citizenshipScope?: 'all_except_excluded' | 'listed_only';
  applicableCitizenships?: string[] | null;
  excludedCitizenships?: string[] | null;
}

export type GovernanceAuditAction =
  | 'create'
  | 'update'
  | 'transition'
  | 'approve'
  | 'publish'
  | 'reject'
  | 'defer'
  | 'supersede'
  | 'rollback'
  | 'source_register'
  | 'source_status'
  | 'reverify_request'
  | 'scheduled_check'
  | 'monitor_failure'
  | 'publication_failure';

export interface RuleChangeAuditEntry {
  auditId: string;
  timestamp: string;
  action: GovernanceAuditAction;
  actor: string;
  passportCode?: string | null;
  destinationCode?: string | null;
  sourceId?: string | null;
  previousVersionId?: string | null;
  newVersionId?: string | null;
  ruleId?: string | null;
  summary: string;
}

export type SchedulerRuntimeStatus =
  | 'manual_or_external_cron_required'
  | 'external_cron_attached'
  | 'in_process_scheduler_active';

export interface DatasetGovernanceManifest {
  schemaVersion: '1.0';
  currentVersion: string;
  lastScheduledCheckAt: string | null;
  nextScheduledCheckAt?: string | null;
  schedulerIntervalMs?: number | null;
  lastSuccessfulRefreshAt?: string | null;
  schedulerRuntimeStatus?: SchedulerRuntimeStatus;
  lastMonitorReport?: ScheduledMonitoringJobReport | null;
  snapshots: RuleVersionSnapshot[];
  pendingUpdates: PendingRuleUpdate[];
  auditHistory: RuleChangeAuditEntry[];
  ruleVersionHistory?: ImmutableRuleVersionRecord[];
  changeDetections?: SourceChangeDetectionRecord[];
  failedRefreshCount?: number;
  failedPublicationCount?: number;
}

export interface LayerCoverageMetrics {
  layer: GovernanceLayer;
  layerLabel: string;
  totalRules: number;
  officiallyVerifiedRules: number;
  secondarySourceOnlyRules: number;
  partiallyVerifiedRules: number;
  unknownRules: number;
  conditionalRules: number;
  conflictingRules: number;
  expiredRules: number;
  unverifiedRules: number;
  jurisdictionsCovered: number;
  destinationsCovered: number;
  denominatorCount: number;
  denominatorExplanation: string;
}

export interface GlobalCoverageDashboard {
  generatedAt: string;
  datasetVersion: string;
  totalSupportedPassports: number;
  totalDestinations: number;
  destinationRegistryNote: string;
  passportLayer: LayerCoverageMetrics;
  residenceLayer: LayerCoverageMetrics;
  thirdCountryVisaLayer: LayerCoverageMetrics;
  rulesPendingReview: number;
  sourcesTotal: number;
  sourcesSuccessfullyMonitored: number;
  sourcesBaselined?: number;
  sourcesRequiringAttention: number;
  lastSuccessfulDataRefresh: string | null;
  lastScheduledCheckAt: string | null;
  nextScheduledCheckAt?: string | null;
  schedulerRuntimeStatus: SchedulerRuntimeStatus;
}

export type AlertPriority = 'critical' | 'high' | 'medium' | 'low';

export type MonitoringAlertType =
  | 'official_source_changed'
  | 'source_unavailable_repeated'
  | 'rule_approaching_expiry'
  | 'rule_expired'
  | 'conflicting_official_sources'
  | 'rule_missing_evidence'
  | 'failed_scheduled_refresh'
  | 'failed_publication'
  | 'significant_coverage_change';

export interface MonitoringAlert {
  alertId: string;
  type: MonitoringAlertType;
  priority: AlertPriority;
  title: string;
  message: string;
  layer?: GovernanceLayer;
  sourceId?: string | null;
  destinationCode?: string | null;
  passportCode?: string | null;
  ruleId?: string | null;
  detectedAt: string;
  actionRequired: string;
}

export interface AlertPriorityConfig {
  repeatedFailureThreshold: number;
  expiryWarningDays: number;
  significantCoverageDeltaRules: number;
}

export interface ScheduledMonitoringJobReport {
  jobId: string;
  cadence: UpdateCadence | 'all' | 'baseline';
  startedAt: string;
  completedAt: string;
  runtimeStatus: SchedulerRuntimeStatus;
  lockAcquired: boolean;
  checkedCount: number;
  baselinedCount?: number;
  unchangedCount: number;
  formattingOnlyCount: number;
  meaningfulChangeCount: number;
  unavailableCount: number;
  rateLimitedCount: number;
  robotsRestrictedCount: number;
  results: Array<{
    sourceId: string;
    status: string;
    classification?: ChangeClassification;
    httpStatus: number | null;
  }>;
}

export type ResidencePermitType =
  | 'ordinary_residence'
  | 'permanent_residence'
  | 'gcc_residence'
  | 'eu_residence'
  | 'specific_qualifying';

export type ResidenceStatusCategory =
  | 'standard'
  | 'skilled_professional'
  | 'golden_long_term'
  | 'investor_executive';

export type EligibilityStatusState =
  | 'confirmed_eligibility'
  | 'conditional_eligibility'
  | 'more_information_required'
  | 'visa_required'
  | 'no_admission'
  | 'unknown_unverified'
  | 'destination_visa_held';

export type PendingQuestionTargetLayer = 'passport' | 'residence' | 'document';

export type PendingQuestionField =
  | 'pass_beyond_departure_6m'
  | 'pass_beyond_departure_3m'
  | 'pass_beyond_stay_3m'
  | 'pass_min_validity'
  | 'res_permit_type'
  | 'res_status_category'
  | 'res_min_validity'
  | 'doc_entry_allowance'
  | 'doc_previously_used'
  | 'doc_physical_sticker'
  | 'doc_min_validity'
  | 'doc_beyond_departure';

export interface PendingQuestionOption {
  value: string;
  label: string;
}

export interface PendingConditionQuestion {
  questionId: string;
  targetLayer: PendingQuestionTargetLayer;
  targetId: string;
  targetLabel: string;
  field: PendingQuestionField;
  prompt: string;
  explanation: string;
  potentialCategory: VisaCategory;
  minValidityDays?: number | null;
  options: PendingQuestionOption[];
  allowExpiryDateInput?: boolean;
}

export interface ResidencePermitProfile {
  issuingJurisdiction: string;
  permitType?: ResidencePermitType | null;
  statusCategory?: ResidenceStatusCategory | null;
  /** Optional YYYY-MM-DD expiry date. Permit numbers or personal IDs are never collected. */
  expiryDate?: string | null;
  /** Global 6-month assumption vs explicit user-provided expiry validation. */
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  /** Progressive disclosure: user confirmed at least N days remaining validity. */
  confirmedValidityDays?: number | null;
  /** Progressive disclosure: user indicated permit has fewer than N days remaining. */
  maxRemainingValidityDays?: number | null;
  /** Enables progressive contextual questions instead of silent upfront defaults. */
  progressiveMode?: boolean;
}

export interface ResidenceRuleRecord {
  ruleId: string;
  issuingJurisdiction: string;
  destinationCode: string;
  acceptedPermitTypes: ResidencePermitType[];
  requiredStatusCategories: ResidenceStatusCategory[] | null;
  recognizedResidenceCategory: string;
  citizenshipScope: 'all_except_excluded' | 'listed_only';
  applicableCitizenships: string[] | null;
  excludedCitizenships: string[] | null;
  minPermitValidityDays: number | null;
  minPermitValidityNotes: string | null;
  purposeOfTravel?: TravelPurposeScope;
  category: VisaCategory;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  lastChangedAt?: string | null;
  datasetVersion?: string | null;
  provenance?: RuleProvenance | null;
  notes: string | null;
}

export interface ResidenceRuleBundle {
  schemaVersion: '1.0';
  generatedAt: string;
  datasetVersion?: string;
  rules: ResidenceRuleRecord[];
}

export type ResidenceEvaluationStatus =
  | 'not_applicable'
  | 'qualified'
  | 'needs_more_info'
  | 'not_qualified'
  | 'expired'
  | 'conflicting'
  | 'partially_verified'
  | 'secondary_source_only'
  | 'unverified'
  | 'missing';

export interface ResidenceEligibilityResult {
  issuingJurisdiction: string;
  permitType: ResidencePermitType | null;
  statusCategory: ResidenceStatusCategory | null;
  expiryDate: string | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  status: ResidenceEvaluationStatus;
  category: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  recognizedResidenceCategory: string | null;
  purposeOfTravel?: TravelPurposeScope;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  provenanceTier?: SourceTier | null;
  ruleId: string | null;
  reason: string;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  assumptionDisclosures?: string[];
  usedGlobalSixMonthAssumption?: boolean;
  usedUserProvidedValidity?: boolean;
  exceedsPlannedStay?: boolean;
}

export type AdditionalDocumentCategory =
  | 'us_visa'
  | 'uk_visa'
  | 'schengen_visa'
  | 'canadian_visa'
  | 'australian_visa'
  | 'national_visa'
  | 'additional_residence_permit';

export type DocumentValidityStatus =
  | 'valid'
  | 'expired'
  | 'revoked_or_invalid';

export type DocumentEntryAllowance = 'single' | 'double' | 'multiple';

export type DocumentRestrictionScope =
  | 'unrestricted'
  | 'tourism_business_only'
  | 'transit_only'
  | 'electronic_evisa_only'
  | 'physical_sticker_or_card_required';

export type ThirdCountryVisaSubcategory =
  | 'tourist_visa'
  | 'business_visa'
  | 'multiple_entry_visa'
  | 'residence_permit'
  | 'other_recognized_document';

/** Zero-PII representation of a user's additional visa or secondary residence permit. */
export interface AdditionalTravelDocument {
  documentId: string;
  category: AdditionalDocumentCategory;
  visaSubcategory?: ThirdCountryVisaSubcategory | null;
  issuingJurisdiction: string;
  documentType: string;
  validityStatus: DocumentValidityStatus;
  expiryDate?: string | null;
  /** Global 6-month assumption vs explicit user-provided expiry validation. */
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  entryAllowance?: DocumentEntryAllowance | null;
  previouslyUsed?: boolean | null;
  restrictions?: DocumentRestrictionScope[];
  /** Progressive disclosure: user confirmed at least N days remaining validity. */
  confirmedValidityDays?: number | null;
  /** Progressive disclosure: user indicated document has fewer than N days remaining. */
  maxRemainingValidityDays?: number | null;
  /** Enables progressive contextual questions instead of upfront defaults. */
  progressiveMode?: boolean;
}

export interface DocumentRuleRecord {
  ruleId: string;
  destinationCode: string;
  acceptedDocumentCategories: AdditionalDocumentCategory[];
  recognizedVisaSubcategories?: ThirdCountryVisaSubcategory[] | null;
  acceptedIssuingJurisdictions: string[];
  recognizedDocumentCategory: string;
  citizenshipScope: 'all_except_excluded' | 'listed_only';
  applicableCitizenships: string[] | null;
  excludedCitizenships: string[] | null;
  requiredEntryAllowances: DocumentEntryAllowance[] | null;
  requiresPreviouslyUsed: boolean;
  disallowsTransitOnly: boolean;
  requiresPhysicalDocument: boolean;
  requiresValidAtArrival?: boolean;
  minDocumentValidityDays: number | null;
  minDocumentValidityNotes: string | null;
  requiredResidenceJurisdictions: string[] | null;
  purposeOfTravel?: TravelPurposeScope;
  category: VisaCategory;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  lastChangedAt?: string | null;
  datasetVersion?: string | null;
  provenance?: RuleProvenance | null;
  notes: string | null;
}

export interface DocumentRuleBundle {
  schemaVersion: '1.0';
  generatedAt: string;
  datasetVersion?: string;
  rules: DocumentRuleRecord[];
}

export type DocumentEvaluationStatus =
  | 'not_applicable'
  | 'qualified'
  | 'needs_more_info'
  | 'not_qualified'
  | 'expired'
  | 'conflicting'
  | 'partially_verified'
  | 'secondary_source_only'
  | 'unverified'
  | 'missing';

export interface SingleDocumentEvaluation {
  documentId: string;
  documentLabel: string;
  category: AdditionalDocumentCategory;
  visaSubcategory?: ThirdCountryVisaSubcategory | null;
  issuingJurisdiction: string;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  status: DocumentEvaluationStatus;
  visaCategory: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  recognizedDocumentCategory: string | null;
  purposeOfTravel?: TravelPurposeScope;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  provenanceTier?: SourceTier | null;
  ruleId: string | null;
  reason: string;
  requiredResidenceJurisdictions?: string[] | null;
  validityWarning?: string | null;
  isDirectIssuingMatch?: boolean;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  assumptionDisclosures?: string[];
  usedGlobalSixMonthAssumption?: boolean;
  usedUserProvidedValidity?: boolean;
  exceedsPlannedStay?: boolean;
}

export interface DocumentEligibilityResult {
  status: DocumentEvaluationStatus;
  category: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  qualifyingDocumentId: string | null;
  qualifyingDocumentLabel: string | null;
  recognizedDocumentCategory: string | null;
  purposeOfTravel?: TravelPurposeScope;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  provenanceTier?: SourceTier | null;
  ruleId: string | null;
  reason: string;
  requiredResidenceJurisdictions?: string[] | null;
  validityWarnings?: string[];
  isDirectIssuingMatch?: boolean;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  assumptionDisclosures?: string[];
  usedGlobalSixMonthAssumption?: boolean;
  usedUserProvidedValidity?: boolean;
  exceedsPlannedStay?: boolean;
  evaluatedDocuments: SingleDocumentEvaluation[];
}

export interface CitizenshipOutcomeSnapshot {
  category: VisaCategory;
  confidenceStatus: ConfidenceStatus;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  ruleId: string | null;
}

export interface QualifyingPathwaySummary {
  layer: 'passport' | 'residence' | 'third_country_visa';
  category: VisaCategory;
  recognizedCategory: string;
  ruleId: string | null;
  documentId?: string | null;
  maxStayDays: number | null;
  stayUnit?: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  reason: string;
}

export interface CombinedRuleVersions {
  resolverVersion: string;
  passportDatasetVersion: string | null;
  residenceDatasetVersion: string | null;
  documentDatasetVersion: string | null;
}

export interface CombinedEligibilityResult {
  passportCode: string | null;
  residenceCode: string | null;
  thirdCountryDocuments: AdditionalTravelDocument[];
  destinationCode: string;
  passportBaselineResult: CitizenshipOutcomeSnapshot;
  residenceLayerResult: ResidenceEligibilityResult | null;
  thirdCountryVisaLayerResult: ThirdCountryVisaLayerSnapshot | null;
  finalStatus: VisaCategory;
  eligibilityState: EligibilityStatusState;
  appliedBenefitLayer: AppliedBenefitLayer;
  alternativeQualifyingPathways: QualifyingPathwaySummary[];
  conditions: string[];
  requiredUserInformation: PendingConditionQuestion[];
  maxStayDays: number | null;
  stayUnit: StayDurationUnit;
  stayPeriodNotes: string | null;
  purposeOfTravel: TravelPurposeScope;
  plannedStayDays: number | null;
  sources: RuleSourceRef[];
  confidenceStatus: ConfidenceStatus;
  verificationStatusLabel: string;
  evaluatedAt: string;
  evaluationDate: string;
  ruleVersions: CombinedRuleVersions;
  explanation: string;
  differenceFromPassportExplanation: string | null;
  reasonCodes: CombinedReasonCode[];
}

export interface ThirdCountryVisaLayerSnapshot {
  status: DocumentEvaluationStatus;
  benefitType: VisaCategory | null;
  recognizedDocument: string | null;
  confidenceStatus: ConfidenceStatus;
  maxStayDays: number | null;
  stayUnit: StayDurationUnit;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  reason: string;
  exceedsPlannedStay: boolean;
  evaluationDetails: DocumentEligibilityResult | null;
}

export interface TravelProfile {
  citizenshipCode: string | null;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: readonly AdditionalTravelDocument[] | null;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
}

export type ValidityAnchor =
  | 'from_arrival'
  | 'beyond_departure'
  | 'beyond_stay'
  | 'beyond_visa_expiration'
  | 'throughout_stay';

export interface ApplicableValidityRequirement {
  layer: 'passport' | 'residence' | 'document';
  targetId: string;
  targetLabel: string;
  requirementText: string;
  minDays: number;
  anchor: ValidityAnchor;
  isSatisfiedByAssumption: boolean;
  assumptionDescription?: string;
  isConfirmedByUser: boolean;
  isDisqualified: boolean;
  disqualificationReason?: string;
}

export interface PassportValidityProfile {
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  expiryDate?: string | null;
  /** User confirmed passport is valid >= 6 months beyond intended departure */
  confirmedBeyondDeparture6m?: boolean | null;
  /** User confirmed passport is valid >= 3 months beyond intended departure */
  confirmedBeyondDeparture3m?: boolean | null;
  /** User confirmed passport is valid >= 3 months beyond intended stay or visa expiration */
  confirmedBeyondStay3m?: boolean | null;
  /** Progressive disclosure: user confirmed at least N days remaining validity from arrival */
  confirmedValidityDays?: number | null;
  /** Progressive disclosure: user indicated passport has fewer than N days remaining */
  maxRemainingValidityDays?: number | null;
  /** Enables progressive disclosure mode */
  progressiveMode?: boolean;
}

export interface ResearchBaselineRecord {
  rawRequirement: string;
  proposedCategory: VisaCategory;
  confidenceStatus: ConfidenceStatus;
  sourceName: string;
  sourceUrl: string;
}

export interface EligibilityResult {
  destinationCode: string;
  category: VisaCategory;
  confidenceStatus: ConfidenceStatus;
  eligibilityBasis: EligibilityBasis;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  warnings: string[];
  ruleId: string | null;
  /** Phase 3: separate citizenship & residence trace for CountryDetailPanel */
  citizenshipResult?: CitizenshipOutcomeSnapshot | null;
  residenceResult?: ResidenceEligibilityResult | null;
  recognizedResidenceCategory?: string | null;
  /** Phase 4: additional travel document evaluation & combination trace */
  documentResult?: DocumentEligibilityResult | null;
  qualifyingDocumentId?: string | null;
  qualifyingDocumentLabel?: string | null;
  requiredCombination?: string | null;
  basisExplanation?: string | null;
  /** Progressive disclosure state & unanswered destination-specific condition prompts */
  eligibilityState?: EligibilityStatusState;
  pendingQuestions?: PendingConditionQuestion[];
  fallbackCategory?: VisaCategory | null;
  potentialCategory?: VisaCategory | null;
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  satisfiedConditions?: string[];
  missingInformation?: string[];
  assumptionDisclosures?: string[];
  /** Structured diagnostic reason when final category resolves to `unknown`. */
  unknownReason?: UnknownReasonCategory;
  unknownExplanation?: string;
  /** Phase 2.3 freshness & provenance telemetry (never overrides confidenceStatus). */
  freshnessStatus?: DataFreshnessStatus;
  lastChangedAt?: string | null;
  provenanceTier?: SourceTier | null;
  hasPendingUpdate?: boolean;
  /**
   * Preserved internally for research/audit when confidenceStatus is partially_verified.
   * Never rendered as confirmed public eligibility.
   */
  researchRecord?: ResearchBaselineRecord;
  /** Phase 4 Combined Eligibility Resolver trace fields */
  appliedBenefitLayer?: AppliedBenefitLayer;
  alternativeQualifyingPathways?: QualifyingPathwaySummary[];
  differenceFromPassportExplanation?: string | null;
  reasonCodes?: CombinedReasonCode[];
  ruleVersions?: CombinedRuleVersions;
  evaluatedAt?: string;
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  stayUnit?: StayDurationUnit;
  combinedResult?: CombinedEligibilityResult;
}

export type ConfidenceDistribution = Record<ConfidenceStatus | 'missing', number>;

export interface EligibilityEvaluationSummary {
  passportCode: string | null;
  activePhase?: EligibilityPhaseMode;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  evaluationDate: string;
  evaluatedAt?: string;
  ruleVersions?: CombinedRuleVersions;
  results: Map<string, EligibilityResult>;
  counts: Record<VisaCategory, number>;
  confidenceDistribution: ConfidenceDistribution;
  /** Count of unique destinations with a finalized, officially verified eligibility category (excludes unknown & more_information_required). */
  confirmedOfficialCount: number;
  residenceModifiedCount?: number;
  documentModifiedCount?: number;
  visaHeldCount?: number;
  moreInfoRequiredCount?: number;
  fromCache: boolean;
  evaluationDurationMs: number;
}
