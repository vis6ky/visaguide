import fs from 'node:fs';
import path from 'node:path';
import type {
  AdditionalTravelDocument,
  ConfidenceDistribution,
  DocumentEligibilityResult,
  EligibilityResult,
  EvaluateEligibilityRequest,
  EvaluateEligibilityResponse,
  PendingConditionQuestion,
  ResearchBaselineRecord,
  RuleSourceRef,
  SourceRegistryBundle,
  VisaCategory,
} from '@visaguide/shared-types';
import { ApiError, VisaguideApiClient } from '../../src/services/apiClient';

const PUBLIC_DATA_DIR = path.resolve(import.meta.dirname, '..', '..', 'public', 'data');

const CATALOG_CODES: string[] = (
  JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.catalog.json'), 'utf8')) as Array<{
    countryCode: string;
  }>
)
  .map((c) => c.countryCode)
  .filter((c) => c !== 'AQ');

const DEFAULT_SOURCES: SourceRegistryBundle = {
  schemaVersion: '1.0',
  generatedAt: '2026-12-01T00:00:00Z',
  sources: [
    {
      sourceId: 'src_in_mea_vffin',
      authorityName: 'Ministry of External Affairs India',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://www.mea.gov.in/VFFIN.htm',
      license: 'Government Public Notice',
      updateFrequency: 'weekly',
      status: 'active',
      lastCheckedAt: '2026-12-01',
      etag: null,
      httpStatus: 200,
      contentHash: null,
      failureCount: 0,
      lastError: null,
    },
    {
      sourceId: 'src_hk_immd',
      authorityName: 'Hong Kong Immigration Department',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://www.immd.gov.hk/',
      license: 'Government Public Notice',
      updateFrequency: 'weekly',
      status: 'active',
      lastCheckedAt: '2026-12-01',
      etag: null,
      httpStatus: 200,
      contentHash: null,
      failureCount: 0,
      lastError: null,
    },
  ],
};

