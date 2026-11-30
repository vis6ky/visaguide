# Additional Visa Rules & Official Sources (`Phase 4`)

All `19` curated rules in `public/data/rules/documents/index.json` cite `official_gov` or `official_embassy` portals (`https://`). Last verified date: `2026-11-27`.

---

## 1. Enforcement Rules

1. **No Assumptions from Visa Nationality:** A visa from one jurisdiction never implies access to unrelated destinations unless explicitly listed in a `verified_official` destination rule.
2. **Confidence Gating:** `conflicting`, `partially_verified`, and `unverified` document rules never grant confirmed map colors; conflicting rules force `unknown` (Grey).
3. **Validity Status:** Unchecking `Currently valid` (or providing a past `expiryDate`) marks the visa `expired` and immediately strips any visa-based upgrade.
4. **Previous-Use Gate (`requiresPreviouslyUsed`):** Saudi Arabia (`doc_SA_used_us_uk_schengen_visa`) and Albania (`doc_AL_used_multiple_visa`) require `Already used` (`previouslyUsed: true`). Unused visas fail with `Conditions not met`.
5. **Multiple-Entry & Physical Conditions:** Destinations such as `MX`, `PA`, `CR`, `AL`, and `XK` require multiple-entry visas and Türkiye (`TR`) requires a physical visa sticker/card; these conditions are preserved verbatim in `Entry Conditions & Restrictions`.
6. **Transit-Only Exclusion:** Singapore's 96-hour Visa-Free Transit Facility (VFTF) is excluded from general visit coloring because it applies solely to onward air/sea transit.

---

## 2. Verified Destination Coverage (`17` Destinations, `19` Rules)

| Destination | Accepted Visas | Category | Max Stay | Key Conditions | Official Source |
|---|---|---|---|---|---|
| **MX** Mexico | US, UK, Schengen, CA, JP | `visa_free` | `180d` | Multiple-entry, valid throughout stay | `https://www.gob.mx/` |
| **PA** Panama | US, UK, Schengen, CA, AU, JP, KR, SG | `visa_free` | `30d` | Multiple-entry, `>=6m` validity | `https://www.embassyofpanama.org/` |
| **CR** Costa Rica | US, Schengen, CA, JP, KR | `visa_free` | `30d` | Multiple-entry (UK visitor excluded) | `https://migracion.go.cr/` |
| **CO** Colombia | US, Schengen | `visa_free` | `90d` | Listed citizenships (incl. `IN`), `>=180d` validity | `https://www.cancilleria.gov.co/` |
| **GE** Georgia | US, UK, Schengen, CA, AU, JP, KR, NZ, IE | `visa_free` | `90d` | Valid on entry & departure | `https://www.geoconsul.gov.ge/` |
| **AL** Albania | US, UK, Schengen | `visa_free` | `90d` | **Multiple-entry + Already used**, `>=3d` validity | `https://punetejashtme.gov.al/` |
| **RS** Serbia | US, UK, Schengen | `visa_free` | `90d` | Valid for entire stay | `https://www.mfa.gov.rs/` |
| **ME** Montenegro | US, UK, Schengen, CA, AU, JP, NZ, IE | `visa_free` | `30d` | Valid for entire stay | `https://www.gov.me/` |
| **XK** Kosovo | **Schengen only** | `visa_free` | `15d` | Strictly multiple-entry Schengen (`>=15d`) | `https://mfa-ks.net/` |
| **TR** Türkiye | US, UK, Schengen, IE | `evisa` | `30d` | Listed citizenships (`IN`), physical visa | `https://www.evisa.gov.tr/` |
| **SA** Saudi Arabia | US, UK, Schengen | `visa_on_arrival` | `90d` | **Already used** tourist/business visa | `https://visa.visitsaudi.com/` |
| **AE** UAE | US, UK, Schengen, CA, AU, JP, SG, KR, NZ | `visa_on_arrival` | `14d` | Listed citizenships (`IN`), `>=6m` validity | `https://icp.gov.ae/` |
| **OM** Oman | US, UK, Schengen, CA, AU, JP | `visa_free` | `14d` | Group 2 citizenships (`IN`), non-extendable | `https://fm.gov.om/` |
| **QA** Qatar | US, UK, Schengen, CA, AU, NZ | `eta` | `30d` | Hayya A3 ETA (`hayya.qa`), QAR 100 | `https://hayya.qa/` |
| **AM** Armenia | US, Schengen | `visa_free` | `180d` | Listed citizenships (`IN`), `>=6m` validity | `https://www.mfa.am/` |
| **TW** Taiwan | US, UK, Schengen, CA, AU, JP, KR, NZ | `eta` | `14d` | ROC TAC free online authorization | `https://www.boca.gov.tw/` |
| **PH** Philippines | AU, JP, US, CA, SG, UK, Schengen | `visa_free` | `14d` | AJACSSUK waiver for `IN` citizens | `https://evisa.gov.ph/` |
