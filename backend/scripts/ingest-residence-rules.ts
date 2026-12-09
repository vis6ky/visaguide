import fs from 'node:fs';
import path from 'node:path';
import type { ResidenceRuleBundle, ResidenceRuleRecord } from '../src/engine/types.ts';
import { validateResidenceBundle } from '../src/engine/residenceValidation.ts';
import { resolveBackendDataDir } from '../src/config/paths.ts';
import { CURATED_RESIDENCE_RULES } from './data/verified-residence-rules.ts';

interface CatalogEntry {
  countryCode: string;
}

const dataDir = resolveBackendDataDir();
const catalogPath = path.join(dataDir, 'countries.catalog.json');
const outDir = path.join(dataDir, 'rules', 'residence');
const outPath = path.join(outDir, 'index.json');

fs.mkdirSync(outDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const validCountryCodes = new Set(catalog.map((c) => c.countryCode));

const DATASET_VERSION = 'res-v2.0.0';

const enrichedRules: ResidenceRuleRecord[] = [...CURATED_RESIDENCE_RULES]
  .sort((a, b) => a.ruleId.localeCompare(b.ruleId))
  .map((rule) => ({
    ...rule,
    purposeOfTravel: rule.purposeOfTravel ?? 'short_term_tourism_visitor',
    stayUnit: rule.stayUnit ?? (rule.maxStayDays !== null ? 'days' : 'unlimited'),
    lastChangedAt: rule.lastChangedAt ?? rule.effectiveFrom,
    datasetVersion: rule.datasetVersion ?? DATASET_VERSION,
    provenance: rule.provenance ?? {
      tier: 1,
      provider: 'Official Destination Immigration Authorities',
      methodology: 'Primary government immigration portal & statutory decree audit',
      license: 'Public government immigration regulations',
    },
  }));

const bundle: ResidenceRuleBundle = {
  schemaVersion: '1.0',
  generatedAt: '2026-12-06T00:00:00Z',
  datasetVersion: DATASET_VERSION,
  rules: enrichedRules,
};

const validated = validateResidenceBundle(bundle, validCountryCodes);
fs.writeFileSync(outPath, JSON.stringify(validated, null, 2));

const jurisdictions = new Set(validated.rules.map((r) => r.issuingJurisdiction));
const destinations = new Set(validated.rules.map((r) => r.destinationCode));

console.log(
  JSON.stringify(
    {
      residenceRulesGenerated: validated.rules.length,
      issuingJurisdictions: jurisdictions.size,
      coveredDestinations: destinations.size,
      verifiedOfficial: validated.rules.filter(
        (r) => r.confidenceStatus === 'verified_official'
      ).length,
    },
    null,
    2
  )
);
