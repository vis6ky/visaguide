# Global Visa Map — Phase 3 Third-Country Visa Coverage Matrix

**Dataset Version:** `doc-v2.0.0`  
**Verified Third-Country Rules:** 58 across **47** destinations  
**Direct Held Issuing Coverage:** 41 jurisdictions (`US`+4 territories, `GB`+3 CTA dependencies, 29 Schengen states, `CA`, `AU`, `JP`, `SG`, `KR`, `NZ`, `IE`)

---

## 1. Coverage by Document Category (`acceptedDocumentCategories`)

| Document Category | Rules Accepting Category | Typical Destinations |
| :--- | :---: | :--- |
| `us_visa` | 44 | `AE`, `AG`, `AI`, `AL`, `AM`, `AR`, `AW`, `BA`, `BH`, `BM`, `BS`, `BZ`, `CA`, `CL`, `CO`, `CR`, `CW`, `DO`, `EG`, `GE`, `GT`, `HN`, `KY`, `MA`, `MD`, `ME`, `MK`, `MX`, `OM`, `PA`, `PE`, `PH`, `QA`, `RS`, `SA`, `ST`, `SV`, `SX`, `TC`, `TR`, `TW`, `UY`, `VG` |
| `additional_residence_permit` | 43 | `AE`, `AG`, `AI`, `AL`, `AM`, `AR`, `AW`, `BA`, `BH`, `BM`, `BS`, `BY`, `BZ`, `CL`, `CO`, `CR`, `CW`, `CY`, `DO`, `GE`, `GT`, `HN`, `KY`, `MD`, `ME`, `MX`, `OM`, `PA`, `PE`, `PH`, `QA`, `RS`, `SA`, `ST`, `SV`, `SX`, `TC`, `TR`, `TW`, `UY`, `VG`, `XK` |
| `schengen_visa` | 38 | `AE`, `AG`, `AL`, `AM`, `AW`, `BA`, `BH`, `BS`, `BY`, `BZ`, `CO`, `CR`, `CW`, `CY`, `DO`, `EG`, `GE`, `GT`, `HN`, `MA`, `MD`, `ME`, `MK`, `MX`, `OM`, `PA`, `PE`, `PH`, `QA`, `RS`, `SA`, `ST`, `SV`, `SX`, `TR`, `TW`, `UY`, `XK` |
| `uk_visa` | 32 | `AE`, `AG`, `AI`, `AL`, `AW`, `BH`, `BM`, `BS`, `CR`, `CW`, `DO`, `EG`, `GE`, `IE`, `KY`, `MA`, `MD`, `ME`, `MK`, `MX`, `OM`, `PA`, `PE`, `PH`, `QA`, `RS`, `SA`, `SX`, `TC`, `TR`, `TW`, `UY`, `VG` |
| `canadian_visa` | 32 | `AE`, `AG`, `AI`, `AW`, `BM`, `BS`, `BZ`, `CR`, `CW`, `DO`, `EG`, `GE`, `GT`, `HN`, `KY`, `MA`, `MD`, `ME`, `MK`, `MX`, `OM`, `PA`, `PE`, `PH`, `QA`, `ST`, `SV`, `SX`, `TC`, `TW`, `UY`, `VG` |
| `australian_visa` | 11 | `AE`, `EG`, `GE`, `MA`, `ME`, `OM`, `PA`, `PE`, `PH`, `QA`, `TW` |
| `national_visa` (`JP`/`SG`/`KR`/`NZ`/`IE`) | 16 | `AE`, `AW`, `BA`, `BY`, `CR`, `CW`, `GE`, `MA`, `MD`, `ME`, `MX`, `OM`, `PA`, `QA`, `SX`, `TR`, `TW` |

---

## 2. Coverage by Entry Classification & Conditioning

| Dimension | Count | Notes |
| :--- | :---: | :--- |
| **Total Rules** | 58 | 100% `verified_official`, Tier 1 |
| **Visa-Free (`visa_free`)** | 46 | E.g. `MX`, `CL`, `CR`, `GE`, `PA`, `RS`, `AL`, `XK`, `IE` |
| **Visa on Arrival (`visa_on_arrival`)** | 5 | `AE`, `AG`, `BH`, `EG`, `SA` (used visa) |
| **eTA (`eta`)** | 4 | `AR` (AVE), `CA` (eTA), `QA` (Hayya A3), `TW` (ROCTAC) |
| **eVisa (`evisa`)** | 3 | `MA`, `SA` (PR), `TR` |
| **Listed-Passport Only (`listed_only`)** | 24 | Nationality-restricted official programs (e.g., `TR`, `TW`, `CA`, `CL`, `IE`, `AE`, `AR`) |
| **Excluded Nationalities (`excludedCitizenships`)** | 3 | `AL` (`RU`), `CY` (`TR`, `AZ`) |
| **Conditioned Rules (`condCount`)** | 26 | Require multiple/double entry (21), prior use (6), physical sticker/card (4), or >180d validity |
| **Uncovered Destinations (~194 jurisdictions)** | ~194 | Preserve strictly Layer 1 passport + Layer 2 residence eligibility without promotion |
