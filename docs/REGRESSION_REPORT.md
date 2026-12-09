# Regression Report

## 1. Test Suite Summary
- **Backend Tests:** 13 test suites, **110 tests passed** successfully.
- **Frontend Tests:** 5 test suites, **22 tests passed** successfully.
- **Total Tests:** 18 test suites, **132 tests passed** successfully with zero failures.

## 2. Regression Scenarios Verified
1. Six-month assumption applies to ordinary passport validity only with zero false More Information Required prompts.
2. Layer 2 residence permits do not inherit ordinary passport assumptions.
3. Layer 3 third-country visas do not inherit ordinary passport assumptions.
4. Planned stay days exceeding assumption window correctly request actual passport expiry.
5. Schengen issue-age clauses (10 years) correctly ignored.
6. Independent tracking of More Information Required and Unknown counters.
7. Specific explanations in CountryDetailPanel.
8. Preservation of all 8 unknown reasons.
9. Governance approval gating and immutable version history.
10. 1:1 destination matching across all 241 map destinations.
11. Independent frontend/backend API separation and CORS security.
