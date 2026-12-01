# Global Visa Source Register

All **223** sources registered in `public/data/rules/sources.json` are categorized into a strict 3-tier hierarchy.

## 1. Source Hierarchy & Current Counts

| Tier | Description | Source Types | Registered Count | Promotion Allowed? |
| :--- | :--- | :--- | :---: | :--- |
| **Tier 1** | Destination immigration ministries, foreign ministries, official e-Visa/eTA portals, embassies & statutory regulations | `official_gov` (216), `official_embassy` (3) | **219** | Yes (`verified_official`) |
| **Tier 2** | Intergovernmental organizations (ICAO, EU Home Affairs), official travel advisories (UK FCDO), designated portals | `intergovernmental` (2), `gov_advisory` (1) | **3** | Yes (`verified_official`) |
| **Tier 3** | Open visa datasets & research aggregators used strictly for initial coverage & discrepancy discovery | `mit_open_dataset` (1) | **1** | **No** (stays `partially_verified` / `unknown`) |

## 2. Update Schedule Distribution
- **Daily** checks: **11** high-priority portals and ministries (e.g., MEA India, Thai e-Visa, Schengen/EU, US, UK, UAE, Japan).
- **Weekly** checks: **210** destination immigration portals and bilateral e-Visa/eTA portals.
- **Monthly** checks: **2** structural/intergovernmental reference registries (including the MIT open dataset baseline).

## 3. Open Dataset Evaluation (Tier 3)
- **Dataset:** `ilyankou/passport-index-dataset` (GitHub commit `e111423a6e7d39823dccfabf0c1801a725b82f6b`, committed `2026-02-18T12:25:25Z`).
- **License:** MIT License (permissive open-source, zero cost, attribution retained in `RuleProvenance`).
- **Coverage:** Provides baseline bilateral matrix across **199** passport nationalities (`39,098` unverified/partially-verified candidate pairs outside the **529** Tier 1/2 verified pairs).
- **Provenance & Limitations:** Compiled from mixed public sources and travel advisories; may lag fast-moving circular changes or omit dependent territory nuances. Consequently, records derived solely from this Tier 3 baseline remain grey (`unknown` / `partially_verified` / `unverified`) until verified against a Tier 1 or Tier 2 authority.

## 4. Commercial Integration Evaluation — IATA Timatic
- **Role in Ecosystem:** IATA Timatic is the aviation industry's commercial reference for airline boarding compliance (passport validity rules, transit exemptions, conditional third-country visa waivers, health/entry declarations).
- **Decision for Zero-Cost Phase 2.3:** Paid API subscriptions and commercial data licenses are intentionally **excluded** from the runtime implementation. The architecture leaves `designated_provider` as a supported `RuleSourceType` in `validation.ts` and `SourceRegistryRecord` so a future server-side Timatic adapter can plug into `VisaGovernanceStore` without changing client schemas or eligibility rules.
