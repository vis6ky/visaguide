import type {
  ConfidenceStatus,
  PassportRuleRecord,
  RuleSourceRef,
  RuleSourceType,
  VisaCategory,
} from '../../src/engine/types.ts';

export interface VisaFreelyRawRow {
  passportCode: string;
  passportName: string;
  destinationCode: string;
  destinationName: string;
  status: string;
  maxStayDays: number | null;
  verified: boolean;
  lastVerified: string | null;
  sourceUrl: string | null;
  sourceName: string | null;
}

export const VISA_FREELY_UPSTREAM_METADATA = {
  name: 'honru09/visa-requirements-dataset',
  repositoryUrl: 'https://github.com/honru09/visa-requirements-dataset',
  commitSha: 'release-2026-11-06',
  commitDate: '2026-11-06T00:00:00Z',
  license: 'CC-BY-4.0 (verification layer) / MIT (seed layer: ilyankou/passport-index-dataset)',
} as const;

export const VISA_FREELY_MIT_SEED_SOURCE: RuleSourceRef = {
  sourceId: 'src_vf_mit_seed_baseline',
  authorityName: 'Passport Index Open Dataset (MIT Seed Layer via Visa Freely — Unverified)',
  sourceType: 'mit_open_dataset',
  url: 'https://github.com/honru09/visa-requirements-dataset',
  retrievedAt: '2026-11-06',
};

const SECONDARY_ONLY_HOSTS = new Set([
  'en.wikipedia.org',
  'wikipedia.org',
  'www.koryogroup.com',
  'koryogroup.com',
  'schengenvisum.info',
  'www.syria.tv',
  'syria.tv',
  'www.aeroport-abidjan.com',
  'www.rj.com',
  'anp.ne',
  'en.hespress.com',
  'claritydesk.org',
  'yuz.uz',
  'www.maghress.com',
  'qazinform.com',
  'www.pressecotedivoire.fr',
  'docs.southsudanngoforum.org',
  'www.gazeta.uz',
]);

const INTERGOVERNMENTAL_HOSTS = new Set([
  'www.un.org',
  'www.ecowas.int',
  'www.eac.int',
  'eiti.org',
  'eur-lex.europa.eu',
  'home-affairs.ec.europa.eu',
  'travel-europe.europa.eu',
  'www.icao.int',
  'aim.asecna.aero',
]);

const EMBASSY_HOSTS = new Set([
  'ambacongo-fr.org',
  'ambamali.ca',
  'www.ambsencanada.org',
  'angola.org',
  'www.eritrea.be',
  'www.haiti.org',
  'jordan.mid.ru',
  'media.ambassadetogo.ma',
  'poland.mfa.uz',
]);

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function mapVisaFreelyStatus(rawStatus: string): VisaCategory {
  const normalized = rawStatus.trim().toLowerCase();
  switch (normalized) {
    case 'visa free':
    case 'visa-free':
    case 'visa_free':
      return 'visa_free';
    case 'visa on arrival':
    case 'visa-on-arrival':
    case 'visa_on_arrival':
      return 'visa_on_arrival';
    case 'e-visa':
    case 'evisa':
    case 'e_visa':
      return 'evisa';
    case 'eta':
    case 'e-ta':
    case 'e_ta':
      return 'eta';
    case 'visa required':
    case 'visa_required':
      return 'visa_required';
    case 'no admission':
    case 'no_admission':
      return 'no_admission';
    default:
      throw new Error(`Unrecognized Visa Freely status "${rawStatus}" — refusing to fabricate.`);
  }
}

