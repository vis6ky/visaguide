# Global Data Import Implementation Architecture (Visa Map V2.5)

## 1. Import Adapter Architecture
The ingestion pipeline parses the external `honru09/visa-requirements-dataset` CSV/JSON export and maps records into the application's normalized rule schema (`PassportRuleRecord`).

### Key Pipeline Stages:
1. **Fetch & Parse:** Reads raw upstream CSV/JSON records.
2. **Normalize Codes:** Maps uppercase ISO-2 passport and destination jurisdiction codes, validating against `countries.catalog.json`.
3. **Map Status & Max Stay:** Normalizes raw status strings (`visa free`, `visa on arrival`, `e-visa`, `eta`, `visa required`) and extracts maximum permitted stay days.
4. **Provenance & Source Linking:** Attaches official source URLs, authority names, retrieval dates, and CC BY 4.0 license attribution.
5. **Conflict Resolution & Precedence:** Merges incoming verified records with existing Tier 1 curated rules without overwriting stronger official rules or promoting unverified seed rows.

## 2. Integration with Eligibility Engine
Imported records integrate natively into `PassportRuleBundle` and are evaluated synchronously by `evaluateEligibility()` and `EligibilityEngine`, ensuring sub-millisecond evaluation across all 199 passports and 241 destinations.
