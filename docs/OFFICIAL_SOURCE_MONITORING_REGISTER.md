# Official Source Monitoring Register

## 1. Registry Scope & Provenance Tiers

The centralized Official Source Registry (`public/data/rules/sources.json`, dynamically managed via `VisaGovernanceStore`) currently registers **476 sources** covering **199 selectable passports**, **241 canonical destinations (excluding AQ)**, **41 legal residence issuing jurisdictions**, and **47 third-country visa/permit rules**.

Each `SourceRegistryRecord` stores:
- **Identity & Jurisdiction:** `sourceId`, `authorityName`, `countryOrJurisdiction`, `sourceCategory` (`immigration_authority`, `foreign_ministry`, `embassy_consulate`, `border_authority`, `intergovernmental`, `designated_portal`, `reference_dataset`), `sourceLanguage`.
- **Authority Tier:** `tier` (`1` = authoritative gov/gazette, `2` = official embassy/advisory/designated provider, `3` = secondary/seed dataset) paired with `reliabilityClassification`.
- **Coverage Mapping:** `supportedLayers` (`passport`, `residence`, `third_country_visa`), `associatedDestinations`.
- **Monitoring Telemetry:** `url` (validated public `https://` only), `retrievalMethod` (`http_get_normalized_html`, `http_get_json`, `git_release_sync`), `monitoringStatus` (`scheduled_active`, `unavailable_backoff`, `rate_limited_backoff`, `robots_restricted`, `manual_review_only`), `updateFrequency` (`daily`, `weekly`, `monthly`), `lastCheckedAt`, `lastSuccessfulRetrieval`, `httpStatus`, `failureCount`, `nextEligibleCheckAt`.
- **Integrity Hashes & Access Policy:** `contentHash` (raw SHA-256), `normalizedContentHash` (normalized policy-text SHA-256), `previousNormalizedSnapshot`, `lastNormalizedSnapshot`, `robotsDisallowedPaths`, `knownAccessRestrictions`, `verificationNotes`.

---

## 2. Live Registry Summary (Baseline v2.6.0 Snapshot)

| Metric | Observed Count | Notes |
| :--- | :---: | :--- |
| Total Registered Sources | **476** | Stored in `public/data/rules/sources.json` & runtime governance DB |
| Active & Healthy Sources | **464** | `status === 'active'` with `failureCount === 0` |
| Sources Requiring Attention | **12** | Baseline unavailable / access-restricted sources flagged in Monitoring Alerts |
| Last Verified Dataset Baseline | **v2.6.0** | Last check `2026-12-06T23:00:00Z` |
| Scheduler Runtime Mode | `manual_or_external_cron_required` | Run via `scripts/verify-sources.ts` or Admin batch trigger |

---

## 3. Source Retrieval & Restriction Handling

1. **SSRF & Scheme Enforcement (`isSafeOfficialHttpsUrl`):** Only public `https://` endpoints are permitted; private IPv4/IPv6 ranges (`127.*`, `10.*`, `169.254.*`, `192.168.*`, `172.16–31.*`, `::1`, `localhost`, `.local`, `.internal`) and plain `http://` URLs are rejected before outbound HTTP requests or source registration.
2. **Robots & CAPTCHA Non-Bypass:** If a URL path matches `robotsDisallowedPaths`, or the HTML payload presents Cloudflare challenge markers, reCAPTCHA/Turnstile/hCaptcha prompts, login walls, or paywalls (`accessRestrictionDetected`), automated retrieval immediately stops without attempting circumvention, marks the source `robots_restricted`, logs an audit entry, and preserves all previously verified rules.
3. **Cooldown & Exponential Backoff:** Duplicate per-corridor checks inside cooldown (`30,000 ms` default) return `rate_limited`; repeated network/5xx/429 failures record `nextEligibleCheckAt` using `60,000 ms × 2^failureCount` (capped at `2^8`), respected by scheduled batch runs (`respectBackoff: true`).
4. **Tier 1/2 Authority Examples:** India MEA (`src_in_mea_vffin`), India eVisa Portal (`src_in_indianvisa`), UAE ICP (`src_ae_icp`), US Department of State / CBP, UK Home Office (`gov.uk`), Thailand eVisa (`thaievisa.go.th`), Hong Kong Immigration Department (`immd.gov.hk`), Japan MOFA, Singapore ICA, Saudi Visit Visa Portal (`ksavisa.sa`), and EUR-Lex Schengen regulations.
