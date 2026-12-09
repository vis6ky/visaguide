import fs from 'node:fs';
import path from 'node:path';
import type {
  DocumentRuleBundle,
  DocumentRuleRecord,
  ThirdCountryVisaSubcategory,
} from '../src/engine/types.ts';
import { validateDocumentBundle } from '../src/engine/documentValidation.ts';
import { resolveBackendDataDir } from '../src/config/paths.ts';
import { CURATED_DOCUMENT_RULES } from './data/verified-document-rules.ts';

interface CatalogEntry {
  countryCode: string;
}

const dataDir = resolveBackendDataDir();
const catalogPath = path.join(dataDir, 'countries.catalog.json');
const outDir = path.join(dataDir, 'rules', 'documents');
const outPath = path.join(outDir, 'index.json');

fs.mkdirSync(outDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogEntry[];
const validCountryCodes = new Set(catalog.map((c) => c.countryCode));

const DATASET_VERSION = 'doc-v2.0.0';

function inferSubcategories(rule: DocumentRuleRecord): ThirdCountryVisaSubcategory[] {
  const acceptsResidence = rule.acceptedDocumentCategories.includes(
    'additional_residence_permit'
  );
  const acceptsVisa = rule.acceptedDocumentCategories.some(
    (c) => c !== 'additional_residence_permit'
  );
  if (acceptsResidence && !acceptsVisa) {
    return ['residence_permit'];
  }
  const visaCats: ThirdCountryVisaSubcategory[] = [
    'tourist_visa',
    'business_visa',
    'multiple_entry_visa',
  ];
  return acceptsResidence ? [...visaCats, 'residence_permit'] : visaCats;
}

const enrichedRules: DocumentRuleRecord[] = [...CURATED_DOCUMENT_RULES]
  .sort((a, b) => a.ruleId.localeCompare(b.ruleId))
  .map((rule) => ({
    ...rule,
    recognizedVisaSubcategories:
      rule.recognizedVisaSubcategories ?? inferSubcategories(rule),
    requiresValidAtArrival: rule.requiresValidAtArrival ?? true,
    purposeOfTravel: rule.purposeOfTravel ?? 'short_term_tourism_visitor',
    stayUnit: rule.stayUnit ?? (rule.maxStayDays !== null ? 'days' : 'unlimited'),
    lastChangedAt: rule.lastChangedAt ?? rule.effectiveFrom,
    datasetVersion: rule.datasetVersion ?? DATASET_VERSION,
    provenance: rule.provenance ?? {
      tier: 1,
      provider: 'Official Destination Immigration & Consular Authorities',
      methodology: 'Primary government immigration decree & official portal audit',
      license: 'Public government immigration regulations',
    },
  }));

const bundle: DocumentRuleBundle = {
  schemaVersion: '1.0',
  generatedAt: '2026-12-06T00:00:00Z',
  datasetVersion: DATASET_VERSION,
  rules: enrichedRules,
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
      datasetVersion: validated.datasetVersion,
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
