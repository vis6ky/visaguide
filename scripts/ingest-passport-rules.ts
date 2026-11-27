import fs from 'node:fs';
import path from 'node:path';
import type {
  PassportRuleBundle,
  PassportRuleRecord,
  RuleSourceRef,
  VisaCategory,
} from '../src/engine/types.ts';
import { validatePassportBundle } from '../src/engine/validation.ts';
import { CURATED_OFFICIAL_RULES, type CuratedOfficialRule } from './data/verified-official-rules.ts';

const UPSTREAM_DATASET = {
  name: 'ilyankou/passport-index-dataset',
  repositoryUrl: 'https://github.com/ilyankou/passport-index-dataset',
  commitSha: 'e111423a6e7d39823dccfabf0c1801a725b82f6b',
  commitDate: '2026-02-18T12:25:25Z',
  license: 'MIT',
} as const;

const MIT_BASELINE_SOURCE: RuleSourceRef = {
  sourceId: 'src_mit_passport_index',
  authorityName: 'Passport Index Open Dataset (MIT Research Baseline — Unverified)',
  sourceType: 'mit_open_dataset',
  url: 'https://github.com/ilyankou/passport-index-dataset',
  retrievedAt: '2026-11-27',
};

interface CatalogEntry {
  countryCode: string;
  name: string;
}

function mapRawRequirement(raw: string): {
  proposedCategory: VisaCategory;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  notes: string | null;
} {
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const days = Number(trimmed);
    return {
      proposedCategory: 'visa_free',
      maxStayDays: days > 0 ? days : null,
      stayPeriodNotes: `${days} days (unverified baseline value)`,
      notes: null,
    };
  }
  switch (trimmed) {
    case '-1':
      return {
        proposedCategory: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: 'Self / home country',
        notes: 'Passport matches destination.',
      };
    case 'visa free':
    case 'visa-free':
    case 'visa_free':
      return {
        proposedCategory: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: 'Visa-free (duration unspecified in baseline)',
        notes: null,
      };
    case 'visa on arrival':
    case 'visa-on-arrival':
    case 'visa_on_arrival':
      return {
        proposedCategory: 'visa_on_arrival',
        maxStayDays: null,
        stayPeriodNotes: null,
        notes: null,
      };
    case 'e-visa':
    case 'evisa':
    case 'e_visa':
      return {
        proposedCategory: 'evisa',
        maxStayDays: null,
        stayPeriodNotes: null,
        notes: null,
      };
    case 'eta':
    case 'e-ta':
    case 'e_ta':
      return {
        proposedCategory: 'eta',
        maxStayDays: null,
        stayPeriodNotes: null,
        notes: null,
      };
    case 'visa required':
      return {
        proposedCategory: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes: null,
        notes: null,
      };
    case 'no admission':
      return {
        proposedCategory: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes: 'No admission in baseline dataset',
        notes: 'Upstream value: no admission.',
      };
    default:
      throw new Error(`Unrecognized upstream requirement value "${raw}" — refusing to fabricate.`);
  }
}

const catalogPath = path.resolve('public/data/countries.catalog.json');
const csvPath = path.resolve('scripts/raw/passport-index/passport-index-tidy-iso2.csv');
const outPassportsDir = path.resolve('public/data/rules/passports');
const outIndexPath = path.resolve('public/data/rules/index.json');

