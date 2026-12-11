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

export type TravelPurposeScope =
  | 'short_term_tourism_visitor'
  | 'short_term_business_visitor'
  | 'airport_transit';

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
  expiryDate?: string | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  confirmedValidityDays?: number | null;
  maxRemainingValidityDays?: number | null;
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

export interface AdditionalTravelDocument {
  documentId: string;
  category: AdditionalDocumentCategory;
  visaSubcategory?: ThirdCountryVisaSubcategory | null;
  issuingJurisdiction: string;
  documentType: string;
  validityStatus: DocumentValidityStatus;
  expiryDate?: string | null;
  documentValidityMode?: 'assume_6_months' | 'custom_expiry';
  entryAllowance?: DocumentEntryAllowance | null;
  previouslyUsed?: boolean | null;
  restrictions?: DocumentRestrictionScope[];
  confirmedValidityDays?: number | null;
  maxRemainingValidityDays?: number | null;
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
  confirmedBeyondDeparture6m?: boolean | null;
  confirmedBeyondDeparture3m?: boolean | null;
  confirmedBeyondStay3m?: boolean | null;
  confirmedValidityDays?: number | null;
  maxRemainingValidityDays?: number | null;
  progressiveMode?: boolean;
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
  citizenshipResult?: CitizenshipOutcomeSnapshot | null;
  residenceResult?: ResidenceEligibilityResult | null;
  recognizedResidenceCategory?: string | null;
  documentResult?: DocumentEligibilityResult | null;
  qualifyingDocumentId?: string | null;
  qualifyingDocumentLabel?: string | null;
  requiredCombination?: string | null;
  basisExplanation?: string | null;
  eligibilityState?: EligibilityStatusState;
  pendingQuestions?: PendingConditionQuestion[];
  fallbackCategory?: VisaCategory | null;
  potentialCategory?: VisaCategory | null;
  applicableValidityRequirements?: ApplicableValidityRequirement[];
  satisfiedConditions?: string[];
  missingInformation?: string[];
  assumptionDisclosures?: string[];
  unknownReason?: UnknownReasonCategory;
  unknownExplanation?: string;
  freshnessStatus?: DataFreshnessStatus;
  lastChangedAt?: string | null;
  provenanceTier?: SourceTier | null;
  hasPendingUpdate?: boolean;
  researchRecord?: ResearchBaselineRecord;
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
  confirmedOfficialCount: number;
  residenceModifiedCount?: number;
  documentModifiedCount?: number;
  visaHeldCount?: number;
  moreInfoRequiredCount?: number;
  fromCache: boolean;
  evaluationDurationMs: number;
}

export interface GlobalSearchCatalogItem {
  countryCode: string;
  iso3: string;
  name: string;
  officialName: string;
  flag: string;
  isSelectablePassport: boolean;
}

export interface GlobalSearchMatch {
  kind: 'destination' | 'passport' | 'eligibility' | 'source';
  id: string;
  title: string;
  subtitle: string;
  countryCode?: string;
  passportCode?: string;
  category?: VisaCategory;
  freshnessStatus?: DataFreshnessStatus;
  sourceUrl?: string;
}