export function classifyVisaFreelySource(
  sourceUrl: string | null,
  sourceName: string | null,
  verified: boolean
): {
  confidenceStatus: ConfidenceStatus;
  sourceType: RuleSourceType;
  tier: 1 | 2 | 3;
  isSecondaryOnly: boolean;
  normalizedUrl: string;
} {
  if (!verified || !sourceUrl || !sourceUrl.trim()) {
    return {
      confidenceStatus: 'partially_verified',
      sourceType: 'mit_open_dataset',
      tier: 3,
      isSecondaryOnly: false,
      normalizedUrl: VISA_FREELY_MIT_SEED_SOURCE.url,
    };
  }

  let rawUrl = sourceUrl.trim();
  if (rawUrl.startsWith('http://www.bmeia.gv.at')) {
    rawUrl = rawUrl.replace(/^http:\/\//, 'https://');
  }

  let hostname = '';
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return {
      confidenceStatus: 'unverified',
      sourceType: 'secondary_source',
      tier: 3,
      isSecondaryOnly: true,
      normalizedUrl: VISA_FREELY_MIT_SEED_SOURCE.url,
    };
  }

  const lowerName = (sourceName ?? '').toLowerCase();
  const isSecondaryHost =
    SECONDARY_ONLY_HOSTS.has(hostname) ||
    hostname.endsWith('.wikipedia.org') ||
    /wikipedia|koryo\s*group|syria\s*tv|schengenvisum\.info/i.test(lowerName);

  if (isSecondaryHost) {
    return {
      confidenceStatus: 'secondary_source_only',
      sourceType: 'secondary_source',
      tier: 3,
      isSecondaryOnly: true,
      normalizedUrl: rawUrl,
    };
  }

  if (INTERGOVERNMENTAL_HOSTS.has(hostname)) {
    return {
      confidenceStatus: 'verified_official',
      sourceType: 'intergovernmental',
      tier: 2,
      isSecondaryOnly: false,
      normalizedUrl: rawUrl,
    };
  }

  if (EMBASSY_HOSTS.has(hostname) || /\bembassy\b|\bconsulate\b/i.test(lowerName)) {
    return {
      confidenceStatus: 'verified_official',
      sourceType: 'official_embassy',
      tier: 1,
      isSecondaryOnly: false,
      normalizedUrl: rawUrl,
    };
  }

  return {
    confidenceStatus: 'verified_official',
    sourceType: 'official_gov',
    tier: 1,
    isSecondaryOnly: false,
    normalizedUrl: rawUrl,
  };
}

export function buildSourceIdFromUrl(url: string, prefix = 'src_vf'): string {
  try {
    const u = new URL(url);
    const slug = u.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `${prefix}_${slug}`;
  } catch {
    return `${prefix}_unknown`;
  }
}

export function parseVisaFreelyCsv(csvContent: string): VisaFreelyRawRow[] {
  const lines = csvContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('Visa Freely CSV appears empty or missing data rows.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const expectedHeaders = [
    'passport_code',
    'passport',
    'destination_code',
    'destination',
    'status',
    'max_stay_days',
    'verified',
    'last_verified',
    'source_url',
    'source_name',
  ];
  for (const req of expectedHeaders) {
    if (!headers.includes(req)) {
      throw new Error(`Visa Freely CSV missing expected column "${req}"`);
    }
  }

  const rows: VisaFreelyRawRow[] = [];
  const seenPairs = new Set<string>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length !== headers.length) {
      throw new Error(`Malformed Visa Freely CSV row at line ${i + 1}: expected ${headers.length} columns, got ${cols.length}`);
    }
    const passportCode = cols[0].trim().toUpperCase();
    const passportName = cols[1].trim();
    const destinationCode = cols[2].trim().toUpperCase();
    const destinationName = cols[3].trim();
    const status = cols[4].trim();
    const rawStay = cols[5].trim();
    const verified = cols[6].trim().toLowerCase() === 'true';
    const lastVerified = cols[7].trim() || null;
    const sourceUrl = cols[8].trim() || null;
    const sourceName = cols[9].trim() || null;

    const pairKey = `${passportCode}:${destinationCode}`;
    if (seenPairs.has(pairKey)) {
      throw new Error(`Duplicate passport-destination pair in Visa Freely CSV: ${pairKey}`);
    }
    seenPairs.add(pairKey);

    let maxStayDays: number | null = null;
    if (rawStay !== '') {
      const parsed = Number(rawStay);
      if (Number.isInteger(parsed) && parsed > 0) {
        maxStayDays = parsed;
      }
    }

    rows.push({
      passportCode,
      passportName,
      destinationCode,
      destinationName,
      status,
      maxStayDays,
      verified,
      lastVerified,
      sourceUrl,
      sourceName,
    });
  }

  return rows;
}

