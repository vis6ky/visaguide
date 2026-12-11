import type {
  AdditionalDocumentCategory,
  AdditionalTravelDocument,
  CombinedRuleVersions,
  ConfidenceDistribution,
  DataFreshnessStatus,
  DocumentEntryAllowance,
  DocumentRuleRecord,
  EligibilityEvaluationSummary,
  EligibilityPhaseMode,
  EligibilityResult,
  PassportRuleBundle,
  PassportRuleRecord,
  PassportValidityProfile,
  ResidencePermitProfile,
  ResidencePermitType,
  ResidenceRuleRecord,
  ResidenceStatusCategory,
  RuleSourceType,
  TravelPurposeScope,
  VisaCategory,
} from './eligibility.js';
import type {
  DatasetGovernanceManifest,
  GlobalCoverageDashboard,
  GovernanceLayer,
  ImmutableRuleVersionRecord,
  MonitoringAlert,
  OfficialSourceCategory,
  PendingRuleUpdate,
  RuleChangeAuditEntry,
  ScheduledMonitoringJobReport,
  SchedulerRuntimeStatus,
  SourceHealthStatus,
  SourceRegistryRecord,
  UpdateCadence,
} from './governance.js';
import type { SourceTier } from './eligibility.js';

export interface ApiErrorResponse {
  error: string;
  status?: string;
  message?: string;
}

export interface HealthResponse {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
  datasetVersion: string;
  sourceCount: number;
  sourcesBaselined: number;
  lastScheduledCheckAt: string | null;
  nextScheduledCheckAt: string | null;
  lastSuccessfulRefreshAt: string | null;
  schedulerRuntimeStatus: SchedulerRuntimeStatus;
  lastMonitorReport: ScheduledMonitoringJobReport | null;
}

export interface DestinationCatalogItem {
  countryCode: string;
  iso3: string;
  name: string;
  officialName: string;
  flag: string;
  isSelectablePassport: boolean;
  entityType: 'sovereign' | 'sar' | 'territory' | 'disputed' | 'microstate';
  sovereigntyParent?: string | null;
  geometryType?: 'Polygon' | 'MultiPolygon' | 'Point';
  centroid?: [number, number];
}

export interface DestinationsResponse {
  totalDestinations: number;
  supportedPassports: number;
  datasetVersion: string;
  catalog: DestinationCatalogItem[];
}

export interface EvaluateEligibilityRequest {
  citizenshipCode: string;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
  destinationCodes?: string[];
  phaseMode?: EligibilityPhaseMode;
}

export interface SerializedEligibilityEvaluationSummary {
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
  results: Record<string, EligibilityResult>;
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

export interface EvaluateEligibilityResponse {
  datasetVersion: string;
  latestVerifiedAt: string | null;
  bundleGeneratedAt: string | null;
  freshnessCounts: Record<DataFreshnessStatus, number>;
  staleCount: number;
  pendingByPair: Record<string, PendingRuleUpdate>;
  summary: SerializedEligibilityEvaluationSummary;
}

export interface GlobalDatasetSnapshot {
  summary: EligibilityEvaluationSummary;
  bundle: PassportRuleBundle | null;
  sourcesById: Map<string, SourceRegistryRecord>;
  pendingByPair: Map<string, PendingRuleUpdate>;
  freshnessCounts: Record<DataFreshnessStatus, number>;
  latestVerifiedAt: string | null;
  datasetVersion: string;
  staleCount: number;
}

export interface RuleStateResponse {
  datasetVersion: string;
  layer?: GovernanceLayer;
  rule: PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord | null;
  matchingRules?: Array<PassportRuleRecord | ResidenceRuleRecord | DocumentRuleRecord>;
  pendingUpdate: PendingRuleUpdate | null;
  history: RuleChangeAuditEntry[];
  ruleVersions?: ImmutableRuleVersionRecord[];
}

export interface AdminAuthStatusResponse {
  configured: boolean;
  requiresFirstRunClaim: boolean;
  productionMode: boolean;
  adminSetupDisabled: boolean;
}

export interface AdminSessionResponse {
  token: string;
  actor: string;
  expiresAt: string;
}

export interface GovernanceDashboardResponse {
  manifest: DatasetGovernanceManifest;
  sources: SourceRegistryRecord[];
  overrideCount: number;
  overrides: PassportRuleRecord[];
  residenceOverrideCount?: number;
  residenceOverrides?: ResidenceRuleRecord[];
  documentOverrideCount?: number;
  documentOverrides?: DocumentRuleRecord[];
  dashboard?: GlobalCoverageDashboard;
  alerts?: MonitoringAlert[];
  ruleVersionHistory?: ImmutableRuleVersionRecord[];
}

export interface MonitorRunRequest {
  cadence?: UpdateCadence | 'all';
  limit?: number;
}

export interface SubmitUpdateRequest {
  layer?: GovernanceLayer;
  ruleId?: string | null;
  passportCode?: string | null;
  issuingJurisdiction?: string | null;
  destinationCode: string;
  sourceId: string;
  proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
  proposedMaxStayDays: number | null;
  proposedConditions: string[];
  proposedNotes: string | null;
  evidenceSummary: string;
  initialStatus?: 'detected' | 'pending_validation' | 'pending_review';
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

export interface ImpactPreviewRequest {
  layer?: GovernanceLayer;
  ruleId?: string | null;
  passportCode?: string | null;
  issuingJurisdiction?: string | null;
  destinationCode: string;
  proposedCategory: Exclude<VisaCategory, 'more_information_required' | 'visa_held'>;
  proposedMaxStayDays: number | null;
}

export interface SourceRegisterRequest {
  sourceId: string;
  authorityName: string;
  countryOrJurisdiction: string;
  sourceCategory: OfficialSourceCategory;
  tier: SourceTier;
  sourceType: RuleSourceType;
  url: string;
  sourceLanguage?: string;
  supportedLayers?: GovernanceLayer[];
  associatedDestinations?: string[];
  license?: string;
  updateFrequency?: UpdateCadence;
  knownAccessRestrictions?: string | null;
  verificationNotes?: string | null;
}

export interface SourceStatusRequest {
  status: SourceHealthStatus;
  reason?: string;
}

export interface ReverifyRuleRequest {
  passportCode: string;
  destinationCode: string;
  reason?: string;
}
