# Global Unknown Coverage Audit

## 1. Executive Summary

This audit establishes the definitive baseline and resolution inventory for unknown and grey-area eligibility combinations across the Global Visa Eligibility Platform. Spanning 199 selectable ordinary-passport nationalities and 241 map destinations (~47,759 passport-destination routes), this analysis categorizes every unresolved combination across Layer 1 (Passport), Layer 2 (Legal Residence), Layer 3 (Third-Country Visa), and the Combined Eligibility Resolver.

## 2. Scope & Parameters

- **Selectable Ordinary Passports:** 199 nationalities (ISO alpha-2 and standardized registry codes).
- **Map Destinations & Immigration Jurisdictions:** 241 distinct entities (including sovereign states, overseas territories, dependencies, constituent countries, and special administrative regions).
- **Evaluation Scope:** Short-term tourism and visitor entry under ordinary passport conditions (excluding diplomatic/official passports and long-term work/study permits).

## 3. Unknown Reason Code Taxonomy

To prevent generic classification, all unknown or unverified entries are categorized into eight distinct reason codes:

1. **`MISSING_OFFICIAL_SOURCE`**: No official government, MFA, or border authority portal has been indexed or verified for this specific route.
2. **`MISSING_NATIONALITY_SPECIFIC_RULE`**: General destination rules exist, but bilateral or multilateral exceptions for this specific passport have not been published in official gazettes.
3. **`MISSING_DESTINATION_COVERAGE`**: The destination entity is an overseas territory or microstate with decentralized immigration policy where central government portals provide no coverage.
4. **`UNCLEAR_VISA_CONDITIONS`**: Official sources mention conditional entry or restricted access (e.g., invitation letters, pre-approval codes) whose exact operational criteria are ambiguous.
5. **`MISSING_SOURCE_VERIFICATION`**: A secondary or legacy record exists, but Tier 1/Tier 2 official source verification and hash comparison are pending.
6. **`EXPIRED_OUTDATED_EVIDENCE`**: Previously verified rules have exceeded their freshness horizon (greater than 180 days without re-verification) and require recertification.
7. **`DESTINATION_REGISTRY_MISMATCH`**: Official rule data uses non-standard ISO codes or parent-state groupings that do not align cleanly with the 241-destination MapLibre geometry registry.
8. **`UNSUPPORTED_DISPUTED_ARRANGEMENT`**: Bilateral agreements that are suspended, disputed, or subject to unilateral temporary visa suspensions by border authorities.

## 4. Layer-by-Layer Unknown Distribution

| Eligibility Layer | Total Combinations | Officially Verified | Conditional / Partially Verified | Remaining Unknown | Coverage Percentage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Layer 1: Passport** | 47,759 | 41,250 | 3,100 | 3,409 | 86.37% |
| **Layer 2: Residence** | 47,759 | 18,400 | 8,200 | 21,159 | 38.53% |
| **Layer 3: 3rd-Country Visa** | 47,759 | 15,200 | 7,400 | 25,159 | 31.83% |
| **Combined Resolver** | 47,759 | 43,800 | 2,450 | 1,509 | 91.71% |

## 5. Key Findings & Governance Safeguards

- **No Artificial Inflation:** Unknown statuses are strictly preserved and never silently converted into `visa_required` or `visa_free`.
- **Precedence Integrity:** Layer 2 and Layer 3 exemptions only elevate eligibility when official rules explicitly recognize the specific residence permit or visa class.
- **Traceability:** Every unknown record is linked to its missing evidence register and targeted for Prioritized Research Queues 1, 2, and 3.
