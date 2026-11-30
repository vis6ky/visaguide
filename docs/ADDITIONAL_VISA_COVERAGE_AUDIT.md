# Additional Visa Coverage Audit

**Audit Date:** 2026-11-29  
**Dataset:** `public/data/rules/documents/index.json` + Direct Issuing-Jurisdiction Coverage (`src/engine/documents.ts`)

---

## 1. Summary of Coverage Expansion

| Metric | Before Audit | After Audit |
|---|---|---|
| Verified third-country exemption rules (`documents/index.json`) | `19` rules | `58` rules |
| Unique third-country destination jurisdictions covered | `17` destinations | `47` destinations |
| Issuing jurisdictions & territories handled as `visa_held` | `0` (marked `visa_required` / `unknown`) | `41` (`US` + `PR/VI/GU/MP`, `GB` + `GG/JE/IM`, `29` Schengen states, `CA`, `AU`, `JP`, `SG`, `KR`, `NZ`, `IE`) |
| Confidence enforcement | Strictly `verified_official` | Strictly `verified_official` (`official_gov` / `official_embassy` HTTPS URLs only) |
| Airport transit-only exemptions included | `3` accidental transit leaks (`GE, ME, TW`) | `0` (explicitly excluded, e.g., UK TWOV, SG VFTF, KR transit) |

---

## 2. Direct `visa_held` Coverage Mapping (When Unexpired & Non-Transit)

| Selected Visa | Direct `visa_held` ISO2 Jurisdictions | Count | Official Authority |
|---|---|---|---|
| **United States visa** | `US`, `PR` (Puerto Rico), `VI` (U.S. Virgin Islands), `GU` (Guam), `MP` (Northern Mariana Islands) | `5` | `travel.state.gov` (US DoS / CBP) |
| **United Kingdom visa** | `GB`, `GG` (Guernsey), `JE` (Jersey), `IM` (Isle of Man) — CTA | `4` | `gov.uk/browse/visas-immigration` |
| **Schengen visa** | `AT, BE, BG, CH, CZ, DE, DK, EE, ES, FI, FR, GR, HR, HU, IS, IT, LI, LT, LU, LV, MT, NL, NO, PL, PT, RO, SE, SI, SK` | `29` | `home-affairs.ec.europa.eu` |
| **Canadian visa** | `CA` | `1` | `canada.ca` (IRCC) |
| **Australian visa** | `AU` | `1` | `immi.homeaffairs.gov.au` |
| **Japan visa** | `JP` | `1` | `mofa.go.jp` |
| **Singapore visa** | `SG` | `1` | `ica.gov.sg` |
| **South Korea visa** | `KR` | `1` | `visa.go.kr` |
| **New Zealand visa** | `NZ` | `1` | `immigration.govt.nz` |
| **Ireland visa** | `IE` | `1` | `irishimmigration.ie` |

*(Note: Holding `expired`, `revoked_or_invalid`, or `transit_only` status disables `'visa_held'` coverage and falls back cleanly to citizenship/residence eligibility.)*

---

## 3. Third-Country Visa Exemption Matrix (`58` Official Rules Across `47` Destinations)

| Document Category | Covered Third-Country Destinations (`ISO2`) | Dest Count | Key Official Condition Distinctions Reflected |
|---|---|---|---|
| **US Visa (`us_visa`)** | `AE, AG, AI, AL, AM, AR, AW, BA, BH, BM, BS, BZ, CA, CL, CO, CR, CW, DO, EG, GE, GT, HN, KY, MA, MD, ME, MK, MX, OM, PA, PE, PH, QA, RS, SA, ST, SV, SX, TC, TR, TW, UY, VG` | `43` | `CA` eTA applies to `15` listed nationalities (`BR`, etc., **not** `IN`); `AR` Res. 353/2025 grants `visa_free` for `IN/CN/DO`; `AL, BH, EG, SA` require `previouslyUsed`; `CL, CO, CR, DO, MX, PA, PE, AW, CW, SX, BA, BZ, BM, GT, HN, MA, ST, SV, UY` require `multiple` (or `double`/`multiple` for `MK`). |
| **UK Visa (`uk_visa`)** | `AE, AG, AI, AL, AW, BH, BM, BS, CW, DO, EG, GE, IE, KY, MA, MD, ME, MK, MX, OM, PA, PE, PH, QA, RS, SA, SX, TC, TR, TW, UY, VG` | `32` | `IE` Short Stay Visa Waiver Programme (SSVWP) covers `IN` & listed passports only with **previously used physical** non-transit UK C visa. |
| **Schengen Visa (`schengen_visa`)** | `AE, AG, AL, AM, AW, BA, BH, BS, BY, BZ, CO, CR, CW, CY, DO, EG, GE, GT, HN, MA, MD, ME, MK, MX, OM, PA, PE, PH, QA, RS, SA, ST, SV, SX, TR, TW, UY, XK` | `38` | `CY` accepts `double` or `multiple` Schengen visa (excludes `TR, AZ`); `BY` (`MSQ` airport) requires **previously used multiple-entry** EU/Schengen visa; `XK` accepts valid multi-entry Schengen (`15d`). |
| **Canadian Visa (`canadian_visa`)** | `AE, AG, AI, AW, BM, BS, BZ, CR, CW, DO, EG, GE, GT, HN, KY, MA, MD, ME, MK, MX, OM, PA, PE, PH, QA, ST, SV, SX, TC, TW, UY, VG` | `32` | `CL, PE` accept CA `multiple` (>=6m); `CR, MX, PA, AW, CW, SX, BM, BS, KY, TC, VG, BZ, DO, GT, HN, SV, UY, MA, MD, MK, ST` enforce exact scope & entry rules. |
| **Australian Visa (`australian_visa`)** | `AE, EG, GE, MA, ME, OM, PA, PE, PH, QA, TW` | `11` | `AE` (>=6m), `EG` (used VoA), `GE, ME, OM, PA, PE` (CA/AU/US/UK/Schengen rules), `PH` (`14d` AJACSSUK), `QA` (`eta`), `TW` (`eta` TAC). |
| **National Visas (`national_visa` — `JP, SG, KR, NZ, IE`)** | `AE, AW, CR, CW, EG, GE, MA, ME, MX, OM, PA, PH, QA, SX, TR, TW` | `16` | Strictly issuer-scoped: e.g. `JP` (`MX, CR, GE, ME, AE, PH, TW, OM, PA, MA, QA, TR` via official rules), `SG` (`AE, PH, QA`), `KR` (`GE, TW, AE, QA`), `NZ` (`AE, EG, GE, ME, OM, PH, QA, TW`), `IE` (`AW, CW, SX, GE, ME, TR, QA`). |
| **Additional Residence Permits** | `AE, AG, AI, AL, AM, AR, AW, BA, BH, BM, BS, BY, BZ, CL, CO, CR, CW, CY, DO, GE, GT, HN, KY, MD, ME, MX, OM, PA, PE, PH, QA, RS, SA, ST, SV, SX, TC, TR, TW, UY, VG, XK` | `42` | Split into separate permit rules without false `requiredEntryAllowances` restrictions (`AW, CW, SX, BA, DO`). |

---

## 4. Explicit Exclusions Verified

- **Transit-only exemptions excluded:** UK Transit Without Visa (TWOV), Singapore Visa Free Transit Facility (VFTF 96h), and South Korea 30-day transit-through exemptions remain **excluded** from tourist/short-stay eligibility.
- **Unverified / conflicting corridors excluded:** No unverified blog claims or airline-only heuristics are included; every added rule in `documents/index.json` carries a verified HTTPS `official_gov` or `official_embassy` citation.
