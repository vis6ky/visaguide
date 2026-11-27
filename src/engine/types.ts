export type VisaCategory =
  | 'visa_free'
  | 'visa_on_arrival'
  | 'evisa'
  | 'eta'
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
  | 'passport_and_document'
  | 'residence_and_document'
  | 'combined'
  | 'unknown';

export type RuleSourceType =
  | 'official_gov'
  | 'official_embassy'
  | 'mit_open_dataset';

export interface RuleSourceRef {
  sourceId: string;
  authorityName: string;
  sourceType: RuleSourceType;
  url: string;
  retrievedAt: string;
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

export interface ResidencePermitProfile {
  issuingJurisdiction: string;
  permitType: ResidencePermitType;
  statusCategory?: ResidenceStatusCategory | null;
  /** Optional YYYY-MM-DD expiry date. Permit numbers or personal IDs are never collected. */
  expiryDate?: string | null;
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
  | 'not_qualified'
  | 'expired'
  | 'conflicting'
  | 'partially_verified'
  | 'unverified'
  | 'missing';

export interface ResidenceEligibilityResult {
  issuingJurisdiction: string;
  permitType: ResidencePermitType;
  statusCategory: ResidenceStatusCategory;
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
  entryAllowance: DocumentEntryAllowance;
  previouslyUsed: boolean;
  restrictions?: DocumentRestrictionScope[];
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
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: readonly AdditionalTravelDocument[] | null;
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
  /**
   * Preserved internally for research/audit when confidenceStatus is partially_verified.
   * Never rendered as confirmed public eligibility.
   */
  researchRecord?: ResearchBaselineRecord;
}

export type ConfidenceDistribution = Record<ConfidenceStatus | 'missing', number>;

export interface EligibilityEvaluationSummary {
  passportCode: string | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  evaluationDate: string;
  results: Map<string, EligibilityResult>;
  counts: Record<VisaCategory, number>;
  confidenceDistribution: ConfidenceDistribution;
  residenceModifiedCount?: number;
  documentModifiedCount?: number;
  fromCache: boolean;
  evaluationDurationMs: number;
}
