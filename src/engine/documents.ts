import type {
  AdditionalDocumentCategory,
  AdditionalTravelDocument,
  ApplicableValidityRequirement,
  CitizenshipOutcomeSnapshot,
  DocumentEligibilityResult,
  DocumentEvaluationStatus,
  DocumentRestrictionScope,
  DocumentRuleRecord,
  EligibilityBasis,
  EligibilityResult,
  PendingConditionQuestion,
  ResidenceEligibilityResult,
  RuleSourceRef,
  SingleDocumentEvaluation,
  TravelProfile,
} from './types';
import {
  VISA_CATEGORY_RANK,
  combineCitizenshipAndResidence,
} from './residence';
import {
  computeEligibilityStatusState,
  filterAndDeduplicatePendingQuestions,
} from './eligibilityState';
import { isValidIsoDate } from './validation';

export function formatDocumentCategoryLabel(
  category: AdditionalDocumentCategory
): string {
  switch (category) {
    case 'us_visa':
      return 'US Visa';
    case 'uk_visa':
      return 'UK Visa';
    case 'schengen_visa':
      return 'Schengen Visa';
    case 'canadian_visa':
      return 'Canadian Visa';
    case 'australian_visa':
      return 'Australian Visa';
    case 'national_visa':
      return 'National Visa';
    case 'additional_residence_permit':
      return 'Additional Residence Permit';
  }
}

export function inferDefaultJurisdictionForDocCategory(
  category: AdditionalDocumentCategory
): string {
  switch (category) {
    case 'us_visa':
      return 'US';
    case 'uk_visa':
      return 'GB';
    case 'schengen_visa':
      return 'EU';
    case 'canadian_visa':
      return 'CA';
    case 'australian_visa':
      return 'AU';
    case 'national_visa':
      return 'JP';
    case 'additional_residence_permit':
      return 'US';
  }
}

export function getDefaultDocumentTypeLabel(
  category: AdditionalDocumentCategory
): string {
  switch (category) {
    case 'us_visa':
      return 'US B1/B2 Visitor Visa';
    case 'uk_visa':
      return 'UK Standard Visitor Visa';
    case 'schengen_visa':
      return 'Schengen Short-Stay Visa (Type C)';
    case 'canadian_visa':
      return 'Canada Visitor Visa (TRV)';
    case 'australian_visa':
      return 'Australia Visitor Visa';
    case 'national_visa':
      return 'Japan Visitor Visa';
    case 'additional_residence_permit':
      return 'Valid Residence Permit / Card';
  }
}

export function formatDocumentSummaryLabel(doc: AdditionalTravelDocument): string {
  const jur = doc.issuingJurisdiction.toUpperCase();
  const base = doc.documentType.trim() || formatDocumentCategoryLabel(doc.category);
  return base.toUpperCase().includes(jur) ? base : `${base} (${jur})`;
}

export function normalizeAdditionalDocuments(
  profile: TravelProfile
): AdditionalTravelDocument[] {
  const rawDocs = profile.additionalDocuments;
  if (!rawDocs || rawDocs.length === 0) {
    return [];
  }

  return rawDocs.map((doc, idx) => {
    const issuingJurisdiction = doc.issuingJurisdiction.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(issuingJurisdiction)) {
      throw new Error(
        `Invalid issuingJurisdiction "${doc.issuingJurisdiction}" on additional document #${idx + 1}`
      );
    }
    const expiryDate = doc.expiryDate?.trim() || null;
    if (expiryDate !== null && !isValidIsoDate(expiryDate)) {
      throw new Error(
        `Invalid expiryDate "${expiryDate}" on additional document "${doc.documentType}" (expected YYYY-MM-DD)`
      );
    }
    const progressiveMode = Boolean(doc.progressiveMode);
    const entryAllowance =
      doc.entryAllowance !== undefined
        ? doc.entryAllowance
        : progressiveMode
          ? null
          : 'multiple';
    const previouslyUsed =
      doc.previouslyUsed !== undefined
        ? doc.previouslyUsed
        : progressiveMode
          ? null
          : false;
    const restrictions: DocumentRestrictionScope[] = progressiveMode
      ? doc.restrictions
        ? [...doc.restrictions]
        : []
      : doc.restrictions && doc.restrictions.length > 0
        ? [...doc.restrictions]
        : ['unrestricted'];

    return {
      documentId: doc.documentId.trim() || `doc_${idx + 1}`,
      category: doc.category,
      issuingJurisdiction,
      documentType:
        doc.documentType.trim() || getDefaultDocumentTypeLabel(doc.category),
      validityStatus: doc.validityStatus,
      expiryDate,
      entryAllowance,
      previouslyUsed,
      restrictions,
      confirmedValidityDays: doc.confirmedValidityDays ?? null,
      maxRemainingValidityDays: doc.maxRemainingValidityDays ?? null,
      progressiveMode,
    };
  });
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.floor((toUtc - fromUtc) / 86_400_000);
}

export const SCHENGEN_MEMBER_STATES = [
  'AT', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
  'FR', 'GR', 'HR', 'HU', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV',
  'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
] as const;

const SCHENGEN_ISSUING_CODES = new Set<string>([
  'EU',
  ...SCHENGEN_MEMBER_STATES,
]);

const US_VISA_TERRITORIES = new Set<string>(['US', 'PR', 'VI', 'GU', 'MP']);
const UK_CTA_JURISDICTIONS = new Set<string>(['GB', 'GG', 'JE', 'IM']);