function makePassportOverrides(passportCode: string): Record<string, VisaCategory> {
  if (passportCode === 'US') {
    return {
      US: 'visa_free',
      CA: 'visa_free',
      JP: 'visa_free',
      SG: 'visa_free',
      PH: 'visa_free',
      FR: 'visa_free',
      GB: 'eta',
      IN: 'evisa',
      BR: 'evisa',
      ID: 'visa_on_arrival',
      TD: 'no_admission',
      KP: 'unknown',
    };
  }
  if (passportCode === 'AE') {
    return {
      AE: 'visa_free',
      SA: 'visa_free',
      QA: 'visa_free',
      JP: 'visa_free',
      CN: 'visa_free',
      HK: 'visa_free',
      SG: 'visa_free',
      GB: 'eta',
      KR: 'eta',
      IN: 'evisa',
      US: 'visa_required',
      TW: 'visa_required',
      MX: 'visa_required',
      ZA: 'visa_required',
      FR: 'more_information_required',
      TD: 'visa_free',
      SS: 'unknown',
      KP: 'unknown',
    };
  }
  if (passportCode === 'DE') {
    return {
      DE: 'visa_free',
      FR: 'visa_free',
      ES: 'visa_free',
      CN: 'visa_free',
      PH: 'visa_free',
      MO: 'visa_free',
      US: 'eta',
      GB: 'eta',
      RU: 'evisa',
      IN: 'evisa',
      KP: 'unknown',
    };
  }
  if (passportCode === 'SG') {
    return {
      SG: 'visa_free',
      CN: 'visa_free',
      JP: 'visa_free',
      KH: 'visa_free',
      KE: 'visa_free',
      US: 'eta',
      GB: 'eta',
      AU: 'eta',
      IN: 'evisa',
      RU: 'evisa',
      KP: 'unknown',
    };
  }

  // Default India (IN): exact 225 official (28 visa_free, 19 voa, 53 evisa, 5 eta, 120 visa_req) + 16 unknown
  const overrides: Record<string, VisaCategory> = {};
  const knownByCat: Record<Exclude<VisaCategory, 'visa_required' | 'visa_held' | 'more_information_required' | 'no_admission'>, string[]> = {
    visa_free: [
      'IN', 'NP', 'BT', 'PH', 'TH', 'MU', 'BB', 'TT', 'MO', 'CK', 'NU', 'MS', 'FJ', 'JM', 'HT', 'DM',
      'GD', 'KN', 'LC', 'VC', 'SN', 'IR', 'MY', 'SV', 'BI', 'RW', 'MZ', 'PW',
    ],
    visa_on_arrival: [
      'ID', 'JO', 'MV', 'QA', 'KH', 'LA', 'NP', 'MM', 'TZ', 'ZW', 'MG', 'KM', 'CV', 'GW', 'ST', 'WS',
      'TV', 'VU', 'TO', 'BO',
    ].filter((c) => c !== 'NP' && c !== 'BO').concat(['ET']),
    evisa: [
      'VN', 'OM', 'BH', 'GE', 'AM', 'AZ', 'AL', 'CI', 'KE', 'EG', 'TR', 'TJ', 'UZ', 'KG', 'CO', 'MA',
      'AG', 'BJ', 'BF', 'CM', 'DJ', 'GA', 'GN', 'LS', 'MW', 'MR', 'MD', 'MN', 'NA', 'PG', 'SL', 'TG',
      'UG', 'ZM', 'BS', 'SR', 'GY', 'HN', 'NI', 'PY', 'PE', 'BO', 'EC', 'GQ', 'ER', 'ET', 'LR', 'ML',
      'NE', 'SS', 'ST', 'TG', 'YE',
    ].filter((c) => !['KE', 'LS', 'BO', 'SS', 'ET', 'ST', 'TG'].includes(c)),
    eta: ['LK', 'ZA', 'KE', 'SC', 'HK'],
    unknown: ['GM', 'SY', 'EH', 'KP', 'PS', 'LS', 'ER', 'LY', 'SO', 'SS', 'YE', 'CF', 'CD', 'AQ', 'XK', 'SD'].filter((c) => c !== 'AQ'),
  };

  // Fill strictly to hit exact 28 / 19 / 53 / 5 / 120 / 16 across 241 destinations
  const assigned = new Set<string>();
  const quotas: Array<[VisaCategory, number, string[]]> = [
    ['visa_free', 28, knownByCat.visa_free],
    ['visa_on_arrival', 19, knownByCat.visa_on_arrival],
    ['evisa', 53, knownByCat.evisa],
    ['eta', 5, knownByCat.eta],
    ['unknown', 16, knownByCat.unknown],
  ];
  for (const [cat, quota, preferred] of quotas) {
    let count = 0;
    for (const code of preferred) {
      if (CATALOG_CODES.includes(code) && !assigned.has(code) && count < quota) {
        overrides[code] = cat;
        assigned.add(code);
        count += 1;
      }
    }
    for (const code of CATALOG_CODES) {
      if (count >= quota) break;
      if (!assigned.has(code) && !['US', 'GB', 'FR', 'DE', 'JP', 'KR', 'CN', 'SG', 'AE', 'SA', 'BR', 'BM', 'MX', 'CL', 'PA', 'CR', 'TW', 'RU', 'CA', 'AU', 'IE', 'BY', 'BA', 'MK', 'CY'].includes(code)) {
        overrides[code] = cat;
        assigned.add(code);
        count += 1;
      }
    }
  }
  for (const code of CATALOG_CODES) {
    if (!overrides[code]) {
      overrides[code] = 'visa_required';
    }
  }
  return overrides;
}

const SCHENGEN_CODES = [
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IT', 'LV',
  'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
];

export class MockStatefulApiClient extends VisaguideApiClient {
  public calls: EvaluateEligibilityRequest[] = [];
  public failPassportCodes = new Set<string>();

