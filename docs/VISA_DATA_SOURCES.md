# Visa Data Sources Research & Evaluation

## 1. Research Methodology & Verification Standard

In accordance with strict architectural integrity rules:
- Every dataset or API evaluated below was checked via live web search.
- Where exact licensing terms, pricing, coverage, or existence of a specific named dataset could not be independently verified, it is explicitly marked **`[UNVERIFIED]`**.
- **Rule Priority Principle:** Official government immigration portals and diplomatic missions always supersede third-party aggregators. No single open passport-to-destination matrix covers residence-based or additional-visa exemptions.

---

## 2. Evaluation of Requested & Discovered Data Sources

### 2.1 "Visa Map open dataset"
- **Verification Status:** **`[UNVERIFIED as a single named dataset]`**
- **Findings:** External searches did not locate an authoritative, uniquely named repository titled *"Visa Map open dataset"*. The phrase commonly refers generically to open-source GitHub passport/visa map repositories, most notably:
  1. **`ilyankou/passport-index-dataset`** (GitHub)
  2. **`visualpharm/visa-free-dataset`** (mirror/derivative)
  3. **`xpressmike/visa-matrix`** (GitHub)
  4. **`travelnow.info` open visa dataset** (`[PARTIALLY VERIFIED]` — public listing reports ~200 passports × ~205 destinations; exact licensing terms and automated update SLA require direct repository inspection before commercial ingestion).
- **Assessment:** Cannot be relied upon as a single named source without verifying exact upstream URL, license, and provenance.

### 2.2 `ilyankou/passport-index-dataset` (Open-Source Baseline Matrix)
- **URL:** `https://github.com/ilyankou/passport-index-dataset`
- **Verified Upstream Version (Phase 2 Ingestion):** Commit `e111423a6e7d39823dccfabf0c1801a725b82f6b` (`2026-02-18T12:25:25Z`, repository commit message notes dataset archive).
- **Coverage:** Exactly `39,601` rows (`199` passport ISO-2 codes × `199` destination ISO-2 codes) verified in `scripts/raw/passport-index/passport-index-tidy-iso2.csv` (`0` duplicate pairs, `0` unmapped codes against `public/data/countries.catalog.json`).
- **Categories Covered:** Visa-free (with day counts), Visa on arrival, e-Visa, ETA, Visa required, No admission (preserved in `rawRequirement` + `proposedCategory` inside `partially_verified` records).
- **Residence-Based Exemptions Supported?** **No.** Passport-to-destination only.
- **Additional Visa-Based Exemptions Supported?** **No.**
- **Update Frequency:** Static historical archive (final commit `2026-02-18`).
- **Licensing:** **MIT License** (verified in `scripts/raw/passport-index/LICENSE`). Permissive for commercial and open-source use with copyright notice preserved.
- **API Access:** Static files via GitHub / raw download (no hosted REST API).
- **Pricing:** Free.
- **Data Reliability:** Useful solely as a `partially_verified` research baseline. **Never colored publicly** in Phase 2; every MIT-only record forces `category: 'unknown'` (Grey) until officially verified.

### 2.3 `xpressmike/visa-matrix` (Cross-Checked Open Matrix)
- **URL:** `https://github.com/xpressmike/visa-matrix`
- **Coverage:** ~199 × ~198 passport-to-destination pairs (`data/visa-matrix.json` and CSV).
- **Key Strength:** Cross-references multiple sources (e.g., Wikipedia individual visa requirement pages and passport indices) and attaches check dates, provenance notes, and confidence tags (`high`, `medium`, `disputed`).
- **Residence / Additional Visa Exemptions:** **No** (focuses on passport baseline; occasional prose notes only).
- **Licensing & Update SLA:** **`[UNVERIFIED — exact repository LICENSE file and commit cadence must be inspected before ingestion]`**.
- **Pricing:** Free (GitHub open repository).

