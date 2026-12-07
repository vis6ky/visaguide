# Global Unknown Reduction Report (Visa Map Phase 1 / `v2.6.0`)

## 1. Unknown Reduction Impact
By importing the November 6, 2026 `honru09/visa-requirements-dataset` release via `scripts/adapters/visaFreelyAdapter.ts` (`39,402` routes across `199 × 199` pairs), verified official coverage increased from `10,341` routes to `39,700` routes (`+29,359`), reducing Unknown destinations across all `199` selectable passports strictly through verifiable source evidence while preserving `1,222` secondary-only routes (`secondary_source_only`), `56` MIT seed rows (`partially_verified`), `6` `conflicting` routes, `6` `unverified` routes, and uncovered territorial/disputed zones explicitly as `Unknown` / Grey.

## 2. Empirical Before-and-After Unknown Counts (241 Destinations)
- **India (`IN`):** `225` verified official, `16` Unknown (curated Tier-1 global baseline preserved)
- **Pakistan (`PK`):** `221` verified official, `20` Unknown (reduced from `208`)
- **United Kingdom (`GB`):** `202` verified official, `39` Unknown (reduced from `142`)
- **Cuba (`CU`):** `201` verified official, `40` Unknown
- **China (`CN`):** `200` verified official, `41` Unknown
- **Germany (`DE`), France (`FR`), Singapore (`SG`), Canada (`CA`), Australia (`AU`):** `199` verified official, `42` Unknown (reduced from `135–141`)
- **United States (`US`), Japan (`JP`), Brazil (`BR`):** `198` verified official (`US` includes `3` verified `no_admission`), `43` Unknown (reduced from `138–140`)
- **UAE (`AE`):** `197` verified official, `44` Unknown (reduced from `155`)
- **Taiwan (`TW`):** `190` verified official (`2` verified `no_admission`), `51` Unknown

Every remaining `Unknown` destination carries an explicit `unknownReason` (`secondary_source_only`, `rule_exists_unverified`, `conflicting_rules`, `jurisdiction_mismatch`, `source_unavailable`, `destination_not_covered_by_source`, or `no_rule_available`) and is never defaulted to `visa_required`.
