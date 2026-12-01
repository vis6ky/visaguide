# Runtime Data Retrieval & On-Demand Refresh

## 1. Dynamic Retrieval Lifecycle
When a user selects or switches citizenship in `TravelProfilePanel` or global search:
1. `PassportRuleRepository.getPassportBundle(code)` requests `/api/passports/:code` (which merges any admin-approved overrides from `data/db/visa-governance.json` onto the sharded bundle) and falls back cleanly to static `/data/rules/passports/{CODE}.json`.
2. `GlobalVisaDataService.getSourceRegistry()` loads and caches the `sources.json` registry once per session.
3. `GlobalVisaDataService.loadCitizenshipDataset(...)` evaluates all **241** unique mapped destinations (deduplicating repeated codes), merges residence & additional-visa layers, and populates `freshnessStatus`, `lastChangedAt`, `provenanceTier`, and `hasPendingUpdate`.
4. `CategoryLegend` updates with the exact confirmed count, pending/unknown counts, `datasetVersion`, and latest verified date.

## 2. On-Demand User Checks & Background Staleness Refresh
- **Manual Check:** Opening any country in `CountryDetailPanel` provides a `"Check latest information"` button (`POST /api/visa/refresh`), displaying `"Checking official source..."` while in flight.
- **Automatic Non-Blocking Refresh:** Opening a country whose active record is `stale` or `verification_due` triggers a non-blocking background refresh once per destination per cooldown window without blocking initial map rendering.
- **Rate Limiting & Retries:**
  - Client-side deduplication prevents parallel identical checks (`inFlightRefreshes`).
  - Both client (`GlobalVisaDataService`, 30-second pair cooldown) and server (`POST /api/visa/refresh`, 20 requests/min/IP + pair cooldown) enforce rate limits (`HTTP 429` / `rate_limited`).
  - Transient `5xx`/network failures retry with backoff (`maxRetries: 2`), then mark `source_unavailable` while retaining the existing verified rule.
  - Upstream hash changes return `update_detected_pending_validation`, queuing a `PendingRuleUpdate` while keeping the previously verified map category unchanged.

## 3. Global Search (`searchGlobalVisaRecords`)
`MapToolbar` searches simultaneously across four indexed dimensions:
1. **Destination Countries & Territories** (all 241 mapped jurisdictions by ISO2, ISO3, common name, and official name).
2. **Passport Nationalities** (all 199 selectable passports; selecting switches active citizenship immediately).
3. **Visa Eligibility Categories** (`visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_held`, `more_information_required`, `visa_required`, `unknown`).
4. **Registered Authorities & Sources** (authority names, source IDs, and verified `https://` portals).
