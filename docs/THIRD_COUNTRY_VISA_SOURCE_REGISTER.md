# Global Visa Map — Phase 3 Third-Country Visa Source Register

**Dataset Version:** `doc-v2.0.0`  
**Total Verified Rules:** 58  
**Covered Destination Jurisdictions:** 47  
**Direct Issuing-Country Held Coverage (`visa_held`):** 41 jurisdictions  
**Tier Distribution:** 100% Tier 1 (55 `official_gov`, 3 `official_embassy`), 0% Tier 2/3

---

## 1. Issuing-Jurisdiction Official Authorities (Direct `visa_held` Baseline)

| Issuer | Authority Name | Source Type | URL |
| :--- | :--- | :--- | :--- |
| `US` (`US`, `PR`, `VI`, `GU`, `MP`) | U.S. Department of State / Customs and Border Protection | `official_gov` | `https://travel.state.gov/` |
| `GB` (`GB`, `GG`, `JE`, `IM`) | UK Visas and Immigration (GOV.UK) | `official_gov` | `https://www.gov.uk/browse/visas-immigration` |
| `EU` (29 Schengen states) | European Commission — Migration and Home Affairs | `official_gov` | `https://home-affairs.ec.europa.eu/` |
| `CA` | Immigration, Refugees and Citizenship Canada (IRCC) | `official_gov` | `https://www.canada.ca/en/immigration-refugees-citizenship.html` |
| `AU` | Australian Department of Home Affairs | `official_gov` | `https://immi.homeaffairs.gov.au/` |
| `JP` | Ministry of Foreign Affairs of Japan (MOFA) | `official_gov` | `https://www.mofa.go.jp/` |
| `SG` | Immigration & Checkpoints Authority, Singapore (ICA) | `official_gov` | `https://www.ica.gov.sg/` |
| `KR` | Korea Visa Portal — Ministry of Justice | `official_gov` | `https://www.visa.go.kr/` |
| `NZ` | Immigration New Zealand | `official_gov` | `https://www.immigration.govt.nz/` |
| `IE` | Immigration Service Delivery, Ireland | `official_gov` | `https://www.irishimmigration.ie/` |

---

## 2. Representative Destination Authorities for Third-Country Visa Rules

| Destination | Authority Name | Source Type | Recognized Issuers |
| :--- | :--- | :--- | :--- |
| `AE` | Federal Authority for Identity, Citizenship, Customs & Port Security (ICP) | `official_gov` | `US`, `GB`, `EU` (selected passports, 14d VoA) |
| `AL` | Ministry for Europe and Foreign Affairs (Albania) | `official_gov` | `US`, `GB`, `EU` (90d visa-free; separate PR vs used multiple visa) |
| `AR` | Dirección Nacional de Migraciones (AVE & Exemptions) | `official_gov` | `US` (AVE eTA & listed visa-free) |
| `CA` | Immigration, Refugees and Citizenship Canada (IRCC) | `official_gov` | `US` (eTA for 15 listed nationalities) |
| `CL` | Servicio Nacional de Migraciones / MinRel Chile | `official_gov` | `US` (90d visa-free, 6m validity, 16 nationalities) |
| `CR` | Dirección General de Migración y Extranjería, Costa Rica | `official_gov` | `US`, `CA`, `GB`, `JP`, `KR`, `EU` (30d multiple-entry) |
| `CY` | Ministry of Foreign Affairs, Republic of Cyprus | `official_gov` | `EU` double/multiple Schengen visa (90d) |
| `GE` | Ministry of Foreign Affairs of Georgia (Resolution No. 256) | `official_gov` | `US`, `GB`, `CA`, `AU`, `JP`, `KR`, `NZ`, `IE`, `IL`, `AE`, `EU` |
| `IE` | Immigration Service Delivery — Short Stay Visa Waiver Programme | `official_gov` | `GB` used physical UK short-stay visa (18 nationalities, 90d) |
| `MA` | Access Maroc — Official eVisa Portal | `official_gov` | `US`, `GB`, `CA`, `AU`, `JP`, `NZ`, `IE`, `EU` (multiple physical, 90d val) |
| `MX` | Instituto Nacional de Migración (INM) | `official_gov` | `US`, `CA`, `GB`, `JP`, `EU` (multiple-entry or PR, 180d) |
| `PA` | Servicio Nacional de Migración / Embassy of Panama (Decree #521/#196) | `official_embassy` | `US`, `GB`, `CA`, `AU`, `JP`, `KR`, `SG`, `EU` (multiple, >=6m) |
| `PE` | Ministerio de Relaciones Exteriores del Perú | `official_gov` | `US`, `GB`, `CA`, `AU`, `EU` (`CN`/`IN`, 180d, >=6m) |
| `PH` | Bureau of Immigration, Philippines (AJACSSUK) | `official_gov` | `AU`, `JP`, `US`, `CA`, `SG`, `GB`, `EU` (`CN`, 14d) |
| `QA` | State of Qatar Official Hayya Portal (A3 ETA) | `official_gov` | `US`, `GB`, `CA`, `AU`, `NZ`, `EU` (30d) |
| `SA` | Saudi Arabia Official Visa Portal (MOFA / Visit Saudi) | `official_gov` | `US`, `GB`, `EU` (PR eVisa vs used tourist/business VoA) |
| `TR` | Ministry of Foreign Affairs, Republic of Türkiye (e-Visa) | `official_gov` | `US`, `GB`, `IE`, `EU` (conditional eVisa for 14 nationalities) |
| `TW` | Bureau of Consular Affairs (ROCTAC) | `official_gov` | `US`, `GB`, `CA`, `AU`, `JP`, `KR`, `NZ`, `EU` (14d eTA for 7 nationalities) |
| `XK` | Ministry of Foreign Affairs and Diaspora, Kosovo | `official_gov` | `EU` multiple-entry Schengen (15d) |

All 58 rules are validated at ingest time by `validateDocumentBundle()` (`src/engine/documentValidation.ts`), which rejects empty sources, non-HTTPS URLs, and non-official source types on `verified_official` records.
