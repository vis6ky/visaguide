export type EntityType =
  | 'sovereign'
  | 'territory'
  | 'sar'
  | 'disputed'
  | 'indeterminate';

export interface RawNaturalEarthProperties {
  NAME?: string;
  NAME_LONG?: string;
  ADMIN?: string;
  FORMAL_EN?: string;
  TYPE?: string;
  ISO_A2?: string;
  ISO_A2_EH?: string;
  ISO_A3?: string;
  ISO_A3_EH?: string;
  ISO_N3?: string;
  ADM0_A3?: string;
  SOV_A3?: string;
  REGION_UN?: string;
  SUBREGION?: string;
  POP_EST?: number;
  LABEL_X?: number;
  LABEL_Y?: number;
  [key: string]: unknown;
}

export interface NormalizedCountryProperties {
  countryCode: string;
  iso3: string;
  numericCode: string | null;
  name: string;
  officialName: string;
  region: string;
  subregion: string;
  entityType: EntityType;
  parentIso2: string | null;
  flag: string;
  isDisputed: boolean;
  isMicrostate: boolean;
  isSelectablePassport: boolean;
  isIsoStandard: boolean;
  centroid: [number, number];
  bbox: [number, number, number, number];
}

interface TerritoryOverride {
  countryCode: string;
  iso3?: string;
  entityType: EntityType;
  parentIso2: string | null;
  isDisputed?: boolean;
  isSelectablePassport?: boolean;
  nameOverride?: string;
}

/**
 * Explicit deterministic overrides for Natural Earth features where ISO_A2 / ISO_A2_EH
 * is `-99`, duplicated across dependencies, or represents distinct immigration jurisdictions.
 */
