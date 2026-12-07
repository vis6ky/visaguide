# External Global Dataset Audit (Global Visa Map — Phase 1)

## 1. Inspected Global Candidate Datasets

All candidate datasets were downloaded and empirically inspected at row and domain granularity inside this workspace without assuming publisher-reported verification claims at face value.

### A. Primary Dataset: Visa Freely (`honru09/visa-requirements-dataset`)
- **Repository:** `https://github.com/honru09/visa-requirements-dataset`
- **Documentation:** `https://github.com/honru09/visa-requirements-dataset#readme`
- **Inspected File:** `scripts/raw/visa-freely/visa-requirements.csv` (+ JSON mirror schema inspection)
- **Release Inspected:** November 6, 2026 release (`release-2026-11-06`, verification timestamps `2026-10-25` through `2026-11-11`)
- **Measured Row Coverage:**
  - **Passports:** `199` ISO-2 codes (`100%` match with our `199` selectable passports)
  - **Destinations:** `199` ISO-2 codes (all sovereign UN/recognized jurisdictions plus `HK`, `MO`, `PS`, `TW`, `VA`, `XK`)
  - **Total Passport–Destination Routes:** `39,402` (`199 × 198` directed pairs, no self-rows)
  - **`verified=True` Rows:** `39,346`
  - **`verified=False` Seed Rows:** `56` (unverified MIT seed baseline rows; empty `last_verified`, `source_url`, `source_name`)
- **Measured Status Distribution in Raw CSV:**
  - `visa free`: `12,678`
  - `visa required`: `12,673`
  - `e-visa`: `8,460`
  - `visa on arrival`: `4,247`
  - `eta`: `1,292`
  - `no admission`: `52`
- **Scope Verification:** Covers **ordinary passports** for **short-term tourist / visitor entry** only. Does not grant diplomatic, work, or long-term study status.
- **CSV Schema:** `passport_code, passport, destination_code, destination, status, max_stay_days, verified, last_verified, source_url, source_name`

#### Independent Domain & Source Quality Audit (270 Unique Hostnames)
Rather than trusting `verified=True` blindly, all `270` unique hostnames across the `39,346` rows flagged `verified=True` were inspected:
- **Primary Government / Immigration / MFA / Official eVisa & Embassy / Intergovernmental Authorities:** Majority of rows (`~37,744` raw rows) cite government immigration portals, foreign ministries, official legislative/intergovernmental portals (`eur-lex.europa.eu`, `home-affairs.ec.europa.eu`, `ecowas.int`, `eac.int`, `un.org`, etc.), or official diplomatic missions.
- **Secondary / Non-Primary References Found Inside `verified=True`:** Roughly `1,602` raw rows cite non-primary references such as:
  - `en.wikipedia.org` (`947` raw rows — e.g., Egypt, Tunisia, Senegal, Niger, etc. where primary portals were missing)
  - `www.koryogroup.com` (`198` rows for `KP`)
  - `schengenvisum.info` (`198` rows)
  - `www.syria.tv` (`195` rows for `SY`)
  - Airline / airport / news / NGO portals (`www.aeroport-abidjan.com` 21, `www.rj.com` 16, `anp.ne` 16, `en.hespress.com`, `claritydesk.org`, `yuz.uz`, `www.maghress.com`, `qazinform.com`, `www.pressecotedivoire.fr`, `docs.southsudanngoforum.org`, `www.gazeta.uz`)
- **Protocol Defect Fixed:** `198` Austria rows (`www.bmeia.gv.at`) used `http://`; normalized to `https://` cleanly (and superseded by newer Tier 1 EU Regulation 2018/1806 rules where curated).
- **Governance Handling:** Any row whose cited reference is secondary-only (`SECONDARY_ONLY_HOSTS`) and not superseded by a newer Tier-1 rule is downgraded to `confidenceStatus: 'secondary_source_only'` (`tier: 3`), held publicly as `unknown` / Grey, and preserved in `researchRecord` for future Tier-1 verification.