fs.mkdirSync(outPassportsDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const validCountryCodes = new Set(catalog.map((c) => c.countryCode));

const csvLines = fs
  .readFileSync(csvPath, 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1);

// Index curated verified official rules by passport:destination
const officialMap = new Map<string, CuratedOfficialRule>();
for (const rule of CURATED_OFFICIAL_RULES) {
  const key = `${rule.passportCode}:${rule.destinationCode}`;
  if (!validCountryCodes.has(rule.passportCode) || !validCountryCodes.has(rule.destinationCode)) {
    throw new Error(`Curated official rule references unsupported country code: ${key}`);
  }
  if (officialMap.has(key)) {
    throw new Error(`Duplicate curated official rule for ${key}`);
  }
  officialMap.set(key, rule);
}

const rulesByPassport = new Map<string, PassportRuleRecord[]>();
const seenPairs = new Set<string>();
const duplicatePairs: string[] = [];
const unsupportedDestinations = new Set<string>();

for (const line of csvLines) {
  const parts = line.split(',');
  if (parts.length !== 3) {
    throw new Error(`Malformed CSV row: ${line}`);
  }
  const [rawPassport, rawDest, rawReq] = parts;
  const passportCode = rawPassport.trim().toUpperCase();
  const destinationCode = rawDest.trim().toUpperCase();

  if (!validCountryCodes.has(passportCode)) {
    throw new Error(`Unsupported passport code in CSV: ${passportCode}`);
  }
  if (!validCountryCodes.has(destinationCode)) {
    unsupportedDestinations.add(destinationCode);
    continue;
  }

  const pairKey = `${passportCode}:${destinationCode}`;
  if (seenPairs.has(pairKey)) {
    duplicatePairs.push(pairKey);
    continue;
  }
  seenPairs.add(pairKey);

  const mapped = mapRawRequirement(rawReq);
  const officialOverride = officialMap.get(pairKey);

  if (!rulesByPassport.has(passportCode)) {
    rulesByPassport.set(passportCode, []);
  }

  if (officialOverride) {
    rulesByPassport.get(passportCode)!.push({
      ruleId: `rule_official_${passportCode}_${destinationCode}`,
      passportCode,
      destinationCode,
      rawRequirement: rawReq,
      proposedCategory: officialOverride.category,
      category: officialOverride.category,
      maxStayDays: officialOverride.maxStayDays,
      stayPeriodNotes: officialOverride.stayPeriodNotes,
      confidenceStatus: 'verified_official',
      conditions: officialOverride.conditions,
      sources: [officialOverride.source, MIT_BASELINE_SOURCE],
      effectiveFrom: officialOverride.effectiveFrom,
      effectiveUntil: officialOverride.effectiveUntil ?? null,
      lastVerifiedAt: officialOverride.lastVerifiedAt,
      notes: officialOverride.notes,
    });
  } else {
    // Partially verified MIT research baseline: MUST remain unknown on public map
    rulesByPassport.get(passportCode)!.push({
      ruleId: `rule_baseline_${passportCode}_${destinationCode}`,
      passportCode,
      destinationCode,
      rawRequirement: rawReq,
      proposedCategory: mapped.proposedCategory,
      category: 'unknown',
      maxStayDays: mapped.maxStayDays,
      stayPeriodNotes: mapped.stayPeriodNotes,
      confidenceStatus: 'partially_verified',
      conditions: [],
      sources: [MIT_BASELINE_SOURCE],
      effectiveFrom: '2026-02-18',
      effectiveUntil: null,
      lastVerifiedAt: null,
      notes: mapped.notes ?? 'MIT baseline dataset record pending official government verification.',
    });
  }
}

// Also ensure any official rule whose pair wasn't in CSV (if any) is included
for (const [pairKey, official] of officialMap.entries()) {
  if (seenPairs.has(pairKey)) continue;
  if (!rulesByPassport.has(official.passportCode)) {
    rulesByPassport.set(official.passportCode, []);
  }
  rulesByPassport.get(official.passportCode)!.push({
    ruleId: `rule_official_${official.passportCode}_${official.destinationCode}`,
    passportCode: official.passportCode,
    destinationCode: official.destinationCode,
    rawRequirement: official.category,
    proposedCategory: official.category,
    category: official.category,
    maxStayDays: official.maxStayDays,
    stayPeriodNotes: official.stayPeriodNotes,
    confidenceStatus: 'verified_official',
    conditions: official.conditions,
    sources: [official.source],
    effectiveFrom: official.effectiveFrom,
    effectiveUntil: official.effectiveUntil ?? null,
    lastVerifiedAt: official.lastVerifiedAt,
    notes: official.notes,
  });
}

if (duplicatePairs.length > 0) {
  throw new Error(`Duplicate pairs detected: ${duplicatePairs.slice(0, 5).join(', ')}`);
}
if (unsupportedDestinations.size > 0) {
  throw new Error(`Unsupported destinations detected: ${[...unsupportedDestinations].join(', ')}`);
}

const generatedAt = '2026-11-27T00:00:00Z';
let totalRules = 0;
let totalVerifiedOfficial = 0;
let totalPartiallyVerified = 0;
const passportSummaries: Array<{
  passportCode: string;
  totalRules: number;
  verifiedOfficial: number;
  partiallyVerified: number;
}> = [];

for (const [passportCode, rules] of [...rulesByPassport.entries()].sort((a, b) =>
  a[0].localeCompare(b[0])
)) {
  rules.sort((a, b) => a.destinationCode.localeCompare(b.destinationCode));

  const bundle: PassportRuleBundle = {
    schemaVersion: '1.0',
    passportCode,
    generatedAt,
    upstreamDataset: UPSTREAM_DATASET,
    rules,
  };

  // Validate every emitted bundle with Zod before writing!
  const validated = validatePassportBundle(bundle, validCountryCodes);

  const filePath = path.join(outPassportsDir, `${passportCode}.json`);
  fs.writeFileSync(filePath, JSON.stringify(validated));

  const verifiedCount = validated.rules.filter(
    (r) => r.confidenceStatus === 'verified_official'
  ).length;
  const partialCount = validated.rules.filter(
    (r) => r.confidenceStatus === 'partially_verified'
  ).length;

  totalRules += validated.rules.length;
  totalVerifiedOfficial += verifiedCount;
  totalPartiallyVerified += partialCount;

  passportSummaries.push({
    passportCode,
    totalRules: validated.rules.length,
    verifiedOfficial: verifiedCount,
    partiallyVerified: partialCount,
  });
}

const indexPayload = {
  schemaVersion: '1.0',
  generatedAt,
  upstreamDataset: UPSTREAM_DATASET,
  passportCount: passportSummaries.length,
  totalRules,
  confidenceSummary: {
    verified_official: totalVerifiedOfficial,
    partially_verified: totalPartiallyVerified,
  },
  passports: passportSummaries,
};

fs.writeFileSync(outIndexPath, JSON.stringify(indexPayload, null, 2));

console.log(
  JSON.stringify(
    {
      passportBundlesGenerated: passportSummaries.length,
      totalRules,
      verifiedOfficial: totalVerifiedOfficial,
      partiallyVerified: totalPartiallyVerified,
    },
    null,
    2
  )
);
