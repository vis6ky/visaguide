# Category Mapping & End-to-End Data Pipeline Audit (`Task B`)

**Audit Date:** 2026-11-27  
**Audited Pipeline:** `Original MIT CSV + Official Curated Rules` → `Ingestion` → `Zod Validation` → `Normalized VisaCategory` → `EligibilityEngine` → `EligibilityResult` → `MapLibre feature-state` → `CategoryLegend`

---

## 1. Stage-by-Stage Pipeline Trace

| Stage | Module & Exact Lines | Input | Transformation / Validation | Output | Verdict |
|---|---|---|---|---|---|
| **1. Original Dataset** | `scripts/raw/passport-index/passport-index-tidy-iso2.csv` + `scripts/data/verified-official-rules.ts` | `39,601` CSV triples (`Passport,Destination,Requirement`) + `398` Tier-1 official overrides (`3` outside MIT CSV: `IN:CK`, `IN:NU`, `IN:MS`) | Preserves verbatim upstream string in `rawRequirement`; rejects `-99` & unknown codes | Raw string tokens: `-1`, `7..360`, `visa free`, `visa on arrival`, `e-visa`, `eta`, `visa required`, `no admission` | **Verified** |
| **2. Ingestion Normalization** | `scripts/ingest-passport-rules.ts:33-110, 177-240` | `rawReq` + optional `officialOverride` | `mapRawRequirement()` maps numeric/`-1`/`visa free`/`visa-free`/`visa_free` → `visa_free`; `visa on arrival`/`visa-on-arrival`/`visa_on_arrival` → `visa_on_arrival`; `e-visa`/`evisa`/`e_visa` → `evisa`; `eta`/`e-ta`/`e_ta` → `eta`; `visa required`/`no admission` → `visa_required`. Throws on unrecognized strings. Appends catalog territories absent from CSV (`CK`, `NU`, `MS`) when officially verified. Confidence gate forces `category: 'unknown'` and `confidenceStatus: 'partially_verified'` for non-official rows; preserves `officialOverride.effectiveUntil ?? null`. | `39,604` rules across `199` bundles in `public/data/rules/passports/{ISO2}.json` (`IN.json`: `202` rules) | **Verified** |
| **3. Zod Schema Validation** | `src/engine/validation.ts:31-142, 181-216` | JSON bundle & rule objects | `VisaCategorySchema` enforces strict enum `['visa_free', 'visa_on_arrival', 'evisa', 'eta', 'visa_required', 'unknown']`. Rejects `-99`, invalid ISO-2, duplicate `(passportCode, destinationCode)` pairs, invalid calendar dates, `effectiveUntil < effectiveFrom`, and `verified_official` without HTTPS `.gov`/embassy source or `lastVerifiedAt`. | Validated `PassportRuleBundle` (throws `RuleValidationError` on violation) | **Verified** |
| **4. Normalized `VisaCategory`** | `src/engine/types.ts:1-7`, `src/types/map.ts:1-10` | Canonical enum | Re-exports `VisaCategory` directly into UI `EligibilityCategory` (`src/types/map.ts:1`), eliminating drift between engine and map types. | `'visa_free' \| 'visa_on_arrival' \| 'evisa' \| 'eta' \| 'visa_required' \| 'unknown'` | **Verified** |
| **5. `EligibilityEngine`** | `src/engine/engine.ts:44-274, 288-334` | `PassportRuleRecord` + `evaluationDate` | `evaluateDestination()` enforces: (1) missing passport/rule → `unknown`; (2) `effectiveFrom > evaluationDate` → `unknown`; (3) `confidenceStatus === 'expired'` or `effectiveUntil < evaluationDate` → `unknown` (`expired`); (4) `conflicting` / `partially_verified` / `unverified` → `unknown` (retaining `researchRecord` for `partially_verified`); (5) active `verified_official` → emits `rule.category`. | `EligibilityEvaluationSummary` (`results` Map + `counts` + `confidenceDistribution`) | **Verified** |
| **6. `EligibilityResult` → `visualStates`** | `src/App.tsx:185-214, 216-242` | `evaluationSummary.results` + `geoData.catalog` | Maps every catalog jurisdiction (`country.countryCode`) to `{ countryCode, category: res ? res.category : 'unknown', confidenceStatus, maxStayDays, isTestSample: false }`. Legend counts read `evaluationSummary.counts` directly (sum of `241` renderable jurisdictions, excluding `AQ`). | `Map<string, CountryVisualState>` + `CategoryCounts` | **Verified** |
| **7. MapLibre `feature-state`** | `src/lib/map/featureStateSync.ts:16-62`, `src/lib/map/mapStyle.ts:17-56, 111-201` | `visualStates` + `catalog` | Calls `map.setFeatureState({ source: 'countries', id: code }, { category, selected, hover, dimmed })` for polygons AND mirrors `{ source: 'microstates', id: code }` for microstates (`SG`, `MV`, `MU`, `SC`, `HK`, `MO`, `CK`, `NU`, `MS`, `BH`, `PW`, `FM`, `KI`, `WS`, `BB`, `DM`, `GD`, `KN`, `VC`). `buildFillColorExpression()` matches all 6 categories identically on `countries-fill` and `microstates-circle`. | GPU-styled polygons & microstate circles (`#16A34A`, `#EAB308`, `#2563EB`, `#9333EA`, `#DC2626`, `#64748B`; neutral fallback `#475569`) | **Verified** |
| **8. Legend (`CategoryLegend`)** | `src/components/CategoryLegend.tsx:14-95`, `src/lib/map/colorScale.ts:18-88` | `counts` (`CategoryCounts`) | Iterates `ELIGIBILITY_CATEGORIES`: `visa_free` (`Visa-free: 25`), `visa_on_arrival` (`On arrival: 12`), `evisa` (`eVisa: 10`), `eta` (`eTA: 4`), `visa_required` (`Visa req.: 43`), `unknown` (`Unknown: 147`). Clicking toggles `activeFilterCategory` dimming non-matching `feature-state` entries. | Interactive legend with exact counts totaling `241` | **Verified** |

