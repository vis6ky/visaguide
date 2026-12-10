# Commercial Platform Architecture (Phase 0 Blueprint)

**Date:** 2026-12-10  
**Scope:** Hybrid Commercial Platform Architecture preserving existing Visaguide 3-layer eligibility engines, governance, source monitoring, and independent deployment (`https://visaguide.vis6ky.com` / `https://api.visaguide.vis6ky.com`).

---

## 1. Architectural Principles & Strict Boundaries

1. **Zero Eligibility Engine Interference:** `PassportEligibilityEngine`, `ResidenceEligibilityEngine`, `ThirdCountryVisaEligibilityEngine`, `CombinedEligibilityResolver`, and `ServerEligibilityService` remain completely isolated from billing, subscription tiers, and affiliate partners. Commercial inputs never enter eligibility calculation.
2. **Governance & Monitoring Preservation:** `VisaGovernanceStore` (`backend/data/db/visa-governance.json` & `admin-auth.json`) and the 15-minute `scheduler.ts` / `ssrfGuard.ts` pipeline continue uninterrupted for rule curation and provenance tracking.
3. **Database Separation:** Commercial SaaS tables live exclusively inside a dedicated PostgreSQL schema (`commercial.*`), never mixing with `backend/data/rules/**` JSON rule bundles.
4. **Independent Frontend / Backend Deployment:** Frontend remains a static React 19 + Vite 8 SPA on Hostinger (`https://visaguide.vis6ky.com`) containing zero secrets, zero payment signing keys, and zero local eligibility bundles. All authenticated account, billing, affiliate redirect, and B2B operations flow through `https://api.visaguide.vis6ky.com`.

---

## 2. Commercial Module Decomposition

### 2.1 Phase 0 Implemented Foundation (Isolated, Non-Breaking)
- **`shared/types/src/commercial.ts`**: Compile-time TypeScript contracts for accounts, profiles, saved trips, entitlements (`SUBSCRIPTION_PLAN_CATALOG`), webhooks, affiliate partners/clicks, B2B API keys/metering, and commercial audit logs.
- **`backend/db/migrations/0001_commercial_schema.sql`**: Complete idempotent PostgreSQL DDL migration defining 13 isolated `commercial.*` tables, PII-prohibition `CHECK` constraints, uniqueness constraints for idempotent webhooks, and indexes.
- **`backend/src/commercial/commercialStore.ts`**: Pure TypeScript reference implementation (`CommercialFoundationStore`) enforcing PII rejection, cross-user ownership checks, server-side entitlement resolution, HMAC-SHA256 webhook verification + deduplication, server-side affiliate URL resolution, hashed B2B key lifecycle (`vg_live_*`), admin-route scope denial, and quota/rate-limit metering.

### 2.2 Planned Phase 1+ Modules & Exact Files to Modify Upon Approval
> **Approval Gate:** None of the production files below have been altered in Phase 0. Live billing, PostgreSQL provisioning, and UI surfacing await explicit stakeholder approval.

| Module | Exact Files to Create / Modify in Phase 1+ | Responsibility |
| :--- | :--- | :--- |
| **DB Client & Migrations** | `backend/src/db/postgresClient.ts` (new), `backend/package.json` (`pg` driver) | Connection pool, parameterized queries, migration runner for `0001_commercial_schema.sql` |
| **User Accounts & Trips** | `backend/src/routes/accountRoutes.ts` (new), `backend/src/middleware/userAuth.ts` (new) | Registration, login, JWT/session token handling, saved profiles/trips CRUD, GDPR export & delete |
| **Billing & Webhooks** | `backend/src/routes/billingRoutes.ts` (new), `backend/src/app.ts` (mount `express.raw` on `/api/billing/webhooks/*` *before* `express.json`) | Checkout session creation, subscription portal links, timing-safe HMAC webhook verification |
| **Entitlements & Notifications** | `backend/src/commercial/notificationDispatcher.ts` (new) | Links approved `VisaGovernanceStore` rule updates to opted-in Plus/Pro user saved trips |
| **Affiliates** | `backend/src/routes/affiliateRoutes.ts` (new) | Serves approved offers (`GET /api/affiliates/offers`) and open-redirect-safe `POST /api/affiliates/click` |
| **B2B Versioned API** | `backend/src/routes/b2bRoutes.ts` (new), `backend/src/middleware/apiKeyAuth.ts` (new) | Exposes `/api/v1/eligibility/evaluate` & `/api/v1/destinations`, validates `X-API-Key`, meters usage |
| **Frontend Account / Pricing / Disclosure UI** | `frontend/src/components/PricingModal.tsx` (new), `frontend/src/components/SavedTripsPanel.tsx` (new), `frontend/src/components/CountryDetailPanel.tsx` (optional neutral affiliate card), `frontend/src/services/apiClient.ts` | Account sign-in, saved trips, plan upgrade flow, clearly labelled disclosures — **no map paywall** |

---

## 3. Risks, Dependencies, and Pre-Approval Checklist

| Risk / Dependency | Mitigation |
| :--- | :--- |
| **Global `express.json()` breaking webhook HMAC** | Mount `express.raw({ type: 'application/json' })` strictly before `express.json()` on `/api/billing/webhooks/*` in `backend/src/app.ts`. |
| **Multi-instance rate limit & session drift** | Move `IpRateLimiter` / B2B per-minute counters to Redis or PostgreSQL UNLOGGED/atomic upsert tables before scaling beyond 1 backend replica; persist user sessions in Postgres. |
| **External Paid Dependencies** | Managed PostgreSQL (Cloud SQL / Neon / RDS), Stripe or Paddle merchant account, and transactional email provider (Postmark / Resend / SES). None are provisioned or purchased automatically in Phase 0. |
| **Privacy Over-Collection** | Enforce `assertNoSensitivePii` at API Zod layer and DB `CHECK` constraint level so passport numbers, DOBs, and scans are rejected unconditionally. |