const ISSUER_OFFICIAL_SOURCES: Record<string, RuleSourceRef> = {
  US: {
    sourceId: 'src_held_us_dos',
    authorityName: 'U.S. Department of State / Customs and Border Protection',
    sourceType: 'official_gov',
    url: 'https://travel.state.gov/',
    retrievedAt: '2026-11-29',
  },
  GB: {
    sourceId: 'src_held_uk_homeoffice',
    authorityName: 'UK Visas and Immigration (GOV.UK)',
    sourceType: 'official_gov',
    url: 'https://www.gov.uk/browse/visas-immigration',
    retrievedAt: '2026-11-29',
  },
  EU: {
    sourceId: 'src_held_eu_schengen',
    authorityName: 'European Commission — Migration and Home Affairs (Schengen Visa)',
    sourceType: 'official_gov',
    url: 'https://home-affairs.ec.europa.eu/',
    retrievedAt: '2026-11-29',
  },
  CA: {
    sourceId: 'src_held_ca_ircc',
    authorityName: 'Immigration, Refugees and Citizenship Canada (IRCC)',
    sourceType: 'official_gov',
    url: 'https://www.canada.ca/en/immigration-refugees-citizenship.html',
    retrievedAt: '2026-11-29',
  },
  AU: {
    sourceId: 'src_held_au_homeaffairs',
    authorityName: 'Australian Department of Home Affairs',
    sourceType: 'official_gov',
    url: 'https://immi.homeaffairs.gov.au/',
    retrievedAt: '2026-11-29',
  },
  JP: {
    sourceId: 'src_held_jp_mofa',
    authorityName: 'Ministry of Foreign Affairs of Japan',
    sourceType: 'official_gov',
    url: 'https://www.mofa.go.jp/',
    retrievedAt: '2026-11-29',
  },
  SG: {
    sourceId: 'src_held_sg_ica',
    authorityName: 'Immigration & Checkpoints Authority, Singapore (ICA)',
    sourceType: 'official_gov',
    url: 'https://www.ica.gov.sg/',
    retrievedAt: '2026-11-29',
  },
  KR: {
    sourceId: 'src_held_kr_kvisa',
    authorityName: 'Korea Visa Portal — Ministry of Justice',
    sourceType: 'official_gov',
    url: 'https://www.visa.go.kr/',
    retrievedAt: '2026-11-29',
  },
  NZ: {
    sourceId: 'src_held_nz_inz',
    authorityName: 'Immigration New Zealand',
    sourceType: 'official_gov',
    url: 'https://www.immigration.govt.nz/',
    retrievedAt: '2026-11-29',
  },
  IE: {
    sourceId: 'src_held_ie_isd',
    authorityName: 'Immigration Service Delivery, Ireland',
    sourceType: 'official_gov',
    url: 'https://www.irishimmigration.ie/',
    retrievedAt: '2026-11-29',
  },
};

function getDirectCoverageSet(doc: AdditionalTravelDocument): Set<string> {
  if (
    doc.category === 'us_visa' ||
    (doc.category === 'additional_residence_permit' && doc.issuingJurisdiction === 'US')
  ) {
    return US_VISA_TERRITORIES;
  }
  if (
    doc.category === 'uk_visa' ||
    (doc.category === 'additional_residence_permit' && doc.issuingJurisdiction === 'GB')
  ) {
    return UK_CTA_JURISDICTIONS;
  }
  if (
    doc.category === 'schengen_visa' ||
    (doc.category === 'additional_residence_permit' &&
      SCHENGEN_ISSUING_CODES.has(doc.issuingJurisdiction))
  ) {
    return new Set(SCHENGEN_MEMBER_STATES);
  }
  return new Set([doc.issuingJurisdiction]);
}

function getIssuerSource(doc: AdditionalTravelDocument): RuleSourceRef[] {
  if (doc.category === 'schengen_visa' || SCHENGEN_ISSUING_CODES.has(doc.issuingJurisdiction)) {
    return [ISSUER_OFFICIAL_SOURCES.EU];
  }
  const ref = ISSUER_OFFICIAL_SOURCES[doc.issuingJurisdiction];
  return ref ? [ref] : [];
}

function formatHeldVisaMessage(
  doc: AdditionalTravelDocument,
  destinationCode: string
): string {
  if (doc.issuingJurisdiction === 'US' || doc.category === 'us_visa') {
    return destinationCode === 'US'
      ? 'US visa already held — subject to visa validity and admission conditions.'
      : `US visa already held — subject to visa validity and admission conditions (covers entry to ${destinationCode}).`;
  }
  if (doc.category === 'schengen_visa') {
    return `Schengen visa already held — subject to visa validity and admission conditions (${destinationCode}).`;
  }
  if (doc.category === 'uk_visa' || doc.issuingJurisdiction === 'GB') {
    return destinationCode === 'GB'
      ? 'UK visa already held — subject to visa validity and admission conditions.'
      : `UK visa already held — subject to visa validity and admission conditions (Common Travel Area: ${destinationCode}).`;
  }
  const label = doc.documentType.trim() || formatDocumentCategoryLabel(doc.category);
  return `${label} already held — subject to visa validity and admission conditions.`;
}

function evaluateDirectHeldCoverage(
  doc: AdditionalTravelDocument,
  destinationCode: string,
  evaluationDate: string
): SingleDocumentEvaluation | null {
  const coverage = getDirectCoverageSet(doc);
  if (!coverage.has(destinationCode)) {
    return null;
  }

  const docLabel = formatDocumentSummaryLabel(doc);
  const sources = getIssuerSource(doc);

  if (
    doc.validityStatus === 'expired' ||
    (doc.expiryDate !== null && doc.expiryDate !== undefined && doc.expiryDate < evaluationDate)
  ) {
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'expired',
      visaCategory: null,
      confidenceStatus: 'expired',
      recognizedDocumentCategory: `${formatDocumentCategoryLabel(doc.category)} (Expired)`,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources,
      lastVerifiedAt: '2026-11-29',
      ruleId: `held_${doc.issuingJurisdiction}_${destinationCode}`,
      reason: `${docLabel} is expired and cannot be used for entry to ${destinationCode}.`,
      isDirectIssuingMatch: true,
    };
  }

  if (doc.validityStatus === 'revoked_or_invalid') {
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'not_qualified',
      visaCategory: null,
      confidenceStatus: 'verified_official',
      recognizedDocumentCategory: formatDocumentCategoryLabel(doc.category),
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources,
      lastVerifiedAt: '2026-11-29',
      ruleId: `held_${doc.issuingJurisdiction}_${destinationCode}`,
      reason: `${docLabel} is marked revoked or invalid.`,
      isDirectIssuingMatch: true,
    };
  }

  const restrictions = doc.restrictions ?? [];
  if (restrictions.includes('transit_only')) {
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'not_qualified',
      visaCategory: null,
      confidenceStatus: 'verified_official',
      recognizedDocumentCategory: `${formatDocumentCategoryLabel(doc.category)} (Transit Only)`,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [
        'Held visa is marked transit-only; ordinary short-stay tourist/business entry requires a non-transit visa.',
      ],
      sources,
      lastVerifiedAt: '2026-11-29',
      ruleId: `held_${doc.issuingJurisdiction}_${destinationCode}`,
      reason: `Transit-only visa held for ${destinationCode}; ordinary tourist/business admission requires a non-transit visa.`,
      isDirectIssuingMatch: true,
    };
  }

  const message = formatHeldVisaMessage(doc, destinationCode);
  return {
    documentId: doc.documentId,
    documentLabel: docLabel,
    category: doc.category,
    issuingJurisdiction: doc.issuingJurisdiction,
    status: 'qualified',
    visaCategory: 'visa_held',
    confidenceStatus: 'verified_official',
    recognizedDocumentCategory: `Valid ${formatDocumentCategoryLabel(doc.category)}`,
    maxStayDays: null,
    stayPeriodNotes: message,
    conditions: [
      'Visa must remain valid, unexpired, and match your travel purpose on arrival.',
      'Final admission and permitted stay duration are determined by border/immigration authorities at port of entry.',
    ],
    sources,
    lastVerifiedAt: '2026-11-29',
    ruleId: `held_${doc.issuingJurisdiction}_${destinationCode}`,
    reason: message,
    isDirectIssuingMatch: true,
  };
}

