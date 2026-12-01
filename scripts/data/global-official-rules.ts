import type { RuleSourceRef, VisaCategory } from '../../src/engine/types.ts';
import type { CuratedOfficialRule } from './verified-official-rules.ts';

const GLOBAL_VERIFIED_DATE = '2026-12-01';

const GLOBAL_SOURCES = {
  NATIONAL_PASSPORT_ENTRY: {
    sourceId: 'src_national_citizenship_entry',
    authorityName: 'National Immigration Law & Sovereign Right of Citizen Entry',
    sourceType: 'official_gov',
    url: 'https://www.icao.int/Security/FAL/PKD/Pages/default.aspx',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  EU_REG_2018_1806: {
    sourceId: 'src_eu_schengen',
    authorityName: 'European Commission — Regulation (EU) 2018/1806 Schengen Visa Policy',
    sourceType: 'official_gov',
    url: 'https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  EURLEX_CONSOLIDATED: {
    sourceId: 'src_eurlex_2018_1806_official',
    authorityName: 'EUR-Lex — Regulation (EU) 2018/1806 (incl. Reg 2023/850 & Reg 2025/11)',
    sourceType: 'intergovernmental',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32018R1806',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CY_MFA: {
    sourceId: 'src_cy_mfa',
    authorityName: 'Ministry of Foreign Affairs, Republic of Cyprus',
    sourceType: 'official_gov',
    url: 'https://www.gov.cy/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  IE_ISD: {
    sourceId: 'src_ie_isd',
    authorityName: 'Immigration Service Delivery, Department of Justice, Ireland',
    sourceType: 'official_gov',
    url: 'https://www.irishimmigration.ie/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  UK_GOV: {
    sourceId: 'src_uk_gov_eta',
    authorityName: 'UK Government (GOV.UK — Check if you need a UK visa / UK ETA)',
    sourceType: 'official_gov',
    url: 'https://www.gov.uk/check-uk-visa',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  US_STATE: {
    sourceId: 'src_us_state_vwp',
    authorityName: 'U.S. Department of State (Bureau of Consular Affairs)',
    sourceType: 'official_gov',
    url: 'https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CA_IRCC: {
    sourceId: 'src_ca_ircc',
    authorityName: 'Immigration, Refugees and Citizenship Canada (IRCC)',
    sourceType: 'official_gov',
    url: 'https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta.html',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AU_HOMEAFFAIRS: {
    sourceId: 'src_au_homeaffairs',
    authorityName: 'Australian Government Department of Home Affairs',
    sourceType: 'official_gov',
    url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  NZ_INZ: {
    sourceId: 'src_nz_inz',
    authorityName: 'Immigration New Zealand (INZ — NZeTA & Visa Waiver Schedule)',
    sourceType: 'official_gov',
    url: 'https://www.immigration.govt.nz/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MV_IMM: {
    sourceId: 'src_mv_imm',
    authorityName: 'Maldives Immigration',
    sourceType: 'official_gov',
    url: 'https://www.immigration.gov.mv/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  IL_PIBA: {
    sourceId: 'src_il_piba',
    authorityName: 'Israel Population and Immigration Authority (PIBA — ETA-IL)',
    sourceType: 'official_gov',
    url: 'https://israel-entry.piba.gov.il/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AE_MOFA: {
    sourceId: 'src_ae_icp',
    authorityName: 'UAE Ministry of Foreign Affairs & ICP',
    sourceType: 'official_gov',
    url: 'https://www.mofa.gov.ae/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SA_MOFA: {
    sourceId: 'src_sa_visa',
    authorityName: 'Saudi Arabia Official Visa Portal (Visit Saudi / MOFA)',
    sourceType: 'official_gov',
    url: 'https://visa.visitsaudi.com/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  QA_MOI: {
    sourceId: 'src_qa_moi',
    authorityName: 'Ministry of Interior, State of Qatar & Visit Qatar',
    sourceType: 'official_gov',
    url: 'https://portal.moi.gov.qa/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  BH_NPRA: {
    sourceId: 'src_bh_npra',
    authorityName: 'Nationality, Passports and Residence Affairs (NPRA), Kingdom of Bahrain',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.bh/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  OM_ROP: {
    sourceId: 'src_om_rop',
    authorityName: 'Royal Oman Police (e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://evisa.rop.gov.om/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KW_MOI: {
    sourceId: 'src_kw_moi',
    authorityName: 'Ministry of Interior, State of Kuwait (Kuwait Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://kuwaitvisa.moi.gov.kw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TR_MFA: {
    sourceId: 'src_tr_mfa',
    authorityName: 'Ministry of Foreign Affairs, Republic of Türkiye',
    sourceType: 'official_gov',
    url: 'https://www.mfa.gov.tr/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  RU_MID: {
    sourceId: 'src_ru_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Russian Federation (Unified e-Visa)',
    sourceType: 'official_gov',
    url: 'https://electronic-visa.kdmid.ru/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CN_NIA: {
    sourceId: 'src_cn_visa',
    authorityName: 'National Immigration Administration of China (NIA) / Chinese Visa Service',
    sourceType: 'official_gov',
    url: 'https://en.nia.gov.cn/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  JP_MOFA: {
    sourceId: 'src_jp_mofa',
    authorityName: 'Ministry of Foreign Affairs of Japan (MOFA)',
    sourceType: 'official_gov',
    url: 'https://www.mofa.go.jp/j_info/visit/visa/short/novisa.html',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KR_KETA: {
    sourceId: 'src_kr_visaportal',
    authorityName: 'Korea Visa Portal / K-ETA (Ministry of Justice, Republic of Korea)',
    sourceType: 'official_gov',
    url: 'https://www.k-eta.go.kr/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SG_ICA: {
    sourceId: 'src_sg_ica',
    authorityName: 'Immigration & Checkpoints Authority of Singapore (ICA)',
    sourceType: 'official_gov',
    url: 'https://www.ica.gov.sg/enter-transit-depart/entering-singapore',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MY_IMI: {
    sourceId: 'src_my_imi',
    authorityName: 'Immigration Department of Malaysia (Jabatan Imigresen Malaysia)',
    sourceType: 'official_gov',
    url: 'https://www.imi.gov.my/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TH_MFA: {
    sourceId: 'src_th_mfa',
    authorityName: 'Ministry of Foreign Affairs of Thailand',
    sourceType: 'official_gov',
    url: 'https://www.mfa.go.th/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ID_IMIGRASI: {
    sourceId: 'src_id_imigrasi',
    authorityName: 'Directorate General of Immigration, Indonesia (e-VOA / e-Visa)',
    sourceType: 'official_gov',
    url: 'https://evisa.imigrasi.go.id/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  VN_EVISA: {
    sourceId: 'src_vn_evisa',
    authorityName: 'Vietnam Immigration Department (Official E-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.vn/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  PH_BI: {
    sourceId: 'src_ph_evisa',
    authorityName: 'Republic of the Philippines Bureau of Immigration / DFA',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.ph/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KH_EVISA: {
    sourceId: 'src_kh_evisa',
    authorityName: 'Ministry of Foreign Affairs & International Cooperation, Cambodia (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.kh/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  LK_ETA: {
    sourceId: 'src_lk_eta',
    authorityName: 'Department of Immigration and Emigration, Sri Lanka (Official ETA Portal)',
    sourceType: 'official_gov',
    url: 'https://eta.gov.lk/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  HK_IMMD: {
    sourceId: 'src_hk_immd',
    authorityName: 'Immigration Department, Hong Kong SAR',
    sourceType: 'official_gov',
    url: 'https://www.immd.gov.hk/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MO_GOV: {
    sourceId: 'src_mo_psp',
    authorityName: 'Public Security Police Force (Immigration Services), Macao SAR',
    sourceType: 'official_gov',
    url: 'https://www.gov.mo/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TW_BOCA: {
    sourceId: 'src_tw_boca',
    authorityName: 'Bureau of Consular Affairs, Ministry of Foreign Affairs (Taiwan)',
    sourceType: 'official_gov',
    url: 'https://www.boca.gov.tw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  IN_EVISA: {
    sourceId: 'src_in_evisa',
    authorityName: 'Government of India (Bureau of Immigration / e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  NP_IMM: {
    sourceId: 'src_np_imm',
    authorityName: 'Department of Immigration, Government of Nepal',
    sourceType: 'official_gov',
    url: 'https://www.immigration.gov.np/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  BR_MRE: {
    sourceId: 'src_br_mre',
    authorityName: 'Ministry of Foreign Affairs of Brazil (Consular Portal)',
    sourceType: 'official_gov',
    url: 'https://www.gov.br/mre/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MX_SRE: {
    sourceId: 'src_mx_sre',
    authorityName: 'Secretaría de Relaciones Exteriores / INM, Mexico',
    sourceType: 'official_gov',
    url: 'https://www.gob.mx/sre',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AR_MIG: {
    sourceId: 'src_ar_mig',
    authorityName: 'Dirección Nacional de Migraciones, Argentina',
    sourceType: 'official_gov',
    url: 'https://www.argentina.gob.ar/interior/migraciones',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CL_MRE: {
    sourceId: 'src_cl_mre',
    authorityName: 'Servicio Nacional de Migraciones / Minrel, Chile',
    sourceType: 'official_gov',
    url: 'https://serviciosconsulares.cl/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  EG_EVISA: {
    sourceId: 'src_eg_evisa',
    authorityName: 'Arab Republic of Egypt Official e-Visa Portal',
    sourceType: 'official_gov',
    url: 'https://www.visa2egypt.gov.eg/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MA_MFA: {
    sourceId: 'src_ma_mfa',
    authorityName: 'Ministry of Foreign Affairs, Kingdom of Morocco',
    sourceType: 'official_gov',
    url: 'https://www.consulat.ma/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ZA_DHA: {
    sourceId: 'src_za_dha_official',
    authorityName: 'Department of Home Affairs, Republic of South Africa',
    sourceType: 'official_gov',
    url: 'https://www.dha.gov.za/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KE_ETA: {
    sourceId: 'src_ke_eta',
    authorityName: 'Republic of Kenya Electronic Travel Authorisation (Directorate of Immigration Services)',
    sourceType: 'official_gov',
    url: 'https://etakenya.go.ke/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  RW_MIG: {
    sourceId: 'src_rw_migration',
    authorityName: 'Directorate General of Immigration and Emigration, Republic of Rwanda',
    sourceType: 'official_gov',
    url: 'https://www.migration.gov.rw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SC_ETA: {
    sourceId: 'src_sc_govtas',
    authorityName: 'Seychelles Electronic Border System (Department of Immigration & Civil Status)',
    sourceType: 'official_gov',
    url: 'https://seychelles.govtas.com/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AZ_ASAN: {
    sourceId: 'src_az_evisa',
    authorityName: 'Republic of Azerbaijan ASAN Visa Official Portal',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.az/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ET_ICS: {
    sourceId: 'src_et_evisa',
    authorityName: 'Immigration and Citizenship Service, Federal Democratic Republic of Ethiopia',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.et/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AG_IMM: {
    sourceId: 'src_ag_evisa',
    authorityName: 'Antigua and Barbuda Department of Immigration (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://evisa.immigration.gov.ag/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  BB_IMM: {
    sourceId: 'src_bb_imm',
    authorityName: 'Barbados Immigration Department',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.bb/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  DM_GOV: {
    sourceId: 'src_dm_gov',
    authorityName: 'Government of the Commonwealth of Dominica — Ministry of National Security',
    sourceType: 'official_gov',
    url: 'https://dominica.gov.dm/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  VC_GOV: {
    sourceId: 'src_vc_gov',
    authorityName: 'Government of Saint Vincent and the Grenadines',
    sourceType: 'official_gov',
    url: 'https://www.gov.vc/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TT_IMM: {
    sourceId: 'src_tt_imm',
    authorityName: 'Ministry of National Security — Immigration Division, Trinidad and Tobago',
    sourceType: 'official_gov',
    url: 'https://nationalsecurity.gov.tt/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  VU_IMM: {
    sourceId: 'src_vu_imm',
    authorityName: 'Vanuatu Immigration and Passport Services',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.vu/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  FM_GOV: {
    sourceId: 'src_fm_gov',
    authorityName: 'Government of the Federated States of Micronesia — Immigration & Labor',
    sourceType: 'official_gov',
    url: 'https://gov.fm/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  HT_GOV: {
    sourceId: 'src_ht_gov',
    authorityName: 'Direction de l’Immigration et de l’Émigration, Republic of Haiti',
    sourceType: 'official_gov',
    url: 'https://www.diplomatie.ht/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CK_IMM: {
    sourceId: 'src_ck_imm',
    authorityName: 'Cook Islands Ministry of Foreign Affairs & Immigration',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.ck/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  NU_GOV: {
    sourceId: 'src_nu_gov',
    authorityName: 'Government of Niue — Immigration Office',
    sourceType: 'official_gov',
    url: 'https://www.gov.nu/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MS_IMM: {
    sourceId: 'src_ms_evisa',
    authorityName: 'Government of Montserrat Online Visa Portal',
    sourceType: 'official_gov',
    url: 'https://www.immigration.ms/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  PW_GOV: {
    sourceId: 'src_pw_gov',
    authorityName: 'Republic of Palau Bureau of Immigration & Customs',
    sourceType: 'official_gov',
    url: 'https://www.palaugov.pw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  WS_IMM: {
    sourceId: 'src_ws_imm',
    authorityName: 'Ministry of the Prime Minister and Cabinet — Samoa Immigration',
    sourceType: 'official_gov',
    url: 'https://www.samoaimmigration.gov.ws/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TL_MIG: {
    sourceId: 'src_tl_mig',
    authorityName: 'Migration Service of Timor-Leste',
    sourceType: 'official_gov',
    url: 'https://migracao.gov.tl/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TV_GOV: {
    sourceId: 'src_tv_gov',
    authorityName: 'Government of Tuvalu — Department of Immigration',
    sourceType: 'official_gov',
    url: 'https://tuvalu.tv/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MG_EVISA: {
    sourceId: 'src_mg_evisa',
    authorityName: 'Ministry of Public Security & Border Police, Madagascar (eVisa)',
    sourceType: 'official_gov',
    url: 'https://www.evisamadagascar.gov.mg/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CV_EASE: {
    sourceId: 'src_cv_ease',
    authorityName: 'Republic of Cabo Verde — EASE Border Pre-Registration Portal',
    sourceType: 'official_gov',
    url: 'https://www.ease.gov.cv/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SL_EVISA: {
    sourceId: 'src_sl_evisa',
    authorityName: 'Sierra Leone Immigration Department Official e-Visa Portal',
    sourceType: 'official_gov',
    url: 'https://www.evisa.sl/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KM_GOV: {
    sourceId: 'src_km_mfa',
    authorityName: 'Ministry of Interior & Immigration, Union of the Comoros',
    sourceType: 'official_gov',
    url: 'https://gouvernement.km/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TJ_EVISA: {
    sourceId: 'src_tj_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Republic of Tajikistan (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.tj/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KG_EVISA: {
    sourceId: 'src_kg_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Kyrgyz Republic (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.e-gov.kg/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  UZ_EVISA: {
    sourceId: 'src_uz_evisa',
    authorityName: 'Official Electronic Visa Portal of the Republic of Uzbekistan',
    sourceType: 'official_gov',
    url: 'https://e-visa.gov.uz/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TZ_IMM: {
    sourceId: 'src_tz_evisa',
    authorityName: 'Tanzania Immigration Services Department (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://visa.immigration.go.tz/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  UG_IMM: {
    sourceId: 'src_ug_evisa',
    authorityName: 'Directorate of Citizenship and Immigration Control, Uganda (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://visas.immigration.go.ug/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ZM_IMM: {
    sourceId: 'src_zm_evisa',
    authorityName: 'Zambia Department of Immigration e-Services',
    sourceType: 'official_gov',
    url: 'https://eservices.zambiaimmigration.gov.zm/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ZW_IMM: {
    sourceId: 'src_zw_evisa',
    authorityName: 'Zimbabwe Department of Immigration (e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.zw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MW_IMM: {
    sourceId: 'src_mw_evisa',
    authorityName: 'Department of Immigration and Citizenship Services, Malawi',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.mw/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MZ_IMM: {
    sourceId: 'src_mz_evisa',
    authorityName: 'National Migration Service (SENAMI), Republic of Mozambique',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.mz/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  DJ_EVISA: {
    sourceId: 'src_dj_evisa',
    authorityName: 'Republic of Djibouti Official e-Visa Portal',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gouv.dj/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  GA_EVISA: {
    sourceId: 'src_ga_evisa',
    authorityName: 'Direction Générale de la Documentation et de l’Immigration, Gabon',
    sourceType: 'official_gov',
    url: 'https://evisa.dgdi.ga/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  ST_EVISA: {
    sourceId: 'src_st_evisa',
    authorityName: 'Serviço de Migração e Fronteiras, São Tomé and Príncipe',
    sourceType: 'official_gov',
    url: 'https://www.smf.st/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SS_EVISA: {
    sourceId: 'src_ss_evisa',
    authorityName: 'Directorate of Nationality, Passports and Immigration, South Sudan',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.ss/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MR_ANRP: {
    sourceId: 'src_mr_evisa',
    authorityName: 'Agence Nationale du Registre des Populations et des Titres Sécurisés, Mauritania',
    sourceType: 'official_gov',
    url: 'https://anrp.mr/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  SO_ETAS: {
    sourceId: 'src_so_etas',
    authorityName: 'Federal Republic of Somalia Immigration and Citizenship Agency (eTAS)',
    sourceType: 'official_gov',
    url: 'https://etas.gov.so/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  AL_EVISA: {
    sourceId: 'src_al_evisa',
    authorityName: 'Ministry for Europe and Foreign Affairs, Republic of Albania (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://e-visa.al/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  MD_EVISA: {
    sourceId: 'src_md_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Republic of Moldova (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.md/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  CO_MRE: {
    sourceId: 'src_co_mre',
    authorityName: 'Ministerio de Relaciones Exteriores (Cancillería), Colombia',
    sourceType: 'official_gov',
    url: 'https://www.cancilleria.gov.co/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  BO_MRE: {
    sourceId: 'src_bo_mre',
    authorityName: 'Ministerio de Relaciones Exteriores / DIGEMIG, Bolivia',
    sourceType: 'official_gov',
    url: 'https://cancilleria.gob.bo/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  PE_MRE: {
    sourceId: 'src_pe_mre',
    authorityName: 'Ministerio de Relaciones Exteriores, Peru',
    sourceType: 'official_gov',
    url: 'https://www.gob.pe/rree',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  NL_CARIBBEAN: {
    sourceId: 'src_nl_caribbean',
    authorityName: 'Government of the Netherlands — NetherlandsWorldwide Caribbean Visa',
    sourceType: 'official_gov',
    url: 'https://www.netherlandsworldwide.nl/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  FR_VISAS: {
    sourceId: 'src_fr_visas',
    authorityName: 'France-Visas — Official French Overseas Territories & Collectivities Portal',
    sourceType: 'official_gov',
    url: 'https://france-visas.gouv.fr/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  DK_SIRI: {
    sourceId: 'src_dk_siri',
    authorityName: 'Danish Agency for International Recruitment and Integration (Greenland & Faroe)',
    sourceType: 'official_gov',
    url: 'https://www.nyidanmark.dk/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  BM_GOV: {
    sourceId: 'src_bm_gov',
    authorityName: 'Government of Bermuda — Department of Immigration',
    sourceType: 'official_gov',
    url: 'https://www.gov.bm/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  KY_WORC: {
    sourceId: 'src_ky_worc',
    authorityName: 'Cayman Islands Customs and Border Control / WORC',
    sourceType: 'official_gov',
    url: 'https://www.cbc.gov.ky/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  FK_GOV: {
    sourceId: 'src_fk_gov',
    authorityName: 'Falkland Islands Government — Customs & Immigration',
    sourceType: 'official_gov',
    url: 'https://www.falklands.gov.fk/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
  TC_GOV: {
    sourceId: 'src_tc_gov',
    authorityName: 'Turks and Caicos Islands Ministry of Immigration and Border Services',
    sourceType: 'official_gov',
    url: 'https://www.gov.tc/',
    retrievedAt: GLOBAL_VERIFIED_DATE,
  },
} satisfies Record<string, RuleSourceRef>;

/** 29 Schengen Area Member States + Åland Islands (AX) applying Regulation (EU) 2018/1806 */
const SCHENGEN_STATES_AND_AX = [
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'AX',
] as const;

/** 31 EU/EEA/Swiss Freedom-of-Movement Passport Jurisdictions (Directive 2004/38/EC & EEA/CH agreements) */
const EU_EEA_CH_PASSPORTS = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IE', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
]);

/** Regulation (EU) 2018/1806 Consolidated Annex II Visa-Exempt Third Countries (incl. Reg 2023/850 XK; excl. VU revoked by Reg 2025/11) */
const EU_ANNEX_II_THIRD_COUNTRIES = new Set([
  'AD', 'AL', 'BA', 'GE', 'GB', 'MC', 'MD', 'ME', 'MK', 'RS', 'SM', 'UA', 'VA', 'XK',
  'AG', 'AR', 'BB', 'BR', 'BS', 'CA', 'CL', 'CO', 'CR', 'DM', 'GD', 'GT', 'HN',
  'KN', 'LC', 'MX', 'NI', 'PA', 'PE', 'PY', 'SV', 'TT', 'US', 'UY', 'VC', 'VE',
  'AE', 'AU', 'BN', 'FM', 'HK', 'IL', 'JP', 'KI', 'KR', 'MH', 'MO', 'MU', 'MY',
  'NR', 'NZ', 'PW', 'SB', 'SC', 'SG', 'TL', 'TO', 'TV', 'TW', 'WS',
]);

const EU_BIOMETRIC_NOTE_PASSPORTS = new Set(['AL', 'BA', 'GE', 'MD', 'ME', 'MK', 'RS', 'UA', 'XK']);

/** GOV.UK ETA Mandatory Eligible Nationalities (2025-2026 Rollout; excl. DM/HN/TL/VU/CO/JO/TT/BW/NR/NI/LC removed to Visa Nationals) */
const UK_ETA_ELIGIBLE = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
  'AD', 'AG', 'AR', 'AU', 'BS', 'BH', 'BB', 'BZ', 'BR', 'BN', 'CA', 'CL', 'CR',
  'GD', 'GT', 'GY', 'HK', 'IL', 'JP', 'KI', 'KW', 'MO', 'MY', 'MV', 'MH', 'MX',
  'FM', 'MC', 'MU', 'NZ', 'OM', 'PW', 'PA', 'PG', 'PY', 'PE', 'QA', 'WS', 'SM',
  'SA', 'SC', 'SG', 'SB', 'KR', 'KN', 'VC', 'TW', 'TO', 'TV', 'AE', 'US', 'UY', 'VA',
]);

/** U.S. Visa Waiver Program (ESTA) Designated Countries (excl. CA & COFA states FM, MH, PW) */
const US_VWP_ESTA = new Set([
  'AD', 'AU', 'AT', 'BE', 'BN', 'CL', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IS', 'IE', 'IL', 'IT', 'JP', 'KR', 'LV', 'LI', 'LT',
  'LU', 'MT', 'MC', 'NL', 'NZ', 'NO', 'PL', 'PT', 'QA', 'SM', 'SG', 'SK',
  'SI', 'ES', 'SE', 'CH', 'TW', 'GB',
]);

/** Canada IRCC Unconditional eTA Eligible Nationalities (excl. conditional 17 air-eTA states requiring prior CA/US visa) */
const CA_ETA_ELIGIBLE = new Set([
  'AD', 'AU', 'AT', 'BS', 'BB', 'BE', 'BN', 'BG', 'CL', 'HR', 'CY', 'CZ', 'DK',
  'EE', 'FI', 'FR', 'DE', 'GR', 'HK', 'HU', 'IS', 'IE', 'IL', 'IT', 'JP', 'LV',
  'LI', 'LT', 'LU', 'MT', 'MC', 'NL', 'NZ', 'NO', 'PG', 'PL', 'PT', 'RO', 'WS',
  'SM', 'SG', 'SK', 'SI', 'SB', 'KR', 'ES', 'SE', 'CH', 'TW', 'AE', 'GB', 'VA',
]);

const CA_CONDITIONAL_ETA_STATES = new Set([
  'AG', 'AR', 'BR', 'CR', 'ID', 'MY', 'MX', 'MA', 'PA', 'PH', 'KN', 'LC', 'VC', 'SC', 'TH', 'TT', 'UY',
]);

/** Australia Subclass 601 (ETA) + Subclass 651 (eVisitor) Eligible Nationalities (excl. AU, NZ=444) */
const AU_ETA_OR_EVISITOR = new Set([
  'AD', 'AT', 'BE', 'BN', 'BG', 'CA', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HK', 'HU', 'IS', 'IE', 'IT', 'JP', 'LV', 'LI', 'LT', 'LU', 'MY',
  'MT', 'MC', 'NL', 'NO', 'PL', 'PT', 'RO', 'SM', 'SG', 'SK', 'SI', 'KR', 'ES',
  'SE', 'CH', 'TW', 'GB', 'US', 'VA',
]);

/** Immigration New Zealand NZeTA Official Visa-Waiver Schedule (excl. AU=visa_free, KW=suspended) */
const NZ_ETA_ELIGIBLE = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IE', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
  'AD', 'AR', 'BH', 'BR', 'BN', 'CA', 'CL', 'GB', 'HK', 'IL', 'JP',
  'MO', 'MY', 'MU', 'MX', 'MC', 'OM', 'QA', 'SM', 'SA', 'SC', 'SG',
  'KR', 'TW', 'AE', 'US', 'UY', 'VA',
]);

/** Israel Mandatory ETA-IL Eligible Countries (eff. Jan 1, 2025 per israel-entry.piba.gov.il) */
const IL_ETA_ELIGIBLE = new Set([
  ...EU_EEA_CH_PASSPORTS,
  'AD', 'AG', 'AR', 'AU', 'BS', 'BB', 'BZ', 'BR', 'CA', 'CL', 'CO', 'CR', 'DM',
  'DO', 'EC', 'SV', 'FJ', 'GE', 'GB', 'GD', 'GT', 'HN', 'HK', 'JM', 'JP', 'KR',
  'MO', 'MW', 'MU', 'MX', 'MD', 'MC', 'MN', 'ME', 'NZ', 'NI', 'MK', 'PA', 'PG',
  'PY', 'PE', 'PH', 'RU', 'KN', 'LC', 'VC', 'SM', 'RS', 'SG', 'ZA', 'SR', 'TW',
  'TO', 'TT', 'UA', 'AE', 'US', 'UY', 'VA',
]);

/** Singapore ICA Assessment Level I & II Visa-Required Nationalities (ica.gov.sg) */
const SG_ASSESSMENT_LEVEL_I = new Set([
  'AM', 'AZ', 'BY', 'CN', 'GE', 'IN', 'KZ', 'KG', 'KP', 'MD', 'MM', 'NG', 'RU', 'TJ', 'TM', 'UA', 'UZ',
]);

const SG_ASSESSMENT_LEVEL_II = new Set([
  'AF', 'DZ', 'BD', 'EG', 'IR', 'IQ', 'JO', 'LB', 'LY', 'MA', 'PK', 'PS', 'SA', 'SO', 'SD', 'SY', 'TN', 'YE',
]);

/** Japan MOFA Official 74 Visa-Exempt Countries & Regions (mofa.go.jp) */
const JP_VISA_EXEMPT = new Set([
  'BN', 'HK', 'ID', 'MO', 'MY', 'SG', 'KR', 'TW', 'TH',
  'IL', 'QA', 'TR', 'AE',
  'CA', 'US',
  'AR', 'BS', 'BB', 'BR', 'CL', 'CR', 'DO', 'SV', 'GT', 'HN', 'MX', 'PA', 'PY', 'PE', 'SR', 'UY',
  'AU', 'NZ',
  'LS', 'MU', 'TN',
  'AD', 'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE',
  'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'MC', 'ME', 'NL', 'MK', 'NO', 'PL', 'PT', 'RO', 'SM', 'RS',
  'SK', 'SI', 'ES', 'SE', 'CH', 'GB',
]);

/** Vietnam Visa-Exempt Nationalities (ASEAN + Res 44/NQ-CP + Res 229 + Bilateral agreements) */
const VN_VISA_FREE_ASEAN = new Map<string, number>([
  ['BN', 14], ['KH', 30], ['ID', 30], ['LA', 30], ['MY', 30], ['MM', 30], ['PH', 21], ['SG', 30], ['TH', 30],
]);

const VN_VISA_FREE_45D = new Set([
  'DK', 'FI', 'FR', 'DE', 'IT', 'JP', 'NO', 'RU', 'KR', 'ES', 'SE', 'GB',
  'BE', 'BG', 'HR', 'CZ', 'HU', 'LU', 'NL', 'PL', 'RO', 'SK', 'SI', 'CH',
]);

const VN_VISA_FREE_BILATERAL = new Map<string, number>([
  ['BY', 30], ['CL', 90], ['KZ', 30], ['KG', 30], ['MN', 30], ['PA', 90],
]);

/** Kenya eTA Exempt Nationalities (EAC excl. SO + African Union excl. SO/LY + SG/MY/CY/BN & select Commonwealth) */
const KE_ETA_EXEMPT = new Set([
  // EAC (excl. Somalia)
  'BI', 'CD', 'RW', 'SS', 'TZ', 'UG',
  // African Union Member States (excl. Somalia & Libya per Directorate of Immigration Services notice)
  'DZ', 'AO', 'BJ', 'BW', 'BF', 'CV', 'CM', 'CF', 'TD', 'KM', 'CG', 'CI', 'DJ', 'EG', 'GQ',
  'ER', 'SZ', 'ET', 'GA', 'GM', 'GH', 'GN', 'GW', 'LS', 'LR', 'MG', 'MW', 'ML', 'MR', 'MU',
  'MA', 'MZ', 'NA', 'NE', 'NG', 'ST', 'SN', 'SC', 'SL', 'ZA', 'SD', 'TG', 'TN', 'ZM', 'ZW',
  // Non-African bilateral / multilateral exemptions on etakenya.go.ke
  'SG', 'MY', 'CY', 'BN', 'JM', 'BB', 'WS', 'GD', 'FJ', 'TO', 'TV', 'KI', 'SB', 'VU',
  'BZ', 'BS', 'KN', 'LC', 'VC', 'DM', 'AG', 'GY', 'PG', 'TT', 'PW', 'NR',
]);

/** India e-Visa Ineligible / Restricted Ordinary Nationalities (indianvisaonline.gov.in) */
const IN_VISA_REQUIRED_RESTRICTED = new Set([
  'PK', 'CN', 'HK', 'MO', 'TR', 'AF', 'IR', 'IQ', 'LB', 'LY', 'SY', 'YE', 'SO', 'SD', 'SS', 'NG', 'KP',
]);

/** Ireland Schedule 1 Verified Non-EEA Visa-Exempt Nationalities (irishimmigration.ie) */
const IE_SCHEDULE1_EXEMPT = new Set([
  'AD', 'AG', 'AR', 'AU', 'BS', 'BB', 'BZ', 'BR', 'BN', 'CA', 'CL', 'CR', 'GD', 'GT',
  'HK', 'IL', 'JP', 'KI', 'KR', 'MO', 'MY', 'MV', 'MC', 'MX', 'NR', 'NZ', 'PA', 'PY',
  'KN', 'LC', 'VC', 'WS', 'SM', 'SC', 'SG', 'SB', 'TO', 'TT', 'TV', 'TW', 'UA', 'AE',
  'US', 'UY', 'VA', 'ZA',
]);

const IE_VISA_REQUIRED_VERIFIED = new Set([
  'PK', 'IN', 'CN', 'RU', 'ID', 'TH', 'VN', 'PH', 'EG', 'MA', 'NG', 'BD', 'KZ', 'TR',
  'AZ', 'AM', 'GE', 'BY', 'ET', 'GH', 'KE', 'LK', 'MM', 'NP', 'DM', 'HT', 'VU', 'HN',
  'NI', 'BO', 'CO', 'PE', 'SA', 'KW', 'QA', 'BH', 'OM', 'JO', 'IR', 'IQ', 'AF', 'SY',
  'YE', 'LY', 'SD', 'SS', 'SO', 'DZ', 'TN', 'ZW', 'ZM', 'TZ', 'UG',
]);

const NINE_PEER_TEST_PASSPORTS = ['AE', 'US', 'GB', 'DE', 'FR', 'JP', 'SG', 'CA', 'AU'] as const;

export function buildGlobalOfficialRules(selectablePassports: readonly string[]): CuratedOfficialRule[] {
  const rules: CuratedOfficialRule[] = [];

  // 1. Sovereign Self-Entry (Every passport -> own country = visa_free)
  for (const p of selectablePassports) {
    rules.push({
      passportCode: p,
      destinationCode: p,
      category: 'visa_free',
      maxStayDays: null,
      stayPeriodNotes: 'Unrestricted citizen right of entry',
      conditions: [`Valid ${p} national passport.`],
      source: GLOBAL_SOURCES.NATIONAL_PASSPORT_ENTRY,
      effectiveFrom: '2000-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Citizen right of entry into own issuing jurisdiction.',
    });
  }

  // 2. Consolidated Regulation (EU) 2018/1806 across all 199 Passports x (29 Schengen + AX + CY = 31 jurisdictions)
  for (const p of selectablePassports) {
    const isEuEeaCh = EU_EEA_CH_PASSPORTS.has(p);
    const isAnnexII = EU_ANNEX_II_THIRD_COUNTRIES.has(p);

    for (const dest of SCHENGEN_STATES_AND_AX) {
      if (isEuEeaCh) {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_free',
          maxStayDays: null,
          stayPeriodNotes: 'Freedom of movement (EU/EEA/Swiss citizen right)',
          conditions: ['Valid national passport or EU/EEA national identity card.'],
          source: GLOBAL_SOURCES.EU_REG_2018_1806,
          effectiveFrom: '2004-04-30',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes:
            dest === 'AX'
              ? 'Directive 2004/38/EC free movement extending to Åland Islands (Finland).'
              : 'Directive 2004/38/EC & Schengen free movement.',
        });
      } else if (isAnnexII) {
        const extraCond = EU_BIOMETRIC_NOTE_PASSPORTS.has(p)
          ? ['Biometric passport required under Regulation (EU) 2018/1806 Annex II footnotes.']
          : p === 'TW'
            ? ['Passport must include a valid Taiwan ID card number.']
            : [];
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_free',
          maxStayDays: 90,
          stayPeriodNotes: '90 days within any 180-day period across the Schengen Area',
          conditions: [
            'Passport issued within last 10 years and valid at least 3 months beyond intended departure.',
            ...extraCond,
            'Short-stay tourism or business without gainful employment.',
          ],
          source: GLOBAL_SOURCES.EURLEX_CONSOLIDATED,
          effectiveFrom: p === 'XK' ? '2024-01-01' : '2018-11-14',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Regulation (EU) 2018/1806 Annex II short-stay visa exemption.',
        });
      } else {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_required',
          maxStayDays: 90,
          stayPeriodNotes: 'Short-stay Schengen Type C visa required (up to 90 days in 180 days)',
          conditions: ['Uniform Schengen Visa required prior to travel.'],
          source: GLOBAL_SOURCES.EURLEX_CONSOLIDATED,
          effectiveFrom: p === 'VU' ? '2025-02-04' : '2018-11-14',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes:
            p === 'VU'
              ? 'Regulation (EU) 2018/1806 Annex I (Vanuatu transferred via Reg (EU) 2025/11).'
              : 'Regulation (EU) 2018/1806 Annex I short-stay visa required.',
        });
      }
    }

    // Cyprus (CY)
    if (isEuEeaCh) {
      rules.push({
        passportCode: p,
        destinationCode: 'CY',
        category: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: 'Freedom of movement (EU/EEA/Swiss citizen right)',
        conditions: ['Valid national passport or EU/EEA national identity card.'],
        source: GLOBAL_SOURCES.CY_MFA,
        effectiveFrom: '2004-05-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'EU/EEA/CH citizen right of entry to Republic of Cyprus.',
      });
    } else if (isAnnexII) {
      rules.push({
        passportCode: p,
        destinationCode: 'CY',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days in any 180-day period (Republic of Cyprus)',
        conditions: [
          'Passport valid at least 3 months beyond intended departure.',
          ...(EU_BIOMETRIC_NOTE_PASSPORTS.has(p) ? ['Biometric passport required.'] : []),
        ],
        source: GLOBAL_SOURCES.CY_MFA,
        effectiveFrom: '2018-11-14',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Republic of Cyprus Annex II alignment under Regulation (EU) 2018/1806.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'CY',
        category: 'visa_required',
        maxStayDays: 90,
        stayPeriodNotes: 'Cyprus national short-stay visa required prior to travel',
        conditions: ['Cyprus visa required unless exempt via valid multiple-entry Schengen/EU visa.'],
        source: GLOBAL_SOURCES.CY_MFA,
        effectiveFrom: '2018-11-14',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Republic of Cyprus Annex I visa requirement.',
      });
    }
  }

  // 3. Maldives Immigration (immigration.gov.mv) — Universal 30-day Free VoA across all 198 non-MV passports
  for (const p of selectablePassports) {
    if (p === 'MV') continue;
    if (p === 'IL') {
      rules.push({
        passportCode: 'IL',
        destinationCode: 'MV',
        category: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes: 'Entry is not granted on Israeli ordinary passports per Maldives Immigration',
        conditions: ['Current Maldives Immigration border policy restricts entry on Israeli passports.'],
        source: GLOBAL_SOURCES.MV_IMM,
        effectiveFrom: '2024-06-02',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Maldives Immigration published passport restriction notice.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'MV',
        category: 'visa_on_arrival',
        maxStayDays: 30,
        stayPeriodNotes: 'Free 30-day Tourist Visa on Arrival (extendable up to 90 days)',
        conditions: [
          'Machine-readable passport valid at least 1 month from arrival.',
          'Submit free IMUGA Traveller Declaration within 96 hours prior to arrival (imuga.immigration.gov.mv).',
          'Confirmed return ticket and prepaid registered hotel/resort booking required.',
        ],
        source: GLOBAL_SOURCES.MV_IMM,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Maldives Immigration Tourist Visa on Arrival.',
      });
    }
  }

  // 4. United Kingdom (GOV.UK — All 199 Passports) + Crown Dependencies (GG, JE, IM) for UK CTA / Visa Nationals
  for (const p of selectablePassports) {
    if (p === 'GB' || p === 'IE') {
      rules.push({
        passportCode: p,
        destinationCode: 'GB',
        category: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: p === 'GB' ? 'Right of abode (British Citizen)' : 'Common Travel Area freedom of movement',
        conditions: ['Valid British or Irish passport.'],
        source: GLOBAL_SOURCES.UK_GOV,
        effectiveFrom: '1971-10-28',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: p === 'GB' ? 'UK citizen entry.' : 'UK-Ireland Common Travel Area exemption from UK ETA/visa.',
      });
    } else if (UK_ETA_ELIGIBLE.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'GB',
        category: 'eta',
        maxStayDays: 180,
        stayPeriodNotes: 'Up to 6 months per visit with UK Electronic Travel Authorisation (ETA)',
        conditions: [
          'Approved UK ETA required prior to travel (GBP fee applies; valid 2 years).',
          ...(p === 'TW' ? ['Taiwan passport must include national ID card number.'] : []),
        ],
        source: GLOBAL_SOURCES.UK_GOV,
        effectiveFrom: '2025-04-02',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'GOV.UK ETA scheme for non-visa nationals.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'GB',
        category: 'visa_required',
        maxStayDays: 180,
        stayPeriodNotes: 'UK Standard Visitor Visa required prior to travel',
        conditions: ['Not eligible for UK ETA; Standard Visitor Visa required prior to departure.'],
        source: GLOBAL_SOURCES.UK_GOV,
        effectiveFrom: '2025-04-02',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'GOV.UK Immigration Rules Appendix Visitor — Visa National List.',
      });
    }

    for (const cd of ['GG', 'JE', 'IM'] as const) {
      if (p === 'GB' || p === 'IE') {
        rules.push({
          passportCode: p,
          destinationCode: cd,
          category: 'visa_free',
          maxStayDays: null,
          stayPeriodNotes: 'Common Travel Area freedom of movement',
          conditions: ['Valid British or Irish passport.'],
          source: GLOBAL_SOURCES.UK_GOV,
          effectiveFrom: '1971-10-28',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Crown Dependency Common Travel Area entry.',
        });
      } else if (!UK_ETA_ELIGIBLE.has(p)) {
        rules.push({
          passportCode: p,
          destinationCode: cd,
          category: 'visa_required',
          maxStayDays: 180,
          stayPeriodNotes: 'UK / Crown Dependency Visitor Visa required prior to arrival',
          conditions: ['Visa Nationals require prior UK/Crown Dependency entry clearance.'],
          source: GLOBAL_SOURCES.UK_GOV,
          effectiveFrom: '2025-04-02',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Bailiwicks of Guernsey/Jersey and Isle of Man Visa National requirement.',
        });
      }
    }
  }

  // 5. United States (travel.state.gov) + US Territories (PR, VI) — All 199 Passports
  const COFA_STATES = new Set(['FM', 'MH', 'PW']);
  for (const p of selectablePassports) {
    for (const dest of ['US', 'PR', 'VI'] as const) {
      if (p === 'US' || p === 'CA' || COFA_STATES.has(p)) {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_free',
          maxStayDays: p === 'CA' ? 180 : null,
          stayPeriodNotes:
            p === 'US'
              ? 'U.S. citizen unrestricted entry'
              : p === 'CA'
                ? 'Visa and ESTA exempt for Canadian tourist/business visitors'
                : 'Compact of Free Association visa-free admission',
          conditions: ['Valid national passport.'],
          source: GLOBAL_SOURCES.US_STATE,
          effectiveFrom: '1986-10-21',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'U.S. INA / Compact of Free Association / Canadian exemption.',
        });
      } else if (US_VWP_ESTA.has(p)) {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'eta',
          maxStayDays: 90,
          stayPeriodNotes: 'Up to 90 days via Electronic System for Travel Authorization (ESTA)',
          conditions: ['Approved ESTA required before boarding.', 'Valid biometric e-Passport required.'],
          source: GLOBAL_SOURCES.US_STATE,
          effectiveFrom: '2009-01-12',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'U.S. Visa Waiver Program (ESTA).',
        });
      } else {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_required',
          maxStayDays: null,
          stayPeriodNotes: 'U.S. B-1/B-2 Nonimmigrant Visa required prior to travel',
          conditions: ['Valid U.S. visa required prior to departure.'],
          source: GLOBAL_SOURCES.US_STATE,
          effectiveFrom: '2019-01-01',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Passport nationality is not designated under the U.S. Visa Waiver Program.',
        });
      }
    }
  }

  // 6. Canada (IRCC — canada.ca) — All 199 Passports
  for (const p of selectablePassports) {
    if (p === 'CA' || p === 'US') {
      rules.push({
        passportCode: p,
        destinationCode: 'CA',
        category: 'visa_free',
        maxStayDays: 180,
        stayPeriodNotes: p === 'CA' ? 'Canadian citizen right of entry' : 'Visa and eTA exempt (U.S. citizen)',
        conditions: ['Valid national passport.'],
        source: GLOBAL_SOURCES.CA_IRCC,
        effectiveFrom: '2016-11-10',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'IRCC citizen / U.S. exemption.',
      });
    } else if (CA_ETA_ELIGIBLE.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'CA',
        category: 'eta',
        maxStayDays: 180,
        stayPeriodNotes: 'Up to 6 months; Canadian eTA required for air arrival/transit',
        conditions: ['Approved IRCC eTA required prior to boarding a flight to Canada.'],
        source: GLOBAL_SOURCES.CA_IRCC,
        effectiveFrom: '2017-12-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'IRCC eTA eligible visa-exempt nationality.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'CA',
        category: 'visa_required',
        maxStayDays: 180,
        stayPeriodNotes: CA_CONDITIONAL_ETA_STATES.has(p)
          ? 'Canadian Visitor Visa (TRV) required baseline (air-only eTA possible with prior 10y Canadian TRV or valid U.S. nonimmigrant visa)'
          : 'Canadian Temporary Resident Visa (TRV) required prior to travel',
        conditions: ['Apply via IRCC prior to travel (biometrics usually required).'],
        source: GLOBAL_SOURCES.CA_IRCC,
        effectiveFrom: '2024-02-29',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'IRCC Visitor Visa requirement.',
      });
    }
  }

  // 7. Australia (Home Affairs) + External Territories (NF, AU-IOA) — All 199 Passports
  for (const p of selectablePassports) {
    for (const dest of ['AU', 'NF', 'AU-IOA'] as const) {
      if (p === 'AU' || p === 'NZ') {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_free',
          maxStayDays: null,
          stayPeriodNotes:
            p === 'AU'
              ? 'Australian citizen right of entry'
              : 'Special Category Visa (Subclass 444) granted on arrival for NZ citizens',
          conditions: ['Valid Australian or New Zealand passport.'],
          source: GLOBAL_SOURCES.AU_HOMEAFFAIRS,
          effectiveFrom: '1994-09-01',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Australian Migration Act citizen / Trans-Tasman Subclass 444 entry.',
        });
      } else if (AU_ETA_OR_EVISITOR.has(p)) {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'eta',
          maxStayDays: 90,
          stayPeriodNotes: 'Up to 3 months per visit via ETA (Subclass 601) or eVisitor (Subclass 651)',
          conditions: ['Approved ETA (601) or eVisitor (651) required prior to travel.'],
          source: GLOBAL_SOURCES.AU_HOMEAFFAIRS,
          effectiveFrom: '2013-03-23',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Australian ETA (Subclass 601) / eVisitor (Subclass 651) eligible schedule.',
        });
      } else {
        rules.push({
          passportCode: p,
          destinationCode: dest,
          category: 'visa_required',
          maxStayDays: 90,
          stayPeriodNotes: 'Australian Visitor Visa (Subclass 600) required prior to travel',
          conditions: ['Apply online via ImmiAccount before traveling (biometrics may apply).'],
          source: GLOBAL_SOURCES.AU_HOMEAFFAIRS,
          effectiveFrom: '2013-03-23',
          lastVerifiedAt: GLOBAL_VERIFIED_DATE,
          notes: 'Australian Department of Home Affairs Visitor Visa Subclass 600.',
        });
      }
    }
  }

  // 8. New Zealand (immigration.govt.nz NZeTA & Visitor Visa) — All 199 Passports
  for (const p of selectablePassports) {
    if (p === 'NZ' || p === 'AU') {
      rules.push({
        passportCode: p,
        destinationCode: 'NZ',
        category: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes:
          p === 'NZ'
            ? 'New Zealand citizen right of entry'
            : 'Visa and NZeTA exempt under Trans-Tasman travel arrangement',
        conditions: ['Valid Australian or New Zealand passport.'],
        source: GLOBAL_SOURCES.NZ_INZ,
        effectiveFrom: '1973-02-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Trans-Tasman / NZ citizen entry.',
      });
    } else if (NZ_ETA_ELIGIBLE.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'NZ',
        category: 'eta',
        maxStayDays: p === 'GB' ? 180 : 90,
        stayPeriodNotes:
          p === 'GB'
            ? 'Up to 6 months with mandatory NZeTA and IVL prior to travel'
            : 'Up to 3 months with mandatory NZeTA and IVL prior to travel',
        conditions: ['Approved NZeTA and IVL required prior to boarding.'],
        source: GLOBAL_SOURCES.NZ_INZ,
        effectiveFrom: '2019-10-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Immigration New Zealand official visa-waiver NZeTA schedule.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'NZ',
        category: 'visa_required',
        maxStayDays: 90,
        stayPeriodNotes:
          p === 'KW'
            ? 'Visitor Visa required (Kuwait NZeTA visa waiver temporarily suspended per INZ)'
            : 'New Zealand Visitor Visa required prior to travel',
        conditions: ['Apply online via Immigration New Zealand (immigration.govt.nz).'],
        source: GLOBAL_SOURCES.NZ_INZ,
        effectiveFrom: '2023-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Immigration New Zealand Visitor Visa requirement.',
      });
    }
  }

  // 9. Israel (israel-entry.piba.gov.il ETA-IL) — All 199 Passports
  for (const p of selectablePassports) {
    if (p === 'IL') continue;
    if (IL_ETA_ELIGIBLE.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'IL',
        category: 'eta',
        maxStayDays: 90,
        stayPeriodNotes: 'Mandatory ETA-IL prior to travel (up to 90 days per visit)',
        conditions: ['Approved ETA-IL required online via israel-entry.piba.gov.il before boarding.'],
        source: GLOBAL_SOURCES.IL_PIBA,
        effectiveFrom: '2025-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Israel Population & Immigration Authority ETA-IL mandate.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'IL',
        category: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes: 'Prior Israeli visa required from an Israeli diplomatic mission',
        conditions: ['Not eligible for ETA-IL; obtain visa prior to travel.'],
        source: GLOBAL_SOURCES.IL_PIBA,
        effectiveFrom: '2025-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Israel PIBA visa requirement for non-ETA-IL nationalities.',
      });
    }
  }

  // 10. Singapore ICA (ica.gov.sg) — All 198 Non-SG Passports (excl. XK unverified diplomatic passport recognition)
  const SG_90D_COUNTRIES = new Set([...EU_EEA_CH_PASSPORTS, 'AU', 'GB', 'KR', 'NZ', 'US']);
  for (const p of selectablePassports) {
    if (p === 'SG' || p === 'XK') continue;
    if (SG_ASSESSMENT_LEVEL_I.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'SG',
        category: 'visa_required',
        maxStayDays: 30,
        stayPeriodNotes: 'Singapore Assessment Level I Visa required prior to travel',
        conditions: [
          'Obtain Singapore visa before arrival (minimum 6 months passport validity).',
          'Submit SG Arrival Card (SGAC) within 3 days prior to arrival.',
        ],
        source: GLOBAL_SOURCES.SG_ICA,
        effectiveFrom: '2022-04-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Singapore ICA Assessment Level I visa requirement.',
      });
    } else if (SG_ASSESSMENT_LEVEL_II.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'SG',
        category: 'visa_required',
        maxStayDays: 30,
        stayPeriodNotes: 'Singapore Assessment Level II Visa required prior to travel (local sponsor / Form V39A)',
        conditions: [
          'Pre-arranged Singapore visa with Letter of Introduction (Form V39A) required before boarding.',
          'Minimum 6 months passport validity and SGAC submission within 3 days prior to arrival.',
        ],
        source: GLOBAL_SOURCES.SG_ICA,
        effectiveFrom: '2022-04-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Singapore ICA Assessment Level II visa requirement.',
      });
    } else {
      const days = SG_90D_COUNTRIES.has(p) ? 90 : 30;
      rules.push({
        passportCode: p,
        destinationCode: 'SG',
        category: 'visa_free',
        maxStayDays: days,
        stayPeriodNotes: `Up to ${days} days visa-free short-term Visit Pass (submit SGAC within 3 days prior)`,
        conditions: [
          'Minimum 6 months passport validity.',
          'Submit free SG Arrival Card (SGAC) within 3 days prior to arrival.',
        ],
        source: GLOBAL_SOURCES.SG_ICA,
        effectiveFrom: '2022-04-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Singapore ICA visa-free entry schedule.',
      });
    }
  }

  // 11. Japan MOFA (mofa.go.jp) — All 198 Non-JP Passports
  for (const p of selectablePassports) {
    if (p === 'JP') continue;
    if (JP_VISA_EXEMPT.has(p)) {
      const days = p === 'ID' || p === 'TH' ? 15 : p === 'BN' || p === 'QA' ? 30 : 90;
      const cond =
        p === 'ID' || p === 'QA'
          ? ['IC e-passport pre-registration required with Japanese Embassy/Consulate prior to visa-free travel.']
          : p === 'TW'
            ? ['Passport must display Taiwan personal ID number.']
            : ['Valid ordinary e-passport meeting MOFA visa exemption conditions.'];
      rules.push({
        passportCode: p,
        destinationCode: 'JP',
        category: 'visa_free',
        maxStayDays: days,
        stayPeriodNotes: `Up to ${days} days visa-free temporary visitor entry`,
        conditions: cond,
        source: GLOBAL_SOURCES.JP_MOFA,
        effectiveFrom: p === 'AE' ? '2025-07-01' : '2024-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'MOFA Japan 74-jurisdiction Visa Exemption Schedule.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'JP',
        category: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes: 'Japanese short-stay visa required prior to travel (embassy or eVISA where eligible)',
        conditions: ['Obtain Japanese visa prior to departure; not on MOFA 74-country visa exemption schedule.'],
        source: GLOBAL_SOURCES.JP_MOFA,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'MOFA Japan visa requirement.',
      });
    }
  }

  // 12. Vietnam (evisa.gov.vn — Law 23/2023/QH15 & Res 44/NQ-CP / Res 229) — All 198 Non-VN Passports
  for (const p of selectablePassports) {
    if (p === 'VN') continue;
    const aseanDays = VN_VISA_FREE_ASEAN.get(p);
    const bilateralDays = VN_VISA_FREE_BILATERAL.get(p);
    if (aseanDays !== undefined || VN_VISA_FREE_45D.has(p) || bilateralDays !== undefined) {
      const days = aseanDays ?? bilateralDays ?? 45;
      rules.push({
        passportCode: p,
        destinationCode: 'VN',
        category: 'visa_free',
        maxStayDays: days,
        stayPeriodNotes:
          aseanDays !== undefined
            ? `Up to ${days} days (ASEAN visa exemption)`
            : bilateralDays !== undefined
              ? `Up to ${days} days bilateral visa exemption`
              : 'Up to 45 days unilateral visa exemption (Res 44 / Res 229)',
        conditions: ['Minimum 6 months passport validity and return/onward ticket.'],
        source: GLOBAL_SOURCES.VN_EVISA,
        effectiveFrom: '2025-03-15',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Vietnam Immigration Department visa exemption schedule.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'VN',
        category: 'evisa',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days single or multiple entry via official Vietnam E-Visa portal',
        conditions: ['Apply online prior to arrival via evisa.gov.vn; minimum 6 months passport validity.'],
        source: GLOBAL_SOURCES.VN_EVISA,
        effectiveFrom: '2023-08-15',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Vietnam Law 23/2023/QH15 universal e-Visa availability.',
      });
    }
  }

  // 13. Kenya eTA (etakenya.go.ke) — All 198 Non-KE Passports
  for (const p of selectablePassports) {
    if (p === 'KE') continue;
    if (KE_ETA_EXEMPT.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'KE',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Exempt from Kenya eTA (EAC / African Union / bilateral exemption)',
        conditions: ['Minimum 6 months passport validity.'],
        source: GLOBAL_SOURCES.KE_ETA,
        effectiveFrom: '2025-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Kenya Directorate of Immigration Services published eTA exemption.',
      });
    } else {
      rules.push({
        passportCode: p,
        destinationCode: 'KE',
        category: 'eta',
        maxStayDays: 90,
        stayPeriodNotes: 'Electronic Travel Authorisation (eTA) required online prior to boarding (up to 90 days)',
        conditions: ['Apply online via etakenya.go.ke prior to departure; minimum 6 months passport validity.'],
        source: GLOBAL_SOURCES.KE_ETA,
        effectiveFrom: '2024-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Kenya Directorate of Immigration Services mandatory eTA.',
      });
    }
  }

  // 14. India (indianvisaonline.gov.in) — Treaties, Restricted Visa Nationals & Verified Peer Schedules
  for (const p of selectablePassports) {
    if (p === 'IN' || p === 'XK') continue;
    if (p === 'NP' || p === 'BT') {
      rules.push({
        passportCode: p,
        destinationCode: 'IN',
        category: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: 'Bilateral treaty visa-free entry into India (arriving from Nepal/Bhutan or with valid passport)',
        conditions: ['Valid national passport or approved bilateral ID document when arriving directly from Nepal/Bhutan.'],
        source: GLOBAL_SOURCES.IN_EVISA,
        effectiveFrom: '1950-07-31',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'India–Nepal / India–Bhutan bilateral friendship treaties.',
      });
    } else if (p === 'MV') {
      rules.push({
        passportCode: 'MV',
        destinationCode: 'IN',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days visa-free entry under India–Maldives bilateral agreement',
        conditions: ['Valid Maldivian passport.'],
        source: GLOBAL_SOURCES.IN_EVISA,
        effectiveFrom: '2019-03-11',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'India–Maldives bilateral visa-free agreement.',
      });
    } else if (IN_VISA_REQUIRED_RESTRICTED.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'IN',
        category: 'visa_required',
        maxStayDays: null,
        stayPeriodNotes:
          p === 'PK'
            ? 'Regular paper/sticker Indian visa required via High Commission (ineligible for e-Visa)'
            : 'Regular Indian visa required prior to travel (excluded or suspended from standard Tourist e-Visa)',
        conditions: ['Ineligible for online e-Visa; apply via Indian Embassy/High Commission prior to travel.'],
        source: GLOBAL_SOURCES.IN_EVISA,
        effectiveFrom: '2022-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Bureau of Immigration India e-Visa excluded / restricted nationality list.',
      });
    } else if ((NINE_PEER_TEST_PASSPORTS as readonly string[]).includes(p) || EU_EEA_CH_PASSPORTS.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'IN',
        category: 'evisa',
        maxStayDays: p === 'US' || p === 'GB' || p === 'CA' || p === 'JP' ? 180 : 30,
        stayPeriodNotes:
          p === 'US' || p === 'GB' || p === 'CA' || p === 'JP'
            ? 'Eligible for India e-Visa online (up to 180 days on 1/5-year e-Tourist)'
            : p === 'AE'
              ? 'India e-Visa online prior to travel (conditional 60-day VoA at 9 airports for prior Indian visa holders)'
              : 'India e-Visa required online prior to arrival (indianvisaonline.gov.in)',
        conditions: ['Minimum 6 months passport validity from arrival; apply online before travel.'],
        source: GLOBAL_SOURCES.IN_EVISA,
        effectiveFrom: '2019-11-16',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Bureau of Immigration India e-Visa portal eligible nationalities.',
      });
    }
  }

  // 15. Ireland (irishimmigration.ie) — EU/CTA + Schedule 1 Exempt + Verified Visa Nationals
  for (const p of selectablePassports) {
    if (p === 'IE') continue;
    if (EU_EEA_CH_PASSPORTS.has(p) || p === 'GB') {
      rules.push({
        passportCode: p,
        destinationCode: 'IE',
        category: 'visa_free',
        maxStayDays: null,
        stayPeriodNotes: p === 'GB' ? 'Common Travel Area freedom of movement' : 'Freedom of movement (EU/EEA/Swiss citizen right)',
        conditions: ['Valid national passport or identity document.'],
        source: GLOBAL_SOURCES.IE_ISD,
        effectiveFrom: '2004-04-30',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Irish Immigration Service Delivery CTA / EU entry.',
      });
    } else if (IE_SCHEDULE1_EXEMPT.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'IE',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days short-stay visit without visa',
        conditions: ['Valid passport, return ticket, and proof of funds on arrival.'],
        source: GLOBAL_SOURCES.IE_ISD,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Ireland visa-exempt countries schedule (Schedule 1).',
      });
    } else if (IE_VISA_REQUIRED_VERIFIED.has(p)) {
      rules.push({
        passportCode: p,
        destinationCode: 'IE',
        category: 'visa_required',
        maxStayDays: 90,
        stayPeriodNotes: 'Irish Short-Stay C Visa required prior to travel (Schengen visa is NOT valid for Ireland)',
        conditions: ['Apply via AVATS / Irish Embassy prior to departure.'],
        source: GLOBAL_SOURCES.IE_ISD,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Irish Immigration Service Delivery visa-required national list.',
      });
    }
  }

  // 16. Comprehensive Bilateral Matrix for 9 Peer Passports (AE, US, GB, DE, FR, JP, SG, CA, AU)
  rules.push(
    {
      passportCode: 'AE',
      destinationCode: 'ID',
      category: 'visa_on_arrival',
      maxStayDays: 30,
      stayPeriodNotes: '30 days Visa on Arrival (VoA) or e-VOA (extendable once for 30 days)',
      conditions: ['Minimum 6 months passport validity from arrival.', 'Complete All Indonesia arrival card.'],
      source: GLOBAL_SOURCES.ID_IMIGRASI,
      effectiveFrom: '2023-06-07',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Indonesia Directorate General of Immigration VoA / e-VOA.',
    },
    {
      passportCode: 'AE',
      destinationCode: 'TH',
      category: 'visa_free',
      maxStayDays: 30,
      stayPeriodNotes: 'Visa-free entry under Thai MFA Visa Exemption Scheme (mandatory TDAC)',
      conditions: ['Submit Thailand Digital Arrival Card (TDAC) within 72h prior to arrival.'],
      source: GLOBAL_SOURCES.TH_MFA,
      effectiveFrom: '2026-09-15',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Thai MFA Visa Exemption Scheme.',
    }
  );

  for (const p of NINE_PEER_TEST_PASSPORTS) {
    if (p !== 'AE') {
      rules.push({
        passportCode: p,
        destinationCode: 'AE',
        category: 'visa_free',
        maxStayDays: p === 'DE' || p === 'FR' ? 90 : 30,
        stayPeriodNotes:
          p === 'DE' || p === 'FR'
            ? 'Up to 90 days within any 180-day period (EU–UAE visa waiver agreement)'
            : 'Visa-free / entry permit issued on arrival (30 to 90 days depending on nationality)',
        conditions: ['Minimum 6 months passport validity from arrival.'],
        source: GLOBAL_SOURCES.AE_MOFA,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'UAE MOFA / ICP visa-exempt countries schedule.',
      });
    }

    rules.push(
      {
        passportCode: p,
        destinationCode: 'SA',
        category: p === 'AE' ? 'visa_free' : 'evisa',
        maxStayDays: p === 'AE' ? null : 90,
        stayPeriodNotes: p === 'AE' ? 'GCC citizen freedom of movement' : '1-year multiple-entry Tourist eVisa (up to 90 days per stay) or VoA',
        conditions: p === 'AE' ? ['Valid UAE passport or Emirates ID.'] : ['Apply online via ksavisa.sa / visitsaudi.com; mandatory insurance included.'],
        source: GLOBAL_SOURCES.SA_MOFA,
        effectiveFrom: '2019-09-27',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: p === 'AE' ? 'GCC freedom of movement.' : 'Visit Saudi Tourist eVisa list.',
      },
      {
        passportCode: p,
        destinationCode: 'QA',
        category: 'visa_free',
        maxStayDays: p === 'AE' ? null : 90,
        stayPeriodNotes: p === 'AE' ? 'GCC citizen freedom of movement' : 'Free 90-day visa waiver issued on arrival',
        conditions: p === 'AE' ? ['Valid UAE passport or national ID.'] : ['Minimum 6 months passport validity, onward ticket, and MOPH health insurance.'],
        source: GLOBAL_SOURCES.QA_MOI,
        effectiveFrom: '2017-08-09',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Qatar MOI / Visit Qatar visa-waiver countries list.',
      },
      {
        passportCode: p,
        destinationCode: 'BH',
        category: p === 'AE' ? 'visa_free' : 'visa_on_arrival',
        maxStayDays: p === 'AE' ? null : 30,
        stayPeriodNotes: p === 'AE' ? 'GCC citizen freedom of movement' : 'Visa on Arrival or eVisa (up to 30 days)',
        conditions: p === 'AE' ? ['Valid UAE passport or GCC national ID.'] : ['Minimum 6 months passport validity and return ticket.'],
        source: GLOBAL_SOURCES.BH_NPRA,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Bahrain NPRA entry policy.',
      },
      {
        passportCode: p,
        destinationCode: 'OM',
        category: 'visa_free',
        maxStayDays: p === 'AE' ? null : 14,
        stayPeriodNotes: p === 'AE' ? 'GCC citizen freedom of movement' : 'Up to 14 days visa-free entry (30-day eVisa via ROP)',
        conditions: p === 'AE' ? ['Valid UAE passport or national ID.'] : ['Minimum 6 months passport validity, hotel booking, return ticket, and health insurance.'],
        source: GLOBAL_SOURCES.OM_ROP,
        effectiveFrom: '2020-12-09',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Royal Oman Police 103-country 14-day visa exemption.',
      },
      {
        passportCode: p,
        destinationCode: 'KW',
        category: p === 'AE' ? 'visa_free' : 'evisa',
        maxStayDays: p === 'AE' ? null : 90,
        stayPeriodNotes: p === 'AE' ? 'GCC citizen freedom of movement' : 'Eligible for Kuwait eVisa (kuwaitvisa.moi.gov.kw)',
        conditions: p === 'AE' ? ['Valid UAE passport or national ID.'] : ['Minimum 6 months passport validity; apply online via kuwaitvisa.moi.gov.kw.'],
        source: GLOBAL_SOURCES.KW_MOI,
        effectiveFrom: '2016-04-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Kuwait MOI eVisa eligible nationalities.',
      },
      {
        passportCode: p,
        destinationCode: 'TR',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days within any 180-day period',
        conditions: ['Ordinary passport valid at least 150 days from arrival.'],
        source: GLOBAL_SOURCES.TR_MFA,
        effectiveFrom: '2023-12-23',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Turkish MFA visa exemption schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'RU',
        category: p === 'AE' ? 'visa_free' : ['DE', 'FR', 'JP', 'SG'].includes(p) ? 'evisa' : 'visa_required',
        maxStayDays: p === 'AE' ? 90 : ['DE', 'FR', 'JP', 'SG'].includes(p) ? 30 : null,
        stayPeriodNotes:
          p === 'AE'
            ? 'Up to 90 days in any 180-day period under UAE–Russia visa waiver'
            : ['DE', 'FR', 'JP', 'SG'].includes(p)
              ? 'Unified Russia e-Visa valid up to 30 days stay'
              : 'Consular visa required prior to travel (not eligible for unified e-Visa)',
        conditions: ['Valid passport meeting Russian entry validity rules.'],
        source: GLOBAL_SOURCES.RU_MID,
        effectiveFrom: '2023-08-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Russian MFA unified e-Visa and bilateral exemption schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'CN',
        category: p === 'US' ? 'visa_required' : 'visa_free',
        maxStayDays: p === 'US' ? null : 30,
        stayPeriodNotes: p === 'US' ? 'Chinese visa required prior to travel' : 'Up to 30 days visa-free entry (extended 2026 unilateral/mutual scheme)',
        conditions: [p === 'US' ? 'Obtain Chinese visa prior to travel.' : 'Ordinary passport valid for intended stay.'],
        source: GLOBAL_SOURCES.CN_NIA,
        effectiveFrom: p === 'GB' || p === 'CA' ? '2026-02-17' : '2024-11-30',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'National Immigration Administration of China (NIA) 2026 visa policy.',
      },
      {
        passportCode: p,
        destinationCode: 'KR',
        category: p === 'AE' ? 'eta' : 'visa_free',
        maxStayDays: p === 'CA' ? 180 : 90,
        stayPeriodNotes: p === 'AE' ? 'K-ETA required online prior to boarding (up to 90 days)' : 'Visa-free entry; temporarily exempt from K-ETA through Dec 31, 2027',
        conditions: [p === 'AE' ? 'Approved K-ETA required at k-eta.go.kr.' : 'MOJ temporary K-ETA exemption active through 2027-12-31.'],
        source: GLOBAL_SOURCES.KR_KETA,
        effectiveFrom: '2023-04-01',
        effectiveUntil: p === 'AE' ? null : '2027-12-31',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Ministry of Justice Republic of Korea K-ETA schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'MY',
        category: 'visa_free',
        maxStayDays: p === 'SG' ? 30 : 90,
        stayPeriodNotes: p === 'SG' ? 'Up to 30 days visa-free entry (exempt from MDAC)' : 'Up to 90 days visa-free social visit (submit MDAC within 3 days prior)',
        conditions: ['Minimum 6 months passport validity.', ...(p === 'SG' ? [] : ['Complete Malaysia Digital Arrival Card (MDAC).'])],
        source: GLOBAL_SOURCES.MY_IMI,
        effectiveFrom: '2023-12-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Malaysian Immigration Department visa-free entry schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'PH',
        category: 'visa_free',
        maxStayDays: 30,
        stayPeriodNotes: 'Up to 30 days visa-free entry under EO 408 (eTravel registration required)',
        conditions: ['Passport valid at least 6 months beyond intended departure.', 'Philippine eTravel registration required.'],
        source: GLOBAL_SOURCES.PH_BI,
        effectiveFrom: '2013-08-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Philippines EO 408 30-day visa-free nationalities.',
      },
      {
        passportCode: p,
        destinationCode: 'KH',
        category: p === 'SG' ? 'visa_free' : 'visa_on_arrival',
        maxStayDays: 30,
        stayPeriodNotes: p === 'SG' ? 'Up to 30 days ASEAN visa-free entry' : '30-day Tourist Visa on Arrival or e-Visa (Cambodia e-Arrival card required)',
        conditions: ['Minimum 6 months passport validity.', 'Complete Cambodia e-Arrival card within 7 days prior.'],
        source: GLOBAL_SOURCES.KH_EVISA,
        effectiveFrom: '2024-07-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Cambodia MFAIC entry requirements.',
      },
      {
        passportCode: p,
        destinationCode: 'LK',
        category: 'eta',
        maxStayDays: 30,
        stayPeriodNotes: '30-day double-entry Tourist ETA required prior to arrival',
        conditions: ['Obtain approved ETA via eta.gov.lk prior to travel; >=6 months validity.'],
        source: GLOBAL_SOURCES.LK_ETA,
        effectiveFrom: '2024-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Sri Lanka Department of Immigration and Emigration ETA.',
      },
      {
        passportCode: p,
        destinationCode: 'HK',
        category: 'visa_free',
        maxStayDays: p === 'GB' ? 180 : p === 'AE' ? 30 : 90,
        stayPeriodNotes: p === 'GB' ? 'Up to 180 days visa-free for British Citizens' : p === 'AE' ? 'Up to 30 days visa-free entry' : 'Up to 90 days visa-free visit',
        conditions: ['Valid passport exceeding intended stay by at least 1 month.'],
        source: GLOBAL_SOURCES.HK_IMMD,
        effectiveFrom: p === 'AE' ? '2025-05-15' : '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Hong Kong Immigration Department Visit Visa Exemption schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'MO',
        category: 'visa_free',
        maxStayDays: p === 'GB' ? 180 : ['DE', 'FR', 'JP'].includes(p) ? 90 : 30,
        stayPeriodNotes: 'Short-stay visa-free visit',
        conditions: ['Passport valid >=3 months beyond stay, return ticket, and sufficient funds.'],
        source: GLOBAL_SOURCES.MO_GOV,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Macao SAR PSP Immigration Services visa-free countries.',
      },
      {
        passportCode: p,
        destinationCode: 'TW',
        category: p === 'AE' ? 'visa_required' : 'visa_free',
        maxStayDays: p === 'AE' ? null : p === 'SG' ? 30 : 90,
        stayPeriodNotes: p === 'AE' ? 'Visa required prior to travel' : `Up to ${p === 'SG' ? 30 : 90} days visa-exempt entry (complete TWAC)`,
        conditions: [p === 'AE' ? 'Apply for Taiwan visitor visa prior to travel.' : 'Confirmed return/onward ticket.'],
        source: GLOBAL_SOURCES.TW_BOCA,
        effectiveFrom: '2022-09-29',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Taiwan BOCA visa-exempt entry schedule.',
      },
      {
        passportCode: p,
        destinationCode: 'BR',
        category: ['US', 'CA', 'AU'].includes(p) ? 'evisa' : 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: ['US', 'CA', 'AU'].includes(p) ? 'Brazil e-Visa mandatory (eff. Apr 10, 2025; up to 90 days)' : 'Up to 90 days visa-free entry',
        conditions: ['Valid passport; tourism or business up to 90 days.'],
        source: GLOBAL_SOURCES.BR_MRE,
        effectiveFrom: ['US', 'CA', 'AU'].includes(p) ? '2025-04-10' : '2018-06-02',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Ministry of Foreign Affairs of Brazil entry regime.',
      },
      {
        passportCode: p,
        destinationCode: 'MX',
        category: p === 'AE' ? 'visa_required' : 'visa_free',
        maxStayDays: p === 'AE' ? null : 180,
        stayPeriodNotes: p === 'AE' ? 'Mexican visa required on bare UAE passport (exempt w/ valid US/UK/CA/JP/Schengen visa)' : 'Up to 180 days visa-free entry',
        conditions: ['Valid passport and Forma Migratoria Múltiple (FMM) on entry.'],
        source: GLOBAL_SOURCES.MX_SRE,
        effectiveFrom: '2022-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Mexican SRE / INM visitor entry rules.',
      },
      {
        passportCode: p,
        destinationCode: 'AR',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days visa-free tourist/business stay',
        conditions: ['Valid passport.'],
        source: GLOBAL_SOURCES.AR_MIG,
        effectiveFrom: '2017-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Dirección Nacional de Migraciones Argentina.',
      },
      {
        passportCode: p,
        destinationCode: 'CL',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days visa-free entry (Permanencia Transitoria)',
        conditions: ['Valid passport and return ticket.'],
        source: GLOBAL_SOURCES.CL_MRE,
        effectiveFrom: '2020-05-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Chile Servicio Nacional de Migraciones visa-exempt nationalities.',
      },
      {
        passportCode: p,
        destinationCode: 'EG',
        category: p === 'AE' ? 'visa_free' : 'evisa',
        maxStayDays: p === 'AE' ? 180 : 30,
        stayPeriodNotes: p === 'AE' ? 'Visa-free entry for UAE ordinary passport holders' : 'Eligible for Egypt e-Visa (visa2egypt.gov.eg) or Visa on Arrival (30 days)',
        conditions: ['Minimum 6 months passport validity from arrival.'],
        source: GLOBAL_SOURCES.EG_EVISA,
        effectiveFrom: '2021-07-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Arab Republic of Egypt official e-Visa & GCC exemptions.',
      },
      {
        passportCode: p,
        destinationCode: 'MA',
        category: 'visa_free',
        maxStayDays: 90,
        stayPeriodNotes: 'Up to 90 days visa-free entry',
        conditions: ['Valid passport and confirmed return ticket.'],
        source: GLOBAL_SOURCES.MA_MFA,
        effectiveFrom: '2018-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'Morocco MFA visa-exempt list.',
      },
      {
        passportCode: p,
        destinationCode: 'ZA',
        category: p === 'AE' ? 'visa_required' : 'visa_free',
        maxStayDays: p === 'AE' ? null : 90,
        stayPeriodNotes: p === 'AE' ? 'South African visa required prior to departure' : 'Up to 90 days visa-free entry',
        conditions: [p === 'AE' ? 'Apply for South African visitor visa prior to travel.' : 'Passport valid 30 days beyond departure with >=2 blank pages.'],
        source: GLOBAL_SOURCES.ZA_DHA,
        effectiveFrom: '2020-01-01',
        lastVerifiedAt: GLOBAL_VERIFIED_DATE,
        notes: 'South Africa Department of Home Affairs visa exemption list.',
      }
    );
  }

  // 17. Audited Tier-1 Bilateral & Territorial Verification for Pakistan (PK)
  // Distinct categories strictly preserved: visa_free vs visa_on_arrival vs eta vs evisa vs visa_required
  const pkVisaFree: Array<{
    dest: string;
    days: number | null;
    notes: string;
    cond: string[];
    source: RuleSourceRef;
  }> = [
    { dest: 'BB', days: 90, notes: 'Up to 90 days visa-free entry for Pakistani citizens', cond: ['Passport valid for duration of stay; return ticket and accommodation booking.'], source: GLOBAL_SOURCES.BB_IMM },
    { dest: 'DM', days: 180, notes: 'Up to 6 months visa-free entry', cond: ['Valid passport and confirmed return/onward ticket.'], source: GLOBAL_SOURCES.DM_GOV },
    { dest: 'HT', days: 90, notes: 'Up to 90 days visa-free entry (tourist arrival fee payable at port)', cond: ['Passport valid at least 6 months from arrival.'], source: GLOBAL_SOURCES.HT_GOV },
    { dest: 'FM', days: 30, notes: 'Up to 30 days visa-free entry', cond: ['Passport valid at least 120 days beyond intended stay and return ticket.'], source: GLOBAL_SOURCES.FM_GOV },
    { dest: 'VC', days: 90, notes: 'Up to 90 days visa-free Commonwealth visitor entry', cond: ['Valid passport, return ticket, and proof of accommodation/funds.'], source: GLOBAL_SOURCES.VC_GOV },
    { dest: 'TT', days: 90, notes: 'Up to 90 days visa-free entry (Commonwealth citizen schedule)', cond: ['Valid passport >=6 months and return ticket.'], source: GLOBAL_SOURCES.TT_IMM },
    { dest: 'VU', days: 120, notes: 'Up to 120 days visa-free entry (extendable by Immigration)', cond: ['Passport valid at least 6 months from arrival and onward ticket.'], source: GLOBAL_SOURCES.VU_IMM },
    { dest: 'CK', days: 31, notes: 'Separately governed Cook Islands (independent of NZ visa): up to 31 days visa-free', cond: ['Passport valid at least 6 months beyond intended departure from Cook Islands.'], source: GLOBAL_SOURCES.CK_IMM },
    { dest: 'NU', days: 30, notes: 'Separately governed Niue (independent of NZ visa): up to 30 days visa-free', cond: ['Passport valid at least 6 months beyond intended departure from Niue.'], source: GLOBAL_SOURCES.NU_GOV },
  ];

  for (const item of pkVisaFree) {
    rules.push({
      passportCode: 'PK',
      destinationCode: item.dest,
      category: 'visa_free',
      maxStayDays: item.days,
      stayPeriodNotes: item.notes,
      conditions: item.cond,
      source: item.source,
      effectiveFrom: '2020-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Pakistan (PK) verified Tier-1 visa-free bilateral/territorial entry.',
    });
  }

  const pkVoa: Array<{
    dest: string;
    days: number;
    notes: string;
    cond: string[];
    source: RuleSourceRef;
  }> = [
    { dest: 'NP', days: 30, notes: 'Free 30-day Tourist Visa on Arrival (fee waived once per calendar year for SAARC nationals)', cond: ['Passport valid >=6 months; pre-fill online arrival form via immigration.gov.np.'], source: GLOBAL_SOURCES.NP_IMM },
    { dest: 'RW', days: 30, notes: 'Free 30-day Visa on Arrival (Commonwealth fee exemption)', cond: ['Passport valid >=6 months from entry.'], source: GLOBAL_SOURCES.RW_MIG },
    { dest: 'QA', days: 30, notes: 'Up to 30 days Visa on Arrival (conditional upon confirmed Discover Qatar hotel booking & MOPH health insurance)', cond: ['Minimum 6 months passport validity, return ticket, Discover Qatar hotel reservation, and health insurance.'], source: GLOBAL_SOURCES.QA_MOI },
    { dest: 'KH', days: 30, notes: '30-day Tourist Visa on Arrival or online e-Visa ($30 USD; Cambodia e-Arrival card required)', cond: ['Minimum 6 months passport validity and Cambodia e-Arrival card within 7 days prior.'], source: GLOBAL_SOURCES.KH_EVISA },
    { dest: 'MG', days: 90, notes: 'Up to 90 days Visa on Arrival (15/30/60d options) or online eVisa', cond: ['Minimum 6 months passport validity and return ticket.'], source: GLOBAL_SOURCES.MG_EVISA },
    { dest: 'PW', days: 30, notes: '30-day Tourist Visa on Arrival issued free (Environmental / Palau Pledge declaration required)', cond: ['Minimum 6 months passport validity and return ticket.'], source: GLOBAL_SOURCES.PW_GOV },
    { dest: 'WS', days: 60, notes: 'Up to 60 days Visitor Permit issued on arrival (extendable up to 90 days)', cond: ['Passport valid >=6 months beyond departure and onward ticket.'], source: GLOBAL_SOURCES.WS_IMM },
    { dest: 'TL', days: 30, notes: '30-day Visa on Arrival at Presidente Nicolau Lobato Airport / Dili Seaport ($30 USD)', cond: ['Minimum 6 months passport validity, hotel booking, and proof of funds.'], source: GLOBAL_SOURCES.TL_MIG },
    { dest: 'TV', days: 30, notes: '30-day Visitor Visa issued on arrival (entry fee applies)', cond: ['Minimum 6 months passport validity and return ticket.'], source: GLOBAL_SOURCES.TV_GOV },
    { dest: 'KM', days: 45, notes: 'Up to 45 days Visa on Arrival at Moroni International Airport', cond: ['Minimum 6 months passport validity and return ticket.'], source: GLOBAL_SOURCES.KM_GOV },
    { dest: 'CV', days: 30, notes: 'Up to 30 days Visa on Arrival + mandatory EASE pre-registration (ease.gov.cv)', cond: ['Complete EASE pre-registration & Airport Security Tax online before departure; >=6 months validity.'], source: GLOBAL_SOURCES.CV_EASE },
    { dest: 'SL', days: 30, notes: '30-day Visa on Arrival or online e-Visa (evisa.sl)', cond: ['Minimum 6 months passport validity and Yellow Fever certificate where applicable.'], source: GLOBAL_SOURCES.SL_EVISA },
  ];

  for (const item of pkVoa) {
    rules.push({
      passportCode: 'PK',
      destinationCode: item.dest,
      category: 'visa_on_arrival',
      maxStayDays: item.days,
      stayPeriodNotes: item.notes,
      conditions: item.cond,
      source: item.source,
      effectiveFrom: '2022-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Pakistan (PK) verified Tier-1 Visa on Arrival schedule.',
    });
  }

  const pkEta: Array<{
    dest: string;
    days: number;
    notes: string;
    cond: string[];
    source: RuleSourceRef;
  }> = [
    { dest: 'LK', days: 30, notes: '30-day double-entry Tourist ETA required prior to arrival (eta.gov.lk)', cond: ['Approved ETA via eta.gov.lk prior to travel; >=6 months passport validity.'], source: GLOBAL_SOURCES.LK_ETA },
    { dest: 'SC', days: 30, notes: 'Mandatory pre-travel ETA via seychelles.govtas.com (Visitor Permit issued free on arrival)', cond: ['Approved Seychelles ETA required before boarding; hotel booking and return ticket.'], source: GLOBAL_SOURCES.SC_ETA },
  ];

  for (const item of pkEta) {
    rules.push({
      passportCode: 'PK',
      destinationCode: item.dest,
      category: 'eta',
      maxStayDays: item.days,
      stayPeriodNotes: item.notes,
      conditions: item.cond,
      source: item.source,
      effectiveFrom: '2024-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Pakistan (PK) verified Tier-1 Electronic Travel Authorization (ETA).',
    });
  }

  const pkEvisa: Array<{
    dest: string;
    days: number | null;
    notes: string;
    cond: string[];
    source: RuleSourceRef;
  }> = [
    { dest: 'AE', days: 30, notes: 'Advance UAE tourist eVisa required via ICP/GDRFA, airline, or UAE licensed sponsor (not VoA)', cond: ['Approved UAE eVisa prior to travel; >=6 months passport validity.'], source: GLOBAL_SOURCES.AE_MOFA },
    { dest: 'BH', days: 14, notes: 'Eligible for Bahrain Tourist eVisa online via evisa.gov.bh (14 to 30 days)', cond: ['Minimum 6 months passport validity, hotel booking, and return ticket.'], source: GLOBAL_SOURCES.BH_NPRA },
    { dest: 'OM', days: 30, notes: 'Oman Tourist eVisa required online via evisa.rop.gov.om (conditional 26A or local sponsor)', cond: ['Apply via evisa.rop.gov.om prior to arrival; >=6 months validity.'], source: GLOBAL_SOURCES.OM_ROP },
    { dest: 'TH', days: 60, notes: 'Thailand official e-Visa mandatory prior to arrival via thaievisa.go.th (Embassy Islamabad / CG Karachi)', cond: ['Apply online via thaievisa.go.th prior to departure; >=6 months validity.'], source: GLOBAL_SOURCES.TH_MFA },
    { dest: 'ID', days: 60, notes: 'Indonesia C1 Tourist e-Visa required online via evisa.imigrasi.go.id (up to 60 days; All Indonesia card)', cond: ['Apply online via evisa.imigrasi.go.id; >=6 months validity; complete All Indonesia arrival card.'], source: GLOBAL_SOURCES.ID_IMIGRASI },
    { dest: 'MY', days: 30, notes: 'Malaysia eVISA required online prior to travel (malaysiavisa.imi.gov.my) + MDAC', cond: ['Approved Malaysia eVISA and MDAC within 3 days prior to arrival; >=6 months validity.'], source: GLOBAL_SOURCES.MY_IMI },
    { dest: 'AZ', days: 30, notes: '30-day ASAN e-Visa mandatory online via evisa.gov.az (standard/urgent)', cond: ['Passport valid >=3 months beyond ASAN e-Visa expiry.'], source: GLOBAL_SOURCES.AZ_ASAN },
    { dest: 'ET', days: 30, notes: 'Ethiopia Tourist e-Visa required online via evisa.gov.et (30 or 90 days)', cond: ['Approved Ethiopia e-Visa prior to departure; >=6 months validity.'], source: GLOBAL_SOURCES.ET_ICS },
    { dest: 'AG', days: 30, notes: 'Antigua & Barbuda e-Visa required online via evisa.immigration.gov.ag', cond: ['Apply online prior to departure; >=6 months validity.'], source: GLOBAL_SOURCES.AG_IMM },
    { dest: 'MS', days: 180, notes: 'Montserrat e-Visa required online via immigration.ms (typically 24h processing; USD 50)', cond: ['Apply online via immigration.ms prior to travel.'], source: GLOBAL_SOURCES.MS_IMM },
    { dest: 'HK', days: 14, notes: 'Hong Kong SAR Entry Permit / e-Visa required via immd.gov.hk prior to travel (not PAR-eligible)', cond: ['Submit online Entry Permit / e-Visa application to Hong Kong ImmD with supporting sponsor/itinerary.'], source: GLOBAL_SOURCES.HK_IMMD },
    { dest: 'TJ', days: 60, notes: 'Tajikistan e-Visa online via evisa.tj (up to 60 days)', cond: ['Approved Tajikistan e-Visa prior to travel; >=6 months validity.'], source: GLOBAL_SOURCES.TJ_EVISA },
    { dest: 'KG', days: 60, notes: 'Kyrgyzstan e-Visa online via evisa.e-gov.kg (passport/invitation rules apply)', cond: ['Apply via evisa.e-gov.kg prior to arrival.'], source: GLOBAL_SOURCES.KG_EVISA },
    { dest: 'UZ', days: 30, notes: 'Uzbekistan Tourist e-Visa via e-visa.gov.uz (30 days; prior invitation/agency support may apply)', cond: ['Apply via e-visa.gov.uz prior to travel.'], source: GLOBAL_SOURCES.UZ_EVISA },
    { dest: 'TZ', days: 90, notes: 'Tanzania Referral / Ordinary e-Visa via visa.immigration.go.tz (apply well in advance)', cond: ['Minimum 6 months passport validity; advance referral approval via Tanzania Immigration required.'], source: GLOBAL_SOURCES.TZ_IMM },
    { dest: 'UG', days: 90, notes: 'Uganda e-Visa mandatory online via visas.immigration.go.ug + Yellow Fever certificate', cond: ['Approved Uganda e-Visa and Yellow Fever vaccination certificate mandatory prior to boarding.'], source: GLOBAL_SOURCES.UG_IMM },
    { dest: 'ZM', days: 90, notes: 'Zambia e-Visa required online via eservices.zambiaimmigration.gov.zm', cond: ['Apply online prior to arrival; >=6 months validity.'], source: GLOBAL_SOURCES.ZM_IMM },
    { dest: 'ZW', days: 30, notes: 'Zimbabwe Category C e-Visa required prior to arrival via evisa.gov.zw', cond: ['Category C nationality: must obtain e-Visa prior to travel (not eligible for VoA).'], source: GLOBAL_SOURCES.ZW_IMM },
    { dest: 'MW', days: 30, notes: 'Malawi e-Visa required online via evisa.gov.mw', cond: ['Apply online prior to arrival.'], source: GLOBAL_SOURCES.MW_IMM },
    { dest: 'MZ', days: 30, notes: 'Mozambique e-Visa online via evisa.gov.mz prior to travel', cond: ['Approved Mozambique e-Visa prior to boarding; >=6 months validity.'], source: GLOBAL_SOURCES.MZ_IMM },
    { dest: 'DJ', days: 90, notes: 'Djibouti e-Visa mandatory online via evisa.gouv.dj', cond: ['Apply online via evisa.gouv.dj prior to arrival.'], source: GLOBAL_SOURCES.DJ_EVISA },
    { dest: 'GA', days: 90, notes: 'Gabon e-Visa online via evisa.dgdi.ga (entry via Libreville Airport)', cond: ['Approved Gabon e-Visa and Yellow Fever vaccination certificate.'], source: GLOBAL_SOURCES.GA_EVISA },
    { dest: 'ST', days: 30, notes: 'São Tomé and Príncipe eVisaSTA online via smf.st (or conditional Schengen/US visa waiver)', cond: ['Apply online via smf.st prior to travel.'], source: GLOBAL_SOURCES.ST_EVISA },
    { dest: 'SS', days: 30, notes: 'South Sudan e-Visa online via evisa.gov.ss', cond: ['Approved e-Visa prior to travel; >=6 months validity.'], source: GLOBAL_SOURCES.SS_EVISA },
    { dest: 'MR', days: 30, notes: 'Mauritania mandatory e-Visa effective Jan 2025 via anrp.mr (no airport VoA)', cond: ['Mandatory pre-approved Mauritania e-Visa prior to boarding.'], source: GLOBAL_SOURCES.MR_ANRP },
    { dest: 'SO', days: 30, notes: 'Somalia eTAS / e-Visa mandatory prior to travel via etas.gov.so', cond: ['Approved Somalia eTAS required prior to departure.'], source: GLOBAL_SOURCES.SO_ETAS },
    { dest: 'AL', days: 90, notes: 'Albania Type C e-Visa via e-visa.al baseline (exempt if holding valid used US/UK/Schengen visa)', cond: ['Apply via e-visa.al unless exempt under Albania third-country visa/residence rule.'], source: GLOBAL_SOURCES.AL_EVISA },
    { dest: 'CO', days: 90, notes: 'Colombia online Visitor Visa (V) via cancilleria.gov.co (exempt w/ valid US/Schengen visa >=180d)', cond: ['Apply online via cancilleria.gov.co unless exempt via valid US or Schengen visa.'], source: GLOBAL_SOURCES.CO_MRE },
    { dest: 'MD', days: 90, notes: 'Moldova e-Visa online via evisa.gov.md', cond: ['Apply online via evisa.gov.md prior to travel.'], source: GLOBAL_SOURCES.MD_EVISA },
  ];

  for (const item of pkEvisa) {
    rules.push({
      passportCode: 'PK',
      destinationCode: item.dest,
      category: 'evisa',
      maxStayDays: item.days,
      stayPeriodNotes: item.notes,
      conditions: item.cond,
      source: item.source,
      effectiveFrom: '2023-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Pakistan (PK) verified Tier-1 official government e-Visa portal.',
    });
  }

  const pkVisaRequired: Array<{
    dest: string;
    notes: string;
    source: RuleSourceRef;
  }> = [
    { dest: 'KR', notes: 'Embassy / consular C-3-9 Visa required prior to travel (K-ETA not available for Pakistan)', source: GLOBAL_SOURCES.KR_KETA },
    { dest: 'TR', notes: 'Consular sticker visa required baseline (eligible for 30d conditional Turkish e-Visa if holding valid US/UK/Schengen/IE visa)', source: GLOBAL_SOURCES.TR_MFA },
    { dest: 'MO', notes: 'Macao Prior Authorization required through PRC embassy/Macao PSP before travel (6-country mandatory prior-visa list)', source: GLOBAL_SOURCES.MO_GOV },
    { dest: 'TW', notes: 'Prior Taiwan Visitor Visa required from ROC diplomatic mission / TECRO (TAC unavailable)', source: GLOBAL_SOURCES.TW_BOCA },
    { dest: 'CN', notes: 'Prior Chinese visa required (CVASC / Gerry’s; official embassy visa fee waived for Pakistani ordinary passports)', source: GLOBAL_SOURCES.CN_NIA },
    { dest: 'RU', notes: 'Consular sticker visa required (Pakistan is not on Russia unified e-Visa eligible list)', source: GLOBAL_SOURCES.RU_MID },
    { dest: 'SA', notes: 'Prior consular/Umrah or conditional US/UK/Schengen-linked visa required (not on general 72-country eVisa list)', source: GLOBAL_SOURCES.SA_MOFA },
    { dest: 'KW', notes: 'Prior Kuwaiti visa / local sponsor required via Kuwait MOI / embassy', source: GLOBAL_SOURCES.KW_MOI },
    { dest: 'BR', notes: 'Brazil VIVIS Visitor Visa required prior to travel via Embassy of Brazil', source: GLOBAL_SOURCES.BR_MRE },
    { dest: 'MX', notes: 'Mexican Visitor Visa required prior to travel (exempt if holding valid US/UK/CA/JP/Schengen visa)', source: GLOBAL_SOURCES.MX_SRE },
    { dest: 'ZA', notes: 'South African Visitor Visa required via Embassy / VFS prior to departure', source: GLOBAL_SOURCES.ZA_DHA },
    { dest: 'EG', notes: 'Prior Egyptian Embassy visa required on baseline ordinary passport (ineligible for open e-Visa)', source: GLOBAL_SOURCES.EG_EVISA },
    { dest: 'BO', notes: 'Bolivia Group III Consular Visa with prior immigration consultation required before travel (no border VoA)', source: GLOBAL_SOURCES.BO_MRE },
    { dest: 'PH', notes: 'Philippine 9(a) Visitor Visa required prior to travel (not EO 408 exempt)', source: GLOBAL_SOURCES.PH_BI },
    { dest: 'AR', notes: 'Argentine Visitor Visa required prior to travel (unless qualifying AVE via US/Schengen)', source: GLOBAL_SOURCES.AR_MIG },
    { dest: 'CL', notes: 'Chilean Visitor Visa (Permanencia Transitoria) required prior to travel', source: GLOBAL_SOURCES.CL_MRE },
    { dest: 'PE', notes: 'Peruvian Visitor Visa required prior to travel (unless valid US/UK/CA/AU/Schengen >=6m exemption)', source: GLOBAL_SOURCES.PE_MRE },
    // Missing Territories audited specifically for Pakistan (PK)
    { dest: 'GU', notes: 'U.S. territory of Guam: valid U.S. visa required prior to arrival', source: GLOBAL_SOURCES.US_STATE },
    { dest: 'MP', notes: 'Northern Mariana Islands (CNMI): valid U.S. visa required prior to arrival', source: GLOBAL_SOURCES.US_STATE },
    { dest: 'AW', notes: 'Aruba Caribbean visa required on baseline Pakistani passport (exempt w/ valid US/UK/IE/CA/Schengen visa or residence)', source: GLOBAL_SOURCES.NL_CARIBBEAN },
    { dest: 'CW', notes: 'Curaçao Caribbean visa required on baseline Pakistani passport (exempt w/ valid US/UK/IE/CA/Schengen visa or residence)', source: GLOBAL_SOURCES.NL_CARIBBEAN },
    { dest: 'SX', notes: 'Sint Maarten Caribbean visa required on baseline Pakistani passport (exempt w/ valid US/UK/IE/CA/Schengen visa or residence)', source: GLOBAL_SOURCES.NL_CARIBBEAN },
    { dest: 'PF', notes: 'French Polynesia requires a France-Visas non-Schengen Overseas Territory (CTOM) visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'NC', notes: 'New Caledonia requires a France-Visas non-Schengen Overseas Territory (CTOM) visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'WF', notes: 'Wallis and Futuna requires a France-Visas non-Schengen Overseas Territory (CTOM) visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'BL', notes: 'Saint Barthélemy requires a France-Visas French Overseas Collectivity visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'MF', notes: 'Saint-Martin requires a France-Visas French Overseas Collectivity visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'PM', notes: 'Saint Pierre and Miquelon requires a France-Visas French Overseas Collectivity visa endorsement', source: GLOBAL_SOURCES.FR_VISAS },
    { dest: 'GL', notes: 'Greenland requires an explicit Greenland-endorsed visa via Danish missions (Schengen visa alone invalid)', source: GLOBAL_SOURCES.DK_SIRI },
    { dest: 'FO', notes: 'Faroe Islands require an explicit Faroe-endorsed visa via Danish missions (Schengen visa alone invalid)', source: GLOBAL_SOURCES.DK_SIRI },
    { dest: 'BM', notes: 'Bermuda visa / transit check required on baseline Pakistani passport (exempt w/ multi-entry US/UK/CA visa)', source: GLOBAL_SOURCES.BM_GOV },
    { dest: 'VG', notes: 'British Virgin Islands visa required on baseline Pakistani passport (exempt w/ valid US/UK/CA visa)', source: GLOBAL_SOURCES.UK_GOV },
    { dest: 'KY', notes: 'Cayman Islands visitor visa required on baseline Pakistani passport (exempt w/ direct US/UK/CA travel & valid visa/PR)', source: GLOBAL_SOURCES.KY_WORC },
    { dest: 'FK', notes: 'Falkland Islands visitor permit/visa required prior to arrival', source: GLOBAL_SOURCES.FK_GOV },
    { dest: 'TC', notes: 'Turks and Caicos Islands visa required on baseline Pakistani passport (exempt w/ valid US/UK/CA visa or residence)', source: GLOBAL_SOURCES.TC_GOV },
  ];

  for (const item of pkVisaRequired) {
    rules.push({
      passportCode: 'PK',
      destinationCode: item.dest,
      category: 'visa_required',
      maxStayDays: null,
      stayPeriodNotes: item.notes,
      conditions: [item.notes],
      source: item.source,
      effectiveFrom: '2024-01-01',
      lastVerifiedAt: GLOBAL_VERIFIED_DATE,
      notes: 'Pakistan (PK) verified Tier-1 advance visa / territorial visa requirement.',
    });
  }

  return rules;
}
