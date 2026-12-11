import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe2,
  HelpCircle,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AdditionalTravelDocument,
  AffiliateOfferView,
  AffiliateProductCategory,
  AppliedBenefitLayer,
  ConfidenceStatus,
  DataFreshnessStatus,
  DocumentEligibilityResult,
  DocumentEntryAllowance,
  DocumentRestrictionScope,
  DocumentValidityStatus,
  EligibilityBasis,
  EligibilityResult,
  EligibilityStatusState,
  PassportValidityProfile,
  PendingConditionQuestion,
  RefreshResult,
  ResidenceEligibilityResult,
  ResidencePermitProfile,
  ResidencePermitType,
  ResidenceStatusCategory,
  ThirdCountryVisaSubcategory,
  UnknownReasonCategory,
} from '@visaguide/shared-types';
import {
  computeEligibilityStatusState,
  formatEligibilityStateLabel,
  formatFreshnessLabel,
  formatPermitTypeLabel,
  formatStatusCategoryLabel,
  getFreshnessBadgeClasses,
  getSupportedPermitTypesForJurisdiction,
} from '../utils/eligibilityDisplay';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import type { CountryVisualState } from '../types/map';
import { CATEGORY_META_MAP } from '../lib/map/colorScale';
import {
  VisaguideApiClient,
  apiClient as defaultApiClient,
} from '../services/apiClient';

interface CountryDetailPanelProps {
  country: NormalizedCountryProperties | null;
  visualState: CountryVisualState | null;
  eligibilityResult: EligibilityResult | null;
  citizenshipName: string | null;
  residenceName?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  passportValidity?: PassportValidityProfile | null;
  additionalDocuments?: readonly AdditionalTravelDocument[];
  isRefreshingDestination?: boolean;
  lastRefreshOutcome?: RefreshResult | null;
  apiClient?: VisaguideApiClient;
  onRefreshDestination?: () => void;
  onChangeResidencePermit?: (permit: ResidencePermitProfile | null) => void;
  onChangePassportValidity?: (validity: PassportValidityProfile | null) => void;
  onUpdateAdditionalDocument?: (doc: AdditionalTravelDocument) => void;
  onClose: () => void;
}

const AFFILIATE_CATEGORY_LABELS: Record<AffiliateProductCategory, string> = {
  flights: 'Flights',
  hotels: 'Hotels',
  travel_insurance: 'Travel Insurance',
  esim: 'eSIM',
  airport_transfer: 'Airport Transfers',
  activities: 'Activities & Experiences',
  evisa_service: 'Visa Assistance',
};

const STATUS_CATEGORIES: ResidenceStatusCategory[] = [
  'standard',
  'skilled_professional',
  'golden_long_term',
  'investor_executive',
];

function formatEntityLabel(
  entityType: NormalizedCountryProperties['entityType']
): string {
  switch (entityType) {
    case 'sovereign':
      return 'Sovereign jurisdiction';
    case 'sar':
      return 'Special Administrative Region';
    case 'territory':
      return 'Overseas / Dependent Territory';
    case 'disputed':
      return 'Disputed / Partially Recognized';
    case 'indeterminate':
      return 'Special / Indeterminate Region';
  }
}

function formatConfidenceLabel(status: ConfidenceStatus): string {
  switch (status) {
    case 'verified_official':
      return 'Verified official source';
    case 'partially_verified':
      return 'Partially verified (shown as Unknown)';
    case 'secondary_source_only':
      return 'Secondary reference only (shown as Unknown)';
    case 'unverified':
      return 'Unverified';
    case 'expired':
      return 'Expired (requires re-verification)';
    case 'conflicting':
      return 'Conflicting sources (shown as Unknown)';
  }
}

function formatBasisLabel(basis: EligibilityBasis): string {
  switch (basis) {
    case 'passport_only':
      return 'Passport-only';
    case 'visa_held':
      return 'Valid visa already held';
    case 'residence_only':
      return 'Residence exemption';
    case 'both':
      return 'Citizenship + Residence';
    case 'document_only':
      return 'Other valid visa';
    case 'passport_and_document':
      return 'Citizenship + Other valid visa';
    case 'residence_and_document':
      return 'Residence + Other valid visa';
    case 'combined':
      return 'Combined (Passport + Residence + Visa)';
    case 'unknown':
      return 'Unconfirmed / Unknown';
  }
}

function formatAppliedLayerLabel(layer: AppliedBenefitLayer): string {
  switch (layer) {
    case 'passport':
      return 'Ordinary passport baseline';
    case 'residence':
      return 'Legal residence rule';
    case 'third_country_visa':
      return 'Third-country visa / permit rule';
    case 'multiple':
      return 'Multiple qualifying layers';
    case 'none':
      return 'No qualifying exemption';
  }
}

function getEligibilityStateBadgeClasses(state: EligibilityStatusState): string {
  switch (state) {
    case 'confirmed_eligibility':
      return 'border-emerald-200 bg-emerald-50 text-emerald-900';
    case 'conditional_eligibility':
      return 'border-blue-200 bg-blue-50 text-blue-900';
    case 'more_information_required':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    case 'visa_required':
      return 'border-rose-200 bg-rose-50 text-rose-900';
    case 'no_admission':
      return 'border-red-300 bg-red-100 text-red-950';
    case 'destination_visa_held':
      return 'border-teal-200 bg-teal-50 text-teal-900';
    case 'unknown_unverified':
      return 'border-slate-300 bg-slate-100 text-slate-700';
  }
}

function formatResidenceOutcomeLabel(res: ResidenceEligibilityResult): string {
  if (res.status === 'qualified' && res.category) {
    const meta = CATEGORY_META_MAP[res.category];
    return `${meta.symbol} ${meta.label}`;
  }
  switch (res.status) {
    case 'needs_more_info':
      return 'More information required';
    case 'expired':
      return 'Expired (does not qualify)';
    case 'not_qualified':
      return 'Does not qualify';
    case 'conflicting':
      return 'Conflicting official rules';
    case 'partially_verified':
    case 'secondary_source_only':
    case 'unverified':
      return 'Unverified (not applied)';
    case 'missing':
      return 'No residence exemption';
    default:
      return 'Not applicable';
  }
}

function formatDocumentOutcomeLabel(docRes: DocumentEligibilityResult): string {
  if (docRes.status === 'qualified' && docRes.category) {
    const meta = CATEGORY_META_MAP[docRes.category];
    return `${meta.symbol} ${meta.label}`;
  }
  switch (docRes.status) {
    case 'needs_more_info':
      return 'More information required';
    case 'expired':
      return 'Expired (does not qualify)';
    case 'not_qualified':
      return 'Conditions not met';
    case 'conflicting':
      return 'Conflicting official rules';
    case 'secondary_source_only':
      return 'Secondary reference only (not applied)';
    case 'partially_verified':
    case 'unverified':
      return 'Unverified (not applied)';
    case 'missing':
      return 'No third-country exemption';
    default:
      return 'Not applicable';
  }
}

