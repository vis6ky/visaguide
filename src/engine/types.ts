export type VisaCategory =
  | 'visa_free'
  | 'visa_held'
  | 'visa_on_arrival'
  | 'evisa'
  | 'eta'
  | 'more_information_required'
  | 'visa_required'
  | 'unknown';

export type ConfidenceStatus =
  | 'verified_official'
  | 'partially_verified'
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

export type UnknownReasonCategory =
  | 'no_citizenship_selected'
  | 'no_rule_available'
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
  | 'mit_open_dataset';

export interface RuleSourceRef {
  sourceId: string;
  authorityName: string;
  sourceType: RuleSourceType;
  url: string;
  retrievedAt: string;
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
  stayPeriodNotes: string | null;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  lastChangedAt?: string | null;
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
}

export interface SourceRegistryBundle {
  schemaVersion: '1.0';
  generatedAt: string;
  sources: SourceRegistryRecord[];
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
}

export interface PendingRuleUpdate {
  updateId: string;
  passportCode: string;
  destinationCode: string;
  detectedAt: string;
  sourceId: string;
  sourceUrl: string;
  previousCategory: VisaCategory;
  proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
  proposedMaxStayDays: number | null;
  proposedConditions: string[];
  proposedNotes: string | null;
  evidenceSummary: string;
  contentHash: string | null;
  status: 'pending_validation' | 'approved' | 'rejected';
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
}

export type GovernanceAuditAction =
  | 'create'
  | 'update'
  | 'approve'
  | 'reject'
  | 'rollback'
  | 'source_status'
  | 'reverify_request'
  | 'scheduled_check';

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
  summary: string;
}

export interface DatasetGovernanceManifest {
  schemaVersion: '1.0';
  currentVersion: string;
  lastScheduledCheckAt: string | null;
  snapshots: RuleVersionSnapshot[];
  pendingUpdates: PendingRuleUpdate[];
  auditHistory: RuleChangeAuditEntry[];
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
  category: VisaCategory;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  notes: string | null;
}

export interface ResidenceRuleBundle {
  schemaVersion: '1.0';
  generatedAt: string;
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
  | 'unverified'
  | 'missing';

export interface ResidenceEligibilityResult {
  issuingJurisdiction: string;
  permitType: ResidencePermitType | null;
  statusCategory: ResidenceStatusCategory | null;
  expiryDate: string | null;
  status: ResidenceEvaluationStatus;
  category: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  recognizedResidenceCategory: string | null;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  ruleId: string | null;
  reason: string;
  pendingQuestions?: PendingConditionQuestion[];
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

/** Zero-PII representation of a user's additional visa or secondary residence permit. */
export interface AdditionalTravelDocument {
  documentId: string;
  category: AdditionalDocumentCategory;
  issuingJurisdiction: string;
  documentType: string;
  validityStatus: DocumentValidityStatus;
  expiryDate?: string | null;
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
  acceptedIssuingJurisdictions: string[];
  recognizedDocumentCategory: string;
  citizenshipScope: 'all_except_excluded' | 'listed_only';
  applicableCitizenships: string[] | null;
  excludedCitizenships: string[] | null;
  requiredEntryAllowances: DocumentEntryAllowance[] | null;
  requiresPreviouslyUsed: boolean;
  disallowsTransitOnly: boolean;
  requiresPhysicalDocument: boolean;
  minDocumentValidityDays: number | null;
  minDocumentValidityNotes: string | null;
  requiredResidenceJurisdictions: string[] | null;
  category: VisaCategory;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  confidenceStatus: ConfidenceStatus;
  conditions: string[];
  sources: RuleSourceRef[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  lastVerifiedAt: string | null;
  notes: string | null;
}

export interface DocumentRuleBundle {
  schemaVersion: '1.0';
  generatedAt: string;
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
  | 'unverified'
  | 'missing';

export interface SingleDocumentEvaluation {
  documentId: string;
  documentLabel: string;
  category: AdditionalDocumentCategory;
  issuingJurisdiction: string;
  status: DocumentEvaluationStatus;
  visaCategory: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  recognizedDocumentCategory: string | null;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  ruleId: string | null;
  reason: string;
  requiredResidenceJurisdictions?: string[] | null;
  validityWarning?: string | null;
  isDirectIssuingMatch?: boolean;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
}

export interface DocumentEligibilityResult {
  status: DocumentEvaluationStatus;
  category: VisaCategory | null;
  confidenceStatus: ConfidenceStatus;
  qualifyingDocumentId: string | null;
  qualifyingDocumentLabel: string | null;
  recognizedDocumentCategory: string | null;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  sources: RuleSourceRef[];
  lastVerifiedAt: string | null;
  ruleId: string | null;
  reason: string;
  requiredResidenceJurisdictions?: string[] | null;
  validityWarnings?: string[];
  isDirectIssuingMatch?: boolean;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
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

export interface TravelProfile {
  citizenshipCode: string | null;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: readonly AdditionalTravelDocument[] | null;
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
}

export type ConfidenceDistribution = Record<ConfidenceStatus | 'missing', number>;

export interface EligibilityEvaluationSummary {
  passportCode: string | null;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  evaluationDate: string;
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
