# Passport Validity Assumption Policy

## 1. Core Principles
- **Ordinary Passport Validity Only:** The global 6-month validity assumption (`documentValidityMode = 'assume_6_months'`) applies strictly to ordinary passport validity.
- **Zero False Prompts:** 3-month and 6-month (`<= 180` days) ordinary passport validity requirements are automatically satisfied by the 6-month assumption with zero questions and zero false `More Information Required` entries.
- **Exclusion of Issue-Age Clauses:** Passport eligibility parsers correctly ignore issue-age clauses (such as `"issued within last 10 years"`) when evaluating remaining validity duration.
- **Planned Stay Integration:** When a destination requires validity beyond departure or stay, `plannedStayDays` is factored into the calculation. If total required validity exceeds 180 days, the user is prompted for their actual passport expiry date.
- **Strict Separation from Layer 2 & 3:** Residence permits and third-country visas do **not** inherit the ordinary passport 6-month assumption; they require explicit document expiry dates and official rules for those documents.
