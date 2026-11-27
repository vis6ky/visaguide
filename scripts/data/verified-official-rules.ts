import type { RuleSourceRef, VisaCategory } from '../../src/engine/types.ts';

export interface CuratedOfficialRule {
  passportCode: string;
  destinationCode: string;
  category: Exclude<VisaCategory, 'unknown'>;
  maxStayDays: number | null;
  stayPeriodNotes: string | null;
  conditions: string[];
  source: RuleSourceRef;
  effectiveFrom: string;
  effectiveUntil?: string | null;
  lastVerifiedAt: string;
  notes: string | null;
}

const VERIFIED_DATE = '2026-11-27';

const SOURCES = {
  US_STATE: {
    sourceId: 'src_us_state_vwp',
    authorityName: 'U.S. Department of State (Bureau of Consular Affairs)',
    sourceType: 'official_gov',
    url: 'https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html',
    retrievedAt: VERIFIED_DATE,
  },
  UK_GOV: {
    sourceId: 'src_uk_gov_eta',
    authorityName: 'UK Government (GOV.UK — Check if you need a UK visa)',
    sourceType: 'official_gov',
    url: 'https://www.gov.uk/check-uk-visa',
    retrievedAt: VERIFIED_DATE,
  },
  JP_MOFA: {
    sourceId: 'src_jp_mofa',
    authorityName: 'Ministry of Foreign Affairs of Japan (MOFA)',
    sourceType: 'official_gov',
    url: 'https://www.mofa.go.jp/j_info/visit/visa/short/novisa.html',
    retrievedAt: VERIFIED_DATE,
  },
  IN_EVISA: {
    sourceId: 'src_in_evisa',
    authorityName: 'Government of India (Bureau of Immigration / e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    retrievedAt: VERIFIED_DATE,
  },
  CA_IRCC: {
    sourceId: 'src_ca_ircc',
    authorityName: 'Immigration, Refugees and Citizenship Canada (IRCC)',
    sourceType: 'official_gov',
    url: 'https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta.html',
    retrievedAt: VERIFIED_DATE,
  },
  SG_ICA: {
    sourceId: 'src_sg_ica',
    authorityName: 'Immigration & Checkpoints Authority of Singapore (ICA)',
    sourceType: 'official_gov',
    url: 'https://www.ica.gov.sg/enter-transit-depart/entering-singapore',
    retrievedAt: VERIFIED_DATE,
  },
  ID_IMIGRASI: {
    sourceId: 'src_id_imigrasi',
    authorityName: 'Directorate General of Immigration, Indonesia (e-VOA)',
    sourceType: 'official_gov',
    url: 'https://evisa.imigrasi.go.id/',
    retrievedAt: VERIFIED_DATE,
  },
  AU_HOMEAFFAIRS: {
    sourceId: 'src_au_homeaffairs',
    authorityName: 'Australian Government Department of Home Affairs',
    sourceType: 'official_gov',
    url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing',
    retrievedAt: VERIFIED_DATE,
  },
  EU_SCHENGEN: {
    sourceId: 'src_eu_schengen',
    authorityName: 'European Commission — Regulation (EU) 2018/1806 Schengen Visa Policy',
    sourceType: 'official_gov',
    url: 'https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en',
    retrievedAt: VERIFIED_DATE,
  },
  TH_MFA: {
    sourceId: 'src_th_mfa',
    authorityName: 'Ministry of Foreign Affairs of Thailand',
    sourceType: 'official_gov',
    url: 'https://www.mfa.go.th/',
    retrievedAt: VERIFIED_DATE,
  },
  IN_BOI: {
    sourceId: 'src_in_boi',
    authorityName: 'Bureau of Immigration, Ministry of Home Affairs, Government of India',
    sourceType: 'official_gov',
    url: 'https://boi.gov.in/',
    retrievedAt: VERIFIED_DATE,
  },
  NP_DOI: {
    sourceId: 'src_np_doi',
    authorityName: 'Department of Immigration, Government of Nepal',
    sourceType: 'official_gov',
    url: 'https://www.immigration.gov.np/',
    retrievedAt: VERIFIED_DATE,
  },
  BT_DOI: {
    sourceId: 'src_bt_doi',
    authorityName: 'Department of Immigration, Royal Government of Bhutan',
    sourceType: 'official_gov',
    url: 'https://doi.gov.bt/',
    retrievedAt: VERIFIED_DATE,
  },
  MY_IMI: {
    sourceId: 'src_my_imi',
    authorityName: 'Immigration Department of Malaysia (Jabatan Imigresen Malaysia)',
    sourceType: 'official_gov',
    url: 'https://www.imi.gov.my/',
    retrievedAt: VERIFIED_DATE,
  },
  MU_PIO: {
    sourceId: 'src_mu_pio',
    authorityName: 'Passport and Immigration Office, Republic of Mauritius',
    sourceType: 'official_gov',
    url: 'https://passport.govmu.org/',
    retrievedAt: VERIFIED_DATE,
  },
  KZ_GOV: {
    sourceId: 'src_kz_gov',
    authorityName: 'Government of the Republic of Kazakhstan (Ministry of Foreign Affairs)',
    sourceType: 'official_gov',
    url: 'https://www.gov.kz/',
    retrievedAt: VERIFIED_DATE,
  },
  FJ_IMM: {
    sourceId: 'src_fj_imm',
    authorityName: 'Fiji Immigration Department',
    sourceType: 'official_gov',
    url: 'https://www.immigration.gov.fj/',
    retrievedAt: VERIFIED_DATE,
  },
  MV_IMM: {
    sourceId: 'src_mv_imm',
    authorityName: 'Maldives Immigration',
    sourceType: 'official_gov',
    url: 'https://www.immigration.gov.mv/',
    retrievedAt: VERIFIED_DATE,
  },
  QA_MOI: {
    sourceId: 'src_qa_moi',
    authorityName: 'Ministry of Interior, State of Qatar',
    sourceType: 'official_gov',
    url: 'https://portal.moi.gov.qa/',
    retrievedAt: VERIFIED_DATE,
  },
  VN_EVISA: {
    sourceId: 'src_vn_evisa',
    authorityName: 'Vietnam Immigration Department (Official E-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.vn/',
    retrievedAt: VERIFIED_DATE,
  },
  KH_EVISA: {
    sourceId: 'src_kh_evisa',
    authorityName: 'Ministry of Foreign Affairs & International Cooperation, Cambodia (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.kh/',
    retrievedAt: VERIFIED_DATE,
  },
  EG_EVISA: {
    sourceId: 'src_eg_evisa',
    authorityName: 'Arab Republic of Egypt Official e-Visa Portal',
    sourceType: 'official_gov',
    url: 'https://www.visa2egypt.gov.eg/',
    retrievedAt: VERIFIED_DATE,
  },
  LK_ETA: {
    sourceId: 'src_lk_eta',
    authorityName: 'Department of Immigration and Emigration, Sri Lanka (Official ETA Portal)',
    sourceType: 'official_gov',
    url: 'https://eta.gov.lk/',
    retrievedAt: VERIFIED_DATE,
  },
  KE_ETA: {
    sourceId: 'src_ke_eta',
    authorityName: 'Republic of Kenya Electronic Travel Authorisation (Directorate of Immigration Services)',
    sourceType: 'official_gov',
    url: 'https://etakenya.go.ke/',
    retrievedAt: VERIFIED_DATE,
  },
  SC_ICS: {
    sourceId: 'src_sc_ics',
    authorityName: 'Department of Immigration and Civil Status, Seychelles',
    sourceType: 'official_gov',
    url: 'https://www.ics.gov.sc/',
    retrievedAt: VERIFIED_DATE,
  },
  AE_ICP: {
    sourceId: 'src_ae_icp',
    authorityName: 'UAE Federal Authority for Identity, Citizenship, Customs & Port Security (ICP)',
    sourceType: 'official_gov',
    url: 'https://icp.gov.ae/',
    retrievedAt: VERIFIED_DATE,
  },
  NZ_INZ: {
    sourceId: 'src_nz_inz',
    authorityName: 'Immigration New Zealand (INZ)',
    sourceType: 'official_gov',
    url: 'https://www.immigration.govt.nz/',
    retrievedAt: VERIFIED_DATE,
  },
  PH_BI: {
    sourceId: 'src_ph_evisa',
    authorityName: 'Republic of the Philippines e-Visa / Bureau of Immigration',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.ph/',
    retrievedAt: VERIFIED_DATE,
  },
  MO_GOV: {
    sourceId: 'src_mo_psp',
    authorityName: 'Public Security Police Force (Immigration Services), Macao SAR',
    sourceType: 'official_gov',
    url: 'https://www.gov.mo/',
    retrievedAt: VERIFIED_DATE,
  },
  CK_MFAI: {
    sourceId: 'src_ck_mfai',
    authorityName: 'Ministry of Foreign Affairs and Immigration, Cook Islands',
    sourceType: 'official_gov',
    url: 'https://www.mfai.gov.ck/',
    retrievedAt: VERIFIED_DATE,
  },
  NU_GOV: {
    sourceId: 'src_nu_gov',
    authorityName: 'Government of Niue — Immigration Department',
    sourceType: 'official_gov',
    url: 'https://gov.nu/',
    retrievedAt: VERIFIED_DATE,
  },
  MS_GOV: {
    sourceId: 'src_ms_gov',
    authorityName: 'Government of Montserrat — Immigration Department',
    sourceType: 'official_gov',
    url: 'https://www.gov.ms/',
    retrievedAt: VERIFIED_DATE,
  },
  BB_IMM: {
    sourceId: 'src_bb_imm',
    authorityName: 'Barbados Immigration Department',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.bb/',
    retrievedAt: VERIFIED_DATE,
  },
  DM_GOV: {
    sourceId: 'src_dm_gov',
    authorityName: 'Government of the Commonwealth of Dominica',
    sourceType: 'official_gov',
    url: 'https://dominica.gov.dm/',
    retrievedAt: VERIFIED_DATE,
  },
  GD_GOV: {
    sourceId: 'src_gd_gov',
    authorityName: 'Government of Grenada — Immigration Services',
    sourceType: 'official_gov',
    url: 'https://www.gov.gd/',
    retrievedAt: VERIFIED_DATE,
  },
  JM_PICA: {
    sourceId: 'src_jm_pica',
    authorityName: 'Passport, Immigration and Citizenship Agency (PICA), Jamaica',
    sourceType: 'official_gov',
    url: 'https://www.pica.gov.jm/',
    retrievedAt: VERIFIED_DATE,
  },
  KN_MOFA: {
    sourceId: 'src_kn_mofa',
    authorityName: 'Ministry of Foreign Affairs, Saint Kitts and Nevis',
    sourceType: 'official_gov',
    url: 'https://mofa.gov.kn/',
    retrievedAt: VERIFIED_DATE,
  },
  VC_GOV: {
    sourceId: 'src_vc_gov',
    authorityName: 'Government of Saint Vincent and the Grenadines',
    sourceType: 'official_gov',
    url: 'https://www.gov.vc/',
    retrievedAt: VERIFIED_DATE,
  },
  FM_GOV: {
    sourceId: 'src_fm_gov',
    authorityName: 'Government of the Federated States of Micronesia (Immigration)',
    sourceType: 'official_gov',
    url: 'https://gov.fm/',
    retrievedAt: VERIFIED_DATE,
  },
  KI_MFA: {
    sourceId: 'src_ki_mfa',
    authorityName: 'Ministry of Foreign Affairs and Immigration, Kiribati',
    sourceType: 'official_gov',
    url: 'https://www.mfa.gov.ki/',
    retrievedAt: VERIFIED_DATE,
  },
  VU_IMM: {
    sourceId: 'src_vu_imm',
    authorityName: 'Vanuatu Department of Immigration and Passport Services',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.vu/',
    retrievedAt: VERIFIED_DATE,
  },
  WS_MFAT: {
    sourceId: 'src_ws_mfat',
    authorityName: 'Ministry of Foreign Affairs and Trade, Samoa',
    sourceType: 'official_gov',
    url: 'https://www.mfat.gov.ws/',
    retrievedAt: VERIFIED_DATE,
  },
  AO_SME: {
    sourceId: 'src_ao_sme',
    authorityName: 'Serviço de Migração e Estrangeiros (SME), Republic of Angola',
    sourceType: 'official_gov',
    url: 'https://sme.gov.ao/',
    retrievedAt: VERIFIED_DATE,
  },
  IN_MEA_VFFIN: {
    sourceId: 'src_in_mea_vffin',
    authorityName: 'Ministry of External Affairs, Government of India (VFFIN)',
    sourceType: 'official_gov',
    url: 'https://www.mea.gov.in/VFFIN.htm',
    retrievedAt: VERIFIED_DATE,
  },
  JO_MOI: {
    sourceId: 'src_jo_moi',
    authorityName: 'Ministry of Interior, Hashemite Kingdom of Jordan',
    sourceType: 'official_gov',
    url: 'https://eservices.moi.gov.jo/',
    retrievedAt: VERIFIED_DATE,
  },
  LA_IMM: {
    sourceId: 'src_la_imm',
    authorityName: 'Department of Immigration, Lao PDR',
    sourceType: 'official_gov',
    url: 'https://immigration.gov.la/',
    retrievedAt: VERIFIED_DATE,
  },
  PW_BCBP: {
    sourceId: 'src_pw_bcbp',
    authorityName: 'Palau Bureau of Customs and Border Protection (Immigration Division)',
    sourceType: 'official_gov',
    url: 'https://bcbp.pw/',
    retrievedAt: VERIFIED_DATE,
  },
  TL_MIG: {
    sourceId: 'src_tl_mig',
    authorityName: 'Serviço de Migração de Timor-Leste',
    sourceType: 'official_gov',
    url: 'https://migracao.gov.tl/',
    retrievedAt: VERIFIED_DATE,
  },
  CV_GOV: {
    sourceId: 'src_cv_gov',
    authorityName: 'Government of Cabo Verde (EASE / Immigration)',
    sourceType: 'official_gov',
    url: 'https://www.gov.cv/',
    retrievedAt: VERIFIED_DATE,
  },
  TZ_IMM: {
    sourceId: 'src_tz_imm',
    authorityName: 'Tanzania Immigration Services Department',
    sourceType: 'official_gov',
    url: 'https://www.immigration.go.tz/',
    retrievedAt: VERIFIED_DATE,
  },
  ZW_IMM: {
    sourceId: 'src_zw_imm',
    authorityName: 'Department of Immigration, Republic of Zimbabwe',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.zw/',
    retrievedAt: VERIFIED_DATE,
  },
  RW_DGIE: {
    sourceId: 'src_rw_dgie',
    authorityName: 'Directorate General of Immigration and Emigration (DGIE), Rwanda',
    sourceType: 'official_gov',
    url: 'https://www.migration.gov.rw/',
    retrievedAt: VERIFIED_DATE,
  },
  ET_ICS: {
    sourceId: 'src_et_ics',
    authorityName: 'Ethiopian Immigration and Citizenship Service (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.et/',
    retrievedAt: VERIFIED_DATE,
  },
  HK_IMMD: {
    sourceId: 'src_hk_immd',
    authorityName: 'Immigration Department, Hong Kong SAR',
    sourceType: 'official_gov',
    url: 'https://www.immd.gov.hk/',
    retrievedAt: VERIFIED_DATE,
  },
  AZ_ASAN: {
    sourceId: 'src_az_asan',
    authorityName: 'Republic of Azerbaijan ASAN Visa Portal',
    sourceType: 'official_gov',
    url: 'https://evisa.gov.az/',
    retrievedAt: VERIFIED_DATE,
  },
  UZ_MFA: {
    sourceId: 'src_uz_evisa',
    authorityName: 'Republic of Uzbekistan Official Electronic Visa Portal',
    sourceType: 'official_gov',
    url: 'https://e-visa.gov.uz/',
    retrievedAt: VERIFIED_DATE,
  },
  RU_MID: {
    sourceId: 'src_ru_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Russian Federation (Unified e-Visa)',
    sourceType: 'official_gov',
    url: 'https://electronic-visa.kdmid.ru/',
    retrievedAt: VERIFIED_DATE,
  },
  BH_NPRA: {
    sourceId: 'src_bh_npra',
    authorityName: 'Nationality, Passports and Residence Affairs (NPRA), Kingdom of Bahrain',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.bh/',
    retrievedAt: VERIFIED_DATE,
  },
  OM_ROP: {
    sourceId: 'src_om_rop',
    authorityName: 'Royal Oman Police (e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://evisa.rop.gov.om/',
    retrievedAt: VERIFIED_DATE,
  },
  GE_MFA: {
    sourceId: 'src_ge_evisa',
    authorityName: 'Ministry of Foreign Affairs of Georgia (e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.ge/',
    retrievedAt: VERIFIED_DATE,
  },
  AM_MFA: {
    sourceId: 'src_am_evisa',
    authorityName: 'Ministry of Foreign Affairs of the Republic of Armenia (e-Visa)',
    sourceType: 'official_gov',
    url: 'https://evisa.mfa.am/',
    retrievedAt: VERIFIED_DATE,
  },
  IR_MFA: {
    sourceId: 'src_ir_evisa',
    authorityName: 'Ministry of Foreign Affairs of Iran (e-Visa) & MEA Advisory',
    sourceType: 'official_gov',
    url: 'https://evisa.mfa.ir/',
    retrievedAt: VERIFIED_DATE,
  },
  KR_MOJ: {
    sourceId: 'src_kr_visaportal',
    authorityName: 'Korea Visa Portal (Ministry of Justice, Republic of Korea)',
    sourceType: 'official_gov',
    url: 'https://www.visa.go.kr/',
    retrievedAt: VERIFIED_DATE,
  },
  TW_BOCA: {
    sourceId: 'src_tw_boca',
    authorityName: 'Bureau of Consular Affairs, Ministry of Foreign Affairs (Taiwan)',
    sourceType: 'official_gov',
    url: 'https://www.boca.gov.tw/',
    retrievedAt: VERIFIED_DATE,
  },
  CN_MFA: {
    sourceId: 'src_cn_visa',
    authorityName: 'Chinese Visa Application Service Center / MFA',
    sourceType: 'official_gov',
    url: 'https://www.visaforchina.cn/',
    retrievedAt: VERIFIED_DATE,
  },
  SA_MOFA: {
    sourceId: 'src_sa_visa',
    authorityName: 'Saudi Arabia Official Visa Portal (MOFA / Visit Saudi)',
    sourceType: 'official_gov',
    url: 'https://visa.visitsaudi.com/',
    retrievedAt: VERIFIED_DATE,
  },
  TR_MFA: {
    sourceId: 'src_tr_mfa',
    authorityName: 'Ministry of Foreign Affairs, Republic of Türkiye (e-Visa Portal)',
    sourceType: 'official_gov',
    url: 'https://www.evisa.gov.tr/',
    retrievedAt: VERIFIED_DATE,
  },
} satisfies Record<string, RuleSourceRef>;