### 2.4 VisaFreely (`visafreely.com`)
- **URL:** `https://visafreely.com`
- **Coverage:** Claims coverage across 199 passports globally with route checking, visa categories (visa-free, VoA, eVisa, ETA, visa required), and stay durations.
- **Evidence & Provenance:** Attaches last-checked dates, source links, and a public changelog; builds on open MIT-licensed passport index frameworks combined with manual verification.
- **Residence-Based Exemptions Supported?** **`[UNVERIFIED — public route checker focuses on passport-to-destination; structured residence/third-country exemption API or downloadable dataset not confirmed]`**.
- **Additional Visa-Based Exemptions Supported?** **`[UNVERIFIED]`**.
- **Licensing / Bulk Dataset / API Access:** **`[UNVERIFIED]`** — operates as a free consumer web service; no public bulk-export license or commercial REST API documentation was confirmed. Cannot redistribute scraped content without explicit permission/license.
- **Pricing:** Free consumer web access.

### 2.5 Visafar (`visafar.com`)
- **URL:** `https://visafar.com`
- **Coverage:** Global short-term tourist stays and transit rules. Explicitly advertises support for checking **additional visas and residence permits** (e.g., US, UK, Schengen visas unlocking third-country entry) alongside passport rules.
- **Provenance:** Maps rules back to official government and embassy sources with last cross-checked dates.
- **Residence & Additional Visa Support:** **Yes** (stated product capability for short-term tourism/transit).
- **API Access:** B2B API available by contacting their team (`contact@visafar.com`); public self-serve OpenAPI/developer docs are minimal.
- **Licensing & Commercial Restrictions:** Proprietary B2B commercial service.
- **Pricing:** Free basic consumer lookup on website; **B2B API pricing is volume-based and custom-quoted** (not publicly listed).
- **Data Reliability:** High focus on government/embassy sourcing for short stays; does not cover long-term work/student/residency visas.

### 2.6 Commercial & Enterprise Benchmark Sources (Evaluated for Context)
| Source | Coverage | Residence & 3rd-Country Visa Support | Update Frequency | Licensing & Pricing | Reliability |
|---|---|---|---|---|---|
| **IATA Timatic** | Global aviation standard (~1,000+ official govt & airline feeds) | **Yes** (granular residency, transit, passport validity, return ticket rules) | Real-time / continuous | Proprietary enterprise contract (custom B2B pricing; no free public tier) | Very High (airline boarding standard) |
| **Sherpa API (v2)** (`joinsherpa.com`) | Global tourist/business entry, eVisas, ETAs, arrival cards | **Yes** (evaluates residency, passport type, transit) | Continuous | Proprietary B2B API partnership; consumer portal monetizes via assisted eVisa/ETA service fees | High |
| **Travel Buddy AI / APIVerve / Orizn** | ~199–210+ passports (mostly passport-to-destination; stay days & eVisa links) | Limited / `[UNVERIFIED for conditional residence/3rd-country visa rules]` | Periodic | Freemium / paid API tiers (`[exact SLA & third-party redistribution rights require contract review]`) | Medium |
| **`nickypangers/passport-visa-api`** | Community PostgreSQL wrapper over open passport datasets | **No** | Community-driven | Open-source wrapper | Medium (aggregator-dependent) |

### 2.7 Official Government Immigration & Foreign Affairs Portals (Tier-1 Authoritative)
Examples of canonical Tier-1 sources that **must** back every verified rule:
- **United States:** U.S. Department of State (`travel.state.gov`), DHS CBP (`cbp.gov`, ESTA `esta.cbp.dhs.gov`)
- **United Kingdom:** GOV.UK (`gov.uk/check-uk-visa`, UK ETA guidance)
- **European Union / Schengen:** European Commission Migration and Home Affairs (`home-affairs.ec.europa.eu`), ETIAS (`travel-europe.europa.eu/etias`), plus national MFAs for bilateral exceptions
- **UAE / GCC:** UAE ICP (`icp.gov.ae`), GDRFA Dubai (`gdrfad.gov.ae`), Saudi MOFA / Visit Saudi (`visa.visitsaudi.com`), Qatar Hayya (`hayya.qa`)
- **Canada:** IRCC (`canada.ca/en/immigration-refugees-citizenship`)
- **Australia:** Department of Home Affairs (`immi.homeaffairs.gov.au`)
- **Japan:** Ministry of Foreign Affairs (`mofa.go.jp`)
- **Mexico:** INM (`inm.gob.mx`) & SRE (`sre.gob.mx`)
- **Turkey:** MFA (`mfa.gov.tr`) & e-Visa Portal (`evisa.gov.tr`)

