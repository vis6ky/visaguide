# Global Passport Coverage Matrix (`v2.4.0`)

## Coverage Summary Across 199 Passports

- **Total Selectable Passports:** `199`
- **Total Evaluated Destinations per Passport:** `241` (all `countries.catalog.json` territories except treaty-governed `AQ`)
- **Passports with Zero Verified Rules:** `0` (`min = 32`, `max = 225`)
- **Verified Official Rules Globally:** `7,209` (`+6,680` added in `v2.4.0`)

| Coverage Tier | Passport Count | Verified Rules / Passport | Scope Covered |
|---|---:|---:|---|
| **Tier A — Full National Audit** | `1` (`IN`) | `225` (plus `7` audited-unknown holds & `9` non-civilian territories) | Complete MEA VFFIN + destination immigration portal verification across 241 destinations. |
| **Tier B — Core Global Benchmark Passports** | `9` (`AE, US, GB, DE, FR, JP, SG, CA, AU`) | `69` each | All Multilateral Schedules + 32–39 major bilateral destinations across Asia-Pacific, Middle East/GCC, Europe, Americas, and Africa. |
| **Tier C — Regional / Multilateral Schedules** | `6` (`BR, KR, IL, ...`) | `37` | Self-country + Regulation (EU) 2018/1806 (`30` jurisdictions) + Maldives VoA + US VWP + UK ETA + NZ NZeTA + Israel ETA-IL. |
| **Tier C — Standard Multilateral Coverage** | `183` (remaining UN/SAR states) | `32–36` | Self-country + Regulation (EU) 2018/1806 (`30` EU/Schengen states, Annex I/II/EU CTA) + Maldives VoA (`MV`) + applicable UK ETA / Israel ETA-IL / US VWP / NZ NZeTA schedules. |

---

## Authoritative Multilateral Schedules Verified Across All 199 Passports

| Schedule / Authority | Jurisdiction(s) Covered | Passports Evaluated | Official Source |
|---|---|---:|---|
| **Home Country Sovereign Entry** | Self (`P -> P`) | 199 | National immigration statutes (`visa_free`, unlimited) |
| **Regulation (EU) 2018/1806 (Consolidated incl. Reg 2023/850 & Reg 2025/11)** | 29 Schengen states + Cyprus (`CY`) | 199 (`5,970` rules) | `https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en` |
| **Maldives Immigration Entry Schedule** | Maldives (`MV`) | 199 (`199` rules) | `https://www.immigration.gov.mv/` |
| **UK Electronic Travel Authorisation & CTA** | United Kingdom (`GB`) | 85+ CTA/ETA + verified non-ETA nationals | `https://www.gov.uk/check-uk-visa` |
| **US Visa Waiver Program (ESTA)** | United States (`US`) | CA (`visa_free`) + 41 VWP (`eta`) + verified visa-required | `https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html` |
| **New Zealand NZeTA Schedule** | New Zealand (`NZ`) | AU (`visa_free`) + 58 NZeTA states (`eta`) + verified visa-required | `https://www.immigration.govt.nz/` |
| **Israel ETA-IL (effective Jan 2025)** | Israel (`IL`) | Exempt nationalities (`eta`) + `IL` self | `https://israel-entry.piba.gov.il/` |

---

## Major Bilateral Verified Extensions (`AE, US, GB, DE, FR, JP, SG, CA, AU`)

In addition to the multilateral schedules above, every one of the 9 benchmark peer passports includes Tier-1 verified bilateral immigration rules for **32–39 high-travel destinations** including:
- **GCC / MENA:** `AE, SA, QA, BH, OM, KW, TR, EG, MA` (including verified GCC freedom-of-movement `visa_free` for `AE` citizens and Qatar Hayya/eVisa vs VoA distinctions).
- **East & South-East Asia:** `CN` (2026 expanded 30-day visa-free policy including `GB` & `CA` effective Feb 17, 2026), `HK` (incl. `AE` 30d eff. May 2025), `MO`, `TW`, `JP` (incl. `AE` extended 90d eff. Jul 2025), `KR` (K-ETA temporary exemption extended to Dec 31, 2027 vs `AE` K-ETA required), `SG, MY, TH, ID, VN, PH, KH, IN, LK`.
- **Americas, Eurasia & Africa:** `CA, US, MX, BR` (Brazil eVisa reinstated Apr 10, 2025 for `US, CA, AU` while `GB, DE, FR, JP, SG, AE` remain `visa_free`), `AR, CL, GB, IE, AU, NZ, RU` (`AE` `visa_free`, `DE/FR/JP/SG` `evisa`, `US/GB/CA/AU` `visa_required`), `ZA, KE`.

---

## Transparency Policy for Remaining Destinations

All `32,418` unverified Tier-3 baseline rows across `v2.4.0` remain strictly **`unknown` (`Grey`)** on the map—never coerced to `visa_required` or falsely colored green/amber. When clicked in `CountryDetailPanel`, users see both the official verification status and a clearly separated **Unverified Tier 3 Research Baseline Candidate** disclosure card citing its research origin.
