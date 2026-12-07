# Global Visa Map — Phase 3 Regression Report

**Phase:** Phase 3 — Third-Country Visa-Based Eligibility (`phase3_third_country_visas`)  
**Test Suites Executed:** `npx vitest run`, `compile_applet`, `lint_applet` (`tsc --noEmit`)

---

## 1. Regression Coverage Matrix

| Suite | Focus Area | Verification Status |
| :--- | :--- | :--- |
| `src/test/passportEngine.test.ts` | Preserved Layer-1 passport engine, MIT unknown safety, 226 passports, strict isolation | Verified |
| `src/test/residenceEngine.test.ts` | Preserved Layer-2 residence engine (`res-v2.0.0`), 1,357 rules, AE/US/EU distinctions | Verified |
| `src/test/residence.test.ts` | Layer-2 `combineCitizenshipAndResidence` precedence & validity assumptions | Verified |
| `src/test/documents.test.ts` | Canonical 58 rules / 47 destinations, 7 categories, progressive disclosure & Layer-3 precedence | Verified |
| `src/test/thirdCountryVisaEngine.test.ts` | Dedicated 22-scenario Phase 3 suite covering `ThirdCountryVisaEligibilityEngine` & cross-phase isolation | Verified |
| `src/test/appInteraction.test.tsx` | Phase 1 isolation, Phase 2 isolation, Phase 3 live `"Other valid visas or residence permits"` map & breakdown updates | Verified |
| `src/test/globalPassportFix.test.tsx` | Full map rendering & multi-passport switching (zero stale India/UAE/US/Singapore states) | Verified |

---

## 2. Specific Cross-Phase Regression Checks Confirmed

1. **Phase 1 Unchanged (`phase1_passport_only`):** Providing `AE` residence + `US` visa keeps `AE`, `MX`, `US` at `visa_required` and `GE` at `evisa` for Indian passport holders.
2. **Phase 2 Unchanged (`phase2_passport_and_residence`):** Providing `AE` residence + `US` visa applies `AE` residence benefits (`AE`/`GE`/`UZ`/`AM`) while keeping `US`/`MX` at `visa_required` and `documentModifiedCount === 0`.
3. **Phase 3 Active (`phase3_third_country_visas`):** Default app mode activates third-country visas and qualifying residence permits in `"Other valid visas or residence permits"`, updates MapLibre feature states immediately on add/remove, preserves Phase 1 & Phase 2 baselines cleanly, and leaves uncovered jurisdictions unaffected.
4. **No Phase 4 Combined Resolver Added:** Existing combiner semantics remain preserved pending explicit Phase 4 authorization.
