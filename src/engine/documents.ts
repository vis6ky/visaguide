import type {
  AdditionalDocumentCategory,
  AdditionalTravelDocument,
  CitizenshipOutcomeSnapshot,
  DocumentEligibilityResult,
  DocumentEvaluationStatus,
  DocumentRuleRecord,
  EligibilityBasis,
  EligibilityResult,
  ResidenceEligibilityResult,
  RuleSourceRef,
  SingleDocumentEvaluation,
  TravelProfile,
} from './types';
import {
  VISA_CATEGORY_RANK,
  combineCitizenshipAndResidence,
} from './residence';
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
    return {
      documentId: doc.documentId.trim() || `doc_${idx + 1}`,
      category: doc.category,
      issuingJurisdiction,
      documentType:
        doc.documentType.trim() || getDefaultDocumentTypeLabel(doc.category),
      validityStatus: doc.validityStatus,
      expiryDate,
      entryAllowance: doc.entryAllowance,
      previouslyUsed: Boolean(doc.previouslyUsed),
      restrictions:
        doc.restrictions && doc.restrictions.length > 0
          ? [...doc.restrictions]
          : ['unrestricted'],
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

const SCHENGEN_ISSUING_CODES = new Set([
  'EU', 'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
]);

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
    | 'not_qualified'
    | 'expired'
    | 'conflicting'
    | 'partially_verified'
    | 'unverified';
  reason: string;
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

  // 3. Document validity status & expiry check (expired documents NEVER qualify)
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
  }

  // 4. Citizenship applicability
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

  // 6. Entry allowance check (single / double / multiple)
  if (
    rule.requiredEntryAllowances !== null &&
    !rule.requiredEntryAllowances.includes(doc.entryAllowance)
  ) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} is ${doc.entryAllowance}-entry; destination requires a ${rule.requiredEntryAllowances.join(' or ')}-entry document (${rule.recognizedDocumentCategory}).`,
    };
  }

  // 7. Previously used check
  if (rule.requiresPreviouslyUsed && !doc.previouslyUsed) {
    return {
      rule,
      status: 'not_qualified',
      reason: `${docLabel} has not been previously used; ${rule.destinationCode} requires prior entry/use in the issuing jurisdiction.`,
    };
  }

  // 8. Restriction checks (transit-only & electronic-only restrictions)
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

  return {
    rule,
    status: 'qualified',
    reason: `${docLabel} qualifies as ${rule.recognizedDocumentCategory} for ${rule.category.replace(/_/g, ' ')} access.`,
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
  const matchingRules = candidateRules.filter(
    (r) => r.destinationCode === destinationCode && matchesRuleDocumentAndIssuer(doc, r)
  );

  // Even when no rule exists on a corridor, surface explicit expired/invalid doc state clearly
  if (matchingRules.length === 0) {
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

  if (qualified.length > 0) {
    const best = qualified[0];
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
        VISA_CATEGORY_RANK[b.visaCategory!] - VISA_CATEGORY_RANK[a.visaCategory!]
    );

  if (qualified.length > 0) {
    const best = qualified[0];
    return {
      status: 'qualified',
      category: best.visaCategory,
      confidenceStatus: 'verified_official',
      qualifyingDocumentId: best.documentId,
      qualifyingDocumentLabel: best.documentLabel,
      recognizedDocumentCategory: best.recognizedDocumentCategory,
      maxStayDays: best.maxStayDays,
      stayPeriodNotes: best.stayPeriodNotes,
      conditions: best.conditions,
      sources: best.sources,
      lastVerifiedAt: best.lastVerifiedAt,
      ruleId: best.ruleId,
      reason: best.reason,
      evaluatedDocuments,
    };
  }

  const priorityOrder: DocumentEvaluationStatus[] = [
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

/**
 * Deterministic 3-layer precedence combiner:
 * 1. Citizenship passport rules
 * 2. Legal residence permit rules (Phase 3)
 * 3. Additional travel document rules (Phase 4)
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

  // 1. Conflicting rule on ANY active layer forces Unknown / Grey (`conflicting`)
  if (
    citResCombined.confidenceStatus === 'conflicting' ||
    documentEval.status === 'conflicting'
  ) {
    return {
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
      basisExplanation:
        'Conflicting official rules exist for this destination and document combination; displayed as Unknown (Grey) until reconciled.',
    };
  }

  // 2. If no additional document qualified, preserve citizenship+residence outcome + document diagnostics
  if (documentEval.status !== 'qualified' || !documentEval.category) {
    const warnings = [...citResCombined.warnings];
    if (
      documentEval.status === 'partially_verified' ||
      documentEval.status === 'unverified'
    ) {
      warnings.push(documentEval.reason);
    }

    const updatedExplanation =
      documentEval.status === 'missing'
        ? (citResCombined.basisExplanation ?? documentEval.reason)
        : citResCombined.confidenceStatus === 'verified_official'
          ? `${citResCombined.basisExplanation ?? ''} ${documentEval.reason}`.trim()
          : documentEval.reason;

    return {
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
      basisExplanation: updatedExplanation,
    };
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

  let basis: EligibilityBasis = citResCombined.eligibilityBasis;
  if (citAtTop && resAtTop && docAtTop) {
    basis = 'combined';
  } else if (resAtTop && docAtTop) {
    basis = 'residence_and_document';
  } else if (citAtTop && docAtTop) {
    basis = 'passport_and_document';
  } else if (docAtTop) {
    basis = 'document_only';
  }

  // Case 3a: Document strictly beats both Citizenship and Residence -> upgrade final result
  if (docRank > Math.max(citVerifiedRank, resVerifiedRank)) {
    return {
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
      warnings: [],
      ruleId: documentEval.ruleId,
      citizenshipResult: citizenshipSnapshot,
      residenceResult: residence,
      recognizedResidenceCategory: residence?.recognizedResidenceCategory ?? null,
      documentResult: documentEval,
      qualifyingDocumentId: documentEval.qualifyingDocumentId,
      qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
      requiredCombination: `Valid passport + ${documentEval.qualifyingDocumentLabel}`,
      basisExplanation: `Upgraded from ${citResCombined.category.replace(/_/g, ' ')} to ${documentEval.category.replace(/_/g, ' ')} via ${documentEval.qualifyingDocumentLabel} (${documentEval.recognizedDocumentCategory}).`,
      researchRecord: citizenship.researchRecord,
    };
  }

  // Case 3b: Document ties at the top verified category with Residence or Citizenship
  if (docAtTop) {
    const pickDocStay =
      documentEval.maxStayDays !== null &&
      (citResCombined.maxStayDays === null ||
        documentEval.maxStayDays > citResCombined.maxStayDays);

    return {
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
      documentResult: documentEval,
      qualifyingDocumentId: documentEval.qualifyingDocumentId,
      qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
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
    };
  }

  // Case 3c: Citizenship or Residence already grants strictly MORE permissive access
  return {
    ...citResCombined,
    sources: mergeSources([citResCombined.sources, documentEval.sources]),
    documentResult: documentEval,
    qualifyingDocumentId: documentEval.qualifyingDocumentId,
    qualifyingDocumentLabel: documentEval.qualifyingDocumentLabel,
    requiredCombination: null,
    basisExplanation: `${citResCombined.basisExplanation ?? ''} (${documentEval.qualifyingDocumentLabel} also offers ${documentEval.category.replace(/_/g, ' ')}, which is less permissive than your active ${citResCombined.category.replace(/_/g, ' ')} access.)`.trim(),
  };
}
