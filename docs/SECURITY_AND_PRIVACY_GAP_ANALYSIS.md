# Security and Privacy Gap Analysis

**Date:** 2026-12-10  
**Scope:** Existing Visaguide codebase vs. Commercial SaaS, Payment Processing, Affiliate Tracking, and B2B API Security Requirements.

---

## 1. Existing Security Baseline (Verified in Source)

The current platform enforces strong baseline security for its governance and public evaluation layer:
- **Admin Auth (`governanceStore.ts`):** `scrypt` salted password hashing (`16`-byte random salt, constant-time `crypto.timingSafeEqual` comparisons), production claiming lockdown (`NODE_ENV=production` disables public claim without `VISA_BOOTSTRAP_SECRET`), and session logout revocation.
- **Rate Limiting (`authRateLimiter.ts`, `rateLimiter.ts`):** IP + identity exponential backoff lockouts on `/api/admin/auth/login`; `20 req/min` IP limiter on `POST /api/visa/refresh`.
- **SSRF Protection (`ssrfGuard.ts`):** HTTPS-only, DNS resolution + private IPv4/IPv6 CIDR rejection, pinned socket IP, redirect host validation, 2 MB response size cap, 5s timeout.
- **HTTP Hardening (`cors.ts`, `securityHeaders.ts`, `app.ts`):** Exact origin allowlist (no wildcard `*` in production), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control: no-store` on `/api/admin`, `256kb` JSON body limit, generic `500` error masking.

---

## 2. Commercial Security & Privacy Gaps

| Category | Current Gap | Commercial Risk | Required Mitigation (Designed in Phase 0) |
| :--- | :--- | :--- | :--- |
| **Raw Body Capture for Webhooks** | `express.json({ limit: '256kb' })` parses all routes globally without preserving `rawBody` buffer | Payment provider HMAC signatures (Stripe-Signature / Paddle) cannot be verified reliably over re-serialized JSON | Mount `express.raw({ type: 'application/json' })` specifically before `express.json()` on `/api/billing/webhooks/*` |
| **Multi-User Auth & Role Separation** | Only `admin` session tokens exist in-memory `Map` | No isolation between traveller accounts, B2B customers, and platform admins; server restart invalidates sessions | Distinct `user` / `b2b` / `admin` scopes; persisted session/refresh records in PostgreSQL; strict role middleware |
| **IDOR & Cross-User Access** | No per-user resources exist yet | Without scoped SQL predicates (`WHERE id = $1 AND user_id = $2`), a user could read or mutate another user's saved trips or API keys | Enforce server-derived `req.auth.userId` on every query; return `404` or `403` on ownership mismatch; never trust `userId` in request bodies |
| **Entitlement Trust Boundary** | N/A (currently no tiers) | Trusting frontend flags (e.g., `plan: 'pro'`) allows trivial client-side paywall bypass | Compute entitlements server-side exclusively from `subscriptions` table status & `current_period_end` |
| **API Key Storage & Abuse** | No API keys; `/api/eligibility/evaluate` is globally unthrottled | Plain-text API key storage compromises all B2B credentials on DB leak; unbounded evaluation requests risk DoS | Store only `key_prefix`, random salt/HMAC-SHA256 `key_hash`; show secret once on creation; enforce per-key token bucket + monthly quota |
| **Admin Isolation from B2B Keys** | `/api/admin/*` checks `requireAdmin` | Risk of future RBAC misconfiguration letting B2B keys reach governance routes | Explicitly reject `X-API-Key` / `vg_live_` tokens on `/api/admin/*`, `/api/account/*`, and `/api/billing/*` |
| **Affiliate Open Redirects / Phishing** | None yet | Unvalidated `targetUrl` query params on click endpoints create open redirect vulnerabilities | Resolve destination URL strictly server-side from `affiliate_partners` DB record by `partnerId`; never redirect to client-supplied URLs |
| **PII Minimization & GDPR Rights** | No user PII collected today | Collecting unnecessary passport numbers/scans or lacking deletion/export creates major compliance liability | Explicitly forbid passport number/scan fields in Zod schemas & DB DDL; provide `POST /api/account/export` and `DELETE /api/account` |
| **Trust Proxy & Rate Limiter Keying** | `IpRateLimiter` uses `Map` in-memory per process | Multi-instance scaling splits rate limit buckets; `TRUST_PROXY` unset causes all traffic behind reverse proxy to share `127.0.0.1` bucket | Require `TRUST_PROXY=true` behind reverse proxy; plan Redis / Postgres-backed shared rate-limit store for horizontal scaling |
| **Audit Logging for Commercial Events** | Only rule changes are audited | Billing disputes, key revocations, and deletions lack forensic accountability | Append-only `commercial_audit_logs` table recording actor, action, target, IP hash, and metadata |
