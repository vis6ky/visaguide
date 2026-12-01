# Data Refresh, Freshness Classification & Scheduled Verification

## 1. Freshness Status Model (`DataFreshnessStatus`)
Freshness tracks *when* and *how healthily* a rule's evidence was last checked. It is kept strictly separate from `ConfidenceStatus` (`verified_official` vs `partially_verified` / `unverified` / `conflicting`):

| Freshness State | Meaning | Rule Shown on Map |
| :--- | :--- | :--- |
| `recently_verified` | Official Tier 1/2 rule checked within `< 75%` of its `verificationCycleDays` | Verified eligibility |
| `verification_due` | Official Tier 1/2 rule at `75%–100%` of its `verificationCycleDays` window | Verified eligibility + background check |
| `stale` | Official Tier 1/2 rule past `verificationCycleDays` or `effectiveUntil` | Verified eligibility + stale alert |
| `update_detected_pending_validation` | Source content hash changed and awaits admin approval | **Previous verified rule retained** |
| `unverified` | Tier 3 baseline or unconfirmed rule (even if checked today) | **Unknown (Grey)** |
| `source_unavailable` | Primary official source returned HTTP 4xx/5xx or network error | Previous verified rule retained |
| `no_data_available` | Territory missing from passport bundle | **Unknown (Grey)** |

## 2. Scheduled Verification CLI (`scripts/verify-sources.ts`)
Scheduled verification runs via `npm run verify:sources`:
- Supports `--cadence=daily|weekly|monthly|all` and `--limit=N`.
- Restricts automated fetches to `isSafeOfficialHttpsUrl` Tier 1/2 URLs (`https://`, blocking loopback/private network targets).
- Computes SHA-256 content hashes of retrieved official pages (`VisaGovernanceStore.runScheduledBatch`).
- Records `lastCheckedAt`, `httpStatus`, `failureCount`, and `lastError` per source.
- Never auto-promotes or auto-overwrites verified eligibility rules when a content hash changes.

## 3. Recommended Verification Cadence
- **Daily:** High-volume immigration hubs and active bilateral exemption portals (`11` sources).
- **Weekly:** Destination government portals and consulates (`210` sources).
- **Monthly:** Intergovernmental baselines and structural datasets (`2` sources).
- **Ad-hoc Priority Review:** Triggered immediately via Governance Inspector (`POST /api/admin/rules/reverify`) or `"Check latest information"` when a ministry issues an urgent circular.