function matchesRuleDocumentAndIssuer(
  doc: AdditionalTravelDocument,
  rule: DocumentRuleRecord
): boolean {
  if (!rule.acceptedDocumentCategories.includes(doc.category)) {
    return false;
  }
  if (rule.acceptedIssuingJurisdictions.includes(doc.issuingJurisdiction)) {
    return true;
  }
  if (
    doc.category === 'schengen_visa' &&
    SCHENGEN_ISSUING_CODES.has(doc.issuingJurisdiction) &&
    rule.acceptedIssuingJurisdictions.includes('EU')
  ) {
    return true;
  }
  return false;
}

interface SingleRuleDocOutcome {
  rule: DocumentRuleRecord;
  status:
    | 'qualified'
    | 'needs_more_info'
    | 'not_qualified'
    | 'expired'
    | 'conflicting'
    | 'partially_verified'
    | 'unverified';
  reason: string;
  validityWarning?: string | null;
  pendingQuestions?: PendingConditionQuestion[];
  applicableValidityRequirements?: ApplicableValidityRequirement[];
}

function evaluateDocumentAgainstRule(
  doc: AdditionalTravelDocument,
  rule: DocumentRuleRecord,
  citizenshipCode: string,
  residenceCode: string | null,
  evaluationDate: string
): SingleRuleDocOutcome {
  const docLabel = formatDocumentSummaryLabel(doc);

  // 1. Confidence gating FIRST
  if (rule.confidenceStatus === 'conflicting') {
    return {
      rule,
      status: 'conflicting',
      reason: `Conflicting official rules exist for ${docLabel} entering ${rule.destinationCode}.`,
    };
  }

  if (rule.confidenceStatus === 'partially_verified') {
    return {
      rule,
      status: 'partially_verified',
      reason: `Document rule for ${rule.destinationCode} is only partially verified and cannot override eligibility.`,
    };
  }

  if (rule.confidenceStatus === 'unverified') {
    return {
      rule,
      status: 'unverified',
      reason: `Document rule for ${rule.destinationCode} is unverified and cannot override eligibility.`,
    };
  }

  // 2. Rule temporal bounds
  if (rule.effectiveFrom > evaluationDate) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Document rule ${rule.ruleId} is not effective until ${rule.effectiveFrom}.`,
    };
  }

  if (
    rule.confidenceStatus === 'expired' ||
    (rule.effectiveUntil !== null && rule.effectiveUntil < evaluationDate)
  ) {
    return {
      rule,
      status: 'expired',
      reason: rule.effectiveUntil
        ? `Official document exemption rule expired on ${rule.effectiveUntil}.`
        : 'Official document exemption rule is marked expired.',
    };
  }

  // 3. Document validity status & known expiry check (expired documents NEVER qualify)
  if (doc.validityStatus === 'expired') {
    return {
      rule,
      status: 'expired',
      reason: `${docLabel} is marked expired and cannot be used for entry.`,
    };
  }

  if (doc.validityStatus === 'revoked_or_invalid') {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} is marked revoked or invalid.`,
    };
  }

  let validityWarning: string | null = null;
  if (doc.expiryDate !== null && doc.expiryDate !== undefined) {
    const remainingDays = diffDaysIso(evaluationDate, doc.expiryDate);
    if (remainingDays < 0) {
      return {
        rule,
        status: 'expired',
        reason: `${docLabel} expired on ${doc.expiryDate} and is never treated as valid.`,
      };
    }
    if (
      rule.minDocumentValidityDays !== null &&
      remainingDays < rule.minDocumentValidityDays
    ) {
      return {
        rule,
        status: 'not_qualified',
        reason: `${docLabel} expires in ${remainingDays} days, below the minimum ${rule.minDocumentValidityDays} days required (${rule.minDocumentValidityNotes ?? 'official validity rule'}).`,
      };
    }
  } else if (
    doc.maxRemainingValidityDays !== null &&
    doc.maxRemainingValidityDays !== undefined &&
    rule.minDocumentValidityDays !== null &&
    doc.maxRemainingValidityDays < rule.minDocumentValidityDays
  ) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} has less than the minimum ${rule.minDocumentValidityDays} days of remaining validity required (${rule.minDocumentValidityNotes ?? 'official validity rule'}).`,
    };
  } else if (
    !doc.progressiveMode &&
    rule.minDocumentValidityDays !== null &&
    rule.minDocumentValidityDays > 1
  ) {
    validityWarning = `Expiry date not specified for ${docLabel}: verify at least ${rule.minDocumentValidityDays} days of remaining validity (${rule.minDocumentValidityNotes ?? 'official validity rule'}).`;
  }

  // 4. Citizenship applicability (filter out ineligible passports BEFORE asking questions)
  if (rule.citizenshipScope === 'listed_only') {
    if (!rule.applicableCitizenships?.includes(citizenshipCode)) {
      return {
        rule,
        status: 'not_qualified',
        reason: `Passport citizenship (${citizenshipCode}) is not listed among eligible nationalities for this ${rule.recognizedDocumentCategory} exemption.`,
      };
    }
  } else if (rule.excludedCitizenships?.includes(citizenshipCode)) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Passport citizenship (${citizenshipCode}) is excluded from this ${rule.recognizedDocumentCategory} exemption.`,
    };
  }

  // 5. Required legal residence combination check (when destination requires BOTH residence + document)
  if (rule.requiredResidenceJurisdictions !== null) {
    if (
      !residenceCode ||
      !rule.requiredResidenceJurisdictions.includes(residenceCode)
    ) {
      return {
        rule,
        status: 'not_qualified',
        reason: `Requires legal residence in ${rule.requiredResidenceJurisdictions.join('/')} alongside ${docLabel}.`,
      };
    }
  }

  // 6. Known disqualifiers: restrictions, entry allowance, previous use
  const restrictions = doc.restrictions ?? [];
  if (rule.disallowsTransitOnly && restrictions.includes('transit_only')) {
    return {
      rule,
      status: 'not_qualified',
      reason: `Transit-only visas/documents do not qualify for ${rule.destinationCode} short-stay exemption.`,
    };
  }

  if (
    rule.requiresPhysicalDocument &&
    restrictions.includes('electronic_evisa_only')
  ) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${rule.destinationCode} requires a physical visa sticker or residence card; electronic visas do not qualify.`,
    };
  }

  if (
    rule.requiredEntryAllowances !== null &&
    doc.entryAllowance !== null &&
    doc.entryAllowance !== undefined &&
    !rule.requiredEntryAllowances.includes(doc.entryAllowance)
  ) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} is ${doc.entryAllowance}-entry; destination requires a ${rule.requiredEntryAllowances.join(' or ')}-entry document (${rule.recognizedDocumentCategory}).`,
    };
  }

  if (rule.requiresPreviouslyUsed && doc.previouslyUsed === false) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} has not been previously used; ${rule.destinationCode} requires prior entry/use in the issuing jurisdiction.`,
    };
  }

  // 7. Progressive disclosure: collect unanswered required conditions for this rule
  const pendingQuestions: PendingConditionQuestion[] = [];

  if (
    rule.requiredEntryAllowances !== null &&
    (doc.entryAllowance === null || doc.entryAllowance === undefined)
  ) {
    pendingQuestions.push({
      questionId: `doc_entry_allowance:${doc.documentId}`,
      targetLayer: 'document',
      targetId: doc.documentId,
      targetLabel: docLabel,
      field: 'doc_entry_allowance',
      prompt: `Is your ${docLabel} multiple-entry, double-entry, or single-entry?`,
      explanation: `${rule.destinationCode} grants ${rule.category.replace(/_/g, ' ')} only to ${rule.requiredEntryAllowances.join(' or ')}-entry ${rule.recognizedDocumentCategory} holders.`,
      potentialCategory: rule.category,
      options: [
        { value: 'multiple', label: 'Multiple-entry' },
        { value: 'double', label: 'Double-entry' },
        { value: 'single', label: 'Single-entry' },
      ],
    });
  }

  if (
    rule.requiresPreviouslyUsed &&
    (doc.previouslyUsed === null || doc.previouslyUsed === undefined)
  ) {
    pendingQuestions.push({
      questionId: `doc_previously_used:${doc.documentId}`,
      targetLayer: 'document',
      targetId: doc.documentId,
      targetLabel: docLabel,
      field: 'doc_previously_used',
      prompt: `Have you already used this ${docLabel} to enter the issuing jurisdiction?`,
      explanation: `${rule.destinationCode} requires prior entry/use on your ${rule.recognizedDocumentCategory} before granting ${rule.category.replace(/_/g, ' ')}.`,
      potentialCategory: rule.category,
      options: [
        { value: 'true', label: 'Yes, previously used' },
        { value: 'false', label: 'No, not yet used' },
      ],
    });
  }

  const hasAnsweredPhysicalClass =
    restrictions.includes('unrestricted') ||
    restrictions.includes('physical_sticker_or_card_required') ||
    restrictions.includes('electronic_evisa_only');

  if (
    rule.requiresPhysicalDocument &&
    doc.progressiveMode &&
    !hasAnsweredPhysicalClass
  ) {
    pendingQuestions.push({
      questionId: `doc_physical_sticker:${doc.documentId}`,
      targetLayer: 'document',
      targetId: doc.documentId,
      targetLabel: docLabel,
      field: 'doc_physical_sticker',
      prompt: `Is your ${docLabel} a physical visa sticker / card, or an electronic e-Visa?`,
      explanation: `${rule.destinationCode} requires a physical visa sticker or residence card and does not accept electronic-only e-Visas for this ${rule.category.replace(/_/g, ' ')} exemption.`,
      potentialCategory: rule.category,
      options: [
        {
          value: 'physical_sticker_or_card_required',
          label: 'Physical visa sticker / card',
        },
        {
          value: 'electronic_evisa_only',
          label: 'Electronic / e-Visa only',
        },
      ],
    });
  }

  const requiresBeyondDepartureOrStay = Boolean(
    rule.minDocumentValidityNotes &&
      /beyond\s*(intended\s*)?(departure|stay)/i.test(rule.minDocumentValidityNotes)
  );
  const exceedsSixMonthAssumption =
    rule.minDocumentValidityDays !== null && rule.minDocumentValidityDays > 180;

  if (
    doc.progressiveMode &&
    (doc.expiryDate === null || doc.expiryDate === undefined) &&
    exceedsSixMonthAssumption &&
    (doc.confirmedValidityDays === null ||
      doc.confirmedValidityDays === undefined ||
      (rule.minDocumentValidityDays !== null &&
        doc.confirmedValidityDays < rule.minDocumentValidityDays))
  ) {
    const minDays = rule.minDocumentValidityDays ?? 180;
    const isBeyond = requiresBeyondDepartureOrStay;
    pendingQuestions.push({
      questionId: `doc_min_validity:${doc.documentId}:${rule.destinationCode}`,
      targetLayer: 'document',
      targetId: doc.documentId,
      targetLabel: docLabel,
      field: isBeyond ? 'doc_beyond_departure' : 'doc_min_validity',
      prompt: isBeyond
        ? `Does your ${docLabel} remain valid beyond your planned stay/departure in ${rule.destinationCode}?`
        : `Does your ${docLabel} have at least ${minDays} days of validity remaining?`,
      explanation: `${rule.destinationCode} requires ${rule.minDocumentValidityNotes ?? `at least ${minDays} days validity`} on your ${rule.recognizedDocumentCategory}.`,
      potentialCategory: rule.category,
      minValidityDays: minDays,
      allowExpiryDateInput: true,
      options: [
        { value: `confirm:${minDays}`, label: `Yes, meets requirement` },
        {
          value: `below:${Math.max(0, minDays - 1)}`,
          label: `No, does not meet requirement`,
        },
      ],
    });
  } else if (
    rule.minDocumentValidityDays !== null &&
    rule.minDocumentValidityDays > 1 &&
    !validityWarning
  ) {
    validityWarning = `Document validity assumed to be at least six months beyond your planned return date. Actual document expiry has not been verified.`;
  }

  const applicableValidityRequirements: ApplicableValidityRequirement[] = [];
  if (rule.minDocumentValidityDays !== null && rule.minDocumentValidityDays > 1) {
    const isBeyond = requiresBeyondDepartureOrStay;
    const isConfirmedByUser =
      (doc.confirmedValidityDays !== null &&
        doc.confirmedValidityDays !== undefined &&
        doc.confirmedValidityDays >= rule.minDocumentValidityDays) ||
      Boolean(doc.expiryDate && !validityWarning?.includes('Expired'));
    const isDisqualified =
      (doc.maxRemainingValidityDays !== null &&
        doc.maxRemainingValidityDays !== undefined &&
        doc.maxRemainingValidityDays < rule.minDocumentValidityDays) ||
      Boolean(validityWarning?.includes('Expired'));
    const assumed =
      Boolean(doc.progressiveMode) &&
      !exceedsSixMonthAssumption &&
      !isConfirmedByUser &&
      !isDisqualified &&
      (doc.expiryDate === null || doc.expiryDate === undefined) &&
      (doc.confirmedValidityDays === null || doc.confirmedValidityDays === undefined);

    applicableValidityRequirements.push({
      layer: 'document',
      targetId: doc.documentId,
      targetLabel: docLabel,
      requirementText:
        rule.minDocumentValidityNotes ??
        `${rule.minDocumentValidityDays} days remaining validity required`,
      minDays: rule.minDocumentValidityDays,
      anchor: isBeyond ? 'beyond_departure' : 'from_arrival',
      isSatisfiedByAssumption: assumed,
      assumptionDescription: assumed
        ? 'Document validity assumed to be at least six months beyond your planned return date. Actual document expiry has not been verified.'
        : undefined,
      isConfirmedByUser,
      isDisqualified,
      disqualificationReason: isDisqualified
        ? validityWarning ?? 'Insufficient remaining validity'
        : undefined,
    });
  }

  if (pendingQuestions.length > 0) {
    return {
      rule,
      status: 'needs_more_info',
      reason: `Additional details for ${docLabel} are required to verify ${rule.category.replace(/_/g, ' ')} access in ${rule.destinationCode}.`,
      pendingQuestions,
      applicableValidityRequirements:
        applicableValidityRequirements.length > 0
          ? applicableValidityRequirements
          : undefined,
    };
  }

  return {
    rule,
    status: 'qualified',
    reason: `${docLabel} qualifies as ${rule.recognizedDocumentCategory} for ${rule.category.replace(/_/g, ' ')} access.`,
    validityWarning,
    applicableValidityRequirements:
      applicableValidityRequirements.length > 0
        ? applicableValidityRequirements
        : undefined,
  };
}

function evaluateSingleDocumentForDestination(
  doc: AdditionalTravelDocument,
  candidateRules: readonly DocumentRuleRecord[],
  destinationCode: string,
  citizenshipCode: string,
  residenceCode: string | null,
  evaluationDate: string
): SingleDocumentEvaluation {
  const docLabel = formatDocumentSummaryLabel(doc);
  const directHeld = evaluateDirectHeldCoverage(doc, destinationCode, evaluationDate);

  const matchingRules = candidateRules.filter(
    (r) => r.destinationCode === destinationCode && matchesRuleDocumentAndIssuer(doc, r)
  );

  // If no third-country rule applies, return direct issuing-country held state if applicable
  if (matchingRules.length === 0) {
    if (directHeld) {
      return directHeld;
    }

    if (
      doc.validityStatus === 'expired' ||
      (doc.expiryDate && doc.expiryDate < evaluationDate)
    ) {
      return {
        documentId: doc.documentId,
        documentLabel: docLabel,
        category: doc.category,
        issuingJurisdiction: doc.issuingJurisdiction,
        status: 'expired',
        visaCategory: null,
        confidenceStatus: 'expired',
        recognizedDocumentCategory: null,
        maxStayDays: null,
        stayPeriodNotes: null,
        conditions: [],
        sources: [],
        lastVerifiedAt: null,
        ruleId: null,
        reason: `${docLabel} is expired and cannot grant any exemption.`,
      };
    }

    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'missing',
      visaCategory: null,
      confidenceStatus: 'unverified',
      recognizedDocumentCategory: null,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: [],
      lastVerifiedAt: null,
      ruleId: null,
      reason: `No verified exemption exists in ${destinationCode} for ${docLabel}.`,
    };
  }

  const outcomes = matchingRules.map((rule) =>
    evaluateDocumentAgainstRule(doc, rule, citizenshipCode, residenceCode, evaluationDate)
  );

  const conflicting = outcomes.find((o) => o.status === 'conflicting');
  if (conflicting) {
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'conflicting',
      visaCategory: 'unknown',
      confidenceStatus: 'conflicting',
      recognizedDocumentCategory: conflicting.rule.recognizedDocumentCategory,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: conflicting.rule.sources,
      lastVerifiedAt: conflicting.rule.lastVerifiedAt,
      ruleId: conflicting.rule.ruleId,
      reason: conflicting.reason,
    };
  }

  const qualified = outcomes
    .filter((o) => o.status === 'qualified')
    .sort(
      (a, b) =>
        VISA_CATEGORY_RANK[b.rule.category] - VISA_CATEGORY_RANK[a.rule.category]
    );

  const needsMoreInfo = outcomes
    .filter((o) => o.status === 'needs_more_info')
    .sort(
      (a, b) =>
        VISA_CATEGORY_RANK[b.rule.category] - VISA_CATEGORY_RANK[a.rule.category]
    );

  if (qualified.length > 0) {
    const best = qualified[0];
    if (
      directHeld &&
      directHeld.status === 'qualified' &&
      directHeld.visaCategory &&
      VISA_CATEGORY_RANK[directHeld.visaCategory] > VISA_CATEGORY_RANK[best.rule.category]
    ) {
      return directHeld;
    }
    const higherPending = filterAndDeduplicatePendingQuestions(
      needsMoreInfo.flatMap((o) => o.pendingQuestions ?? []),
      VISA_CATEGORY_RANK[best.rule.category]
    );
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'qualified',
      visaCategory: best.rule.category,
      confidenceStatus: 'verified_official',
      recognizedDocumentCategory: best.rule.recognizedDocumentCategory,
      maxStayDays: best.rule.maxStayDays,
      stayPeriodNotes: best.rule.stayPeriodNotes,
      conditions: best.rule.conditions,
      sources: best.rule.sources,
      lastVerifiedAt: best.rule.lastVerifiedAt,
      ruleId: best.rule.ruleId,
      reason: best.reason,
      requiredResidenceJurisdictions: best.rule.requiredResidenceJurisdictions,
      validityWarning: best.validityWarning ?? null,
      pendingQuestions: higherPending.length > 0 ? higherPending : undefined,
      applicableValidityRequirements: best.applicableValidityRequirements,
    };
  }

  if (directHeld) {
    return directHeld;
  }

  if (needsMoreInfo.length > 0) {
    const topPending = needsMoreInfo[0];
    const dedupedQuestions = filterAndDeduplicatePendingQuestions(
      needsMoreInfo.flatMap((o) => o.pendingQuestions ?? []),
      0
    );
    return {
      documentId: doc.documentId,
      documentLabel: docLabel,
      category: doc.category,
      issuingJurisdiction: doc.issuingJurisdiction,
      status: 'needs_more_info',
      visaCategory: null,
      confidenceStatus: topPending.rule.confidenceStatus,
      recognizedDocumentCategory: topPending.rule.recognizedDocumentCategory,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: topPending.rule.conditions,
      sources: topPending.rule.sources,
      lastVerifiedAt: topPending.rule.lastVerifiedAt,
      ruleId: topPending.rule.ruleId,
      reason: topPending.reason,
      requiredResidenceJurisdictions: topPending.rule.requiredResidenceJurisdictions,
      pendingQuestions: dedupedQuestions,
      applicableValidityRequirements: topPending.applicableValidityRequirements,
    };
  }

  const priorityOrder: SingleRuleDocOutcome['status'][] = [
    'expired',
    'not_qualified',
    'partially_verified',
    'unverified',
  ];
  outcomes.sort(
    (a, b) => priorityOrder.indexOf(a.status) - priorityOrder.indexOf(b.status)
  );
  const topFailure = outcomes[0];

  return {
    documentId: doc.documentId,
    documentLabel: docLabel,
    category: doc.category,
    issuingJurisdiction: doc.issuingJurisdiction,
    status: topFailure.status,
    visaCategory: null,
    confidenceStatus: topFailure.rule.confidenceStatus,
    recognizedDocumentCategory: topFailure.rule.recognizedDocumentCategory,
    maxStayDays: null,
    stayPeriodNotes: null,
    conditions: topFailure.rule.conditions,
    sources: topFailure.rule.sources,
    lastVerifiedAt: topFailure.rule.lastVerifiedAt,
    ruleId: topFailure.rule.ruleId,
    reason: topFailure.reason,
    requiredResidenceJurisdictions: topFailure.rule.requiredResidenceJurisdictions,
  };
}

/**
 * Pure additional-document evaluation for a single destination across all attached travel documents.
 */
export function evaluateAdditionalDocuments(
  candidateRules: readonly DocumentRuleRecord[],
  destinationCode: string,
  citizenshipCode: string | null,
  residenceCode: string | null,
  documents: readonly AdditionalTravelDocument[],
  evaluationDate: string
): DocumentEligibilityResult | null {
  if (!citizenshipCode || documents.length === 0) {
    return null;
  }

  const evaluatedDocuments = documents.map((doc) =>
    evaluateSingleDocumentForDestination(
      doc,
      candidateRules,
      destinationCode,
      citizenshipCode,
      residenceCode,
      evaluationDate
    )
  );

  const conflicting = evaluatedDocuments.find((d) => d.status === 'conflicting');
  if (conflicting) {
    return {
      status: 'conflicting',
      category: 'unknown',
      confidenceStatus: 'conflicting',
      qualifyingDocumentId: null,
      qualifyingDocumentLabel: null,
      recognizedDocumentCategory: conflicting.recognizedDocumentCategory,
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: conflicting.sources,
      lastVerifiedAt: conflicting.lastVerifiedAt,
      ruleId: conflicting.ruleId,
      reason: conflicting.reason,
      evaluatedDocuments,
    };
  }

  const qualified = evaluatedDocuments
    .filter((d) => d.status === 'qualified' && d.visaCategory !== null)
    .sort(
      (a, b) =>
        VISA_CATEGORY_RANK[b.visaCategory!] - VISA_CATEGORY_RANK[a.visaCategory!] ||
        (b.maxStayDays ?? 0) - (a.maxStayDays ?? 0)
    );

  if (qualified.length > 0) {
    const best = qualified[0];
    const topQualifiers = qualified.filter(
      (q) => q.visaCategory === best.visaCategory
    );
    const qualifyingLabel = Array.from(
      new Set(topQualifiers.map((q) => q.documentLabel))
    ).join(' / ');
    const validityWarnings = Array.from(
      new Set(
        topQualifiers
          .map((q) => q.validityWarning)
          .filter((w): w is string => Boolean(w))
      )
    );
    const higherPending = filterAndDeduplicatePendingQuestions(
      evaluatedDocuments.flatMap((d) => d.pendingQuestions ?? []),
      VISA_CATEGORY_RANK[best.visaCategory!]
    );
    return {
      status: 'qualified',
      category: best.visaCategory,
      confidenceStatus: 'verified_official',
      qualifyingDocumentId: best.documentId,
      qualifyingDocumentLabel: qualifyingLabel,
      recognizedDocumentCategory: best.recognizedDocumentCategory,
      maxStayDays: best.maxStayDays,
      stayPeriodNotes: best.stayPeriodNotes,
      conditions: Array.from(new Set(topQualifiers.flatMap((q) => q.conditions))),
      sources: mergeSources(topQualifiers.map((q) => q.sources)),
      lastVerifiedAt: maxIsoDate(topQualifiers.map((q) => q.lastVerifiedAt)),
      ruleId: best.ruleId,
      reason: best.reason,
      requiredResidenceJurisdictions: best.requiredResidenceJurisdictions ?? null,
      validityWarnings,
      isDirectIssuingMatch: topQualifiers.every((q) => Boolean(q.isDirectIssuingMatch)),
      pendingQuestions: higherPending.length > 0 ? higherPending : undefined,
      applicableValidityRequirements:
        topQualifiers.flatMap((q) => q.applicableValidityRequirements ?? []).length > 0
          ? topQualifiers.flatMap((q) => q.applicableValidityRequirements ?? [])
          : undefined,
      evaluatedDocuments,
    };
  }

  const allPendingQuestions = filterAndDeduplicatePendingQuestions(
    evaluatedDocuments.flatMap((d) => d.pendingQuestions ?? []),
    0
  );

  const priorityOrder: DocumentEvaluationStatus[] = [
    'needs_more_info',
    'expired',
    'not_qualified',
    'partially_verified',
    'unverified',
    'missing',
  ];
  const sortedFailures = [...evaluatedDocuments].sort(
    (a, b) => priorityOrder.indexOf(a.status) - priorityOrder.indexOf(b.status)
  );
  const top = sortedFailures[0];

  return {
    status: top.status,
    category: null,
    confidenceStatus: top.confidenceStatus,
    qualifyingDocumentId: null,
    qualifyingDocumentLabel: null,
    recognizedDocumentCategory: top.recognizedDocumentCategory,
    maxStayDays: null,
    stayPeriodNotes: null,
    conditions: top.conditions,
    sources: top.sources,
    lastVerifiedAt: top.lastVerifiedAt,
    ruleId: top.ruleId,
    reason: top.reason,
    requiredResidenceJurisdictions: top.requiredResidenceJurisdictions ?? null,
    isDirectIssuingMatch: top.isDirectIssuingMatch,
    pendingQuestions: allPendingQuestions.length > 0 ? allPendingQuestions : undefined,
    applicableValidityRequirements:
      evaluatedDocuments.flatMap((d) => d.applicableValidityRequirements ?? []).length > 0
        ? evaluatedDocuments.flatMap((d) => d.applicableValidityRequirements ?? [])
        : undefined,
    evaluatedDocuments,
  };
}

function mergeSources(groups: readonly (readonly RuleSourceRef[])[]): RuleSourceRef[] {
  const seen = new Set<string>();
  const merged: RuleSourceRef[] = [];
  for (const list of groups) {
    for (const s of list) {
      const key = `${s.sourceId}|${s.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(s);
      }
    }
  }
  return merged;
}

