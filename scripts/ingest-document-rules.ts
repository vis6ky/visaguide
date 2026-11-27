import fs from 'node:fs';
import path from 'node:path';
import type { DocumentRuleBundle } from '../src/engine/types.ts';
import { validateDocumentBundle } from '../src/engine/documentValidation.ts';
import { CURATED_DOCUMENT_RULES } from './data/verified-document-rules.ts';

interface CatalogEntry {
  countryCode: string;
}

const catalogPath = path.resolve('public/data/countries.catalog.json');
const outDir = path.resolve('public/data/rules/documents');
const outPath = path.join(outDir, 'index.json');

fs.mkdirSync(outDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const validCountryCodes = new Set(catalog.map((c) => c.countryCode));

const bundle: DocumentRuleBundle = {
  schemaVersion: '1.0',
  generatedAt: '2026-11-27T00:00:00Z',
  rules: [...CURATED_DOCUMENT_RULES].sort((a, b) =>
    a.ruleId.localeCompare(b.ruleId)
  ),
};

const validated = validateDocumentBundle(bundle, validCountryCodes);
fs.writeFileSync(outPath, JSON.stringify(validated, null, 2));

const destinations = new Set(validated.rules.map((r) => r.destinationCode));
const categories = new Set(
  validated.rules.flatMap((r) => r.acceptedDocumentCategories)
);

console.log(
  JSON.stringify(
    {
      documentRulesGenerated: validated.rules.length,
      coveredDestinations: destinations.size,
      supportedCategories: Array.from(categories).sort(),
      verifiedOfficial: validated.rules.filter(
        (r) => r.confidenceStatus === 'verified_official'
      ).length,
    },
    null,
    2
  )
);