---

## 2. Specific Pipeline & Classification Findings

### Q1. Why did `eVisa` (Blue) and `eTA` (Purple) not appear initially for India?
- **Not a mapping drop or color-scale bug.** Both `'evisa'` (`#2563EB`) and `'eta'` (`#9333EA`) are identically supported in `VisaCategorySchema`, `mapRawRequirement()`, `evaluateDestination()`, `visualStates`, `buildFillColorExpression()`, `ELIGIBILITY_CATEGORIES`, and `MICROSTATES_CIRCLE_LAYER_ID`.
- **Root Cause:** In initial Phase 2, none of the `38` curated `verified_official` India rules were `evisa` or `eta`; all `47` India `evisa`/`eta` rows in the MIT CSV were `partially_verified` and thus isolated to Grey.
- **Confirmed Result:** With `94` official Indian rules now curated, **`10` `evisa` Blue** (`VN`, `KH`, `EG`, `AZ`, `UZ`, `RU`, `BH`, `OM`, `GE`, `AM`) and **`4` `eta` Purple** (`LK`, `KE`, `SC`, `HK`) render cleanly on both country polygons and microstate circles with zero rendering code changes.

### Q2. Which upstream MIT CSV classifications needed correction during official audit?
Because `scripts/ingest-passport-rules.ts` prioritizes `CURATED_OFFICIAL_RULES` while preserving `rawRequirement` verbatim for provenance, we fixed **10 upstream MIT CSV misclassifications/stale rows** for India without altering the raw CSV:
- `PH` (`"visa required"` → `visa_free` 14d eff. `2025-06-08`)
- `IR` (`"15"` → `visa_required` eff. `2025-11-22`)
- `KR` (`"e-visa"` → `visa_required` C-3 consular visa)
- `HK` (`"e-visa"` → `eta` 14d free PAR)
- `WS` (`"visa on arrival"` → `visa_free` 60d Visitor Permit)
- `RW` (`"30"` → `visa_on_arrival` 30d free Commonwealth VoA)
- `TH` (`"60"` → `visa_free` 30d eff. `2026-09-15`)
- `LK` (`"visa on arrival"` → `eta`), `SC` (`"90"` → `eta`), and `AE`/`AU`/`JP`/`SG` (`"e-visa"` → `visa_required` baseline)

### Q3. Can any unverified/unknown destination fall back silently to Red or Green?
- **No.** `evaluateDestination()` (`src/engine/engine.ts:50-187`) forces `category: 'unknown'` for missing passport, missing rule, future `effectiveFrom`, `expired`, `conflicting`, `partially_verified`, and `unverified` rows. Unmatched `feature-state` falls back to `NEUTRAL_BASE_COLOR` (`#475569`), never Red or Green.
