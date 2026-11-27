import fs from 'node:fs';
import path from 'node:path';
import type { ResidenceRuleBundle } from '../src/engine/types.ts';
import { validateResidenceBundle } from '../src/engine/residenceValidation.ts';
import { CURATED_RESIDENCE_RULES } from './data/verified-residence-rules.ts';

interface CatalogEntry {
  countryCode: string;
}

const catalogPath = path.resolve('public/data/countries.catalog.json');
const outDir = path.resolve('public/data/rules/residence');
const outPath = path.join(outDir, 'index.json');

fs.mkdirSync(outDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const validCountryCodes = new Set(catalog.map((c) => c.countryCode));

const bundle: ResidenceRuleBundle = {
  schemaVersion: '1.0',
  generatedAt: '2026-11-27T00:00:00Z',
  rules: [...CURATED_RESIDENCE_RULES].sort((a, b) =>
    a.ruleId.localeCompare(b.ruleId)
  ),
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
