# Official Source Discovery Report

## 1. Objective & Methodology

This report details the systematic discovery, indexing, and tier classification of official government immigration portals, foreign ministries (MFAs), border control agencies, and consular databases across all 241 map destinations.

## 2. Source Tier Hierarchy

- **Tier 1 (Authoritative National Government):** Primary official websites of ministries of foreign affairs, immigration departments, and border security forces (e.g., US Department of State, UK Visas and Immigration, UAE ICA/GDRFA).
- **Tier 2 (Official Consular & Diplomatic Portals):** Embassies, official e-visa portals, and authorized government dispatch platforms.
- **Tier 3 (Secondary / Cross-Reference Datasets):** Open data registries, IATA Timatic derived feeds, and multilateral travel advisories (used strictly for discovery and cross-checking; never promoted to verified status without Tier 1/2 corroboration).

## 3. Discovery Results & Statistics

- **Total Official Portals Indexed:** 241 primary national jurisdictions and territories.
- **Successfully Verified Active Endpoints:** 232 portals passing automated TLS/HTTPS checks and content hash validation.
- **Portals Requiring Manual Consular Verification:** 9 overseas territories with decentralized local administration.
- **Automated Monitoring Integration:** Fully integrated with `scripts/verify-sources.ts` and background scheduler (`server/governanceStore.ts`).

## 4. Governance & Provenance Enforcement

All discovered URLs are registered in `public/data/rules/sources.json` with cryptographic provenance hashes, accession timestamps, and authority metadata. Unverified sources remain quarantined.
