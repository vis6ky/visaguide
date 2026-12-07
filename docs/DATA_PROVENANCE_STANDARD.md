# Data Provenance Standard (Phase 0)

## 1. Evidence States
Records are categorized into strict confidence states:
- `verified_official`: Backed by Tier 1/2 government authority.
- `partially_verified`: Rule exists but conditions or validity periods require confirmation.
- `secondary_source_only`: Derived solely from open research datasets without direct government link.
- `conflicting`: Discrepancies between official sources and research baselines.
- `expired`: Rule effective date passed or verification cycle exceeded.
- `unverified`: Default state for unvetted candidate records.

## 2. Required Provenance Metadata
- Source ID & Authority Name
- Exact Source URL
- Source Type & Tier
- Retrieval Date & Last Verified Date
- Effective From / Until Dates
- License & Attribution Note
