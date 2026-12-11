import type {
  AdditionalDocumentCategory,
  ConfidenceStatus,
  DataFreshnessStatus,
  DocumentEntryAllowance,
  DocumentRuleRecord,
  PassportRuleRecord,
  ResidencePermitType,
  ResidenceRuleRecord,
  ResidenceStatusCategory,
  RuleSourceRef,
  RuleSourceType,
  SourceTier,
  VisaCategory,
} from './eligibility.js';

export type UpdateCadence = 'daily' | 'weekly' | 'monthly';

export type SourceHealthStatus = 'active' | 'unavailable' | 'rate_limited';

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
  acceptedPermitTypes?: ResidencePermitType[];
  requiredStatusCategories?: ResidenceStatusCategory[] | null;
  recognizedResidenceCategory?: string | null;
  minPermitValidityDays?: number | null;
  minPermitValidityNotes?: string | null;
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

export interface RefreshResult {
  passportCode: string;
  destinationCode: string;
  status:
    | 'unchanged_current'
    | 'update_detected_pending_validation'
    | 'source_unavailable'
    | 'rate_limited'
    | 'no_rule_available';
  checkedAt: string;
  freshnessStatus: DataFreshnessStatus;
  httpStatus?: number | null;
  message: string;
  pendingUpdate?: PendingRuleUpdate | null;
}
