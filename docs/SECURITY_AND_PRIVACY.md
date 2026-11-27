# Security and Privacy Architecture

## 1. Threat Model & Privacy Posture

A travel profile containing a person's **citizenship**, **country of legal residence**, **held visas (US/UK/Schengen/etc.)**, and **visa expiration dates** constitutes sensitive personal travel & immigration metadata.

### Core Privacy Decision: Client-Only Profile Processing in MVP
- **Decision:** Keep all user `TravelProfile` data (citizenship, residence, held visas, expiration dates, usage flags) strictly in **browser memory** (with optional explicit opt-in `localStorage` persistence and a one-click "Clear Profile" action). Do **not** transmit user travel profiles to third-party analytics or backend servers in the MVP.
- **Reason:**
  - Eliminates server-side PII/immigration profile storage liability, GDPR/CCPA account deletion overhead, and data-breach exposure of travelers' visa statuses.
  - Because the Eligibility Engine runs deterministically in the browser on public rule bundles, no server-side profile processing is needed.
- **Alternatives Considered:**
  1. *User Accounts + Cloud Profile Sync:* Rejected for MVP as explicitly out of scope ("Avoid unnecessary... account requirements") and introduces unnecessary sensitive-data storage risk.
- **Trade-offs:**
  - Profiles do not sync across devices automatically unless exported/imported locally or added as an opt-in future feature.
- **Future Implications:**
  - If an optional backend API is introduced later for large rule queries, query endpoints must accept anonymized parameters (e.g., passport ISO + document type flags) without collecting user identity, passport numbers, or exact document serial numbers.

---

## 2. Strict Data Minimization Rules

- **Never collect or store:** Passport numbers, visa sticker numbers, full names, dates of birth, or uploaded document scans/images.
- **Shareable URL Safety:** If URL query parameters are supported for quick sharing (e.g., `?citizenship=IN&residence=AE`), **never** auto-encode exact visa expiration dates or personal document metadata into shareable URLs without explicit user action.

---

## 3. Application & Supply-Chain Security Controls

1. **No Raw HTML Injection:** All rule descriptions, condition notes, and source names retrieved from JSON datasets must be rendered via safe React JSX text bindings—never `dangerouslySetInnerHTML`.
2. **URL Protocol Allowlist (`https:` only):** Before rendering any `RuleSource.url` as a clickable `<a href>` link in Country Details, validate `new URL(url).protocol === 'https:'` (reject `javascript:`, `data:`, `http:` unless explicitly safe) and enforce `target="_blank" rel="noopener noreferrer"`.
3. **Content Security Policy (CSP):** Restrict `script-src`, `connect-src` (only self-hosted/approved CDN assets and map tile endpoints), and `img-src`.
4. **Subresource & Dataset Integrity:** Static JSON rule bundles and normalized GeoJSON built in CI should include SHA-256 content hashes or immutable versioned filenames (`manifest.json`) to prevent cache poisoning or partial/corrupted loads.
5. **No Secrets in Client Bundle:** MVP static architecture requires zero API keys in client code. If a commercial tile provider or backend API is added in later phases, keys must stay server-side behind `/api/*` proxies or strictly domain-restricted public tokens.
6. **Zero Telemetry / Tracking Leakage:** Avoid third-party map SDKs that embed mandatory tracking/telemetry beacons into map loads (a major benefit of MapLibre GL JS over proprietary SDKs).
