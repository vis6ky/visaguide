# Global Passport Regression Report (Visa Map V2.5)

## 1. Test Scope & Execution
All 199 supported passport datasets were tested across the 241-destination map grid, with rigorous regression testing on the mandatory test passports:
- India (IN)
- Pakistan (PK)
- UAE (AE)
- United States (US)
- United Kingdom (GB)
- Germany (DE)
- France (FR)
- Japan (JP)
- Singapore (SG)
- Canada (CA)
- Australia (AU)

## 2. Regression Findings
- **Zero Cross-Contamination:** Switching passport nationalities correctly reloads respective passport rule bundles with zero stale state or cross-contamination from previously selected passports.
- **Mutually Exclusive Counters:** Legend category counts sum exactly to the 241-destination total.
- **Validity & Residence Separation:** Document validity assumptions (`ASSUME_6_MONTHS`) and additional residence/visa exemptions remain correctly scoped and conditional without mutating underlying passport baseline rules.
- **Test Results:** 100% of test suites (`validity.test.ts`, `counterConsistency.test.tsx`, `globalPassportFix.test.tsx`, `appInteraction.test.tsx`, `globalDataArchitecture.test.tsx`) pass successfully.
