# Visaguide Commercial Phase 4 — Link Management & Safe Click Tracking

## 1. Open-Redirect & SSRF Prevention

Visaguide never trusts client-supplied redirect targets:

1. **HTTPS & Public Host Validation (`assertSafeHttpsAffiliateUrl`):**
   - Rejects any URL without `https://` protocol (also enforced by PostgreSQL `CHECK` constraints).
   - Rejects embedded URL credentials (`username` / `password`).
   - Blocks loopback, link-local, RFC1918 private IPs, IPv6 unique-local/link-local addresses, `.localhost`, `.local`, `.internal`, and cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`).
   - Validates every link's hostname against the parent partner's `approvedDomains` allowlist (exact domain or subdomain match).
2. **Strict Request Validation:**
   - `POST /api/affiliate/click` uses `.strict()` Zod parsing and rejects arbitrary keys such as `targetUrl`.
   - `GET /api/affiliate/redirect/:id` explicitly inspects query parameters and returns HTTP `400` if any open-redirect parameter (`targetUrl`, `redirectUrl`, `redirect`, `url`, `next`, `to`) is present.

## 2. Single-Count Redirect Flow

To avoid double-counting clicks in the browser and eliminate `window.open`:
1. UI recommendation cards render a standard `<a href="/api/affiliate/redirect/:id?..." target="_blank" rel="noopener noreferrer">` element (where `:id` is the active `linkId` UUID or approved `partnerId`).
2. When the user clicks the link, the browser calls `GET /api/affiliate/redirect/:id`.
3. `PostgresCommercialRepository.resolveRedirectByTargetId`:
   - Verifies the partner is `approved`/`active` and `isActive === true`.
   - If `:id` is a `linkId`, verifies the link status is `active` and not past `expiresAt`, and verifies its associated campaign (if any) is `active` and within `[startsAt, endsAt]`.
   - Substitutes `{destinationCode}` using URL-encoded ISO code and injects server-generated `vg_click` (`vgclk_<24-hex>`) and `vg_dest` parameters via `resolveAffiliateRedirectUrl`.
   - Persists one `commercial_affiliate_clicks` row and emits an `affiliate.redirect_issued` audit log.
   - Issues `HTTP 302` (`res.redirect(302, resolvedRedirectUrl)`).

## 3. Campaign & Link Lifecycle States

- **Campaigns (`commercial_affiliate_campaigns`):** `draft`, `active`, `paused`, `archived` with optional `startsAt` / `endsAt` scheduling bounds.
- **Links (`commercial_affiliate_links`):** `active`, `paused`, `expired`, `revoked` with optional `expiresAt` timestamp. Expired, paused, or revoked links return `403` on click/redirect and are excluded from `GET /api/affiliate/recommendations`.