const SCHENGEN_MEMBER_CODES = [
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
] as const;

const ANNEX_II_EXEMPT_PASSPORTS = ['US', 'GB', 'JP', 'SG', 'CA', 'AU'] as const;

const rules: CuratedOfficialRule[] = [];

// 1. EU Schengen Regulation (EU) 2018/1806: Annex II Visa-Exempt Passports + EU/Schengen Freedom of Movement
for (const dest of SCHENGEN_MEMBER_CODES) {
  for (const passport of ANNEX_II_EXEMPT_PASSPORTS) {
    rules.push({
      passportCode: passport,
      destinationCode: dest,
      category: 'visa_free',
      maxStayDays: 90,
      stayPeriodNotes: '90 days within any 180-day period across the Schengen Area',
      conditions: [
        'Passport issued within last 10 years and valid at least 3 months beyond intended departure.',
        passport === 'GB'
          ? 'Applies to British Citizens (Regulation (EU) 2018/1806 Annex II).'
          : 'Short-stay tourism or business without gainful employment.',
      ],
      source: SOURCES.EU_SCHENGEN,
      effectiveFrom: '2018-11-14',
      lastVerifiedAt: VERIFIED_DATE,
      notes: 'EU Regulation 2018/1806 Annex II short-stay exemption.',
    });
  }

  // EU/Schengen intra-zone freedom of movement for DE & FR
  for (const euPassport of ['DE', 'FR'] as const) {
    rules.push({
      passportCode: euPassport,
      destinationCode: dest,
      category: 'visa_free',
      maxStayDays: null,
      stayPeriodNotes: 'Freedom of movement (EU/EEA/Schengen citizen right)',
      conditions: ['Valid national passport or EU/EEA national identity card.'],
      source: SOURCES.EU_SCHENGEN,
      effectiveFrom: '2004-04-30',
      lastVerifiedAt: VERIFIED_DATE,
      notes: 'Directive 2004/38/EC & Schengen free movement.',
    });
  }

  // India: Regulation (EU) 2018/1806 Annex I (Schengen Visa Required)
  rules.push({
    passportCode: 'IN',
    destinationCode: dest,
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Short-stay Schengen Type C visa required (up to 90 days in 180 days)',
    conditions: ['Uniform Schengen Visa required prior to travel.'],
    source: SOURCES.EU_SCHENGEN,
    effectiveFrom: '2018-11-14',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'EU Regulation 2018/1806 Annex I.',
  });
}