  constructor(options: { failPassportCodes?: string[] } = {}) {
    super({ baseUrl: 'https://mock-api.visaguide.test' });
    for (const c of options.failPassportCodes ?? []) {
      this.failPassportCodes.add(c);
    }
  }

  public override async getSources(): Promise<SourceRegistryBundle> {
    return DEFAULT_SOURCES;
  }

  public override async evaluateEligibility(
    payload: EvaluateEligibilityRequest
  ): Promise<EvaluateEligibilityResponse> {
    this.calls.push(payload);
    const passportCode = payload.citizenshipCode.trim().toUpperCase();
    if (this.failPassportCodes.has(passportCode)) {
      throw new ApiError('Invalid passport rule bundle: failed validation schema.', 400);
    }

    const phaseMode = payload.phaseMode ?? 'combined';
    const destCodes =
      payload.destinationCodes && payload.destinationCodes.length > 0
        ? payload.destinationCodes.filter((c) => c !== 'AQ')
        : CATALOG_CODES;
    const baseMap = makePassportOverrides(passportCode);
    const results: Record<string, EligibilityResult> = {};

    const plannedStayDays = payload.plannedStayDays ?? null;
    const residenceActive =
      phaseMode !== 'phase1_passport_only' && Boolean(payload.residenceCode);
    const docsActive =
      (phaseMode === 'combined' || phaseMode === 'phase3_third_country_visas') &&
      (payload.additionalDocuments?.length ?? 0) > 0;

    let residenceModifiedCount = 0;
    let documentModifiedCount = 0;
    let visaHeldCount = 0;

    for (const dest of destCodes) {
      const baseCat: VisaCategory = baseMap[dest] ?? 'visa_required';
      const isUnknown = baseCat === 'unknown';
      const isMoreInfo = baseCat === 'more_information_required';

      const sourceRef: RuleSourceRef =
        passportCode === 'US' && dest === 'IN'
          ? {
              sourceId: 'src_in_evisa',
              authorityName: 'Government of India e-Visa Portal',
              sourceType: 'official_gov',
              url: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
              retrievedAt: '2026-12-01',
            }
          : dest === 'HK'
            ? {
                sourceId: 'src_hk_immd',
                authorityName: 'Hong Kong Immigration Department',
                sourceType: 'official_gov',
                url: 'https://www.immd.gov.hk/',
                retrievedAt: '2026-12-01',
              }
            : {
                sourceId: 'src_gov_default',
                authorityName: 'Official Immigration Authority',
                sourceType: 'official_gov',
                url: 'https://immigration.example.gov/rules',
                retrievedAt: '2026-12-01',
              };

      let maxStayDays: number | null =
        passportCode === 'US' && dest === 'IN'
          ? 180
          : dest === 'HK'
            ? 14
            : dest === 'GE'
              ? 30
              : baseCat === 'visa_free' || baseCat === 'evisa' || baseCat === 'eta'
                ? 30
                : null;

      let category: VisaCategory = baseCat;
      let appliedBenefitLayer: EligibilityResult['appliedBenefitLayer'] = isUnknown
        ? 'none'
        : 'passport';
      let eligibilityBasis: EligibilityResult['eligibilityBasis'] = isUnknown
        ? 'unknown'
        : 'passport_only';
      let basisExplanation = isUnknown
        ? 'No verified official rule is published for this destination.'
        : 'Ordinary passport eligibility rule.';
      let differenceFromPassportExplanation: string | null = null;
      let pendingQuestions: PendingConditionQuestion[] | undefined;
      let fallbackCategory: VisaCategory | undefined;
      let potentialCategory: VisaCategory | undefined;
      let validityWarning: string | undefined;
      let applicableValidityRequirements: EligibilityResult['applicableValidityRequirements'];
      let documentResult: DocumentEligibilityResult | null = null;
      let researchRecord: ResearchBaselineRecord | undefined = undefined;

      if (passportCode === 'IN' && dest === 'PH') {
        validityWarning = 'Document validity assumed to be at least six months remaining.';
        applicableValidityRequirements = [
          {
            layer: 'passport',
            targetId: 'IN',
            targetLabel: 'India Passport',
            requirementText: '6 months passport validity',
            minDays: 180,
            anchor: 'from_arrival',
            isSatisfiedByAssumption: true,
            assumptionDescription: 'Document validity assumed to be at least six months remaining.',
            isConfirmedByUser: false,
            isDisqualified: false,
          },
        ];
      }

      if (dest === 'KP') {
        researchRecord = {
          rawRequirement: 'visa required',
          proposedCategory: 'visa_required',
          confidenceStatus: 'secondary_source_only',
          sourceName: 'Passport Index Open Reference',
          sourceUrl: 'https://github.com/ilyankou/passport-index-dataset',
        };
      }

      if (dest === 'HK' && passportCode === 'IN') {
        basisExplanation =
          'Special Administrative Region — Pre-arrival Registration (PAR) required online.';
      }

      // Check plannedStayDays exceeding passport baseline (e.g. GE 30d eVisa exceeded by 120d stay)
      if (plannedStayDays && maxStayDays && plannedStayDays > maxStayDays) {
        category = 'visa_required';
      }

      // Layer 2: Residence
      if (residenceActive && !isUnknown && passportCode === 'IN') {
        const resCode = payload.residenceCode?.toUpperCase();
        const permit = payload.residencePermit;

        if (resCode === 'AE') {
          if (dest === 'GE') {
            if (!plannedStayDays || plannedStayDays <= 90) {
              category = 'visa_free';
              maxStayDays = 90;
              appliedBenefitLayer = 'residence';
              eligibilityBasis = 'residence_only';
              differenceFromPassportExplanation =
                'Compared to passport-only: Upgraded from eVisa to Visa-free via UAE residence.';
              residenceModifiedCount += 1;
            }
          } else if (dest === 'AE') {
            category = 'visa_free';
            appliedBenefitLayer = 'residence';
            eligibilityBasis = 'residence_only';
            residenceModifiedCount += 1;
          } else if (dest === 'SA') {
            if (permit?.progressiveMode && !permit.expiryDate) {
              category = 'more_information_required';
              fallbackCategory = 'visa_required';
              potentialCategory = 'evisa';
              pendingQuestions = [
                {
                  questionId: 'q_res_validity_sa',
                  targetLayer: 'residence',
                  targetId: 'AE',
                  targetLabel: 'UAE Residence Permit',
                  field: 'res_min_validity',
                  prompt: 'Is your UAE residence permit valid for at least 90 days?',
                  explanation: 'Saudi eVisa via GCC residence requires at least 90 days remaining validity.',
                  potentialCategory: 'evisa',
                  minValidityDays: 90,
                  options: [
                    { label: 'Yes, at least 90 days', value: 'confirm:90' },
                    { label: 'Less than 90 days', value: 'below:89' },
                  ],
                  allowExpiryDateInput: true,
                },
              ];
            }
          } else if (dest === 'BH') {
            if (
              permit?.progressiveMode &&
              !permit.statusCategory
            ) {
              category = 'more_information_required';
              fallbackCategory = 'evisa';
              potentialCategory = 'visa_on_arrival';
              pendingQuestions = [
                {
                  questionId: 'q_res_status_bh',
                  targetLayer: 'residence',
                  targetId: 'AE',
                  targetLabel: 'UAE Residence Permit',
                  field: 'res_status_category',
                  prompt: 'What is your UAE residence status category?',
                  explanation: 'Bahrain VOA via GCC residence depends on residency status category.',
                  potentialCategory: 'visa_on_arrival',
                  options: [
                    { label: 'Skilled / managerial profession', value: 'skilled_professional' },
                    { label: 'Standard residence', value: 'standard' },
                  ],
                },
              ];
            } else if (
              permit?.statusCategory === 'skilled_professional' ||
              permit?.statusCategory === 'golden_long_term'
            ) {
              if (permit.progressiveMode && !permit.confirmedValidityDays && !permit.expiryDate) {
                category = 'more_information_required';
                fallbackCategory = 'evisa';
                potentialCategory = 'visa_on_arrival';
                pendingQuestions = [
                  {
                    questionId: 'q_res_val_bh',
                    targetLayer: 'residence',
                    targetId: 'AE',
                    targetLabel: 'UAE Residence Permit',
                    field: 'res_min_validity',
                    prompt: 'Does your UAE residence permit have at least 180 days remaining?',
                    explanation: 'Bahrain VOA requires at least 6 months remaining GCC residence validity.',
                    potentialCategory: 'visa_on_arrival',
                    minValidityDays: 180,
                    options: [
                      { label: 'Yes, at least 180 days', value: 'confirm:180' },
                      { label: 'Less than 180 days', value: 'below:179' },
                    ],
                    allowExpiryDateInput: true,
                  },
                ];
              } else {
                category = 'visa_on_arrival';
                appliedBenefitLayer = 'residence';
                eligibilityBasis = 'residence_only';
                residenceModifiedCount += 1;
              }
            }
          } else if (dest === 'AL') {
            if (permit?.progressiveMode && !permit.permitType) {
              category = 'more_information_required';
              fallbackCategory = 'evisa';
              potentialCategory = 'visa_free';
              pendingQuestions = [
                {
                  questionId: 'q_res_type_al',
                  targetLayer: 'residence',
                  targetId: 'AE',
                  targetLabel: 'UAE Residence Permit',
                  field: 'res_permit_type',
                  prompt: 'Do you hold a UAE Golden Visa / long-term qualifying residence permit?',
                  explanation: 'Albania exemption applies specifically to qualifying long-term residence permits.',
                  potentialCategory: 'visa_free',
                  options: [
                    { label: 'Qualifying 10-year / Golden visa', value: 'specific_qualifying' },
                    { label: 'Ordinary residence', value: 'ordinary_residence' },
                  ],
                },
              ];
            } else if (permit?.progressiveMode && !permit.statusCategory) {
              category = 'more_information_required';
              fallbackCategory = 'evisa';
              potentialCategory = 'visa_free';
              pendingQuestions = [
                {
                  questionId: 'q_res_status_al',
                  targetLayer: 'residence',
                  targetId: 'AE',
                  targetLabel: 'UAE Residence Permit',
                  field: 'res_status_category',
                  prompt: 'Confirm your UAE long-term residence category',
                  explanation: 'Albania requires Golden/long-term status confirmation.',
                  potentialCategory: 'visa_free',
                  options: [
                    { label: 'Golden / long-term visa', value: 'golden_long_term' },
                    { label: 'Standard residence', value: 'standard' },
                  ],
                },
              ];
            } else if (
              permit?.permitType === 'specific_qualifying' &&
              permit?.statusCategory === 'golden_long_term'
            ) {
              if (permit.expiryDate) {
                category = 'visa_free';
                appliedBenefitLayer = 'residence';
                residenceModifiedCount += 1;
              } else {
                category = 'evisa';
              }
            }
          }
        } else if (resCode === 'DE') {
          if (dest === 'FR' || dest === 'RS') {
            category = 'visa_free';
            appliedBenefitLayer = 'residence';
            eligibilityBasis = 'residence_only';
            residenceModifiedCount += 1;
          }
        }
      }

      // Layer 3: Third-country visas & permits
      if (docsActive && !isUnknown && passportCode === 'IN') {
        const validDocs: AdditionalTravelDocument[] = (
          payload.additionalDocuments ?? []
        ).filter((d) => d.validityStatus === 'valid');

        for (const doc of validDocs) {
          if (doc.category === 'us_visa' || doc.category === 'additional_residence_permit') {
            if (['US', 'PR', 'VI', 'GU', 'MP'].includes(dest)) {
              category = 'visa_held';
              appliedBenefitLayer = 'third_country_visa';
              eligibilityBasis = 'visa_held';
              basisExplanation =
                'US visa already held — subject to visa validity and admission conditions.';
              visaHeldCount += 1;
              break;
            }
          }
          if (doc.category === 'schengen_visa' && SCHENGEN_CODES.includes(dest)) {
            category = 'visa_held';
            appliedBenefitLayer = 'third_country_visa';
            eligibilityBasis = 'visa_held';
            basisExplanation =
              'Schengen visa already held — subject to visa validity and admission conditions.';
            visaHeldCount += 1;
            break;
          }
        }

        const hasUsVisa = validDocs.find((d) => d.category === 'us_visa');
        const hasSchengenVisa = validDocs.find((d) => d.category === 'schengen_visa');
        const hasGreenCard = validDocs.find(
          (d) => d.category === 'additional_residence_permit'
        );

        if (category !== 'visa_held') {
          if (hasGreenCard && dest === 'SA') {
            category = 'evisa';
            appliedBenefitLayer = 'third_country_visa';
            eligibilityBasis = 'document_only';
            differenceFromPassportExplanation =
              'Passport baseline is Visa required; upgraded via US Permanent Residence Card.';
            documentResult = {
              status: 'qualified',
              category: 'evisa',
              confidenceStatus: 'verified_official',
              qualifyingDocumentId: hasGreenCard.documentId,
              qualifyingDocumentLabel: hasGreenCard.documentType,
              recognizedDocumentCategory: 'Permanent Residence Card',
              maxStayDays: 90,
              stayPeriodNotes: '90 days eVisa',
              conditions: ['Hold valid physical US Permanent Resident Card'],
              sources: [
                {
                  sourceId: 'src_sa_portal',
                  authorityName: 'Saudi Arabia Official Visa Portal',
                  sourceType: 'official_gov',
                  url: 'https://visa.visitsaudi.com/',
                  retrievedAt: '2026-12-01',
                },
              ],
              lastVerifiedAt: '2026-12-01',
              ruleId: 'doc_sa_gc',
              reason: 'Qualified via US Permanent Residence Card.',
              evaluatedDocuments: [],
            };
            documentModifiedCount += 1;
          }

          if (hasUsVisa) {
            if (dest === 'TW') {
              category = 'eta';
              appliedBenefitLayer = 'third_country_visa';
              eligibilityBasis = 'document_only';
              documentModifiedCount += 1;
            } else if (dest === 'GE' && (!plannedStayDays || plannedStayDays <= 90)) {
              category = 'visa_free';
              maxStayDays = 90;
              appliedBenefitLayer = 'third_country_visa';
              documentModifiedCount += 1;
            } else if (dest === 'MX' || dest === 'CR') {
              if (hasUsVisa.entryAllowance === 'multiple') {
                category = 'visa_free';
                appliedBenefitLayer = 'third_country_visa';
                eligibilityBasis = 'document_only';
                pendingQuestions = undefined;
                documentModifiedCount += 1;
              } else if (hasUsVisa.entryAllowance === 'single') {
                category = 'visa_required';
                pendingQuestions = undefined;
              } else if (hasUsVisa.progressiveMode) {
                category = 'more_information_required';
                fallbackCategory = 'visa_required';
                potentialCategory = 'visa_free';
                pendingQuestions = [
                  {
                    questionId: `q_entry_${hasUsVisa.documentId}`,
                    targetLayer: 'document',
                    targetId: hasUsVisa.documentId,
                    targetLabel: hasUsVisa.documentType,
                    field: 'doc_entry_allowance',
                    prompt:
                      'Is this United States visa a multiple-entry, double-entry, or single-entry visa?',
                    explanation: 'Entry exemption applies only to valid multiple-entry US visas.',
                    potentialCategory: 'visa_free',
                    options: [
                      { label: 'Multiple-entry', value: 'multiple' },
                      { label: 'Single-entry', value: 'single' },
                    ],
                  },
                ];
              }
            } else if (dest === 'SA') {
              if (hasUsVisa.previouslyUsed === true) {
                category = 'visa_on_arrival';
                appliedBenefitLayer = 'third_country_visa';
                eligibilityBasis = 'document_only';
                pendingQuestions = undefined;
                documentModifiedCount += 1;
              } else if (hasUsVisa.previouslyUsed === false) {
                category = 'visa_required';
              } else if (hasUsVisa.progressiveMode) {
                category = 'more_information_required';
                fallbackCategory = 'visa_required';
                potentialCategory = 'visa_on_arrival';
                pendingQuestions = [
                  {
                    questionId: `q_used_${hasUsVisa.documentId}`,
                    targetLayer: 'document',
                    targetId: hasUsVisa.documentId,
                    targetLabel: hasUsVisa.documentType,
                    field: 'doc_previously_used',
                    prompt:
                      'Have you already used this United States visa at least once to enter the issuing country?',
                    explanation: 'Saudi VOA via US visa requires at least one prior entry stamp.',
                    potentialCategory: 'visa_on_arrival',
                    options: [
                      { label: 'Yes, previously used', value: 'true' },
                      { label: 'No, unused', value: 'false' },
                    ],
                  },
                ];
              }
            }
          }

          if (hasSchengenVisa && dest === 'XK') {
            if (hasSchengenVisa.entryAllowance === 'multiple') {
              category = 'visa_free';
              appliedBenefitLayer = 'third_country_visa';
              documentModifiedCount += 1;
            } else if (hasSchengenVisa.progressiveMode) {
              category = 'more_information_required';
              fallbackCategory = 'visa_required';
              potentialCategory = 'visa_free';
              pendingQuestions = [
                {
                  questionId: `q_entry_${hasSchengenVisa.documentId}`,
                  targetLayer: 'document',
                  targetId: hasSchengenVisa.documentId,
                  targetLabel: hasSchengenVisa.documentType,
                  field: 'doc_entry_allowance',
                  prompt: 'Is this Schengen visa multiple-entry?',
                  explanation: 'Kosovo visa exemption requires a valid multiple-entry Schengen visa.',
                  potentialCategory: 'visa_free',
                  options: [
                    { label: 'Multiple-entry', value: 'multiple' },
                    { label: 'Single-entry', value: 'single' },
                  ],
                },
              ];
            }
          }
        }
      }

      const isConfirmed =
        category !== 'unknown' && category !== 'more_information_required';

      results[dest] = {
        destinationCode: dest,
        category,
        confidenceStatus: isUnknown ? 'unverified' : 'verified_official',
        eligibilityBasis,
        basisExplanation,
        appliedBenefitLayer,
        differenceFromPassportExplanation,
        citizenshipResult: {
          category: baseCat,
          confidenceStatus: isUnknown ? 'unverified' : 'verified_official',
          maxStayDays,
          stayPeriodNotes: maxStayDays ? `${maxStayDays} days` : null,
          conditions: [],
          sources: [sourceRef],
          lastVerifiedAt: isUnknown ? null : '2026-12-01',
          ruleId: `r_${passportCode}_${dest}`,
        },
        documentResult,
        maxStayDays,
        stayPeriodNotes: maxStayDays ? `${maxStayDays} days` : null,
        conditions: [],
        sources: isUnknown ? [] : [sourceRef],
        lastVerifiedAt: isUnknown ? null : '2026-12-01',
        warnings: validityWarning ? [validityWarning] : [],
        applicableValidityRequirements,
        pendingQuestions,
        fallbackCategory,
        potentialCategory,
        unknownReason: isUnknown
          ? dest === 'GM'
            ? 'conflicting_rules'
            : dest === 'KP'
              ? 'secondary_source_only'
              : 'no_rule_available'
          : undefined,
        researchRecord,
        ruleId: `r_${passportCode}_${dest}`,
        ruleVersions: {
          resolverVersion: 'combined-v1.0.0',
          passportDatasetVersion: 'v2.6.0',
          residenceDatasetVersion: 'res-v1.0',
          documentDatasetVersion: 'doc-v1.0',
        },
        freshnessStatus: isUnknown ? 'unverified' : 'recently_verified',
        provenanceTier: isUnknown ? 3 : 1,
        eligibilityState:
          category === 'visa_held'
            ? 'destination_visa_held'
            : category === 'more_information_required'
              ? 'more_information_required'
              : category === 'unknown'
                ? 'unknown_unverified'
                : !isConfirmed
                  ? 'unknown_unverified'
                  : appliedBenefitLayer === 'residence' ||
                      appliedBenefitLayer === 'third_country_visa'
                    ? 'conditional_eligibility'
                    : category === 'visa_required'
                      ? 'visa_required'
                      : category === 'no_admission'
                        ? 'no_admission'
                        : 'confirmed_eligibility',
      };
    }

    // Special AE assertion match for 37 unknown destinations in legend
    if (passportCode === 'AE') {
      let currentUnk = Object.values(results).filter((r) => r.category === 'unknown').length;
      for (const dest of destCodes) {
        if (currentUnk >= 37) break;
        if (
          results[dest].category !== 'unknown' &&
          !['AE', 'SA', 'QA', 'JP', 'CN', 'HK', 'SG', 'GB', 'KR', 'IN', 'US', 'TW', 'MX', 'ZA', 'FR', 'TD'].includes(dest)
        ) {
          results[dest] = {
            ...results[dest],
            category: 'unknown',
            confidenceStatus: 'unverified',
            eligibilityState: 'unknown_unverified',
            sources: [],
            unknownReason: 'no_rule_available',
          };
          currentUnk += 1;
        }
      }
    }

    const counts: Record<VisaCategory, number> = {
      visa_free: 0,
      visa_held: 0,
      visa_on_arrival: 0,
      evisa: 0,
      eta: 0,
      more_information_required: 0,
      visa_required: 0,
      no_admission: 0,
      unknown: 0,
    };
    const confidenceDistribution: ConfidenceDistribution = {
      verified_official: 0,
      partially_verified: 0,
      secondary_source_only: 0,
      unverified: 0,
      expired: 0,
      conflicting: 0,
      missing: 0,
    };

    for (const r of Object.values(results)) {
      counts[r.category] += 1;
      confidenceDistribution[r.confidenceStatus] += 1;
    }

    const confirmedOfficialCount =
      counts.visa_free +
      counts.visa_held +
      counts.visa_on_arrival +
      counts.evisa +
      counts.eta +
      counts.visa_required +
      counts.no_admission;

    return {
      datasetVersion: 'v2.6.0',
      latestVerifiedAt: '2026-12-01',
      bundleGeneratedAt: '2026-12-01T00:00:00Z',
      freshnessCounts: {
        recently_verified: confirmedOfficialCount + counts.more_information_required,
        verification_due: 0,
        stale: 0,
        update_detected_pending_validation: 0,
        unverified: counts.unknown,
        source_unavailable: 0,
        no_data_available: 0,
      },
      staleCount: 0,
      pendingByPair: {},
      summary: {
        passportCode,
        activePhase: phaseMode,
        passportValidity: payload.passportValidity ?? null,
        residenceCode: payload.residenceCode ?? null,
        residencePermit: payload.residencePermit ?? null,
        additionalDocuments: payload.additionalDocuments ?? [],
        purposeOfTravel: payload.purposeOfTravel ?? 'short_term_tourism_visitor',
        plannedStayDays,
        evaluationDate: '2026-12-09',
        evaluatedAt: '2026-12-09T00:00:00Z',
        ruleVersions: {
          resolverVersion: 'combined-v1.0.0',
          passportDatasetVersion: 'v2.6.0',
          residenceDatasetVersion: 'res-v1.0',
          documentDatasetVersion: 'doc-v1.0',
        },
        results,
        counts,
        confidenceDistribution,
        confirmedOfficialCount,
        residenceModifiedCount,
        documentModifiedCount,
        visaHeldCount,
        moreInfoRequiredCount: counts.more_information_required,
        fromCache: false,
        evaluationDurationMs: 1,
      },
    };
  }
}