function getUnknownStatusDetails(
  reason: UnknownReasonCategory | undefined,
  country: NormalizedCountryProperties
): {
  statusLabel: string;
  summary: string;
  researchStatus: string;
} {
  switch (reason) {
    case 'no_rule_available':
    case 'destination_not_covered_by_source':
      return {
        statusLabel: 'No verified rule available',
        summary:
          country.entityType === 'disputed' || country.isDisputed
            ? 'No unambiguous sovereign visa rule exists for this disputed or indeterminate boundary.'
            : 'No verified entry rule is published for this territory or restricted zone.',
        researchStatus:
          country.entityType === 'disputed' || country.isDisputed
            ? 'Jurisdictional governance monitoring is ongoing; direct consular confirmation is required before travel.'
            : 'Territory rule coverage research is ongoing where civilian tourist entry is permitted.',
      };
    case 'secondary_source_only':
      return {
        statusLabel: 'Secondary reference only (needs primary official source)',
        summary:
          'Only secondary or third-party compiled references (e.g., encyclopedia, news, or tour-operator summary) exist; no primary government immigration source is confirmed.',
        researchStatus:
          'Primary government immigration authority verification is required before promoting this corridor.',
      };
    case 'conflicting_rules':
      return {
        statusLabel: 'Conflicting rules detected',
        summary:
          'Official immigration guidance conflicts with baseline or diplomatic reports and cannot be assigned a confirmed category.',
        researchStatus:
          'Research is in progress to reconcile conflicting immigration notices with official port-of-entry authorities.',
      };
    case 'jurisdiction_mismatch':
      return {
        statusLabel: 'Jurisdiction / border control conflict',
        summary:
          'Physical entry requires clearing external border controls managed by an authority separate from local jurisdiction baselines.',
        researchStatus:
          'Border-control verification is ongoing; confirm entry rules directly with all controlling crossing authorities.',
      };
    case 'source_unavailable':
      return {
        statusLabel: 'Official source currently unavailable',
        summary:
          'The official immigration portal or public fee/policy source is suspended, unavailable, or sponsor-gated.',
        researchStatus:
          'Verification is in progress and awaits restoration or authoritative publication from the destination immigration portal.',
      };
    case 'expired_rule':
      return {
        statusLabel: 'Previously verified rule expired',
        summary:
          'The previously verified rule period has ended and requires re-verification before being shown as confirmed.',
        researchStatus:
          'Re-verification against current official government sources is in progress.',
      };
    case 'rule_exists_unverified':
    default:
      return {
        statusLabel: 'Unverified baseline record (needs official confirmation)',
        summary:
          'A preliminary open-dataset baseline record exists, but it has not yet been confirmed against an official government immigration source.',
        researchStatus:
          'Official government source verification is in progress before displaying an actionable eligibility result.',
      };
  }
}