// 2. United States (US VWP / ESTA & Citizen Right of Abode)
const US_VWP_PASSPORTS = ['GB', 'JP', 'SG', 'DE', 'FR', 'AU'] as const;
for (const p of US_VWP_PASSPORTS) {
  rules.push({
    passportCode: p,
    destinationCode: 'US',
    category: 'eta',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 90 days via Electronic System for Travel Authorization (ESTA)',
    conditions: [
      'Approved ESTA required before boarding.',
      'Valid e-Passport with biometric chip.',
      'Return or onward ticket required; excludes restricted travel history under VWP.',
    ],
    source: SOURCES.US_STATE,
    effectiveFrom: '2009-01-12',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'US Visa Waiver Program (ESTA).',
  });
}
rules.push(
  {
    passportCode: 'US',
    destinationCode: 'US',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Unrestricted citizen entry',
    conditions: ['Valid U.S. passport.'],
    source: SOURCES.US_STATE,
    effectiveFrom: '1952-06-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'U.S. citizen entry.',
  },
  {
    passportCode: 'CA',
    destinationCode: 'US',
    category: 'visa_free',
    maxStayDays: 180,
    stayPeriodNotes: 'Visa and ESTA exempt for most Canadian tourist/business visitors',
    conditions: ['Valid Canadian passport (B-1/B-2 visitor status).'],
    source: SOURCES.US_STATE,
    effectiveFrom: '1952-06-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Canadian citizens generally do not require ESTA or a visitor visa.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'US',
    category: 'visa_required',
    maxStayDays: null,
    stayPeriodNotes: 'Nonimmigrant B-1/B-2 visa required prior to travel',
    conditions: ['Valid U.S. visa issued at a U.S. embassy or consulate.'],
    source: SOURCES.US_STATE,
    effectiveFrom: '1952-06-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'India is not part of the U.S. Visa Waiver Program.',
  }
);

