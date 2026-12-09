# More Information Classification Audit

## 1. Classification Objectives
Audit every cause contributing to `More Information Required` and separate:
- Passport validity questions.
- Missing residence permit details.
- Missing third-country visa details.
- Unverified visa rules (retained as `Unknown`, never converted to user questions).
- Missing official source evidence.
- Destination-specific conditions.

## 2. Results & Audit Outcomes
- **False Positives Eliminated:** The 1,920 false `More Information Required` entries caused by Schengen 10-year issue-age rule parsing have been reduced to **0**.
- **Independent Tracking:** `More Information Required` and `Unknown` counters are tracked independently across all resolvers and UI panels.
- **Detailed Explanations:** `CountryDetailPanel.tsx` displays precise contextual explanations for every pending question.
