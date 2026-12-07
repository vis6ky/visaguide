# Global Data Quality & Coverage Report (Phase 5 Baseline)

## 1. Layer-Separated Coverage Audit (`v2.6.0` / `res-v2.0.0` / `doc-v2.0.0`)

Per Phase 5 governance standards, Layer 1, Layer 2, and Layer 3 metrics are reported **strictly separately** with explicit denominators so targeted Layer 2/3 exemptions never inflate or distort global Layer 1 passport statistics.

### Layer 1 — Ordinary Passport Eligibility Rules (`v2.6.0`)

| Metric | Value | Notes |
| :--- | :---: | :--- |
| Selectable Passports | **199** | Exact 1:1 parity with `public/data/countries.catalog.json` & bundle JSONs |
| Canonical Map Destinations | **241** | Excludes Antarctica (`AQ`); includes sovereign states & separate territories |
| Theoretical Matrix Denominator | **47,760** | `199 passports × 240 cross-border destinations` (+`199` home corridors = `47,959` total map evaluations) |
| Stored Passport Rule Records | **40,990** | Distributed across 199 passport shards (`232` destinations covered in stored rule shards) |
| Officially Verified (`verified_official`) | **39,700** | Backed by Tier 1/2 official citations & verification timestamps |
| Secondary Reference Only (`secondary_source_only`) | **1,222** | Safely rendered as **Unknown** until verified against an official Tier 1/2 source |
| Partially Verified (`partially_verified`) | **56** | Derived from upstream MIT seed layer; safely rendered as **Unknown** |
| Conflicting (`conflicting`) | **6** | Contradictory source advisories; safely held as **Unknown** + `critical` alert |
| Unverified (`unverified`) | **6** | Safely held as **Unknown** |
| Missing Dependency / Uncovered Pairs | **6,969** | Cross-border corridors absent from rule shards; evaluated cleanly as **Unknown** (never `visa_required`) |

### Layer 2 — Legal Residence Exemption Rules (`res-v2.0.0`)

| Metric | Value | Notes |
| :--- | :---: | :--- |
| Explicit Residence Rules | **1,357** | Denominator is explicit rule count (`1,357`), never blended into `47,760` passport pairs |
| Officially Verified (`verified_official`) | **1,357** | 100% backed by Tier 1/2 government citations |
| Covered Issuing Jurisdictions | **41** | Jurisdictions whose legal residents qualify for exemptions |
| Covered Destination Jurisdictions | **54** | Destination jurisdictions granting documented residence-based facilities |

### Layer 3 — Third-Country Visa & Permit Recognition Rules (`doc-v2.0.0`)

| Metric | Value | Notes |
| :--- | :---: | :--- |
| Explicit Third-Country Document Rules | **58** | Denominator is explicit document rule count (`58`) |
| Officially Verified (`verified_official`) | **58** | 100% backed by Tier 1/2 government citations |
| Accepted Issuing Jurisdictions / Scopes | **47** | Includes US, Schengen, UK, CA, AU, JP, NZ, IE, KR, SG visas & residence permits |
| Covered Destination Jurisdictions | **47** | Destinations granting verified third-country visa/permit benefits |

---

## 2. Source Health & Active Monitoring Alerts (Evaluated `2026-12-07`)

- **Registered Sources (`sources.json`):** `476` total (`464` healthy/active, `12` unavailable or restricted requiring attention).
- **Active Monitoring Alerts (`20` total):**
  - `6` **Critical (`conflicting_official_sources`):** Six corridors held as `unknown` pending official reconciliation.
  - `12` **Medium (`source_unavailable_repeated`):** Portals flagged unavailable/restricted; previous verified rules retained.
  - `1` **Medium (`rule_approaching_expiry`):** Rule approaching its `effectiveUntil` window within 30 days.
  - `1` **Low (`significant_coverage_change`):** Baseline snapshot jump reflected from `v2.5.0 -> v2.6.0` verified dataset expansion.

---

## 3. Open Data Limitations & Recommended Next Operations

1. **Remaining Unknown Territories (`6,969` pairs + `1,290` unverified/secondary/conflicting records):** Disputed territories (`EH`), overseas dependencies lacking indexed official tables, and conflicting/sanctioned corridors remain honestly categorized as `unknown` until official Tier 1/2 evidence is verified through the Phase 5 approval workflow.
2. **External Scheduling Setup:** Attach `npx tsx scripts/verify-sources.ts --cadence=daily --limit=15` to an external cron / CI runner for unattended daily source polling, as no always-on background scheduler daemon runs inside static/dev preview containers.