// 3. United Kingdom (GOV.UK ETA & Visitor Visa)
for (const p of ['US', 'JP', 'SG', 'DE', 'FR', 'CA', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'GB',
    category: 'eta',
    maxStayDays: 180,
    stayPeriodNotes: 'Up to 6 months per visit with UK Electronic Travel Authorisation (ETA)',
    conditions: ['Approved UK ETA required prior to travel (GBP 20 fee, valid 2 years).'],
    source: SOURCES.UK_GOV,
    effectiveFrom: '2025-04-02',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'GOV.UK ETA scheme for non-visa nationals.',
  });
}
rules.push(
  {
    passportCode: 'GB',
    destinationCode: 'GB',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Right of abode (British Citizen)',
    conditions: ['Valid British passport.'],
    source: SOURCES.UK_GOV,
    effectiveFrom: '1971-10-28',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'UK citizen entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'GB',
    category: 'visa_required',
    maxStayDays: 180,
    stayPeriodNotes: 'Standard Visitor Visa required prior to travel',
    conditions: ['UK Standard Visitor Visa required; not eligible for UK ETA.'],
    source: SOURCES.UK_GOV,
    effectiveFrom: '2009-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Indian nationals require a UK visa prior to departure.',
  }
);

// 4. Japan (MOFA Visa Exemptions & Visa Required)
for (const p of ['US', 'GB', 'SG', 'DE', 'FR', 'CA', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'JP',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 90 days for short-term stay',
    conditions: ['Valid passport; no remunerative activity permitted.'],
    source: SOURCES.JP_MOFA,
    effectiveFrom: '2022-10-11',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'MOFA Japan short-term visa exemption arrangement.',
  });
}
rules.push(
  {
    passportCode: 'JP',
    destinationCode: 'JP',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Unrestricted citizen entry',
    conditions: ['Valid Japanese passport.'],
    source: SOURCES.JP_MOFA,
    effectiveFrom: '1951-10-04',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Japanese citizen entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'JP',
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Short-term visa required prior to travel (eVisa available for Indian residents)',
    conditions: ['Ordinary Indian passports are not visa-exempt for Japan.'],
    source: SOURCES.JP_MOFA,
    effectiveFrom: '2023-03-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Japan MOFA ordinary passport visa requirement.',
  }
);

// 5. India (indianvisaonline.gov.in e-Visa)
for (const p of ['US', 'GB', 'JP', 'CA'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'IN',
    category: 'evisa',
    maxStayDays: 180,
    stayPeriodNotes: 'Continuous stay up to 180 days per visit on e-Tourist Visa',
    conditions: [
      'Passport valid at least 6 months from arrival with 2 blank pages.',
      'Online e-Visa approval required at least 4 days before arrival.',
    ],
    source: SOURCES.IN_EVISA,
    effectiveFrom: '2019-09-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'India e-Visa eligible nationality (180-day continuous stay tier).',
  });
}
for (const p of ['SG', 'DE', 'FR', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'IN',
    category: 'evisa',
    maxStayDays: 90,
    stayPeriodNotes: 'Continuous stay up to 90 days per visit on e-Tourist Visa',
    conditions: [
      'Passport valid at least 6 months from arrival with 2 blank pages.',
      'Online e-Visa approval required at least 4 days before arrival.',
    ],
    source: SOURCES.IN_EVISA,
    effectiveFrom: '2019-09-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'India e-Visa eligible nationality (90-day continuous stay tier).',
  });
}
rules.push({
  passportCode: 'IN',
  destinationCode: 'IN',
  category: 'visa_free',
  maxStayDays: null,
  stayPeriodNotes: 'Unrestricted citizen entry',
  conditions: ['Valid Indian passport.'],
  source: SOURCES.IN_BOI,
  effectiveFrom: '1950-01-26',
  lastVerifiedAt: VERIFIED_DATE,
  notes: 'Indian citizen entry.',
});

// 6. Canada (IRCC eTA & Visitor Visa)
for (const p of ['GB', 'JP', 'SG', 'DE', 'FR', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'CA',
    category: 'eta',
    maxStayDays: 180,
    stayPeriodNotes: 'Up to 6 months; eTA required when flying to or transiting a Canadian airport',
    conditions: ['Approved eTA required for air arrival (exempt if arriving by land or sea).'],
    source: SOURCES.CA_IRCC,
    effectiveFrom: '2016-11-10',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'IRCC eTA requirement for visa-exempt air travelers.',
  });
}
rules.push(
  {
    passportCode: 'CA',
    destinationCode: 'CA',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Right of entry (Canadian citizen)',
    conditions: ['Valid Canadian passport.'],
    source: SOURCES.CA_IRCC,
    effectiveFrom: '1977-02-15',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Canadian citizen entry.',
  },
  {
    passportCode: 'US',
    destinationCode: 'CA',
    category: 'visa_free',
    maxStayDays: 180,
    stayPeriodNotes: 'Up to 6 months; exempt from both visa and eTA',
    conditions: ['Valid U.S. passport.'],
    source: SOURCES.CA_IRCC,
    effectiveFrom: '2016-11-10',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'U.S. citizens are exempt from Canadian eTA.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'CA',
    category: 'visa_required',
    maxStayDays: 180,
    stayPeriodNotes: 'Visitor visa required by default (conditional air eTA requires prior CA/US visa in Phase 4)',
    conditions: ['Canadian Temporary Resident Visa required unless qualifying for conditional eTA.'],
    source: SOURCES.CA_IRCC,
    effectiveFrom: '2023-06-06',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Baseline passport rule without additional US/prior Canadian visa.',
  }
);

// 7. Australia (Home Affairs ETA 601 / eVisitor 651 / Subclass 600)
for (const p of ['US', 'GB', 'JP', 'SG', 'CA'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'AU',
    category: 'eta',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 3 months per entry over 12 months (ETA Subclass 601)',
    conditions: ['Apply via official Australian ETA app (AUD 20 service charge).'],
    source: SOURCES.AU_HOMEAFFAIRS,
    effectiveFrom: '2022-02-21',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Australian ETA Subclass 601.',
  });
}
for (const p of ['DE', 'FR'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'AU',
    category: 'eta',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 3 months per visit over 12 months (eVisitor Subclass 651)',
    conditions: ['Free online eVisitor authorization via ImmiAccount prior to travel.'],
    source: SOURCES.AU_HOMEAFFAIRS,
    effectiveFrom: '2008-10-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Australian eVisitor Subclass 651 for EU passports.',
  });
}
rules.push(
  {
    passportCode: 'AU',
    destinationCode: 'AU',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Unrestricted citizen entry',
    conditions: ['Valid Australian passport.'],
    source: SOURCES.AU_HOMEAFFAIRS,
    effectiveFrom: '1958-10-08',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Australian citizen entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'AU',
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Visitor Visa (Subclass 600) required prior to travel',
    conditions: ['Apply online via ImmiAccount; biometrics may be required.'],
    source: SOURCES.AU_HOMEAFFAIRS,
    effectiveFrom: '2013-03-23',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Australia Visitor Visa Subclass 600.',
  }
);

// 8. Singapore (ICA)
for (const p of ['US', 'GB', 'JP', 'DE', 'FR', 'CA', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'SG',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free short-term Visit Pass (typically 30–90 days at checkpoint)',
    conditions: [
      'Minimum 6 months passport validity.',
      'Submit free SG Arrival Card (SGAC) within 3 days prior to arrival.',
    ],
    source: SOURCES.SG_ICA,
    effectiveFrom: '2022-04-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Singapore ICA visa-free entry.',
  });
}
rules.push(
  {
    passportCode: 'SG',
    destinationCode: 'SG',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Unrestricted citizen entry',
    conditions: ['Valid Singapore passport.'],
    source: SOURCES.SG_ICA,
    effectiveFrom: '1965-08-09',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Singapore citizen entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'SG',
    category: 'visa_required',
    maxStayDays: 30,
    stayPeriodNotes: 'Entry visa required prior to departure (Assessment Level I)',
    conditions: [
      'Apply via authorized visa agent or local contact through ICA e-Service.',
      '96-hour Visa-Free Transit Facility (VFTF) rules apply only to qualifying onward transit (Phase 4).',
    ],
    source: SOURCES.SG_ICA,
    effectiveFrom: '2022-04-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Singapore ICA Assessment Level I requirement.',
  }
);