export const ADM0_A3_OVERRIDES: Record<string, TerritoryOverride> = {
  FRA: {
    countryCode: 'FR',
    iso3: 'FRA',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  NOR: {
    countryCode: 'NO',
    iso3: 'NOR',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  KOS: {
    countryCode: 'XK',
    iso3: 'XKX',
    entityType: 'disputed',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: true,
  },
  SOL: {
    countryCode: 'XS-SOL',
    iso3: 'SOL',
    entityType: 'disputed',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: false,
  },
  CYN: {
    countryCode: 'XC-NCY',
    iso3: 'CYN',
    entityType: 'disputed',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: false,
  },
  KAS: {
    countryCode: 'XI-KAS',
    iso3: 'KAS',
    entityType: 'indeterminate',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: false,
  },
  IOA: {
    countryCode: 'AU-IOA',
    iso3: 'IOA',
    entityType: 'territory',
    parentIso2: 'AU',
    isSelectablePassport: false,
  },
  ATC: {
    countryCode: 'AU-ATC',
    iso3: 'ATC',
    entityType: 'territory',
    parentIso2: 'AU',
    isSelectablePassport: false,
  },
  HKG: {
    countryCode: 'HK',
    iso3: 'HKG',
    entityType: 'sar',
    parentIso2: 'CN',
    isSelectablePassport: true,
  },
  MAC: {
    countryCode: 'MO',
    iso3: 'MAC',
    entityType: 'sar',
    parentIso2: 'CN',
    isSelectablePassport: true,
  },
  TWN: {
    countryCode: 'TW',
    iso3: 'TWN',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  PSX: {
    countryCode: 'PS',
    iso3: 'PSE',
    entityType: 'disputed',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: true,
  },
  SAH: {
    countryCode: 'EH',
    iso3: 'ESH',
    entityType: 'disputed',
    parentIso2: null,
    isDisputed: true,
    isSelectablePassport: false,
  },
  ATA: {
    countryCode: 'AQ',
    iso3: 'ATA',
    entityType: 'indeterminate',
    parentIso2: null,
    isDisputed: false,
    isSelectablePassport: false,
  },
  CUB: {
    countryCode: 'CU',
    iso3: 'CUB',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  KAZ: {
    countryCode: 'KZ',
    iso3: 'KAZ',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  ISR: {
    countryCode: 'IL',
    iso3: 'ISR',
    entityType: 'sovereign',
    parentIso2: null,
    isSelectablePassport: true,
  },
  ALD: {
    countryCode: 'AX',
    iso3: 'ALA',
    entityType: 'territory',
    parentIso2: 'FI',
    isSelectablePassport: false,
  },
  ABW: {
    countryCode: 'AW',
    iso3: 'ABW',
    entityType: 'territory',
    parentIso2: 'NL',
    isSelectablePassport: false,
  },
  CUW: {
    countryCode: 'CW',
    iso3: 'CUW',
    entityType: 'territory',
    parentIso2: 'NL',
    isSelectablePassport: false,
  },
  SXM: {
    countryCode: 'SX',
    iso3: 'SXM',
    entityType: 'territory',
    parentIso2: 'NL',
    isSelectablePassport: false,
  },
  GRL: {
    countryCode: 'GL',
    iso3: 'GRL',
    entityType: 'territory',
    parentIso2: 'DK',
    isSelectablePassport: false,
  },
  GGY: {
    countryCode: 'GG',
    iso3: 'GGY',
    entityType: 'territory',
    parentIso2: 'GB',
    isSelectablePassport: false,
  },
  IMN: {
    countryCode: 'IM',
    iso3: 'IMN',
    entityType: 'territory',
    parentIso2: 'GB',
    isSelectablePassport: false,
  },
  JEY: {
    countryCode: 'JE',
    iso3: 'JEY',
    entityType: 'territory',
    parentIso2: 'GB',
    isSelectablePassport: false,
  },
};

export const MICROSTATE_CODES = new Set<string>([
  'AD', // Andorra
  'AG', // Antigua and Barbuda
  'AI', // Anguilla
  'AW', // Aruba
  'BB', // Barbados
  'BH', // Bahrain
  'BL', // Saint Barthelemy
  'BM', // Bermuda
  'BN', // Brunei
  'CK', // Cook Islands
  'CW', // Curacao
  'DM', // Dominica
  'FO', // Faroe Islands
  'FM', // Micronesia
  'GD', // Grenada
  'GG', // Guernsey
  'GI', // Gibraltar
  'HK', // Hong Kong
  'IM', // Isle of Man
  'JE', // Jersey
  'KI', // Kiribati
  'KM', // Comoros
  'KN', // Saint Kitts and Nevis
  'KY', // Cayman Islands
  'LC', // Saint Lucia
  'LI', // Liechtenstein
  'LU', // Luxembourg
  'MC', // Monaco
  'MF', // Saint Martin
  'MH', // Marshall Islands
  'MO', // Macau
  'MP', // Northern Mariana Islands
  'MS', // Montserrat
  'MT', // Malta
  'MU', // Mauritius
  'MV', // Maldives
  'NF', // Norfolk Island
  'NR', // Nauru
  'NU', // Niue
  'PM', // Saint Pierre and Miquelon
  'PN', // Pitcairn Islands
  'PW', // Palau
  'SC', // Seychelles
  'SG', // Singapore
  'SH', // Saint Helena
  'SM', // San Marino
  'ST', // Sao Tome and Principe
  'SX', // Sint Maarten
  'TC', // Turks and Caicos
  'TO', // Tonga
  'TV', // Tuvalu
  'VA', // Vatican City
  'VC', // Saint Vincent and the Grenadines
  'VG', // British Virgin Islands
  'VI', // US Virgin Islands
  'WF', // Wallis and Futuna
  'WS', // Samoa
]);

const SOV_A3_TO_PARENT_ISO2: Record<string, string> = {
  US1: 'US',
  GB1: 'GB',
  FR1: 'FR',
  NL1: 'NL',
  DK1: 'DK',
  AU1: 'AU',
  NZ1: 'NZ',
  NO1: 'NO',
  CH1: 'CH', // China / Hong Kong / Macau handled by ADM0_A3_OVERRIDES
  FI1: 'FI',
};

/**
 * Convert a 2-letter uppercase ISO code into a regional indicator flag emoji.
 * Returns a neutral globe/territory marker for non-standard internal codes (e.g. XS-SOL).
 */
export function iso2ToFlagEmoji(code: string): string {
  if (!/^[A-Z]{2}$/.test(code) || code === 'XK') {
    if (code === 'XK') {
      return '🇽🇰';
    }
    return '🏳️';
  }
  const base = 0x1f1e6;
  const first = base + code.charCodeAt(0) - 65;
  const second = base + code.charCodeAt(1) - 65;
  return String.fromCodePoint(first, second);
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-99' || trimmed === '-1') return null;
  return trimmed;
}

function inferEntityType(rawType: string | undefined): EntityType {
  const normalized = (rawType ?? '').toLowerCase();
  if (normalized.includes('disputed')) return 'disputed';
  if (normalized.includes('indeterminate')) return 'indeterminate';
  if (normalized.includes('dependency') || normalized.includes('lease')) return 'territory';
  if (normalized === 'country' || normalized === 'sovereign country') return 'sovereign';
  return 'territory';
}

export interface NormalizeGeometryMetrics {
  centroid: [number, number];
  bbox: [number, number, number, number];
}

export function normalizeCountryProperties(
  raw: RawNaturalEarthProperties,
  metrics: NormalizeGeometryMetrics
): NormalizedCountryProperties | null {
  const adm0 = cleanString(raw.ADM0_A3);
  const override = adm0 ? ADM0_A3_OVERRIDES[adm0] : undefined;

  const candidateIso2 =
    override?.countryCode ??
    cleanString(raw.ISO_A2) ??
    cleanString(raw.ISO_A2_EH);

  if (!candidateIso2) {
    // Fallback to deterministic ADM0_A3-derived identifier if completely missing
    if (!adm0) return null;
  }

  const countryCode = candidateIso2 ?? `XX-${adm0}`;
  const iso3 =
    override?.iso3 ??
    cleanString(raw.ISO_A3) ??
    cleanString(raw.ISO_A3_EH) ??
    adm0 ??
    'UNK';

  const numericCode = cleanString(raw.ISO_N3);
  const name =
    override?.nameOverride ??
    cleanString(raw.NAME) ??
    cleanString(raw.ADMIN) ??
    countryCode;
  const officialName =
    cleanString(raw.FORMAL_EN) ??
    cleanString(raw.NAME_LONG) ??
    cleanString(raw.ADMIN) ??
    name;

  const entityType = override?.entityType ?? inferEntityType(raw.TYPE);
  const sovA3 = cleanString(raw.SOV_A3);
  const parentIso2 =
    override?.parentIso2 !== undefined
      ? override.parentIso2
      : entityType === 'territory' && sovA3 && SOV_A3_TO_PARENT_ISO2[sovA3]
        ? SOV_A3_TO_PARENT_ISO2[sovA3]
        : null;

  const isIsoStandard = /^[A-Z]{2}$/.test(countryCode) && countryCode !== 'XK';
  const isDisputed = override?.isDisputed ?? entityType === 'disputed';

  const bboxWidth = Math.abs(metrics.bbox[2] - metrics.bbox[0]);
  const bboxHeight = Math.abs(metrics.bbox[3] - metrics.bbox[1]);
  const isTinyBbox = bboxWidth * bboxHeight < 0.35;
  const isMicrostate = MICROSTATE_CODES.has(countryCode) || (isTinyBbox && countryCode !== 'AQ');

  const isSelectablePassport =
    override?.isSelectablePassport !== undefined
      ? override.isSelectablePassport
      : entityType === 'sovereign' || entityType === 'sar';

  const centroidLng =
    typeof raw.LABEL_X === 'number' && Number.isFinite(raw.LABEL_X)
      ? Number(raw.LABEL_X.toFixed(4))
      : metrics.centroid[0];
  const centroidLat =
    typeof raw.LABEL_Y === 'number' && Number.isFinite(raw.LABEL_Y)
      ? Number(raw.LABEL_Y.toFixed(4))
      : metrics.centroid[1];

  return {
    countryCode,
    iso3,
    numericCode,
    name,
    officialName,
    region: cleanString(raw.REGION_UN) ?? 'Other',
    subregion: cleanString(raw.SUBREGION) ?? 'Other',
    entityType,
    parentIso2,
    flag: iso2ToFlagEmoji(countryCode),
    isDisputed,
    isMicrostate,
    isSelectablePassport,
    isIsoStandard,
    centroid: [centroidLng, centroidLat],
    bbox: metrics.bbox,
  };
}

/**
 * Safely resolves an arbitrary country/territory identifier against normalized properties.
 * Returns null if unsupported or missing.
 */
export function resolveCountryCode(
  inputCode: string | null | undefined,
  catalogByCode: Map<string, NormalizedCountryProperties>
): NormalizedCountryProperties | null {
  if (!inputCode || typeof inputCode !== 'string') return null;
  const normalized = inputCode.trim().toUpperCase();
  if (!normalized || normalized === '-99') return null;
  return catalogByCode.get(normalized) ?? null;
}