function maxIsoDate(dates: readonly (string | null)[]): string | null {
  let latest: string | null = null;
  for (const d of dates) {
    if (!d) continue;
    if (!latest || d > latest) latest = d;
  }
  return latest;
}

function withFinalizedEligibilityState(result: EligibilityResult): EligibilityResult {
  const verifiedRank =
    result.confidenceStatus === 'verified_official' &&
    result.category !== 'more_information_required'
      ? VISA_CATEGORY_RANK[result.category]
      : 0;
  const filteredPending = filterAndDeduplicatePendingQuestions(
    result.pendingQuestions ?? [],
    verifiedRank
  );
  const next: EligibilityResult = {
    ...result,
    pendingQuestions: filteredPending.length > 0 ? filteredPending : undefined,
  };
  next.eligibilityState = computeEligibilityStatusState(next);
  if (next.pendingQuestions && next.pendingQuestions.length > 0) {
    if (!next.fallbackCategory) {
      next.fallbackCategory =
        result.category !== 'more_information_required'
          ? result.category
          : result.citizenshipResult?.category ?? 'visa_required';
    }
    if (!next.potentialCategory && next.pendingQuestions[0]) {
      next.potentialCategory = next.pendingQuestions[0].potentialCategory;
    }
    next.category = 'more_information_required';
  }
  if (next.category !== 'unknown') {
    next.unknownReason = undefined;
    next.unknownExplanation = undefined;
  }
  return next;
}

