# Data Licensing and Attribution (Phase 0 & Phase 1)

## 1. Zero-Cost Policy
No commercial or paid subscription visa APIs (such as paid IATA Timatic commercial feeds) are used in this application. All eligibility data derives from zero-cost open datasets paired with verifiable public government immigration authorities.

## 2. Upstream Dataset Licenses & Required Attribution

### A. Visa Freely (`honru09/visa-requirements-dataset`)
- **Repository:** `https://github.com/honru09/visa-requirements-dataset`
- **Dataset Release:** `2026-11-06` (`39,402` routes: `39,346` verified, `56` MIT seed rows)
- **Verification Layer License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)** (`https://creativecommons.org/licenses/by/4.0/`)
- **Required Attribution:** Verified global route attributions credit **Visa Freely (`visafreely.com` / `honru09/visa-requirements-dataset`)** under **CC BY 4.0**, with individual official source URLs and verification dates retained per rule record (`sources[]`, `lastVerifiedAt`, `provenance.license`).

### B. Passport Index Open Dataset (`ilyankou/passport-index-dataset`)
- **Repository:** `https://github.com/ilyankou/passport-index-dataset`
- **Seed Layer License:** **MIT License**
- **Usage:** Used strictly as historical/seed research provenance for unverified baseline rows (`56` seed rows flagged `verified=False` in Visa Freely). Never promoted to `verified_official` without primary official evidence.

### C. TravelRequirements.info (`visa-matrix.csv`)
- **Website / Data Page:** `https://travelrequirements.info/en/data/` (`v1.3.0`, `2026-10-22`)
- **License:** **CC BY 4.0**
- **Usage:** Registered in `public/data/rules/sources.json` (`src_tier2_travelrequirements_info`) as a secondary cross-verification reference benchmark; not promoted directly as primary Tier-1 evidence.

### D. Official Government & Intergovernmental Authorities
- **Tier 1 / Tier 2 Sources:** Primary immigration ministries, foreign affairs portals, embassy schedules, EU Visa Regulation 2018/1806, ECOWAS/EAC protocols, and UK/US/CA/AU/SG/JP/IN official portals are cited directly by exact URL (`sources[].url`) and retrieval/verification date (`retrievedAt`, `lastVerifiedAt`).

## 3. Distribution Notices
Every generated passport bundle (`public/data/rules/passports/{ISO2}.json`) embeds `upstreamDataset.license = "CC-BY-4.0 (verification layer) / MIT (seed layer: ilyankou/passport-index-dataset)"` and per-rule `provenance.license` so downstream consumers retain full attribution automatically.