---

## 3. Recommended Multi-Dataset Architecture

Because **no free open dataset provides verified residence-based and additional-visa exemptions**, the system separates data into **four distinct datasets**:

| Dataset | Purpose | Initial MVP Source Strategy | Verification Standard |
|---|---|---|---|
| **1. `passport_rules`** | Baseline `(passport -> destination)` entry category | Bootstrapped structurally from MIT-licensed `ilyankou/passport-index-dataset` **only as unverified/aggregator-seeded candidates**, progressively promoted to `verified_official` as corridors are audited against government portals. | Seeded items flagged `partially_verified` / `unverified` until matched with official gov URL. |
| **2. `residence_exemptions`** | Exemptions unlocked by legal residence (e.g., UAE resident, EU resident, US LPR) | **Curated directly from official government immigration websites** (zero blind scraping). | 100% `verified_official` required before activation. |
| **3. `document_exemptions`** | Exemptions unlocked by holding valid visas (US, UK, Schengen, CA, AU) | **Curated directly from official government immigration websites** with full condition predicates (multiple-entry, prior use, expiry). | 100% `verified_official` required before activation. |
| **4. `conditional_overrides`** | Bilateral exceptions, nationality exclusions, territory splits | **Curated from official MFAs** (e.g., rules where an exemption explicitly *excludes* certain nationalities even with a US/Schengen visa). | 100% `verified_official` required. |

---

## 4. Critical Licensing & Safety Guardrails

1. **No Unauthorized Scraping:** Do not scrape proprietary commercial APIs or websites (Visafar, Visafreely, Sherpa, IATA) whose Terms prohibit redistribution.
2. **Transparent Provenance:** All `39,259` `ilyankou/passport-index-dataset` baseline records lacking official confirmation remain `partially_verified` and resolve publicly to Grey / `unknown` in Phase 2 (`researchRecord` retained internally only).
3. **Zero Fabrication:** Never fill gaps in passport, residence, or additional-visa exemptions by guessing. Unverified corridors resolve to Grey / `unknown`.

---

## 5. Phase 2 Official Government Sources Registry (`verified_official`: 342 Rules)

The `342` `verified_official` Phase 2 rules spanning 9 initial priority passports (`AU`, `CA`, `DE`, `FR`, `GB`, `IN`, `JP`, `SG`, `US` — `38` verified destination corridors each across major hubs + EU Regulation 2018/1806 Schengen Area states) cite the following Tier-1 portals:

| Source ID | Authority | Official HTTPS Portal |
|---|---|---|
| `src_us_state_vwp` | U.S. Department of State (Bureau of Consular Affairs) | `https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html` |
| `src_uk_gov_eta` | UK Government (GOV.UK — Check if you need a UK visa) | `https://www.gov.uk/check-uk-visa` |
| `src_jp_mofa` | Ministry of Foreign Affairs of Japan (MOFA) | `https://www.mofa.go.jp/j_info/visit/visa/short/novisa.html` |
| `src_in_evisa` | Government of India (Bureau of Immigration / e-Visa Portal) | `https://indianvisaonline.gov.in/evisa/tvoa.html` |
| `src_ca_ircc` | Immigration, Refugees and Citizenship Canada (IRCC) | `https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta.html` |
| `src_sg_ica` | Immigration & Checkpoints Authority of Singapore (ICA) | `https://www.ica.gov.sg/enter-transit-depart/entering-singapore` |
| `src_id_imigrasi` | Directorate General of Immigration, Indonesia (e-VOA) | `https://evisa.imigrasi.go.id/` |
| `src_au_homeaffairs` | Australian Government Department of Home Affairs | `https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing` |
| `src_eu_schengen` | European Commission — Regulation (EU) 2018/1806 Schengen Visa Policy | `https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en` |
| `src_th_mfa` | Ministry of Foreign Affairs of Thailand | `https://www.mfa.go.th/` |