/**
 * Deterministic 3-layer precedence combiner:
 * 1. Citizenship passport rules
 * 2. Legal residence permit rules (Phase 3)
 * 3. Additional travel document rules & issuing-jurisdiction Visa Held state (Phase 4)
 */
export function combineCitizenshipResidenceAndDocuments(
  citizenship: EligibilityResult,
  residence: ResidenceEligibilityResult | null,
  documentEval: DocumentEligibilityResult | null
): EligibilityResult {
  if (!documentEval) {
    return combineCitizenshipAndResidence(citizenship, residence);
  }

  const citResCombined = combineCitizenshipAndResidence(citizenship, residence);
  const citizenshipSnapshot: CitizenshipOutcomeSnapshot =
    citResCombined.citizenshipResult ?? {
      category: citizenship.category,
      confidenceStatus: citizenship.confidenceStatus,
      maxStayDays: citizenship.maxStayDays,
      stayPeriodNotes: citizenship.stayPeriodNotes,
      conditions: citizenship.conditions,
      sources: citizenship.sources,
      lastVerifiedAt: citizenship.lastVerifiedAt,
      ruleId: citizenship.ruleId,
    };

  const combinedPending = [
    ...(citResCombined.pendingQuestions ?? []),
    ...(documentEval.pendingQuestions ?? []),
  ];

  // 1. Conflicting rule on ANY active layer forces Unknown / Grey (`conflicting`)
  if (
    citResCombined.confidenceStatus === 'conflicting' ||
    documentEval.status === 'conflicting'
  ) {
    return withFinalizedEligibilityState({
      ...citResCombined,
      category: 'unknown',
      confidenceStatus: 'conflicting',
      eligibilityBasis: 'unknown',
      maxStayDays: null,
      stayPeriodNotes: null,
      conditions: [],
      sources: mergeSources([citResCombined.sources, documentEval.sources]),
      lastVerifiedAt: maxIsoDate([
        citResCombined.lastVerifiedAt,
        documentEval.lastVerifiedAt,
      ]),
      warnings: [
        ...citResCombined.warnings,
        ...(documentEval.status === 'conflicting' ? [documentEval.reason] : []),
      ],
      ruleId: documentEval.ruleId ?? citResCombined.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      documentResult: documentEval,
      qualifyingDocumentId: null,
      qualifyingDocumentLabel: null,
      requiredCombination: null,
      pendingQuestions: undefined,
      basisExplanation:
        'Conflicting official rules exist for this destination and document combination; displayed as Unknown (Grey) until reconciled.',
      unknownReason:
        documentEval.status === 'conflicting'
          ? 'conflicting_rules'
          : (citResCombined.unknownReason ?? 'conflicting_rules'),
      unknownExplanation:
        documentEval.status === 'conflicting'
          ? documentEval.reason
          : (citResCombined.unknownExplanation ??
            'Conflicting official rules exist for this destination and document combination.'),
    });
  }

  // 2. If no additional document qualified, preserve citizenship+residence outcome + document diagnostics
  if (documentEval.status !== 'qualified' || !documentEval.category) {
    const warnings = [...citResCombined.warnings];
    if (
      documentEval.status === 'partially_verified' ||
      documentEval.status === 'unverified' ||
      (documentEval.isDirectIssuingMatch &&
        (documentEval.status === 'expired' || documentEval.status === 'not_qualified'))
    ) {
      warnings.push(documentEval.reason);
    }

    const updatedExplanation =
      documentEval.status === 'missing'
        ? (citResCombined.basisExplanation ?? documentEval.reason)
        : citResCombined.confidenceStatus === 'verified_official'
          ? `${citResCombined.basisExplanation ?? ''} ${documentEval.reason}`.trim()
          : documentEval.reason;

    const combinedValidityRequirements: ApplicableValidityRequirement[] = [
      ...(citResCombined.applicableValidityRequirements ?? []),
      ...(documentEval.applicableValidityRequirements ?? []),
    ];

    return withFinalizedEligibilityState({
      ...citResCombined,
      warnings,
      sources:
        documentEval.status !== 'missing'
          ? mergeSources([citResCombined.sources, documentEval.sources])
          : citResCombined.sources,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      documentResult: documentEval,
      qualifyingDocumentId: null,
      qualifyingDocumentLabel: null,
      requiredCombination: null,
      pendingQuestions: combinedPending,
      basisExplanation: updatedExplanation,
      applicableValidityRequirements:
        combinedValidityRequirements.length > 0
          ? combinedValidityRequirements
          : undefined,
    });
  }

  // 3. Qualified verified_official document outcome! Compare against citizenship & residence ranks
  const citVerifiedRank =
    citizenship.confidenceStatus === 'verified_official'
      ? VISA_CATEGORY_RANK[citizenship.category]
      : 0;
  const resVerifiedRank =
    residence?.status === 'qualified' && residence.category
      ? VISA_CATEGORY_RANK[residence.category]
      : 0;
  const docRank = VISA_CATEGORY_RANK[documentEval.category];
  const topRank = Math.max(citVerifiedRank, resVerifiedRank, docRank);

  const citAtTop = citVerifiedRank === topRank && topRank > 0;
  const resAtTop = resVerifiedRank === topRank && topRank > 0;
  const docAtTop = docRank === topRank && topRank > 0;

  const requiresJointResidence = Boolean(
    documentEval.requiredResidenceJurisdictions &&
      documentEval.requiredResidenceJurisdictions.length > 0
  );

  let basis: EligibilityBasis = citResCombined.eligibilityBasis;
  if (documentEval.category === 'visa_held' && docRank > Math.max(citVerifiedRank, resVerifiedRank)) {
    basis = 'visa_held';
  } else if (requiresJointResidence && docAtTop) {
    basis = citAtTop ? 'combined' : 'residence_and_document';
  } else if (citAtTop && resAtTop && docAtTop) {
    basis = 'combined';
  } else if (resAtTop && docAtTop) {
    basis = 'residence_and_document';
  } else if (citAtTop && docAtTop) {
    basis = 'passport_and_document';
  } else if (docAtTop) {
    basis = 'document_only';
  }

  const validityWarnings = documentEval.validityWarnings ?? [];
  const combinedValidityRequirements: ApplicableValidityRequirement[] = [
    ...(citResCombined.applicableValidityRequirements ?? []),
    ...(documentEval.applicableValidityRequirements ?? []),
  ];

  // Case 3a: Document strictly beats both Citizenship and Residence -> upgrade final result
  if (docRank > Math.max(citVerifiedRank, resVerifiedRank)) {
    const isHeldVisa = documentEval.category === 'visa_held';
    const requiredCombination = isHeldVisa
      ? `Valid passport + ${documentEval.qualifyingDocumentLabel}`
      : requiresJointResidence
        ? `Valid passport + Legal residence (${residence?.issuingJurisdiction ?? documentEval.requiredResidenceJurisdictions?.join('/')}) + ${documentEval.qualifyingDocumentLabel}`
        : `Valid passport + ${documentEval.qualifyingDocumentLabel}`;

    const basisExplanation = isHeldVisa
      ? documentEval.reason
      : requiresJointResidence
        ? `Upgraded to ${documentEval.category.replace(/_/g, ' ')} via ${residence?.issuingJurisdiction ?? 'legal residence'} + ${documentEval.qualifyingDocumentLabel} (${documentEval.recognizedDocumentCategory}).`
        : `Upgraded from ${citResCombined.category.replace(/_/g, ' ')} to ${documentEval.category.replace(/_/g, ' ')} via ${documentEval.qualifyingDocumentLabel} (${documentEval.recognizedDocumentCategory}).`;

    return withFinalizedEligibilityState({
      destinationCode: citizenship.destinationCode,
      category: documentEval.category,
      confidenceStatus: 'verified_official',
      eligibilityBasis: basis,
      maxStayDays: documentEval.maxStayDays,
      stayPeriodNotes: documentEval.stayPeriodNotes,
      conditions: Array.from(new Set(documentEval.conditions)),
      sources: mergeSources([documentEval.sources, citResCombined.sources]),
      lastVerifiedAt: maxIsoDate([
        documentEval.lastVerifiedAt,
        citResCombined.lastVerifiedAt,
      ]),
      warnings: validityWarnings,
      ruleId: documentEval.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence?.recognizedResidenceCategory ?? null,
      documentResult: documentEval,
      qualifyingDocumentId: documentEval.qualifyingDocumentId,
      qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
      requiredCombination,
      pendingQuestions: combinedPending,
      basisExplanation,
      researchRecord: citizenship.researchRecord,
      applicableValidityRequirements:
        combinedValidityRequirements.length > 0
          ? combinedValidityRequirements
          : undefined,
    });
  }

  // Case 3b: Document ties at the top verified category with Residence or Citizenship
  if (docAtTop) {
    const pickDocStay =
      documentEval.maxStayDays !== null &&
      (citResCombined.maxStayDays === null ||
        documentEval.maxStayDays > citResCombined.maxStayDays);

    return withFinalizedEligibilityState({
      ...citResCombined,
      eligibilityBasis: basis,
      maxStayDays: pickDocStay ? documentEval.maxStayDays : citResCombined.maxStayDays,
      stayPeriodNotes: pickDocStay
        ? documentEval.stayPeriodNotes
        : citResCombined.stayPeriodNotes,
      conditions: Array.from(
        new Set([...citResCombined.conditions, ...documentEval.conditions])
      ),
      sources: mergeSources([citResCombined.sources, documentEval.sources]),
      lastVerifiedAt: maxIsoDate([
        citResCombined.lastVerifiedAt,
        documentEval.lastVerifiedAt,
      ]),
      warnings: Array.from(new Set([...citResCombined.warnings, ...validityWarnings])),
      documentResult: documentEval,
      qualifyingDocumentId: documentEval.qualifyingDocumentId,
      qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
      pendingQuestions: combinedPending,
      requiredCombination:
        basis === 'combined'
          ? 'Passport, Legal Residence, and Additional Document independently qualify'
          : basis === 'residence_and_document'
            ? `${residence?.recognizedResidenceCategory ?? residence?.issuingJurisdiction} + ${documentEval.qualifyingDocumentLabel} both qualify`
            : `Passport and ${documentEval.qualifyingDocumentLabel} both qualify`,
      basisExplanation:
        basis === 'residence_and_document'
          ? `Both legal residence (${residence?.issuingJurisdiction}) and ${documentEval.qualifyingDocumentLabel} grant ${documentEval.category.replace(/_/g, ' ')} access.`
          : `Both your citizenship passport and ${documentEval.qualifyingDocumentLabel} grant ${documentEval.category.replace(/_/g, ' ')} access.`,
      applicableValidityRequirements:
        combinedValidityRequirements.length > 0
          ? combinedValidityRequirements
          : undefined,
    });
  }

  // Case 3c: Citizenship or Residence already grants strictly MORE permissive access
  return withFinalizedEligibilityState({
    ...citResCombined,
    sources: mergeSources([citResCombined.sources, documentEval.sources]),
    documentResult: documentEval,
    qualifyingDocumentId: documentEval.qualifyingDocumentId,
    qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
    pendingQuestions: combinedPending,
    requiredCombination: null,
    basisExplanation: `${citResCombined.basisExplanation ?? ''} (${documentEval.qualifyingDocumentLabel} also covers ${documentEval.category === 'visa_held' ? 'entry via held visa' : documentEval.category.replace(/_/g, ' ')}, while your active profile already grants ${citResCombined.category.replace(/_/g, ' ')} access.)`.trim(),
    applicableValidityRequirements:
      combinedValidityRequirements.length > 0
        ? combinedValidityRequirements
        : undefined,
  });
}