export function mapVisaFreelyRowToRule(
  row: VisaFreelyRawRow,
  options: {
    datasetVersion: string;
    thirdCountryBenefits?: string[];
    residenceExemptions?: string[];
    cycleDays?: number;
  }
): PassportRuleRecord {
  const proposedCategory = mapVisaFreelyStatus(row.status);
  const classified = classifyVisaFreelySource(row.sourceUrl, row.sourceName, row.verified);
  const hasValidDate = Boolean(row.lastVerified && /^\d{4}-\d{2}-\d{2}$/.test(row.lastVerified));

  // Strict provenance gate: if verified flag lacks URL or date, downgrade to partially_verified
  const effectiveConfidence: ConfidenceStatus =
    classified.confidenceStatus === 'verified_official' && !hasValidDate
      ? 'partially_verified'
      : classified.confidenceStatus;

  const isPubliclyConfirmed = effectiveConfidence === 'verified_official';
  const publicCategory: VisaCategory = isPubliclyConfirmed ? proposedCategory : 'unknown';

  const sourceRef: RuleSourceRef =
    effectiveConfidence === 'partially_verified' || effectiveConfidence === 'unverified'
      ? VISA_FREELY_MIT_SEED_SOURCE
      : {
          sourceId: buildSourceIdFromUrl(classified.normalizedUrl),
          authorityName:
            row.sourceName ??
            (classified.isSecondaryOnly
              ? 'Secondary compilation cited in Visa Freely'
              : 'Official authority cited in Visa Freely'),
          sourceType: classified.sourceType,
          url: classified.normalizedUrl,
          retrievedAt: row.lastVerified ?? '2026-11-06',
        };

  const stayUnit = row.maxStayDays !== null ? 'days' : 'unspecified';
  const stayPeriodNotes =
    row.maxStayDays !== null
      ? `${row.maxStayDays} days${isPubliclyConfirmed ? '' : ' (pending official confirmation)'}`
      : proposedCategory === 'no_admission'
        ? 'Entry not admitted under current official restrictions'
        : null;

  const notes =
    effectiveConfidence === 'verified_official'
      ? proposedCategory === 'no_admission'
        ? `Verified official entry prohibition / no-admission restriction (${row.sourceName ?? 'Official source'}).`
        : `Verified via Visa Freely official source register (${row.sourceName ?? 'Official authority'}).`
      : effectiveConfidence === 'secondary_source_only'
        ? `Secondary-only reference in Visa Freely (${row.sourceName ?? 'Secondary reference'}); held Unknown until confirmed against a primary government source.`
        : 'Unverified seed layer record from Visa Freely (ilyankou/passport-index-dataset MIT baseline); held Unknown until verified against an official source.';

  const conditions: string[] = [];
  if (isPubliclyConfirmed) {
    if (proposedCategory === 'eta') {
      conditions.push('Prior electronic travel authorization (eTA) required before departure.');
    } else if (proposedCategory === 'evisa') {
      conditions.push('Electronic visa approval required prior to travel.');
    } else if (proposedCategory === 'no_admission') {
      conditions.push('Ordinary passport holders are currently not admitted under cited entry restrictions.');
    }
  }

  return {
    ruleId:
      effectiveConfidence === 'verified_official'
        ? `rule_vf_${row.passportCode}_${row.destinationCode}`
        : effectiveConfidence === 'secondary_source_only'
          ? `rule_vf_secondary_${row.passportCode}_${row.destinationCode}`
          : `rule_vf_seed_${row.passportCode}_${row.destinationCode}`,
    passportCode: row.passportCode,
    destinationCode: row.destinationCode,
    rawRequirement: row.status,
    proposedCategory,
    category: publicCategory,
    maxStayDays: row.maxStayDays,
    stayUnit,
    stayPeriodNotes,
    purposeOfTravel: 'short_term_tourism_visitor',
    confidenceStatus: effectiveConfidence,
    conditions,
    entryConditions: {
      priorAuthorizationRequired:
        proposedCategory === 'evisa' ||
        proposedCategory === 'eta' ||
        proposedCategory === 'visa_required',
    },
    sources: [sourceRef],
    effectiveFrom: row.lastVerified ?? '2026-11-06',
    effectiveUntil: null,
    lastVerifiedAt: isPubliclyConfirmed || effectiveConfidence === 'secondary_source_only' ? row.lastVerified : null,
    lastChangedAt: row.lastVerified ?? '2026-11-06',
    datasetVersion: options.datasetVersion,
    provenance: {
      tier: classified.tier,
      provider:
        effectiveConfidence === 'partially_verified'
          ? 'ilyankou/passport-index-dataset (MIT seed via Visa Freely)'
          : 'honru09/visa-requirements-dataset (Visa Freely)',
      methodology:
        effectiveConfidence === 'verified_official'
          ? 'Individually verified against official government/intergovernmental source URL (CC BY 4.0)'
          : effectiveConfidence === 'secondary_source_only'
            ? 'Secondary/compiled reference retained for audit without official primary promotion'
            : 'Unverified MIT seed layer record pending verification',
      license:
        effectiveConfidence === 'partially_verified'
          ? 'MIT'
          : 'CC-BY-4.0 (Visa Freely / visafreely.com)',
    },
    verificationCycleDays: options.cycleDays ?? (effectiveConfidence === 'verified_official' ? 30 : 14),
    recognizedThirdCountryBenefits: options.thirdCountryBenefits ?? [],
    residenceExemptions: options.residenceExemptions ?? [],
    notes,
  };
}
