# Eligibility Engine Root Cause Audit

**Audit Date:** 2026-11-29  
**Scope:** End-to-end 3-layer eligibility pipeline (`Citizenship + Legal Residence + Additional Valid Visas`)

---

## 1. Executive Summary

When selecting `Citizenship: India`, `Legal Residence: None`, and `Other Valid Visas: United States visa`, the previous system exhibited five structural defects across data modeling, condition handling, rule coverage, resolver precedence, and UI provenance:

1. **Issuing-Country Paradox (`US` displayed Red / `visa_required`):** Holding a valid US visa did not evaluate the issuing country (`US`) or US visa-covered territories (`PR, VI, GU, MP`) as covered, so the US passport baseline (`visa_required`) surfaced directly on the map.
2. **Silent Default Assumptions & Missing UI Condition Controls:** Adding a visa in `TravelProfilePanel.tsx` hard-coded `validityStatus: 'valid'`, `entryAllowance: 'multiple'`, `previouslyUsed: false`, and `restrictions: ['unrestricted']` with no UI controls to inspect or adjust expiry, entry allowance, prior use, or visa class (physical vs e-visa vs transit-only).
3. **Under-Covered Third-Country Exemptions (`19` rules / `17` destinations):** Verified official visa-exemption portals covering `47` destinations across `us_visa`, `uk_visa`, `schengen_visa`, `canadian_visa`, `australian_visa`, `national_visa`, and `additional_residence_permit` were largely absent, leaving ~30+ real exemptions invisible.
4. **Transit-Only & Missing-Expiry Edge Gaps:** Three document rules (`doc_GE_resolution_256`, `doc_ME_qualifying_visa`, `doc_TW_roc_tac`) erroneously had `disallowsTransitOnly: false`, permitting a `transit_only` visa to unlock tourist/eTA exemptions, while rules requiring minimum validity (`minDocumentValidityDays > 1`) emitted no reminder when `expiryDate` was left blank.
5. **Metric Overlap & Filter Hiding in Legend:** `documentModifiedCount` counted direct `visa_held` entries alongside third-country exemptions, and `CategoryLegend` hid summary counters whenever a category filter chip was toggled.

---

## 2. Pipeline-by-Pipeline Trace & Root Causes

| Pipeline Stage | Root Cause Found | Fix Implemented |
|---|---|---|
| **1. Citizenship Dataset** | `199` bundles (`39,604` rules), only `9` verified (`IN`: `94` verified, `8` others: `38` each); `190` unverified bundles even mark self-entry as `partially_verified`. | Preserved strict `verified_official`-only public coloring; documented exact MIT discrepancies & missing `39` territories (`docs/CITIZENSHIP_ELIGIBILITY_AUDIT.md`). |
| **2. Residence Layer** | `residence/index.json` had `1,357` verified rules (`41` issuers, `54` dests), schema used `VisaCategorySchema` instead of base 6-category schema. | Tightened `residenceValidation.ts` to `PassportVisaCategorySchema` so residence bundles cannot emit `visa_held`. |
| **3. Additional Visa Direct Match** | `evaluateAdditionalDocuments` only checked `documentBundle.rules` (third-country exemptions) and ignored the issuing jurisdiction (`US`, `GB`, `Schengen`, `CA`, `AU`, `JP`, `SG`, `KR`, `NZ`, `IE`). | Added `evaluateDirectHeldCoverage()` emitting distinct `'visa_held'` category (`#0D9488` Teal, rank `5` below `visa_free` rank `6`) across issuing states & controlled zones (`PR, VI, GU, MP`; `GG, JE, IM`; `29` Schengen states), strictly rejecting `expired`, `revoked_or_invalid`, and `transit_only`. |
| **4. Rule Precedence & Provenance** | When a document rule required joint legal residence (`requiredResidenceJurisdictions`), `combineCitizenshipResidenceAndDocuments` needed explicit provenance propagation without masking residence or citizenship. | Updated `combineCitizenshipResidenceAndDocuments()` to preserve `'residence_and_document'` / `'combined'`, block unverified/expired/transit overrides, never downgrade `visa_free`, and expose `'visa_held'` verbatim reason (`"US visa already held — subject to visa validity and admission conditions."`). |
| **5. Transit-Only & Expiry Checks** | `doc_GE_resolution_256`, `doc_ME_qualifying_visa`, `doc_TW_roc_tac` had `disallowsTransitOnly: false`; omitted `expiryDate` produced no diagnostic warning. | Set `disallowsTransitOnly: true` on all visitor-exemption rules; added `validityWarning` whenever `expiryDate === null` and `minDocumentValidityDays > 1`. |
| **6. Counters & Legend** | `documentModifiedCount` overlapped `visa_held`; `CategoryLegend` unmounted summary strip during active filter. | Added `visaHeldCount`, excluded `visa_held` from `documentModifiedCount` (zero double counting), and kept summary strip visible while filtering. |
| **7. Travel Profile Controls** | Selected visas had no UI controls for validity, expiry, entry count, prior use, or class. | Added zero-PII `<select>` and optional `<input type="date">` controls per selected visa inside `TravelProfilePanel.tsx` (zero checkboxes, zero uploads). |

---

## 3. Before vs. After Impact (`Citizenship: India` Baseline & Multi-Layer)

| Profile Scenario | Before Audit | After Fix |
|---|---|---|
| `IN` baseline | `25 VF / 12 VoA / 10 eVisa / 4 eTA / 43 Req / 147 Unk` (`94` verified) | Unchanged (`25 / 0 held / 12 / 10 / 4 / 43 / 147`, `94` verified) |
| `IN + US visa` (unused, multi) | `US` Red (`visa_required`), ~`12` third-country upgrades | `US, PR, VI, GU, MP` (`5`) **Visa held**, `+36` third-country upgrades (`128` verified total) |
| `IN + US visa` (previously used, multi) | No UI toggle for `previouslyUsed`; `US` Red | `US, PR, VI, GU, MP` (`5`) **Visa held**, `+40` third-country upgrades (`129` verified total; unlocks `AL, BH, EG, SA`) |
| `IN + US visa` (`transit_only`) | Erroneously unlocked `GE, ME, TW` (`+3`) | `0` held, `0` upgrades (strictly blocked across all `241` destinations) |
| `IN + Schengen visa` (used, multi) | `FR, DE, IT...` Red (`visa_required`) | `29` Schengen states **Visa held**, `+36` third-country upgrades (`CY, BY, XK, ...`) |
| `IN + AE res + US + Schengen` | Overlapped held/exemption metrics | `+8 via AE`, `+39 via visas`, `34 held`, `133` verified total (`241` sum invariant) |
