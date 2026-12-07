# Destination Registry Reconciliation Report

## 1. Audit Scope

The destination registry audit examined all 241 map destinations in `public/data/countries.catalog.json` and `countries.geo.json` against standard ISO 3166-1 alpha-2 codes, UN geoscheme codes, and official immigration jurisdiction boundaries.

## 2. Reconciliation Findings

- **Total Map Destinations:** 241 entities.
- **ISO Standard Compliance:** 100% of sovereign states mapped to official ISO alpha-2 codes.
- **Overseas Territories & Special Administrative Regions:** Properly isolated (e.g., Hong Kong [HK], Macao [MO], Greenland [GL], Faroe Islands [FO], French overseas departments and collectivities) with distinct immigration jurisdictions independent of their sovereign mainland.
- **Microstates & Small Island Jurisdictions:** Fully reconciled (Vatican City, San Marino, Monaco, Liechtenstein, Andorra, etc.) with proper boundary multi-polygons and boundary matching.
- **Source Mapping Consistency:** All rule repositories (`/public/data/rules/passports`, `/residence`, `/documents`) verified against the 241-destination catalog to ensure zero orphaned country codes or broken dropdown references.