// 9. Indonesia (Imigrasi — ASEAN Visa-Free vs VoA/e-VOA)
rules.push({
  passportCode: 'SG',
  destinationCode: 'ID',
  category: 'visa_free',
  maxStayDays: 30,
  stayPeriodNotes: 'Up to 30 days (ASEAN visa exemption, non-extendable)',
  conditions: ['Passport valid at least 6 months; return or onward ticket required.'],
  source: SOURCES.ID_IMIGRASI,
  effectiveFrom: '2023-06-07',
  lastVerifiedAt: VERIFIED_DATE,
  notes: 'Indonesia ASEAN visa-free arrangement.',
});
for (const p of ['US', 'GB', 'JP', 'IN', 'DE', 'FR', 'CA', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'ID',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: '30 days Visa on Arrival (VoA) or pre-applied e-VOA (extendable once for 30 days)',
    conditions: [
      'Passport valid at least 6 months from arrival.',
      'Return or onward flight ticket required.',
    ],
    source: SOURCES.ID_IMIGRASI,
    effectiveFrom: '2023-06-07',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Indonesia Directorate General of Immigration VoA / e-VOA.',
  });
}

// 10. Thailand (MFA Visa Exemption Scheme)
for (const p of ['US', 'GB', 'JP', 'IN', 'SG', 'DE', 'FR', 'CA', 'AU'] as const) {
  rules.push({
    passportCode: p,
    destinationCode: 'TH',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes:
      p === 'IN'
        ? 'Up to 30 days tourist visa exemption (effective 2026-09-15; extendable 30 days at immigration); mandatory TDAC within 72h'
        : 'Visa Exemption Scheme (verify exact stay limit and submit Thailand Digital Arrival Card prior to arrival)',
    conditions: [
      'Submit Thailand Digital Arrival Card (TDAC) within 72 hours prior to arrival (tdac.immigration.go.th).',
      'Confirmed return/onward ticket, accommodation proof, and minimum funds required.',
    ],
    source: SOURCES.TH_MFA,
    effectiveFrom: p === 'IN' ? '2026-09-15' : '2025-05-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Thai MFA Visa Exemption Scheme.',
  });
}

