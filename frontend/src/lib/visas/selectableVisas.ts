import type {
  AdditionalDocumentCategory,
  ThirdCountryVisaSubcategory,
} from '@visaguide/shared-types';

export interface SelectableVisaOption {
  id: string;
  label: string;
  shortLabel: string;
  category: AdditionalDocumentCategory;
  visaSubcategory?: ThirdCountryVisaSubcategory | null;
  issuingJurisdiction: string;
}

/**
 * Extensible registry of selectable valid visas and residence permits shown in
 * "Other valid visas or residence permits".
 * Adding new document types here automatically exposes them in search, multi-select, and engine evaluation.
 */
export const SELECTABLE_VISA_OPTIONS: readonly SelectableVisaOption[] = [
  {
    id: 'visa_us',
    label: 'United States visa',
    shortLabel: 'United States',
    category: 'us_visa',
    issuingJurisdiction: 'US',
  },
  {
    id: 'visa_uk',
    label: 'United Kingdom visa',
    shortLabel: 'United Kingdom',
    category: 'uk_visa',
    issuingJurisdiction: 'GB',
  },
  {
    id: 'visa_schengen',
    label: 'Schengen visa',
    shortLabel: 'Schengen',
    category: 'schengen_visa',
    issuingJurisdiction: 'EU',
  },
  {
    id: 'visa_ca',
    label: 'Canadian visa',
    shortLabel: 'Canada',
    category: 'canadian_visa',
    issuingJurisdiction: 'CA',
  },
  {
    id: 'visa_au',
    label: 'Australian visa',
    shortLabel: 'Australia',
    category: 'australian_visa',
    issuingJurisdiction: 'AU',
  },
  {
    id: 'visa_jp',
    label: 'Japan visa',
    shortLabel: 'Japan',
    category: 'national_visa',
    issuingJurisdiction: 'JP',
  },
  {
    id: 'visa_sg',
    label: 'Singapore visa',
    shortLabel: 'Singapore',
    category: 'national_visa',
    issuingJurisdiction: 'SG',
  },
  {
    id: 'visa_kr',
    label: 'South Korea visa',
    shortLabel: 'South Korea',
    category: 'national_visa',
    issuingJurisdiction: 'KR',
  },
  {
    id: 'visa_nz',
    label: 'New Zealand visa',
    shortLabel: 'New Zealand',
    category: 'national_visa',
    issuingJurisdiction: 'NZ',
  },
  {
    id: 'visa_ie',
    label: 'Ireland visa',
    shortLabel: 'Ireland',
    category: 'national_visa',
    issuingJurisdiction: 'IE',
  },
  {
    id: 'permit_us_pr',
    label: 'US Residence Permit / Green Card',
    shortLabel: 'US PR',
    category: 'additional_residence_permit',
    visaSubcategory: 'residence_permit',
    issuingJurisdiction: 'US',
  },
  {
    id: 'permit_uk_residence',
    label: 'UK Residence Permit / ILR',
    shortLabel: 'UK PR',
    category: 'additional_residence_permit',
    visaSubcategory: 'residence_permit',
    issuingJurisdiction: 'GB',
  },
  {
    id: 'permit_schengen_pr',
    label: 'Schengen / EU Residence Permit',
    shortLabel: 'EU PR',
    category: 'additional_residence_permit',
    visaSubcategory: 'residence_permit',
    issuingJurisdiction: 'EU',
  },
  {
    id: 'permit_ca_pr',
    label: 'Canada Permanent Resident Card',
    shortLabel: 'CA PR',
    category: 'additional_residence_permit',
    visaSubcategory: 'residence_permit',
    issuingJurisdiction: 'CA',
  },
];

export function filterSelectableVisas(
  options: readonly SelectableVisaOption[],
  query: string
): SelectableVisaOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      opt.shortLabel.toLowerCase().includes(q) ||
      opt.issuingJurisdiction.toLowerCase().includes(q)
  );
}

export function formatSelectedVisasSummary(
  selectedOptions: readonly SelectableVisaOption[]
): string {
  if (selectedOptions.length === 0) return '';
  if (selectedOptions.length === 1) return selectedOptions[0].label;
  return selectedOptions.map((opt) => opt.shortLabel).join(', ');
}
