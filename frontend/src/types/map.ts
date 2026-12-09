import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import type {
  AdditionalTravelDocument,
  ConfidenceStatus,
  EligibilityResult,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
  VisaCategory as EngineVisaCategory,
} from '@visaguide/shared-types';

export type EligibilityCategory = EngineVisaCategory;

export type ProjectionMode = 'mercator' | 'globe';

export type VisualOverlayMode = 'neutral' | 'engine' | 'visual_test_sample';

export interface TravelProfileSelection {
  citizenshipIso2: string | null;
  passportValidity?: PassportValidityProfile | null;
  residenceIso2: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  purposeOfTravel?: TravelPurposeScope;
  plannedStayDays?: number | null;
}

export interface CountryVisualState {
  countryCode: string;
  category: EligibilityCategory | 'neutral';
  confidenceStatus?: ConfidenceStatus | 'missing';
  maxStayDays?: number | null;
  isTestSample: boolean;
}

export interface HoverInfo {
  country: NormalizedCountryProperties;
  x: number;
  y: number;
  category: EligibilityCategory | 'neutral';
  eligibilityResult?: EligibilityResult | null;
}

export type CategoryCounts = Record<EligibilityCategory, number>;

export interface MapPerformanceSample {
  recolorDurationMs: number;
  updatedFeatureCount: number;
  timestamp: number;
}