// 11. India Priority Destinations — Official Verification Expansion (Phase 2.1)
rules.push(
  // Visa-free (Green)
  {
    passportCode: 'IN',
    destinationCode: 'NP',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'No visa required under India–Nepal open-border bilateral treaty',
    conditions: [
      'Carry an original valid Indian Passport or original Election Commission Voter ID (EPIC) card.',
      'Aadhaar, PAN, driving license, and photocopies/digital copies are not accepted.',
    ],
    source: SOURCES.NP_DOI,
    effectiveFrom: '1950-07-31',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Department of Immigration Nepal — Indian nationals visa-free entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'BT',
    category: 'visa_free',
    maxStayDays: null,
    stayPeriodNotes: 'Visa-free entry; mandatory Entry Permit (online or on arrival) + Sustainable Development Fee (SDF)',
    conditions: [
      'Valid Indian Passport (min. 6 months) or original Election Commission Voter ID (EPIC).',
      'Mandatory Sustainable Development Fee (SDF) of INR/BTN 1,200 per adult per night.',
    ],
    source: SOURCES.BT_DOI,
    effectiveFrom: '2022-09-23',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Bhutan Department of Immigration — Entry Permit for Indian nationals.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'MY',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days visa-free entry through December 31, 2026; mandatory MDAC required',
    conditions: [
      'Temporary exemption expires 2026-12-31 per Malaysian Immigration Department.',
      'Submit free Malaysia Digital Arrival Card (MDAC) within 3 days before arrival.',
      'Passport valid at least 6 months, confirmed return ticket, and hotel booking.',
    ],
    source: SOURCES.MY_IMI,
    effectiveFrom: '2023-12-01',
    effectiveUntil: '2026-12-31',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Malaysia Immigration Department visa exemption for Indian nationals (ends 2026-12-31).',
  },
  {
    passportCode: 'IN',
    destinationCode: 'MU',
    category: 'visa_free',
    maxStayDays: 60,
    stayPeriodNotes: 'Up to 60 days visa-free / entry permit on arrival for tourism',
    conditions: [
      'Valid passport, confirmed return flight, hotel booking, and sufficient funds.',
      'Complete Mauritius All-in-One Travel Form prior to arrival.',
    ],
    source: SOURCES.MU_PIO,
    effectiveFrom: '2020-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Government of Mauritius Passport and Immigration Office.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KZ',
    category: 'visa_free',
    maxStayDays: 14,
    stayPeriodNotes: 'Up to 14 days per stay (cumulative max 42 days in any 180-day period)',
    conditions: [
      'Tourism, business, or private visits only; cannot be extended inside Kazakhstan.',
      'Valid passport and supporting return/accommodation details.',
    ],
    source: SOURCES.KZ_GOV,
    effectiveFrom: '2022-07-08',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Government of Kazakhstan unilateral visa-free regime for India.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'FJ',
    category: 'visa_free',
    maxStayDays: 120,
    stayPeriodNotes: 'Visa-exempt; visitor permit issued on arrival for up to 120 days (4 months)',
    conditions: [
      'Passport valid at least 6 months, return/onward ticket, accommodation proof, and funds.',
    ],
    source: SOURCES.FJ_IMM,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Fiji Immigration Department visa-exempt countries list.',
  },

  // Visa on arrival (Yellow)
  {
    passportCode: 'IN',
    destinationCode: 'MV',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Free 30-day Tourist Visa on Arrival (extendable up to 90 days)',
    conditions: [
      'Submit free IMUGA Traveller Declaration within 96 hours prior to arrival (imuga.immigration.gov.mv).',
      'Confirmed return ticket, prepaid registered accommodation booking, and sufficient funds.',
    ],
    source: SOURCES.MV_IMM,
    effectiveFrom: '2020-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Maldives Immigration Tourist Visa on Arrival.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'QA',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Free 30-day Visa on Arrival subject to mandatory Discover Qatar hotel booking',
    conditions: [
      'Hotel reservation must be booked exclusively through Discover Qatar (discoverqatar.qa) for entire stay.',
      'Passport valid at least 6 months, confirmed return ticket, and MOPH-registered health insurance.',
      'If staying with friends/family or using other hotel platforms, Hayya e-Visa is required prior to travel.',
    ],
    source: SOURCES.QA_MOI,
    effectiveFrom: '2023-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Qatar MOI conditional Visa on Arrival rules for Indian nationals.',
  },

  // eVisa (Blue)
  {
    passportCode: 'IN',
    destinationCode: 'VN',
    category: 'evisa',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 90 days (single or multiple entry) via official Vietnam E-visa portal',
    conditions: [
      'Apply online prior to arrival via evisa.gov.vn (USD 25 single / USD 50 multiple entry).',
      'Passport valid at least 6 months; apply from outside Vietnam.',
    ],
    source: SOURCES.VN_EVISA,
    effectiveFrom: '2023-08-15',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Vietnam Immigration Department universal 90-day e-Visa.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KH',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days single-entry Tourist e-Visa (Type T)',
    conditions: [
      'Apply online at evisa.gov.kh (USD 30 fee + processing; valid 3 months from issue).',
      'Complete free Cambodia e-Arrival card within 7 days prior to air arrival.',
    ],
    source: SOURCES.KH_EVISA,
    effectiveFrom: '2024-07-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Cambodia MFAIC official Tourist e-Visa.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'EG',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: 'Tourist e-Visa available via official visa2egypt.gov.eg portal (subject to consular/group rules)',
    conditions: [
      'Apply via official Egypt e-Visa portal (visa2egypt.gov.eg); passport valid at least 6 months.',
      'Consular security or tour-guarantee conditions may apply depending on itinerary.',
    ],
    source: SOURCES.EG_EVISA,
    effectiveFrom: '2023-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Egypt official e-Visa portal eligible nationalities list.',
  },

  // eTA (Purple)
  {
    passportCode: 'IN',
    destinationCode: 'LK',
    category: 'eta',
    maxStayDays: 30,
    stayPeriodNotes: 'Free 30-day double-entry Tourist ETA required prior to arrival',
    conditions: [
      'Obtain approved Electronic Travel Authorization (ETA) free of charge via eta.gov.lk before departure.',
      'Valid for ordinary, diplomatic, official, and service Indian passports.',
    ],
    source: SOURCES.LK_ETA,
    effectiveFrom: '2024-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Sri Lanka Department of Immigration and Emigration fee-free ETA scheme.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KE',
    category: 'eta',
    maxStayDays: 90,
    stayPeriodNotes: 'Electronic Travel Authorisation (eTA) required online prior to boarding (up to 90 days stay)',
    conditions: [
      'Apply online at etakenya.go.ke (USD 30 base fee + processing); recommended 2 weeks prior.',
      'Passport valid at least 6 months, flight itinerary, and hotel/host details.',
    ],
    source: SOURCES.KE_ETA,
    effectiveFrom: '2024-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Kenya Directorate of Immigration Services eTA requirement.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'SC',
    category: 'eta',
    maxStayDays: 90,
    stayPeriodNotes: 'Mandatory Travel Authorization (ETA) online prior to departure; Visitor Permit issued free on arrival up to 3 months',
    conditions: [
      'Apply online via seychelles.govtas.com prior to boarding (processing fee applies).',
      'Return ticket, confirmed accommodation, and minimum USD 150/day funds required.',
    ],
    source: SOURCES.SC_ICS,
    effectiveFrom: '2023-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Seychelles Electronic Border System mandatory pre-travel authorization.',
  },

  // Visa required (Red)
  {
    passportCode: 'IN',
    destinationCode: 'AE',
    category: 'visa_required',
    maxStayDays: 30,
    stayPeriodNotes: 'Pre-arranged UAE tourist visa required on baseline Indian passport (conditional 14-day VoA requires US/UK/EU visa/residence in Phase 4)',
    conditions: [
      'Obtain pre-arranged tourist visa via ICP, GDRFA, UAE airline, or licensed travel agent.',
      'Passport valid at least 6 months, return ticket, and valid UAE health insurance.',
    ],
    source: SOURCES.AE_ICP,
    effectiveFrom: '2023-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'UAE ICP baseline requirement for ordinary Indian passports without third-country visas.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'NZ',
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Visitor Visa required online prior to travel; ordinary Indian passports are not eligible for NZeTA',
    conditions: [
      'Apply online via Immigration New Zealand (immigration.govt.nz) with proof of funds and itinerary.',
    ],
    source: SOURCES.NZ_INZ,
    effectiveFrom: '2019-10-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Immigration New Zealand — India is not on the NZeTA visa-waiver list.',
  },

  // 12. Phase 2.1 MEA VFFIN & Destination Immigration Authority Audit Expansion (India IN)
  // Visa-free (Green)
  {
    passportCode: 'IN',
    destinationCode: 'PH',
    category: 'visa_free',
    maxStayDays: 14,
    stayPeriodNotes: '14 days visa-free entry for tourism/business effective June 8, 2025 (non-extendable; 30-day AJACSSUK conditional path in Phase 4)',
    conditions: [
      'Non-extendable and non-convertible 14-day tourism/business entry.',
      'Passport valid at least 6 months beyond departure, confirmed hotel booking, return/onward ticket, and financial proof.',
      'Complete free Philippine eTravel registration (etravel.gov.ph) prior to arrival.',
    ],
    source: SOURCES.PH_BI,
    effectiveFrom: '2025-06-08',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Corrects outdated MIT baseline "visa required" record per evisa.gov.ph.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'MO',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days visa-free entry into Macao SAR (separately governed from Mainland China)',
    conditions: [
      'Valid Indian passport, onward/return travel arrangements, and sufficient funds.',
    ],
    source: SOURCES.MO_GOV,
    effectiveFrom: '2010-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Macao SAR maintains an independent immigration regime from Mainland China.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'CK',
    category: 'visa_free',
    maxStayDays: 31,
    stayPeriodNotes: 'Up to 31 days visa-free / visitor permit issued free on arrival (independent from New Zealand visa rules)',
    conditions: [
      'Passport valid at least 6 months beyond intended departure, return/onward ticket, accommodation booking, and funds.',
      'Transiting via New Zealand requires a separate NZ transit/visitor visa.',
    ],
    source: SOURCES.CK_MFAI,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Separately governed territory missing from 199-country MIT baseline; verified via mfai.gov.ck & MEA.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'NU',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days visa-free visitor permit on arrival (independent from New Zealand visa rules)',
    conditions: [
      'Passport valid at least 3 months beyond stay, confirmed return/onward ticket, accommodation, and sufficient funds.',
      'Flights via Auckland require separate New Zealand transit/entry authorization.',
    ],
    source: SOURCES.NU_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Separately governed territory missing from 199-country MIT baseline; verified via gov.nu & MEA.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'MS',
    category: 'visa_free',
    maxStayDays: 180,
    stayPeriodNotes: 'Visa-free entry up to 180 days (British Overseas Territory separate from UK visa rules)',
    conditions: [
      'Valid passport, return/onward ticket, accommodation proof, and sufficient funds.',
      'Submit mandatory online Montserrat Immigration and Customs declaration within 72 hours prior to arrival.',
    ],
    source: SOURCES.MS_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Separately governed British Overseas Territory missing from 199-country MIT baseline; verified via gov.ms & MEA.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'BB',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free tourist/business entry up to 90 days',
    conditions: [
      'Complete mandatory online Barbados ED Form within 72 hours prior to arrival (travelform.gov.bb).',
      'Valid passport, return/onward ticket, accommodation booking, and sufficient funds.',
    ],
    source: SOURCES.BB_IMM,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Barbados Immigration Department visa-exempt nationality.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'DM',
    category: 'visa_free',
    maxStayDays: 180,
    stayPeriodNotes: 'Visa-free entry up to 6 months (180 days) for tourism or business',
    conditions: [
      'Valid passport, confirmed return/onward ticket, accommodation details, and sufficient funds.',
      'Complete online Dominica Immigration and Customs Declaration prior to arrival.',
    ],
    source: SOURCES.DM_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Commonwealth of Dominica visa-exempt entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'GD',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free entry up to 90 days for tourism or business',
    conditions: [
      'Passport valid at least 6 months, confirmed return/onward ticket, accommodation, and sufficient funds.',
    ],
    source: SOURCES.GD_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Government of Grenada visa-waiver arrangement for Indian citizens.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'JM',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Visa-free short-term tourism entry up to 30 days',
    conditions: [
      'Complete online Electronic C5 Immigration/Customs declaration prior to arrival (enterjamaica.gov.jm).',
      'Valid passport, return ticket, hotel booking, and sufficient funds.',
    ],
    source: SOURCES.JM_PICA,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'PICA Jamaica visa-free Commonwealth entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KN',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free entry up to 90 days (3 months) for tourism, business, or family visits',
    conditions: [
      'Passport valid at least 6 months, return/onward ticket, accommodation proof, and online arrival card.',
    ],
    source: SOURCES.KN_MOFA,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'St. Kitts and Nevis MFA visa-exempt list.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'VC',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free entry up to 90 days for tourism or business',
    conditions: [
      'Passport valid at least 6 months, return ticket, accommodation proof, and sufficient funds.',
    ],
    source: SOURCES.VC_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Government of St. Vincent and the Grenadines visa-free entry.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'FM',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Visa-free entry up to 30 days',
    conditions: [
      'Passport valid at least 120 days beyond arrival date, return/onward ticket, and sufficient funds.',
    ],
    source: SOURCES.FM_GOV,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Federated States of Micronesia permit-free short visit.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KI',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free entry up to 90 days within any 12-month period',
    conditions: [
      'Passport valid at least 6 months beyond departure, onward travel ticket, and sufficient funds.',
    ],
    source: SOURCES.KI_MFA,
    effectiveFrom: '2023-09-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Kiribati Immigration Entry and Visa Exemption Order.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'VU',
    category: 'visa_free',
    maxStayDays: 120,
    stayPeriodNotes: 'Visa-free visitor entry up to 120 days',
    conditions: [
      'Passport valid at least 6 months, return ticket, arrival card, and sufficient funds.',
    ],
    source: SOURCES.VU_IMM,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Vanuatu Department of Immigration visa-exempt list.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'WS',
    category: 'visa_free',
    maxStayDays: 60,
    stayPeriodNotes: 'Visa-free entry / Visitor Permit issued on arrival for up to 60 days',
    conditions: [
      'Passport valid at least 6 months beyond departure, return/onward ticket, accommodation proof, and funds.',
    ],
    source: SOURCES.WS_MFAT,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Corrects MIT CSV "visa on arrival" classification per Samoa MFAT & MEA VFFIN.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'AO',
    category: 'visa_free',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days per entry visa-free for short-term tourism/business (90 days/year max)',
    conditions: [
      'Mandatory International Yellow Fever Vaccination Certificate required for arrivals from India.',
      'Valid passport, return ticket, accommodation proof, and financial means.',
    ],
    source: SOURCES.AO_SME,
    effectiveFrom: '2023-09-29',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Angola Presidential Decree tourist visa exemption.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'HT',
    category: 'visa_free',
    maxStayDays: 90,
    stayPeriodNotes: 'Visa-free entry up to 90 days (USD 10 tourist fee payable at airport)',
    conditions: [
      'Mandatory USD 10 tourist entry fee on arrival plus electronic entry/exit declaration.',
      'Passport valid at least 6 months, return ticket, and accommodation proof.',
    ],
    source: SOURCES.IN_MEA_VFFIN,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Verified against Government of India MEA VFFIN list.',
  },

  // Visa on arrival (Yellow)
  {
    passportCode: 'IN',
    destinationCode: 'JO',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: '30-day Visa on Arrival at major airports/ports (single-entry fee applies; pre-applied MOI e-Visa optional)',
    conditions: [
      'Passport valid at least 6 months, return ticket, accommodation proof, and minimum funds.',
      'Visa on Arrival fee applies unless holding a qualifying Jordan Pass with 3+ nights stay.',
    ],
    source: SOURCES.JO_MOI,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Jordan Ministry of Interior & Indian Embassy Amman guidance.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'LA',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: '30-day Visa on Arrival at designated international airports and land checkpoints (or pre-applied e-Visa)',
    conditions: [
      'Passport valid at least 6 months, 2 passport photos, and VoA fee (approx. USD 40).',
      'Complete Lao Digital Immigration Form (LDIF) online where enforced at international checkpoints.',
    ],
    source: SOURCES.LA_IMM,
    effectiveFrom: '2019-07-09',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Lao PDR Department of Immigration VoA / e-Visa framework.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'PW',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Free 30-day Visa on Arrival (extendable; mandatory pre-departure Palau Entry Form QR)',
    conditions: [
      'Submit mandatory online Palau Entry Form within 72 hours before departure (palautravel.pw).',
      'Passport valid at least 6 months, return ticket, and sufficient funds (approx. USD 200/week).',
    ],
    source: SOURCES.PW_BCBP,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Palau Bureau of Customs & Border Protection.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'TL',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: '30-day Tourist Visa on Arrival at Presidente Nicolau Lobato Airport (Dili) or Dili Seaport',
    conditions: [
      'Applies at Dili airport/seaport (land border entry requires prior visa authorization).',
      'USD 30 VoA fee, passport valid at least 6 months, return ticket, and proof of funds.',
    ],
    source: SOURCES.TL_MIG,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Serviço de Migração de Timor-Leste.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'CV',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Visa on Arrival up to 30 days with mandatory pre-arrival EASE security registration',
    conditions: [
      'Mandatory online Airport Security Fee (EASE) pre-registration at least 5 days before travel.',
      'Passport valid at least 6 months and confirmed accommodation/return ticket.',
    ],
    source: SOURCES.CV_GOV,
    effectiveFrom: '2019-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Government of Cabo Verde EASE & VoA framework.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'TZ',
    category: 'visa_on_arrival',
    maxStayDays: 90,
    stayPeriodNotes: 'Up to 90 days Tourist Visa on Arrival at designated airports/ports (online e-Visa also available)',
    conditions: [
      'Passport valid at least 6 months, return ticket, VoA fee (USD 50 single entry), and Yellow Fever certificate if transiting endemic zones.',
    ],
    source: SOURCES.TZ_IMM,
    effectiveFrom: '2018-11-26',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Tanzania Immigration Services Department.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'ZW',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Category B Visa on Arrival at ports of entry (up to 30 days; online e-Visa also available)',
    conditions: [
      'Passport valid at least 6 months, return ticket, accommodation details, and VoA fee.',
    ],
    source: SOURCES.ZW_IMM,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Zimbabwe Department of Immigration Category B nationality.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'RW',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Free 30-day Visa on Arrival under Commonwealth fee-waiver regime (or pre-applied via Irembo)',
    conditions: [
      'Visa is issued on arrival at Kigali International Airport or land borders (fee waived for Commonwealth citizens).',
      'Passport valid at least 6 months and return/onward ticket.',
    ],
    source: SOURCES.RW_DGIE,
    effectiveFrom: '2018-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Refines MIT baseline "30" (visa_free) to accurate DGIE free Visa on Arrival classification.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'ET',
    category: 'visa_on_arrival',
    maxStayDays: 30,
    stayPeriodNotes: 'Tourist Visa on Arrival at Addis Ababa Bole International Airport (or pre-applied e-Visa via evisa.gov.et)',
    conditions: [
      'VoA issued exclusively at Addis Ababa Bole International Airport (land/other entries require advance e-Visa).',
      'Passport valid at least 6 months and applicable VoA fee.',
    ],
    source: SOURCES.ET_ICS,
    effectiveFrom: '2018-06-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Ethiopian Immigration and Citizenship Service & MEA.',
  },

  // eTA (Purple)
  {
    passportCode: 'IN',
    destinationCode: 'HK',
    category: 'eta',
    maxStayDays: 14,
    stayPeriodNotes: 'Mandatory free online Pre-arrival Registration (PAR) for stays up to 14 days (separately governed SAR)',
    conditions: [
      'Complete free Pre-arrival Registration (PAR) online via GovHK before boarding; carry printed A4 notification slip.',
      'Valid for 6 months (multiple visits up to 14 days each); direct airside transit stays exempt.',
    ],
    source: SOURCES.HK_IMMD,
    effectiveFrom: '2017-01-23',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Corrects MIT CSV "e-visa" label to accurate Hong Kong SAR PAR (eTA) classification.',
  },

  // eVisa (Blue)
  {
    passportCode: 'IN',
    destinationCode: 'AZ',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: '30-day single-entry ASAN e-Visa (valid within 90 days of issue)',
    conditions: [
      'Apply online via official ASAN Visa portal (evisa.gov.az) prior to departure; no VoA for ordinary passports.',
      'Mandatory registration with State Migration Service if staying more than 15 days.',
    ],
    source: SOURCES.AZ_ASAN,
    effectiveFrom: '2017-01-10',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Azerbaijan ASAN Visa Portal.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'UZ',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days Tourist e-Visa via e-visa.gov.uz (conditional third-country visa waiver in Phase 4)',
    conditions: [
      'Apply online at e-visa.gov.uz prior to travel (single/double/multiple entry options).',
      'Passport valid at least 3 months beyond visa expiration.',
    ],
    source: SOURCES.UZ_MFA,
    effectiveFrom: '2018-07-15',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Uzbekistan official e-Visa portal.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'RU',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: 'Up to 30 days single-entry Unified e-Visa (within 120-day validity window)',
    conditions: [
      'Apply online at electronic-visa.kdmid.ru at least 4–86 days before arrival.',
      'Valid travel medical insurance covering Russia required.',
    ],
    source: SOURCES.RU_MID,
    effectiveFrom: '2023-08-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'MFA Russian Federation Unified Electronic Visa.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'BH',
    category: 'evisa',
    maxStayDays: 14,
    stayPeriodNotes: '14-day / 30-day Tourist e-Visa via official NPRA portal (conditional VoA requires US/UK/EU/GCC visa or residence in Phase 3/4)',
    conditions: [
      'Apply online at evisa.gov.bh prior to travel; passport valid at least 6 months, return ticket, and funds.',
      'Visa on Arrival is strictly conditional on holding qualifying US/UK/Schengen/GCC visas or residence permits.',
    ],
    source: SOURCES.BH_NPRA,
    effectiveFrom: '2014-10-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Bahrain NPRA unconditional e-Visa baseline vs. conditional VoA.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'OM',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: '10-day / 30-day Tourist e-Visa via Royal Oman Police (conditional 14-day visa-free requires US/UK/Schengen/CA/AU/JP visa or GCC residence in Phase 3/4)',
    conditions: [
      'Apply online via evisa.rop.gov.om on baseline ordinary Indian passport.',
      '14-day conditional visa exemption applies only with valid US/UK/Schengen/CA/AU/JP visa or qualifying GCC residence.',
    ],
    source: SOURCES.OM_ROP,
    effectiveFrom: '2018-03-21',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Royal Oman Police baseline e-Visa vs. conditional third-country waiver.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'GE',
    category: 'evisa',
    maxStayDays: 30,
    stayPeriodNotes: '30-day Tourist e-Visa via MFA Georgia (conditional 90-day visa-free requires US/UK/Schengen/GCC visa or residence in Phase 3/4)',
    conditions: [
      'Apply online via evisa.gov.ge on baseline ordinary Indian passport with hotel booking, insurance, and financial proof.',
      '90-day visa exemption applies only with qualifying US/UK/Schengen/GCC visa or residence permit.',
    ],
    source: SOURCES.GE_MFA,
    effectiveFrom: '2015-02-10',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'MFA Georgia baseline e-Visa vs. conditional third-country waiver.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'AM',
    category: 'evisa',
    maxStayDays: 21,
    stayPeriodNotes: '21-day / 120-day Tourist e-Visa via MFA Armenia (documentation requirements eased with US/UK/EU/GCC visa or residence in Phase 3/4)',
    conditions: [
      'Apply online via evisa.mfa.am prior to travel.',
      'Standard baseline requires financial proof and official Armenian invitation unless holding qualifying US/UK/EU/GCC visa or residence.',
    ],
    source: SOURCES.AM_MFA,
    effectiveFrom: '2017-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'MFA Armenia e-Visa requirements for ordinary Indian passports.',
  },

  // Visa required (Red) — including outdated MIT defect corrections
  {
    passportCode: 'IN',
    destinationCode: 'IR',
    category: 'visa_required',
    maxStayDays: null,
    stayPeriodNotes: 'Pre-obtained visa mandatory since November 22, 2025 (unilateral tourist visa waiver officially suspended)',
    conditions: [
      'Iran suspended its 15-day unilateral visa-free facility for ordinary Indian passports effective 2025-11-22.',
      'Obtain Visa Grant Notice / consular visa via evisa.mfa.ir or Iranian diplomatic mission before travel or transit.',
    ],
    source: SOURCES.IR_MFA,
    effectiveFrom: '2025-11-22',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Corrects outdated MIT baseline "15" (visa_free) record per MEA Nov 2025 advisory & March 2026 Rajya Sabha Q.3135.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'KR',
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Short-term C-3 Visitor Visa required prior to travel (mainland South Korea)',
    conditions: [
      'Initiate application via visa.go.kr and submit through authorized visa center (VFS/BLS).',
      'India is not eligible for K-ETA; separate Jeju Island transit exceptions are excluded from mainland baseline.',
    ],
    source: SOURCES.KR_MOJ,
    effectiveFrom: '2021-09-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Corrects inaccurate MIT baseline "e-visa" label for general Indian tourists.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'TW',
    category: 'visa_required',
    maxStayDays: 30,
    stayPeriodNotes: 'Visitor Visa required prior to travel (conditional ROC TAC requires US/UK/Schengen/JP/AU/NZ/CA visa in Phase 4)',
    conditions: [
      'Apply for sticker Visitor Visa via TECC / BOCA online form (visawebapp.boca.gov.tw).',
      'Free online ROC Travel Authorization Certificate (TAC) requires qualifying third-country visa/residence.',
    ],
    source: SOURCES.TW_BOCA,
    effectiveFrom: '2016-09-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Taiwan BOCA baseline requirement without third-country visas.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'CN',
    category: 'visa_required',
    maxStayDays: 30,
    stayPeriodNotes: 'Pre-arranged Tourist (L) Visa required prior to travel (Mainland China; distinct from HK/MO SARs)',
    conditions: [
      'Apply through Chinese Visa Application Service Center / Embassy prior to departure.',
      'Direct airside/port Transit-Without-Visa rules apply only to qualifying onward third-country itineraries.',
    ],
    source: SOURCES.CN_MFA,
    effectiveFrom: '2015-01-01',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Mainland China entry policy (HK & MO evaluated independently as separate SARs).',
  },
  {
    passportCode: 'IN',
    destinationCode: 'SA',
    category: 'visa_required',
    maxStayDays: 90,
    stayPeriodNotes: 'Consular / Tasheer visa required on baseline ordinary Indian passport (conditional eVisa/VoA requires used US/UK/Schengen visa or GCC residence in Phase 3/4)',
    conditions: [
      'Apply via Saudi Embassy / Tasheer center on baseline ordinary Indian passport.',
      'Instant Tourist e-Visa / VoA is strictly conditional on holding a used US/UK/Schengen visa or GCC residence.',
    ],
    source: SOURCES.SA_MOFA,
    effectiveFrom: '2019-09-27',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Saudi MOFA baseline rule separated from conditional third-country exemptions.',
  },
  {
    passportCode: 'IN',
    destinationCode: 'TR',
    category: 'visa_required',
    maxStayDays: 30,
    stayPeriodNotes: 'Consular sticker visa required on baseline ordinary Indian passport (conditional e-Visa requires valid US/UK/Schengen/IE visa or residence in Phase 4)',
    conditions: [
      'Apply via Turkish Embassy / authorized VFS gateway on baseline ordinary Indian passport.',
      'Single-entry Turkish e-Visa (evisa.gov.tr) requires holding a valid supporting visa or residence permit from US/UK/Schengen/Ireland.',
    ],
    source: SOURCES.TR_MFA,
    effectiveFrom: '2014-04-11',
    lastVerifiedAt: VERIFIED_DATE,
    notes: 'Republic of Türkiye MFA baseline requirement without supporting Western visa.',
  }
);

export const CURATED_OFFICIAL_RULES: readonly CuratedOfficialRule[] = rules;