export function CountryDetailPanel({
  country,
  visualState,
  eligibilityResult,
  citizenshipName,
  residenceName = null,
  residencePermit = null,
  passportValidity = null,
  additionalDocuments = [],
  isRefreshingDestination = false,
  lastRefreshOutcome = null,
  apiClient = defaultApiClient,
  onRefreshDestination,
  onChangeResidencePermit,
  onChangePassportValidity,
  onUpdateAdditionalDocument,
  onClose,
}: CountryDetailPanelProps) {
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(() => new Set());
  const [editingSavedDetails, setEditingSavedDetails] = useState(false);
  const [affiliateOffers, setAffiliateOffers] = useState<AffiliateOfferView[]>([]);
  const [affiliateLoading, setAffiliateLoading] = useState(false);
  const [affiliateDisclosureNotice, setAffiliateDisclosureNotice] = useState<string>(
    'Optional third-party travel partner links. Visaguide may earn a commission on qualifying external referrals. Partner offers never affect visa eligibility results.'
  );
  const [affiliateConsentGranted, setAffiliateConsentGranted] = useState(false);

  const selectedCountryCode = country?.countryCode ?? null;

  useEffect(() => {
    let cancelled = false;
    if (
      !selectedCountryCode ||
      selectedCountryCode === 'AQ' ||
      typeof apiClient?.getAffiliateRecommendations !== 'function'
    ) {
      setAffiliateOffers([]);
      setAffiliateLoading(false);
      return;
    }

    setAffiliateLoading(true);
    void apiClient
      .getAffiliateRecommendations({ destinationCode: selectedCountryCode })
      .then((res) => {
        if (cancelled) return;
        setAffiliateOffers(res.recommendations ?? res.offers ?? []);
        if (res.disclosureNotice) {
          setAffiliateDisclosureNotice(res.disclosureNotice);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAffiliateOffers([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAffiliateLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiClient, selectedCountryCode]);

  const profileSignature = useMemo(() => {
    const passKey = passportValidity
      ? `${passportValidity.confirmedBeyondDeparture6m}|${passportValidity.confirmedBeyondDeparture3m}|${passportValidity.confirmedBeyondStay3m}|${passportValidity.confirmedValidityDays}|${passportValidity.maxRemainingValidityDays}|${passportValidity.expiryDate}`
      : '';
    const resKey = residencePermit?.issuingJurisdiction ?? '';
    const docKey = additionalDocuments.map((d) => d.documentId).join(',');
    return `${passKey}|${resKey}|${docKey}`;
  }, [passportValidity, residencePermit?.issuingJurisdiction, additionalDocuments]);

  if (!country) return null;

  const category = eligibilityResult?.category ?? visualState?.category ?? 'neutral';
  const categoryMeta = category !== 'neutral' ? CATEGORY_META_MAP[category] : null;
  const isTestSample = Boolean(visualState?.isTestSample);
  const isVerifiedOfficial =
    eligibilityResult?.confidenceStatus === 'verified_official';
  const citizenshipSnap = eligibilityResult?.citizenshipResult ?? null;
  const residenceSnap = eligibilityResult?.residenceResult ?? null;
  const documentSnap = eligibilityResult?.documentResult ?? null;
  const citizenshipMeta = citizenshipSnap
    ? CATEGORY_META_MAP[citizenshipSnap.category]
    : null;

  const pendingQuestions = eligibilityResult?.pendingQuestions ?? [];
  const eligibilityState: EligibilityStatusState | null = eligibilityResult
    ? (eligibilityResult.eligibilityState ??
      computeEligibilityStatusState(eligibilityResult))
    : null;

  const skipKey = `${country.countryCode}|${profileSignature}`;
  const isSkippedForCountry = skippedKeys.has(skipKey);

  const hasSavedPassportAnswers = Boolean(
    passportValidity &&
      (passportValidity.confirmedBeyondDeparture6m != null ||
        passportValidity.confirmedBeyondDeparture3m != null ||
        passportValidity.confirmedBeyondStay3m != null ||
        passportValidity.confirmedValidityDays != null ||
        passportValidity.maxRemainingValidityDays != null ||
        passportValidity.expiryDate != null)
  );

  const hasSavedResidenceAnswers = Boolean(
    residencePermit &&
      (residencePermit.permitType != null ||
        residencePermit.statusCategory != null ||
        residencePermit.expiryDate != null ||
        residencePermit.confirmedValidityDays != null ||
        residencePermit.maxRemainingValidityDays != null)
  );

  const hasSavedDocumentAnswers = additionalDocuments.some(
    (doc) =>
      doc.visaSubcategory != null ||
      doc.entryAllowance != null ||
      doc.previouslyUsed != null ||
      (doc.restrictions && doc.restrictions.length > 0) ||
      doc.expiryDate != null ||
      doc.confirmedValidityDays != null ||
      doc.maxRemainingValidityDays != null ||
      doc.validityStatus !== 'valid'
  );

  const canEditSavedDetails = Boolean(
    (onChangePassportValidity && hasSavedPassportAnswers) ||
      (onChangeResidencePermit && residencePermit && hasSavedResidenceAnswers) ||
      (onUpdateAdditionalDocument &&
        additionalDocuments.length > 0 &&
        hasSavedDocumentAnswers)
  );

  const handleAnswerQuestion = (
    question: PendingConditionQuestion,
    value: string
  ) => {
    if (question.targetLayer === 'passport') {
      if (!onChangePassportValidity) return;
      const current = passportValidity ?? {};
      if (question.field === 'pass_beyond_departure_6m') {
        onChangePassportValidity({
          ...current,
          confirmedBeyondDeparture6m: value === 'true',
        });
      } else if (question.field === 'pass_beyond_departure_3m') {
        onChangePassportValidity({
          ...current,
          confirmedBeyondDeparture3m: value === 'true',
        });
      } else if (question.field === 'pass_beyond_stay_3m') {
        onChangePassportValidity({
          ...current,
          confirmedBeyondStay3m: value === 'true',
        });
      } else if (question.field === 'pass_min_validity') {
        if (value.startsWith('confirm:')) {
          const days = Number(value.slice('confirm:'.length));
          onChangePassportValidity({
            ...current,
            confirmedValidityDays: Math.max(
              current.confirmedValidityDays ?? 0,
              days
            ),
            maxRemainingValidityDays: null,
          });
        } else if (value.startsWith('below:')) {
          const days = Number(value.slice('below:'.length));
          onChangePassportValidity({
            ...current,
            maxRemainingValidityDays: days,
            confirmedValidityDays: null,
          });
        }
      }
      return;
    }

    if (question.targetLayer === 'residence') {
      if (!onChangeResidencePermit || !residencePermit) return;
      if (question.field === 'res_permit_type') {
        onChangeResidencePermit({
          ...residencePermit,
          permitType: value as ResidencePermitType,
        });
      } else if (question.field === 'res_status_category') {
        onChangeResidencePermit({
          ...residencePermit,
          statusCategory: value as ResidenceStatusCategory,
        });
      } else if (question.field === 'res_min_validity') {
        if (value.startsWith('confirm:')) {
          const days = Number(value.slice('confirm:'.length));
          onChangeResidencePermit({
            ...residencePermit,
            confirmedValidityDays: Math.max(
              residencePermit.confirmedValidityDays ?? 0,
              days
            ),
            maxRemainingValidityDays: null,
          });
        } else if (value.startsWith('below:')) {
          const days = Number(value.slice('below:'.length));
          onChangeResidencePermit({
            ...residencePermit,
            maxRemainingValidityDays: days,
            confirmedValidityDays: null,
          });
        }
      }
      return;
    }

    if (!onUpdateAdditionalDocument) return;
    const targetDoc = additionalDocuments.find(
      (d) => d.documentId === question.targetId
    );
    if (!targetDoc) return;

    if (question.field === 'doc_entry_allowance') {
      onUpdateAdditionalDocument({
        ...targetDoc,
        entryAllowance: value as DocumentEntryAllowance,
      });
    } else if (question.field === 'doc_previously_used') {
      onUpdateAdditionalDocument({
        ...targetDoc,
        previouslyUsed: value === 'true',
      });
    } else if (question.field === 'doc_physical_sticker') {
      onUpdateAdditionalDocument({
        ...targetDoc,
        restrictions: [value as DocumentRestrictionScope],
      });
    } else if (question.field === 'doc_min_validity') {
      if (value.startsWith('confirm:')) {
        const days = Number(value.slice('confirm:'.length));
        onUpdateAdditionalDocument({
          ...targetDoc,
          confirmedValidityDays: Math.max(
            targetDoc.confirmedValidityDays ?? 0,
            days
          ),
          maxRemainingValidityDays: null,
        });
      } else if (value.startsWith('below:')) {
        const days = Number(value.slice('below:'.length));
        onUpdateAdditionalDocument({
          ...targetDoc,
          maxRemainingValidityDays: days,
          confirmedValidityDays: null,
        });
      }
    }
  };

  const handleSetExpiryFromQuestion = (
    question: PendingConditionQuestion,
    expiryDate: string
  ) => {
    const cleanDate = expiryDate.trim() ? expiryDate.trim() : null;
    if (question.targetLayer === 'passport') {
      if (!onChangePassportValidity) return;
      onChangePassportValidity({
        ...(passportValidity ?? {}),
        expiryDate: cleanDate,
        confirmedValidityDays: null,
        maxRemainingValidityDays: null,
      });
      return;
    }
    if (question.targetLayer === 'residence') {
      if (!onChangeResidencePermit || !residencePermit) return;
      onChangeResidencePermit({
        ...residencePermit,
        expiryDate: cleanDate,
        confirmedValidityDays: null,
        maxRemainingValidityDays: null,
      });
      return;
    }
    if (!onUpdateAdditionalDocument) return;
    const targetDoc = additionalDocuments.find(
      (d) => d.documentId === question.targetId
    );
    if (!targetDoc) return;
    onUpdateAdditionalDocument({
      ...targetDoc,
      expiryDate: cleanDate,
      confirmedValidityDays: null,
      maxRemainingValidityDays: null,
    });
  };

  const handleSkipQuestions = () => {
    setSkippedKeys((prev) => {
      const next = new Set(prev);
      next.add(skipKey);
      return next;
    });
  };

  const handleUnskipQuestions = () => {
    setSkippedKeys((prev) => {
      const next = new Set(prev);
      next.delete(skipKey);
      return next;
    });
  };

  return (
    <aside
      aria-label={`Details for ${country.name}`}
      className="pointer-events-auto fixed inset-x-0 bottom-0 z-40 flex max-h-[72dvh] flex-col rounded-t-2xl border border-slate-200/90 bg-white/98 text-slate-900 shadow-2xl shadow-slate-950/30 backdrop-blur-md md:inset-x-auto md:top-4 md:right-4 md:bottom-4 md:max-h-none md:w-[400px] md:rounded-xl"
    >
      <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl leading-none" aria-hidden="true">
              {country.flag}
            </span>
            <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {country.name}
            </h2>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {country.officialName}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <span className="font-mono font-medium text-slate-800 tabular-nums">
              {country.countryCode}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-500 tabular-nums">
              {country.iso3}
            </span>
            <span aria-hidden="true">·</span>
            <span>{country.region}</span>
            <span aria-hidden="true">·</span>
            <span>{formatEntityLabel(country.entityType)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close country details"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 md:min-h-[36px] md:min-w-[36px]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Final Eligibility Status Card */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Final Eligibility
            </span>
            {categoryMeta ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: categoryMeta.color }}
                  aria-hidden="true"
                />
                {categoryMeta.symbol} {categoryMeta.label}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-500"
                  aria-hidden="true"
                />
                Neutral / Unselected
              </span>
            )}
          </div>

          {isTestSample ? (
            <div className="mt-2.5 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <p>
                <strong>Visual Test Mode active:</strong> Synthetic test color
                for rendering check only — not real visa eligibility.
              </p>
            </div>
          ) : eligibilityResult && citizenshipName ? (
            <div className="mt-2.5 space-y-2 text-xs">
              {eligibilityState && (
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Eligibility state</span>
                  <span
                    className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${getEligibilityStateBadgeClasses(
                      eligibilityState
                    )}`}
                  >
                    {formatEligibilityStateLabel(eligibilityState)}
                  </span>
                </div>
              )}

              {eligibilityResult.category === 'more_information_required' && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 text-amber-600"
                      aria-hidden="true"
                    />
                    <span>More Information Required</span>
                  </div>
                  <p className="mt-1 leading-relaxed text-amber-900/90">
                    An eligibility benefit may exist (potential:{' '}
                    <strong>
                      {eligibilityResult.potentialCategory
                        ? CATEGORY_META_MAP[eligibilityResult.potentialCategory]?.label ??
                          eligibilityResult.potentialCategory.replace(/_/g, ' ')
                        : 'exempt'}
                    </strong>
                    ), but official destination rules require confirming additional conditions or document validity before travel.
                  </p>
                  {eligibilityResult.fallbackCategory && (
                    <p className="mt-1 text-[11px] text-amber-800">
                      Safe fallback if conditions are not met:{' '}
                      <span className="font-semibold">
                        {CATEGORY_META_MAP[eligibilityResult.fallbackCategory]?.label ??
                          eligibilityResult.fallbackCategory}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {eligibilityResult.category === 'unknown' && (() => {
                const unknownInfo = getUnknownStatusDetails(
                  eligibilityResult.unknownReason,
                  country
                );
                const candidateMeta = eligibilityResult.researchRecord
                  ? CATEGORY_META_MAP[eligibilityResult.researchRecord.proposedCategory]
                  : null;
                return (
                  <div className="space-y-2">
                    <div
                      aria-label="Unknown eligibility explanation"
                      className="rounded-md border border-slate-300 bg-white p-2.5 text-xs text-slate-800"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <HelpCircle
                          className="h-4 w-4 shrink-0 text-slate-600"
                          aria-hidden="true"
                        />
                        <span>Eligibility Not Yet Officially Verified</span>
                      </div>
                      <p className="mt-1 font-medium text-slate-800">
                        Status: {unknownInfo.statusLabel}
                      </p>
                      <p className="mt-1 leading-relaxed text-slate-600">
                        {eligibilityResult.unknownExplanation ?? unknownInfo.summary}
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                        <strong>Research status:</strong> {unknownInfo.researchStatus}
                      </p>
                      <p className="mt-2 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-800">
                        Unknown does NOT mean visa required — verify directly with an official embassy or immigration authority rather than assuming either entry exemption or visa refusal.
                      </p>
                    </div>

                    {eligibilityResult.researchRecord && (
                      <div
                        aria-label="Unverified Tier 3 research candidate"
                        className="rounded-md border border-dashed border-slate-300 bg-slate-50/80 p-2.5 text-[11px] text-slate-700"
                      >
                        <div className="font-semibold text-slate-800">
                          Unverified Tier 3 Research Baseline Candidate (Not Official — Cannot Authorize Entry)
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-slate-600">
                          <span>Candidate classification</span>
                          <span className="font-medium text-slate-800">
                            {candidateMeta?.label ?? eligibilityResult.researchRecord.rawRequirement}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-slate-500">
                          <span>Source</span>
                          <span className="truncate text-right">
                            {eligibilityResult.researchRecord.sourceName}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {eligibilityResult.category === 'visa_held' &&
                eligibilityResult.basisExplanation && (
                  <p className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-2 font-medium text-teal-900">
                    {eligibilityResult.basisExplanation}
                  </p>
                )}

              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Eligibility basis</span>
                <span className="text-right font-semibold text-slate-900">
                  {formatBasisLabel(eligibilityResult.eligibilityBasis)}
                </span>
              </div>

              {eligibilityResult.appliedBenefitLayer && (
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Applied pathway</span>
                  <span className="text-right font-medium text-slate-800">
                    {formatAppliedLayerLabel(eligibilityResult.appliedBenefitLayer)}
                  </span>
                </div>
              )}

              {eligibilityResult.qualifyingDocumentLabel && (
                <div className="flex items-start justify-between gap-2 text-slate-600">
                  <span className="shrink-0">Qualifying visa</span>
                  <span className="text-right font-medium text-blue-800">
                    {eligibilityResult.qualifyingDocumentLabel}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Verification status</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    isVerifiedOfficial ? 'text-emerald-700' : 'text-slate-700'
                  }`}
                >
                  {isVerifiedOfficial && (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {formatConfidenceLabel(eligibilityResult.confidenceStatus)}
                </span>
              </div>

              {isVerifiedOfficial && (
                <>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Maximum stay</span>
                    <span className="font-mono font-medium text-slate-900 tabular-nums">
                      {eligibilityResult.maxStayDays !== null
                        ? `${eligibilityResult.maxStayDays} days`
                        : 'Unrestricted / per status'}
                    </span>
                  </div>
                  {eligibilityResult.stayPeriodNotes &&
                    eligibilityResult.stayPeriodNotes !==
                      eligibilityResult.basisExplanation && (
                      <p className="pt-1 leading-relaxed text-slate-600">
                        {eligibilityResult.stayPeriodNotes}
                      </p>
                    )}
                </>
              )}
            </div>
          ) : citizenshipName && country.countryCode === 'AQ' ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Antarctica is governed by the Antarctic Treaty System rather than
              a national visa regime and is excluded from passport eligibility
              counters.
            </p>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              No citizenship selected yet. Select a passport in the Travel
              Profile panel to evaluate verified passport entry eligibility.
            </p>
          )}
        </div>

        {/* Progressive Contextual Questions (only shown when destination needs missing info) */}
        {!isTestSample &&
          eligibilityResult &&
          citizenshipName &&
          pendingQuestions.length > 0 && (
            <section
              aria-label="Destination eligibility questions"
              className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-900"
            >
              {isSkippedForCountry ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-amber-900">
                    Condition check skipped — showing safe fallback eligibility.
                  </span>
                  <button
                    type="button"
                    onClick={handleUnskipQuestions}
                    className="shrink-0 font-semibold text-blue-700 hover:underline"
                  >
                    Answer conditions
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-950">
                      <HelpCircle
                        className="h-4 w-4 shrink-0 text-amber-700"
                        aria-hidden="true"
                      />
                      <span>
                        {pendingQuestions.length === 1
                          ? 'Additional detail needed'
                          : `${pendingQuestions.length} additional details needed`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleSkipQuestions}
                      className="shrink-0 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Skip for now
                    </button>
                  </div>

                  <p className="text-[11px] leading-snug text-amber-900/90">
                    {country.name} may qualify for{' '}
                    <strong>
                      {pendingQuestions[0].potentialCategory.replace(/_/g, ' ')}
                    </strong>{' '}
                    entry depending on the condition below. Answers are saved to
                    your profile and reused across all countries.
                  </p>

                  <div className="space-y-2.5">
                    {pendingQuestions.map((question) => (
                      <div
                        key={question.questionId}
                        className="space-y-2 rounded-md border border-amber-200/90 bg-white p-2.5"
                      >
                        <p className="font-semibold text-slate-900">
                          {question.prompt}
                        </p>
                        <p className="text-[11px] leading-relaxed text-slate-600">
                          Why asked: {question.explanation}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {question.options.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                handleAnswerQuestion(question, opt.value)
                              }
                              className="min-h-[32px] rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-blue-600 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        {question.allowExpiryDateInput && (
                          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                            <label
                              htmlFor={`question-expiry-${question.questionId}`}
                              className="text-[11px] text-slate-600"
                            >
                              Or enter expiry date:
                            </label>
                            <input
                              id={`question-expiry-${question.questionId}`}
                              type="date"
                              aria-label={`${question.targetLabel} expiry date`}
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleSetExpiryFromQuestion(
                                    question,
                                    e.target.value
                                  );
                                }
                              }}
                              className="min-h-[30px] rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

        {/* Citizenship vs. Residence vs. Additional Documents Breakdown */}
        {!isTestSample && eligibilityResult && citizenshipName && (
          <div
            aria-label="Citizenship and residence evaluation breakdown"
            className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Evaluation Breakdown
              </h3>
              {canEditSavedDetails && (
                <button
                  type="button"
                  aria-expanded={editingSavedDetails}
                  onClick={() => setEditingSavedDetails((prev) => !prev)}
                  className="text-[11px] font-medium text-blue-700 hover:underline"
                >
                  {editingSavedDetails ? 'Done editing' : 'Edit saved details'}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Citizenship ({citizenshipName})</span>
              {citizenshipMeta ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                  <span
                    className="inline-block h-2 w-2 rounded-sm"
                    style={{ backgroundColor: citizenshipMeta.color }}
                    aria-hidden="true"
                  />
                  {citizenshipMeta.label}
                </span>
              ) : (
                <span className="font-medium text-slate-700">Unknown</span>
              )}
            </div>

            {residenceSnap && (
              <>
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>
                    Residence (
                    {residenceName ?? residenceSnap.issuingJurisdiction})
                  </span>
                  <span
                    className={`font-medium ${
                      residenceSnap.status === 'qualified'
                        ? 'text-emerald-700'
                        : residenceSnap.status === 'needs_more_info' ||
                            residenceSnap.status === 'expired' ||
                            residenceSnap.status === 'conflicting'
                          ? 'text-amber-800'
                          : 'text-slate-700'
                    }`}
                  >
                    {formatResidenceOutcomeLabel(residenceSnap)}
                  </span>
                </div>

                {residenceSnap.recognizedResidenceCategory && (
                  <div className="flex items-start justify-between gap-3 text-slate-600">
                    <span className="shrink-0">Recognized category</span>
                    <span className="text-right font-medium text-slate-900">
                      {residenceSnap.recognizedResidenceCategory}
                    </span>
                  </div>
                )}

                {residenceSnap.status !== 'missing' && (
                  <div className="flex items-start justify-between gap-3 text-slate-600">
                    <span className="shrink-0">Permit validity</span>
                    <span className="text-right font-medium text-slate-800">
                      {residencePermit?.expiryDate
                        ? `User-provided expiry (${residencePermit.expiryDate})`
                        : residencePermit?.confirmedValidityDays != null
                          ? `Confirmed by user (>=${residencePermit.confirmedValidityDays} days)`
                          : residencePermit?.maxRemainingValidityDays != null
                            ? `Confirmed by user (<${residencePermit.maxRemainingValidityDays + 1} days)`
                            : residenceSnap.usedGlobalSixMonthAssumption
                              ? 'Assumed valid (global 6-month assumption)'
                              : 'Confirmation required for this destination'}
                    </span>
                  </div>
                )}
              </>
            )}

            {documentSnap && (
              <div className="space-y-1.5 border-t border-slate-100 pt-2">
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Third-Country Visa / Permit</span>
                  <span
                    className={`font-medium ${
                      documentSnap.status === 'qualified'
                        ? 'text-blue-700'
                        : documentSnap.status === 'needs_more_info' ||
                            documentSnap.status === 'expired' ||
                            documentSnap.status === 'conflicting'
                          ? 'text-amber-800'
                          : 'text-slate-700'
                    }`}
                  >
                    {formatDocumentOutcomeLabel(documentSnap)}
                  </span>
                </div>

                {documentSnap.recognizedDocumentCategory && (
                  <div className="flex items-start justify-between gap-3 text-slate-600">
                    <span className="shrink-0">Recognized credential</span>
                    <span className="text-right font-medium text-slate-900">
                      {documentSnap.recognizedDocumentCategory}
                    </span>
                  </div>
                )}

                {documentSnap.status !== 'missing' && (
                  <div className="flex items-start justify-between gap-3 text-slate-600">
                    <span className="shrink-0">Document validity</span>
                    <span className="text-right font-medium text-slate-800">
                      {documentSnap.usedUserProvidedValidity
                        ? 'User-provided expiry / confirmation'
                        : documentSnap.usedGlobalSixMonthAssumption
                          ? 'Assumed valid (global 6-month assumption)'
                          : 'Destination validity rules apply'}
                    </span>
                  </div>
                )}

                {documentSnap.evaluatedDocuments.map((ev) => (
                  <div
                    key={ev.documentId}
                    className="flex items-start justify-between gap-2 text-[11px] text-slate-500"
                  >
                    <span className="truncate">{ev.documentLabel}</span>
                    <span className="shrink-0 font-medium text-slate-700">
                      {ev.status === 'qualified' && ev.visaCategory
                        ? CATEGORY_META_MAP[ev.visaCategory].shortLabel
                        : ev.status === 'needs_more_info'
                          ? 'More info needed'
                          : ev.status === 'expired'
                            ? 'Expired'
                            : ev.status === 'not_qualified'
                              ? 'Conditions not met'
                              : ev.status === 'conflicting'
                                ? 'Conflicting'
                                : ev.status === 'secondary_source_only'
                                  ? 'Secondary ref only'
                                  : ev.status === 'partially_verified' ||
                                      ev.status === 'unverified'
                                    ? 'Unverified'
                                    : 'No exemption'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Collapsible Editor for Saved Conditional Answers */}
            {editingSavedDetails && canEditSavedDetails && (
              <div
                aria-label="Edit saved conditional details"
                className="space-y-3 border-t border-slate-200 pt-2.5"
              >
                {passportValidity &&
                  onChangePassportValidity &&
                  hasSavedPassportAnswers && (
                    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                      <div className="flex items-center justify-between">
                        <div className="text-[11px] font-semibold text-slate-800">
                          Saved Passport Validity ({citizenshipName ?? 'Passport'})
                        </div>
                        <button
                          type="button"
                          onClick={() => onChangePassportValidity(null)}
                          className="text-[10px] text-rose-600 hover:underline"
                        >
                          Reset passport answers
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="edit-pass-beyond-6m"
                            className="mb-1 block text-[11px] text-slate-600"
                          >
                            &gt;6 mo. beyond dep.
                          </label>
                          <select
                            id="edit-pass-beyond-6m"
                            value={
                              passportValidity.confirmedBeyondDeparture6m === true
                                ? 'true'
                                : passportValidity.confirmedBeyondDeparture6m === false
                                  ? 'false'
                                  : ''
                            }
                            onChange={(e) =>
                              onChangePassportValidity({
                                ...passportValidity,
                                confirmedBeyondDeparture6m:
                                  e.target.value === ''
                                    ? null
                                    : e.target.value === 'true',
                              })
                            }
                            className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                          >
                            <option value="">Not confirmed</option>
                            <option value="true">Yes (&gt;6 months)</option>
                            <option value="false">No (&lt;6 months)</option>
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="edit-pass-beyond-3m"
                            className="mb-1 block text-[11px] text-slate-600"
                          >
                            &gt;3 mo. beyond stay/dep.
                          </label>
                          <select
                            id="edit-pass-beyond-3m"
                            value={
                              passportValidity.confirmedBeyondDeparture3m === true ||
                              passportValidity.confirmedBeyondStay3m === true
                                ? 'true'
                                : passportValidity.confirmedBeyondDeparture3m === false ||
                                    passportValidity.confirmedBeyondStay3m === false
                                  ? 'false'
                                  : ''
                            }
                            onChange={(e) => {
                              const val =
                                e.target.value === ''
                                  ? null
                                  : e.target.value === 'true';
                              onChangePassportValidity({
                                ...passportValidity,
                                confirmedBeyondDeparture3m: val,
                                confirmedBeyondStay3m: val,
                              });
                            }}
                            className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                          >
                            <option value="">Not confirmed</option>
                            <option value="true">Yes (&gt;3 months)</option>
                            <option value="false">No (&lt;3 months)</option>
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="edit-pass-expiry"
                          className="text-[11px] text-slate-600"
                        >
                          Passport Expiry (opt.)
                        </label>
                        <input
                          id="edit-pass-expiry"
                          type="date"
                          value={passportValidity.expiryDate ?? ''}
                          onChange={(e) =>
                            onChangePassportValidity({
                              ...passportValidity,
                              expiryDate: e.target.value ? e.target.value : null,
                              confirmedValidityDays: null,
                              maxRemainingValidityDays: null,
                            })
                          }
                          className="min-h-[30px] rounded border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                {residencePermit &&
                  onChangeResidencePermit &&
                  hasSavedResidenceAnswers && (
                    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[11px] font-semibold text-slate-800">
                        Saved Residence Details (
                        {residenceName ?? residencePermit.issuingJurisdiction})
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="edit-res-permit-type"
                            className="mb-1 block text-[11px] text-slate-600"
                          >
                            Permit Type
                          </label>
                          <select
                            id="edit-res-permit-type"
                            value={residencePermit.permitType ?? ''}
                            onChange={(e) =>
                              onChangeResidencePermit({
                                ...residencePermit,
                                permitType: e.target.value
                                  ? (e.target.value as ResidencePermitType)
                                  : null,
                              })
                            }
                            className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                          >
                            <option value="">Not specified</option>
                            {getSupportedPermitTypesForJurisdiction(
                              residencePermit.issuingJurisdiction
                            ).map((t) => (
                              <option key={t} value={t}>
                                {formatPermitTypeLabel(t)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="edit-res-status-cat"
                            className="mb-1 block text-[11px] text-slate-600"
                          >
                            Status Category
                          </label>
                          <select
                            id="edit-res-status-cat"
                            value={residencePermit.statusCategory ?? ''}
                            onChange={(e) =>
                              onChangeResidencePermit({
                                ...residencePermit,
                                statusCategory: e.target.value
                                  ? (e.target.value as ResidenceStatusCategory)
                                  : null,
                              })
                            }
                            className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                          >
                            <option value="">Not specified</option>
                            {STATUS_CATEGORIES.map((s) => (
                              <option key={s} value={s}>
                                {formatStatusCategoryLabel(s)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="edit-res-expiry"
                          className="text-[11px] text-slate-600"
                        >
                          Permit Expiry (opt.)
                        </label>
                        <input
                          id="edit-res-expiry"
                          type="date"
                          value={residencePermit.expiryDate ?? ''}
                          onChange={(e) =>
                            onChangeResidencePermit({
                              ...residencePermit,
                              expiryDate: e.target.value ? e.target.value : null,
                              confirmedValidityDays: null,
                              maxRemainingValidityDays: null,
                            })
                          }
                          className="min-h-[30px] rounded border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                {onUpdateAdditionalDocument &&
                  additionalDocuments
                    .filter(
                      (d) =>
                        d.visaSubcategory != null ||
                        d.entryAllowance != null ||
                        d.previouslyUsed != null ||
                        (d.restrictions && d.restrictions.length > 0) ||
                        d.expiryDate != null ||
                        d.confirmedValidityDays != null ||
                        d.maxRemainingValidityDays != null ||
                        d.validityStatus !== 'valid'
                    )
                    .map((doc) => (
                      <div
                        key={doc.documentId}
                        className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5"
                      >
                        <div className="text-[11px] font-semibold text-slate-800">
                          Saved Details: {doc.documentType}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="col-span-2">
                            <label
                              htmlFor={`edit-doc-subcategory-${doc.documentId}`}
                              className="mb-1 block text-[11px] text-slate-600"
                            >
                              Visa / Permit Category
                            </label>
                            <select
                              id={`edit-doc-subcategory-${doc.documentId}`}
                              value={doc.visaSubcategory ?? ''}
                              onChange={(e) =>
                                onUpdateAdditionalDocument({
                                  ...doc,
                                  visaSubcategory: e.target.value
                                    ? (e.target.value as ThirdCountryVisaSubcategory)
                                    : null,
                                })
                              }
                              className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                            >
                              <option value="">Any / Not specified</option>
                              <option value="tourist_visa">Tourist visa</option>
                              <option value="business_visa">Business visa</option>
                              <option value="multiple_entry_visa">Multiple-entry visa</option>
                              <option value="residence_permit">Residence permit</option>
                              <option value="other_recognized_document">Other recognized document</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-doc-entries-${doc.documentId}`}
                              className="mb-1 block text-[11px] text-slate-600"
                            >
                              Entries
                            </label>
                            <select
                              id={`edit-doc-entries-${doc.documentId}`}
                              value={doc.entryAllowance ?? ''}
                              onChange={(e) =>
                                onUpdateAdditionalDocument({
                                  ...doc,
                                  entryAllowance: e.target.value
                                    ? (e.target.value as DocumentEntryAllowance)
                                    : null,
                                })
                              }
                              className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                            >
                              <option value="">Not specified</option>
                              <option value="multiple">Multiple-entry</option>
                              <option value="double">Double-entry</option>
                              <option value="single">Single-entry</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-doc-used-${doc.documentId}`}
                              className="mb-1 block text-[11px] text-slate-600"
                            >
                              Prior use
                            </label>
                            <select
                              id={`edit-doc-used-${doc.documentId}`}
                              value={
                                doc.previouslyUsed === true
                                  ? 'true'
                                  : doc.previouslyUsed === false
                                    ? 'false'
                                    : ''
                              }
                              onChange={(e) =>
                                onUpdateAdditionalDocument({
                                  ...doc,
                                  previouslyUsed:
                                    e.target.value === ''
                                      ? null
                                      : e.target.value === 'true',
                                })
                              }
                              className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                            >
                              <option value="">Not specified</option>
                              <option value="true">Previously used</option>
                              <option value="false">Not yet used</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-doc-class-${doc.documentId}`}
                              className="mb-1 block text-[11px] text-slate-600"
                            >
                              Format / Class
                            </label>
                            <select
                              id={`edit-doc-class-${doc.documentId}`}
                              value={doc.restrictions?.[0] ?? ''}
                              onChange={(e) =>
                                onUpdateAdditionalDocument({
                                  ...doc,
                                  restrictions: e.target.value
                                    ? [
                                        e.target
                                          .value as DocumentRestrictionScope,
                                      ]
                                    : [],
                                })
                              }
                              className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                            >
                              <option value="">Not specified</option>
                              <option value="physical_sticker_or_card_required">
                                Physical sticker / card
                              </option>
                              <option value="electronic_evisa_only">
                                Electronic / e-Visa only
                              </option>
                              <option value="transit_only">Transit only</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-doc-status-${doc.documentId}`}
                              className="mb-1 block text-[11px] text-slate-600"
                            >
                              Validity
                            </label>
                            <select
                              id={`edit-doc-status-${doc.documentId}`}
                              value={doc.validityStatus}
                              onChange={(e) =>
                                onUpdateAdditionalDocument({
                                  ...doc,
                                  validityStatus: e.target
                                    .value as DocumentValidityStatus,
                                })
                              }
                              className="min-h-[30px] w-full rounded border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900"
                            >
                              <option value="valid">Valid</option>
                              <option value="expired">Expired</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`edit-doc-expiry-${doc.documentId}`}
                            className="text-[11px] text-slate-600"
                          >
                            Expiry (opt.)
                          </label>
                          <input
                            id={`edit-doc-expiry-${doc.documentId}`}
                            type="date"
                            value={doc.expiryDate ?? ''}
                            onChange={(e) =>
                              onUpdateAdditionalDocument({
                                ...doc,
                                expiryDate: e.target.value
                                  ? e.target.value
                                  : null,
                                confirmedValidityDays: null,
                                maxRemainingValidityDays: null,
                              })
                            }
                            className="min-h-[30px] rounded border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900"
                          />
                        </div>
                      </div>
                    ))}
              </div>
            )}

            {eligibilityResult.requiredCombination && (
              <div className="flex items-start justify-between gap-3 border-t border-slate-100 pt-2 text-slate-600">
                <span className="shrink-0">Required combination</span>
                <span className="text-right font-medium text-slate-900">
                  {eligibilityResult.requiredCombination}
                </span>
              </div>
            )}

            {eligibilityResult.differenceFromPassportExplanation && (
              <div
                aria-label="Passport comparison explanation"
                className="rounded-md border border-blue-200/80 bg-blue-50/70 px-2.5 py-2 text-[11px] leading-relaxed text-blue-950"
              >
                <span className="font-semibold">Compared to passport-only: </span>
                {eligibilityResult.differenceFromPassportExplanation}
              </div>
            )}

            {eligibilityResult.alternativeQualifyingPathways &&
              eligibilityResult.alternativeQualifyingPathways.length > 1 && (
                <div
                  aria-label="Qualifying entry pathways"
                  className="space-y-1.5 border-t border-slate-100 pt-2"
                >
                  <div className="text-[11px] font-semibold text-slate-700">
                    Qualifying Entry Pathways ({eligibilityResult.alternativeQualifyingPathways.length})
                  </div>
                  <ul className="space-y-1">
                    {eligibilityResult.alternativeQualifyingPathways.map((pathway, idx) => (
                      <li
                        key={`${pathway.layer}-${pathway.ruleId ?? idx}`}
                        className="flex items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50/70 px-2 py-1 text-[11px]"
                      >
                        <span className="min-w-0 truncate text-slate-700">
                          {pathway.recognizedCategory}
                        </span>
                        <span className="shrink-0 font-medium text-slate-900">
                          {CATEGORY_META_MAP[pathway.category]?.shortLabel ?? pathway.category}
                          {pathway.maxStayDays !== null ? ` · ${pathway.maxStayDays}d` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            {eligibilityResult.category !== 'visa_held' &&
              (eligibilityResult.basisExplanation ||
                residenceSnap?.reason ||
                documentSnap?.reason) && (
                <p className="rounded-md bg-slate-50 px-2.5 py-2 leading-relaxed text-slate-700">
                  {eligibilityResult.basisExplanation ??
                    documentSnap?.reason ??
                    residenceSnap?.reason}
                </p>
              )}

            {eligibilityResult.ruleVersions && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 font-mono text-[10px] text-slate-400">
                <span>Resolver: {eligibilityResult.ruleVersions.resolverVersion}</span>
                <span>
                  Rules:{' '}
                  {[
                    eligibilityResult.ruleVersions.passportDatasetVersion,
                    eligibilityResult.ruleVersions.residenceDatasetVersion,
                    eligibilityResult.ruleVersions.documentDatasetVersion,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Validity Requirements & Assumptions */}
        {!isTestSample &&
          eligibilityResult &&
          eligibilityResult.applicableValidityRequirements &&
          eligibilityResult.applicableValidityRequirements.length > 0 && (
            <section
              aria-label="Validity requirements and assumptions"
              className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs"
            >
              <h3 className="text-xs font-semibold text-slate-800">
                Document Validity Requirements
              </h3>

              {eligibilityResult.applicableValidityRequirements.some(
                (r) => r.isSatisfiedByAssumption
              ) && (
                <div
                  role="note"
                  aria-label="Document validity assumption disclosure"
                  className="rounded-md border border-sky-200 bg-sky-50/90 p-2.5 text-[11px] leading-relaxed text-sky-950"
                >
                  <div className="flex items-start gap-1.5">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                    <p>
                      <strong>Validity Assumption:</strong> Document validity assumed to be at least six months beyond your planned return date. Actual document expiry has not been verified.
                    </p>
                  </div>
                </div>
              )}

              <ul className="space-y-2">
                {eligibilityResult.applicableValidityRequirements.map(
                  (req, idx) => {
                    const badgeLabel = req.isDisqualified
                      ? 'Not met'
                      : req.isConfirmedByUser
                        ? 'Confirmed by user'
                        : req.isSatisfiedByAssumption
                          ? 'Assumed (6 months)'
                          : 'Verification required';
                    const badgeClasses = req.isDisqualified
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : req.isConfirmedByUser
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : req.isSatisfiedByAssumption
                          ? 'border-sky-200 bg-sky-50 text-sky-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900';

                    return (
                      <li
                        key={`${req.targetId}-${idx}`}
                        className="rounded-md border border-slate-100 bg-slate-50/80 p-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            {req.targetLabel}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClasses}`}
                          >
                            {badgeLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                          {req.requirementText}
                        </p>
                        {req.assumptionDescription && (
                          <p className="mt-0.5 text-[10px] text-sky-700">
                            {req.assumptionDescription}
                          </p>
                        )}
                        {req.disqualificationReason && (
                          <p className="mt-0.5 text-[10px] text-rose-700">
                            {req.disqualificationReason}
                          </p>
                        )}
                      </li>
                    );
                  }
                )}
              </ul>
            </section>
          )}

        {/* Warnings for partially verified / unverified / expired / conflicting */}
        {eligibilityResult && eligibilityResult.warnings.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">
                  Verification Notice
                </p>
                {eligibilityResult.warnings.map((warning, i) => (
                  <p key={i} className="leading-relaxed text-slate-600">
                    {warning}
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Conditions (Verified Official only) */}
        {isVerifiedOfficial && eligibilityResult.conditions.length > 0 && (
          <div className="space-y-2 border-t border-slate-200/80 pt-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Entry Conditions & Restrictions
            </h3>
            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
              {eligibilityResult.conditions.map((cond, idx) => (
                <li key={idx}>{cond}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Official Sources, Data Freshness & Manual Refresh */}
        {eligibilityResult && (
          <div className="space-y-2.5 border-t border-slate-200/80 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Sources & Freshness
              </h3>
              {(() => {
                const freshness: DataFreshnessStatus =
                  lastRefreshOutcome?.freshnessStatus ??
                  eligibilityResult.freshnessStatus ??
                  (eligibilityResult.confidenceStatus === 'verified_official'
                    ? 'recently_verified'
                    : 'unverified');
                return (
                  <span
                    aria-label="Data freshness status"
                    className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${getFreshnessBadgeClasses(freshness)}`}
                  >
                    {formatFreshnessLabel(freshness)}
                  </span>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
                <span>
                  Verified: {eligibilityResult.lastVerifiedAt ?? 'Not yet verified'}
                </span>
                {eligibilityResult.lastChangedAt && (
                  <span>Changed: {eligibilityResult.lastChangedAt}</span>
                )}
                {eligibilityResult.provenanceTier && (
                  <span>Tier {eligibilityResult.provenanceTier}</span>
                )}
              </div>
              {onRefreshDestination && (
                <button
                  type="button"
                  onClick={onRefreshDestination}
                  disabled={isRefreshingDestination}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isRefreshingDestination ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin text-blue-600" aria-hidden="true" />
                      Checking official source...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3 w-3 text-slate-600" aria-hidden="true" />
                      Check latest information
                    </>
                  )}
                </button>
              )}
            </div>

            {lastRefreshOutcome && (
              <div
                role="status"
                className={`rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${
                  lastRefreshOutcome.status === 'update_detected_pending_validation'
                    ? 'border-blue-200 bg-blue-50 text-blue-900'
                    : lastRefreshOutcome.status === 'source_unavailable'
                      ? 'border-rose-200 bg-rose-50 text-rose-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {lastRefreshOutcome.message}
              </div>
            )}

            {eligibilityResult.sources.length > 0 && (
              <ul className="space-y-1.5">
                {eligibilityResult.sources.map((src) => {
                  const isSafeHttps = src.url.startsWith('https://');
                  return (
                    <li
                      key={src.sourceId}
                      className="rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-xs"
                    >
                      <div className="font-medium text-slate-800">
                        {src.authorityName}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>
                          {src.sourceType === 'official_gov'
                            ? 'Tier 1 · Official government portal'
                            : src.sourceType === 'official_embassy'
                              ? 'Tier 1 · Official diplomatic mission'
                              : src.sourceType === 'intergovernmental' ||
                                  src.sourceType === 'gov_advisory' ||
                                  src.sourceType === 'designated_provider'
                                ? 'Tier 2 · Authoritative advisory / treaty'
                                : src.sourceType === 'secondary_source'
                                  ? 'Tier 3 · Secondary reference (not primary gov)'
                                  : 'Tier 3 · Research baseline (MIT)'}
                        </span>
                        {isSafeHttps && (
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                          >
                            Open source
                            <ExternalLink
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Jurisdiction & Coordinates Metadata */}
        <div className="space-y-2.5 border-t border-slate-200/80 pt-3">
          <h3 className="text-xs font-semibold text-slate-800">
            Jurisdiction Details
          </h3>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-slate-500">Subregion</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {country.subregion}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Coordinates</dt>
              <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                {country.centroid[1].toFixed(2)}, {country.centroid[0].toFixed(2)}
              </dd>
            </div>
            {country.parentIso2 && (
              <div>
                <dt className="text-slate-500">Parent Authority</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {country.parentIso2}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-slate-500">Passport Profile Support</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {country.isSelectablePassport
                  ? 'Selectable passport'
                  : 'Destination / Territory only'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Special Territory / Microstate / Disputed Notice */}
        {(country.entityType !== 'sovereign' ||
          country.isMicrostate ||
          country.isDisputed) && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              {country.isDisputed ? (
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
              ) : country.isMicrostate ? (
                <MapPin
                  className="mt-0.5 h-4 w-4 shrink-0 text-blue-600"
                  aria-hidden="true"
                />
              ) : (
                <Globe2
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-600"
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">
                  {country.isDisputed
                    ? 'Disputed or Partially Recognized Territory'
                    : country.entityType === 'sar'
                      ? 'Separate Immigration Jurisdiction (SAR)'
                      : country.entityType === 'territory'
                        ? 'Separate Territory / Dependency'
                        : 'Microstate Jurisdiction'}
                </p>
                <p className="leading-relaxed text-slate-600">
                  {country.isDisputed
                    ? 'This boundary represents a disputed or partially recognized jurisdiction and is kept distinct from neighboring states.'
                    : country.entityType !== 'sovereign'
                      ? 'This jurisdiction can maintain entry rules that differ from its parent state and is evaluated independently.'
                      : 'Displayed with an enhanced map marker at world zoom levels so small territories remain easy to inspect and click.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Optional Travel Preparation & Partner Services (Strictly separated from official visa rules) */}
        {country.countryCode !== 'AQ' && !isTestSample && (
          <section
            aria-label="Optional travel partner recommendations"
            className="space-y-2.5 border-t border-slate-200/80 pt-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Travel Preparation &amp; Partner Services
              </h3>
              <span className="text-[11px] text-slate-500">Optional</span>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              {affiliateDisclosureNotice}
            </p>

            <label className="flex items-start gap-2 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={affiliateConsentGranted}
                onChange={(e) => setAffiliateConsentGranted(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
              />
              <span>
                Allow anonymous referral attribution when opening external partner links
              </span>
            </label>

            {affiliateLoading ? (
              <div className="flex items-center gap-2 py-2 text-[11px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Checking available travel services...
              </div>
            ) : affiliateOffers.length === 0 ? (
              <p className="rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-[11px] text-slate-600">
                No active travel partner offers are configured for {country.name} yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {affiliateOffers.map((offer) => {
                  const targetId = offer.linkId || offer.partnerId;
                  const basePath =
                    offer.redirectPath ?? `/api/affiliate/redirect/${encodeURIComponent(targetId)}`;
                  const query = new URLSearchParams({
                    destinationCode: country.countryCode,
                    eligibilityCategorySnapshot: eligibilityResult?.category ?? 'unknown',
                    referrerSurface: 'country_detail_panel',
                    consentGranted: affiliateConsentGranted ? 'true' : 'false',
                  });
                  const redirectHref =
                    typeof apiClient?.buildUrl === 'function'
                      ? apiClient.buildUrl(`${basePath}?${query.toString()}`)
                      : `${basePath}?${query.toString()}`;

                  return (
                    <li
                      key={`${offer.partnerId}-${offer.linkId ?? 'default'}`}
                      className="rounded-md border border-slate-200 bg-white px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">
                            {offer.partnerName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span>
                              {AFFILIATE_CATEGORY_LABELS[offer.productCategory] ??
                                offer.productCategory}
                            </span>
                            {offer.affiliateNetwork && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{offer.affiliateNetwork}</span>
                              </>
                            )}
                            {offer.isTestPartner && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-amber-800">
                                  Test / Sandbox Partner
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <a
                          href={redirectHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100"
                        >
                          Visit partner
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                      {offer.permittedProducts.length > 0 && (
                        <p className="mt-1.5 text-[11px] text-slate-600">
                          {offer.permittedProducts.join(' · ')}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        {offer.disclosureText}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Footer Legal Disclaimer */}
      <div className="border-t border-slate-200/80 bg-slate-50/90 px-4 py-3 text-[11px] leading-relaxed text-slate-500 md:rounded-b-xl">
        <div className="flex items-start gap-2">
          <Info
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
            aria-hidden="true"
          />
          <p>
            Informational guidance only. Final entry permission is determined
            exclusively by destination immigration and border authorities.
          </p>
        </div>
      </div>
    </aside>
  );
}
