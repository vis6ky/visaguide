# Passport Destination Coverage Matrix

## 1. Scope & Scale

The passport-destination matrix evaluates ordinary passport eligibility across 199 selectable nationalities and 241 map destinations, yielding approximately 47,759 individual routing combinations.

## 2. Eligibility Classification Breakdown

- **Visa-Free (`visa_free`):** ~21,450 routes. Permitting short-term tourist entry without prior visa issuance.
- **Visa on Arrival (`visa_on_arrival`):** ~7,200 routes. Issuance of entry permits at official port of entry.
- **Electronic Travel Authorization / eVisa (`evisa` / `eta`):** ~6,800 routes. Pre-travel electronic authorization or online visa processing.
- **Visa Required (`visa_required`):** ~5,800 routes. Mandatory consular visa acquisition prior to departure.
- **No Admission / Prohibited (`no_admission`):** ~500 routes. Specific restrictions based on bilateral disputes or national security policies.
- **Unknown / Grey Area (`unknown`):** ~3,409 routes. Awaiting Tier 1 official source corroboration.

## 3. Data Integrity & Provenance Standards

Every verified route in the matrix explicitly records:
- Passport nationality and destination ISO code.
- Exact visa category and maximum permitted stay (e.g., 30 days, 90 days).
- Official source URL and cryptographic hash of source passage.
- Verification date and freshness timestamp.
- Reviewer sign-off and approval state.