### B. Secondary Benchmark Dataset: TravelRequirements.info
- **URL:** `https://travelrequirements.info/en/data/` (`visa-matrix.csv`)
- **Inspected Version:** `v1.3.0` (`2026-10-22`, license `CC-BY-4.0`)
- **Measured Row Coverage:** `39,601` rows (`199 × 199`)
- **Audit Findings:**
  - `3,063` rows flagged `unconfirmed`
  - `source_level` breakdown: `14,094` `'row'`-level verified vs `25,507` `'policy'`-level references only
- **Decision:** Retained as a registered secondary cross-reference source (`src_tier2_travelrequirements_info`), **not** used as primary evidence for `verified_official` rules over Tier-1 sources or Visa Freely row-level verified records.

### C. Legacy Upstream Seed Baseline (`ilyankou/passport-index-dataset`)
- **License:** MIT
- **Role:** Retained only as seed provenance metadata for the `56` unverified rows (`partially_verified`, `category: 'unknown'`) and historical research comparison. Never promoted automatically.

## 2. Licensing & Attribution
- **Visa Freely Verification Layer:** Creative Commons Attribution 4.0 International (**CC BY 4.0**), attributable to `visafreely.com` / `honru09/visa-requirements-dataset`.
- **Seed Layer:** **MIT License** (`ilyankou/passport-index-dataset`).
- **TravelRequirements.info Benchmark:** **CC BY 4.0**.
- Full attribution strings are stored in `docs/DATA_LICENSING_AND_ATTRIBUTION.md`, `public/data/rules/sources.json`, and every generated passport bundle's `upstreamDataset` metadata.

## 3. Normalized Ingestion & Priority Resolution (`v2.6.0`)

Status mapping implemented in `scripts/adapters/visaFreelyAdapter.ts`:
- `visa free` → `visa_free`
- `visa on arrival` → `visa_on_arrival`
- `e-visa` → `evisa`
- `eta` → `eta`
- `visa required` → `visa_required`
- `no admission` → `no_admission`

Conflict resolution priority in `scripts/ingest-passport-rules.ts`:
1. Curated Tier 1/2 official rules with newer `lastVerifiedAt` (`2026-11-27`–`2026-12-01`), India (`IN`) full Tier-1 bilateral/territory audit, Pakistan (`PK`) curated rules, and explicit `conflicting`/`unverified` governance overrides (`PS`, `GM`, `BI`, `BO`, `LS`, `LY`, `SY` for `IN`) are **always preserved** over older external records (`8,753` Tier-1 records preserved over Visa Freely; `257` classification diffs resolved in favor of newer Tier 1 rules).
2. Self-passport rules (`passportCode === destinationCode`) remain Tier-1 sovereign right-of-entry `visa_free`.
3. Visa Freely `verified=True` rows with valid official/intergovernmental/embassy URLs + dates fill all remaining missing/unverified pairs as `verified_official`.
4. Visa Freely `verified=True` rows citing secondary-only domains become `secondary_source_only` (`unknown` publicly).
5. Visa Freely `verified=False` rows (`56` rows) become `partially_verified` (`unknown` publicly) with `MIT` seed attribution.
6. No missing dates or source URLs are ever fabricated; missing pairs remain `missing` (`unknown` publicly).

## 4. Measured `v2.6.0` Ingestion Summary
- **Generated Passport Bundles:** `199`
- **Registered Sources (`sources.json`):** `476`
- **Total Rule Records Across 199 Passports:** `40,990`
  - `verified_official`: `39,700` (up from `10,341` prior to global import; `+29,359` verified official routes)
  - `secondary_source_only`: `1,222` (held `unknown`)
  - `partially_verified`: `56` (exact `56` VF MIT seed rows, held `unknown`)
  - `conflicting`: `6` (held `unknown`)
  - `unverified`: `6` (held `unknown`)
- **Verified `no_admission` Rules Imported:** `24` (after preserving higher-priority Tier-1 rules where applicable; e.g., `US` → `GA`, `ML`, `TD`; `TW` → `GE`, `PS`)
