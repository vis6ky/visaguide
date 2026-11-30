# Eligibility Resolver Design

**Design Version:** Phase A–J Audit Update (`2026-11-29`)  
**Modules:** `src/engine/types.ts`, `src/engine/engine.ts`, `src/engine/residence.ts`, `src/engine/documents.ts`, `src/lib/map/colorScale.ts`, `src/lib/map/mapStyle.ts`

---

## 1. Seven-State Public Map Category Scale & Permissiveness Precedence

To eliminate both the issuing-country paradox (e.g., US showing Red when holding a valid US visa) and false `visa_free` labeling for visa holders, `VisaCategory` now separates base admission rules from held-visa coverage:

| Rank | Category ID | Label | Map Color (`Base / Hover`) | Symbol | Meaning |
|---:|---|---|---|---|---|
| `6` | `visa_free` | Visa-free | `#16A34A` / `#22C55E` | `✓` | Unconditional or visa-exempt entry (passport, residence, or qualifying third-country visa) |
| `5` | `visa_held` | Visa held | `#0D9488` / `#14B8A6` | `★` | Valid, unexpired, non-transit visa already held for this issuing jurisdiction or covered zone |
| `4` | `visa_on_arrival` | Visa on arrival | `#EAB308` / `#FACC15` | `◐` | Visa obtained at border checkpoint |
| `3` | `eta` | eTA | `#9333EA` / `#A855F7` | `✦` | Electronic travel authorization prior to departure |
| `2` | `evisa` | eVisa | `#2563EB` / `#3B82F6` | `◈` | Electronic visa approved online prior to departure |
| `1` | `visa_required` | Visa required | `#DC2626` / `#EF4444` | `✕` | Prior embassy/consulate visa required and not yet satisfied |
| `0` | `unknown` | Unknown / unverified | `#64748B` / `#94A3B8` | `?` | Missing, `partially_verified`, `unverified`, `expired`, or `conflicting` |

**Key Precedence Property:** If a user's citizenship or legal residence already grants **Visa-free (`6`)** access (e.g., UAE resident entering UAE, or US passport entering US), `visa_free` outranks `visa_held` (`5`) so true visa-free status is never downgraded. Conversely, when citizenship baseline is `visa_required` (`1`), `evisa` (`2`), `eta` (`3`), `visa_on_arrival` (`4`), or `unknown` (`0`), holding a valid non-transit visa for that issuing jurisdiction/zone elevates it to `visa_held` (`5`).

---

## 2. Deterministic 3-Layer Resolver Flow (`evaluateEligibility`)

For each non-Antarctica (`!== 'AQ'`) destination `D`:

1. **Layer 1 — Citizenship (`evaluateDestination`):**
   - Evaluates passport bundle record for `D`. Only `verified_official` records within `[effectiveFrom, effectiveUntil]` emit colored eligibility; `partially_verified`, `unverified`, `expired`, `conflicting`, and `missing` resolve to `unknown` (`0`).
2. **Layer 2 — Legal Residence (`evaluateResidenceEligibility`):**
   - Filters `residenceBundle` by `issuingJurisdiction`, `citizenshipScope`, `acceptedPermitTypes`, `requiredStatusCategories`, and remaining validity (`expiryDate`).
   - Combined with Layer 1 via `combineCitizenshipAndResidence()` (preserving `passport_only`, `residence_only`, or `both` on ties).
3. **Layer 3 — Additional Travel Documents & Direct Held Coverage (`evaluateAdditionalDocuments`):**
   - Evaluates **direct held coverage** (`evaluateDirectHeldCoverage`) across issuing zones (`US+PR/VI/GU/MP`, `GB+GG/JE/IM`, `29` Schengen states, `CA`, `AU`, `JP`, `SG`, `KR`, `NZ`, `IE`). Rejects `expired`, `revoked_or_invalid`, and `transit_only` visas.
   - Evaluates **third-country document rules** (`evaluateDocumentAgainstRule`) enforcing: confidence gating (`verified_official` only) -> temporal rule bounds -> document expiry & `minDocumentValidityDays` (attaching `validityWarning` when `expiryDate === null` and `min > 1`) -> citizenship scope -> `requiredResidenceJurisdictions` -> `requiredEntryAllowances` -> `requiresPreviouslyUsed` -> `disallowsTransitOnly` -> `requiresPhysicalDocument`.
4. **Precedence Merge (`combineCitizenshipResidenceAndDocuments`):**
   - Any `conflicting` active layer immediately locks the destination to `unknown` (`conflicting`).
   - Any `partially_verified` or `unverified` document rule never upgrades access (appends diagnostic warning only).
   - Highest verified rank among `{ Layer 1, Layer 2, Layer 3 }` wins; provenance `eligibilityBasis` records `'passport_only'`, `'visa_held'`, `'residence_only'`, `'both'`, `'document_only'`, `'passport_and_document'`, `'residence_and_document'`, or `'combined'`.

---

## 3. Non-Double-Counted Legend Counters

Every renderable jurisdiction (`241`) contributes to **exactly one** category in `summary.counts` (`sum(counts) === 241`). Summary badges remain independent and additive without overlap:
- **Official verified total:** `confidenceDistribution.verified_official`
- **Residence upgrades:** `residenceModifiedCount` (where Layer 2 improved Layer 1)
- **Additional visa exemptions (third-country):** `documentModifiedCount` (strictly excludes `visa_held` destinations)
- **Held visas covered directly:** `visaHeldCount` (`finalResult.category === 'visa_held'`)
- **Unknown / unverified:** `counts.unknown`
