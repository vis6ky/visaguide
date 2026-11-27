# Official Additional Travel Document Sources (`Phase 4`)

All `19` curated rules in `public/data/rules/documents/index.json` cite official government immigration portals or diplomatic missions (`official_gov` / `official_embassy` over `https://`). Last verified date: `2026-11-27`.

| Destination | Rule ID(s) | Authority Name | Official URL | Key Legal Conditions Verified |
|---|---|---|---|---|
| **MX** (Mexico) | `doc_MX_multiple_entry` | Secretaría de Relaciones Exteriores (SRE) / INM | `https://www.gob.mx/` | Multiple-entry US/UK/Schengen/CA/JP visa or PR; `180d` visa-free |
| **PA** (Panama) | `doc_PA_multiple_entry` | Servicio Nacional de Migración / Embassy of Panama | `https://www.embassyofpanama.org/` | Multiple-entry US/UK/Schengen/CA/AU/JP/KR/SG visa/residence `>=6m` validity; `30d` visa-free |
| **CR** (Costa Rica) | `doc_CR_multiple_entry` | DGME Costa Rica | `https://migracion.go.cr/` | Multiple-entry US/CA/Schengen/JP/KR visa or EU/UK/US/CA/JP/KR residence; `30d` visa-free |
| **CO** (Colombia) | `doc_CO_us_schengen` | Cancillería de Colombia | `https://www.cancilleria.gov.co/` | Non-transit US or Schengen C/D visa/residence `>=180d` validity for listed nationalities (incl. `IN`); `90d` |
| **GE** (Georgia) | `doc_GE_resolution_256` | MFA Georgia (Geoconsul / Ordinance 256) | `https://www.geoconsul.gov.ge/` | Valid US/UK/Schengen/CA/AU/JP/KR/NZ/IE/IL/GCC visa or permit; `90d in 180d` |
| **AL** (Albania) | `doc_AL_used_multiple_visa`, `doc_AL_residence_permit` | Ministry for Europe and Foreign Affairs | `https://punetejashtme.gov.al/` | Visas must be **multiple-entry AND previously used** (`>=3d` validity); US/UK/Schengen permits exempt from prior-use; `90d` |
| **RS** (Serbia) | `doc_RS_us_uk_schengen` | Ministry of Foreign Affairs of Serbia | `https://www.mfa.gov.rs/` | Valid non-transit US/UK/Schengen visa or permit; `90d` |
| **ME** (Montenegro) | `doc_ME_qualifying_visa` | Government of Montenegro | `https://www.gov.me/` | Valid US/UK/Schengen/CA/AU/JP/NZ/IE visa or permit; `30d` |
| **XK** (Kosovo) | `doc_XK_schengen_multiple` | MFA and Diaspora, Republic of Kosovo | `https://mfa-ks.net/` | Strictly **multiple-entry Schengen visa** or biometric Schengen residence (`>=15d`); US/UK excluded; `15d` |
| **TR** (Türkiye) | `doc_TR_conditional_evisa` | MFA Republic of Türkiye (`evisa.gov.tr`) | `https://www.evisa.gov.tr/` | Physical US/UK/Schengen/IE visa or permit required for conditional `30d` e-Visa (e-Visas rejected) |
| **SA** (Saudi Arabia) | `doc_SA_used_us_uk_schengen_visa`, `doc_SA_permanent_residence` | Saudi MOFA / Visit Saudi | `https://visa.visitsaudi.com/` | US/UK/Schengen tourist/business visas **must be previously used** (VoA `90d`); US/UK/EU PR `>=90d` e-Visa |
| **AE** (UAE) | `doc_AE_voa_listed` | UAE ICP | `https://icp.gov.ae/` | `14d` VoA for `IN` and listed nationalities holding US/UK/EU/CA/AU/JP/SG/KR/NZ visa/permit `>=6m` |
| **OM** (Oman) | `doc_OM_conditional_14d` | Foreign Ministry of Oman / ROP | `https://fm.gov.om/` | `14d` conditional entry for Group 2 nationalities (incl. `IN`) holding US/UK/Schengen/CA/AU/JP/GCC visa/permit |
| **QA** (Qatar) | `doc_QA_hayya_a3` | State of Qatar Hayya Portal | `https://hayya.qa/` | Hayya A3 ETA (`30d`) for US/UK/Schengen/CA/AU/NZ visa or residence holders |
| **AM** (Armenia) | `doc_AM_waiver` | MFA Republic of Armenia | `https://www.mfa.am/` | `180d` visa-free for listed nationalities holding US/Schengen visa or US/EU/GCC permit `>=6m` |
| **TW** (Taiwan) | `doc_TW_roc_tac` | Bureau of Consular Affairs (BOCA) | `https://www.boca.gov.tw/` | Free ROC TAC ETA (`14d`) for `IN`/SE Asian nationals with valid US/UK/Schengen/CA/AU/JP/KR/NZ visa/card |
| **PH** (Philippines) | `doc_PH_ajacssuk` | Bureau of Immigration / e-Visa | `https://evisa.gov.ph/` | `14d` AJACSSUK waiver for `IN` nationals holding valid AU/JP/US/CA/SG/UK/Schengen visa/permit |
