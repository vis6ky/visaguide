# Commercial Security Test Report

**Date:** 2026-12-10  
**Scope:** End-to-end verification of Phase 1 staging security controls across HTTP routes, PostgreSQL constraints, Stripe webhooks, and B2B API keys.

---

## 1. Security Control Test Matrix

| Security Control | Verification Method | Verified Outcome | Status |
| :--- | :--- | :--- | :---: |
| **Raw-Body Stripe Webhook Validation** | `express.raw` mounted at `/api/billing/webhooks` before `express.json`; tampered & forged headers sent over HTTP | Invalid `Stripe-Signature` rejected with HTTP `401`; zero DB mutation; audit logged | **PASS** |
| **Webhook Replay & Duplicate Protection** | Official timestamp tolerance (`300s`) + duplicate `event.id` replayed against live PostgreSQL | Duplicate event ignored idempotently (`duplicate: true`) via unique index `uq_commercial_webhook_provider_event` | **PASS** |
| **Live Stripe Key / Event Block** | `assertStripeTestModeKey('sk_live_...')` + `livemode: true` webhook check | Throws `StripeLiveModeForbiddenError`; rejects live webhook payloads in staging | **PASS** |
| **Cross-User Access Protection (IDOR)** | User Bob calls `GET /api/account/trips/:tripId` and B2B key/client queries on Alice's resources | Ownership predicate rejects cross-tenant reads/deletes with HTTP `403` | **PASS** |
| **Sensitive PII Prohibition** | Direct SQL insert of `passportNumber` + API submission of `passportScan` | Blocked at both Zod/app guard (`400`) and PostgreSQL `CHECK` constraint (`chk_traveller_profiles_no_sensitive_pii`) | **PASS** |
| **API Key Hashing, Rotation & Revocation** | `vg_live_*` key issued, inspected in Postgres `b2b_api_keys`, rotated, and revoked | Plain-text secret never stored (`HMAC-SHA256` hash + prefix only); rotated & revoked keys immediately return `401` | **PASS** |
| **Rate Limits & Monthly Quotas** | Burst & monthly caps tested on `/api/v1/eligibility/evaluate` & `/api/v1/destinations` | Excess calls rejected with `429`, `0` billed units, `X-Quota-Remaining` header accurate | **PASS** |
| **Admin Endpoint Isolation** | Requests to `/api/admin/governance` carrying `X-API-Key` or `Bearer vg_usr_...` / `Bearer vg_live_...` | Blocked immediately by middleware in `backend/src/app.ts` with HTTP `403` | **PASS** |
| **Open-Redirect Protection** | Checkout & portal URLs pointing to `https://evil.example.com` | Rejected with HTTP `403` against `CORS_ALLOWED_ORIGINS` allowlist | **PASS** |
| **Dependency & Bundle Hygiene** | `npm --prefix backend audit --omit=dev` + frontend build isolation check | `0` production dependency vulnerabilities; zero secrets or SQL credentials in `frontend/dist` | **PASS** |
