# Commercial Deployment Guide

**Deployment Topology:** Preserves independent frontend static hosting (`https://visaguide.vis6ky.com` on Hostinger) and independent backend Node.js 22 hosting (`https://api.visaguide.vis6ky.com`), adding PostgreSQL for commercial persistence when Phase 1 is approved.

---

## 1. Zero-Change Phase 0 Compatibility

- In **Phase 0**, no new runtime services, paid databases, or payment gateways are active.
- Existing CI/CD (`.github/workflows/deploy.yml`) continues building `@visaguide/shared-types`, verifying backend + frontend test suites on Node 22, scanning `frontend/dist` for forbidden secrets/rules/localhost URLs, and deploying `frontend/dist` to Hostinger.

---

## 2. Phase 1 Rollout Architecture (Upon Approval)

1. **Managed PostgreSQL Provisioning:**
   - Provision PostgreSQL 15+ (e.g., Cloud SQL Developer / managed Postgres).
   - Apply `backend/db/migrations/0001_commercial_schema.sql` to create the isolated `commercial` schema.
   - Do **not** migrate or remove `backend/data/rules/**` or `backend/data/db/visa-governance.json`.
2. **Backend (`https://api.visaguide.vis6ky.com`) Configuration:**
   - Set `TRUST_PROXY=true` if deployed behind Cloudflare/Nginx/load balancer so per-IP and B2B rate limiters resolve the real client IP accurately.
   - Configure raw-body webhook secret (`STRIPE_WEBHOOK_SECRET` / `PADDLE_WEBHOOK_SECRET`), `B2B_API_KEY_PEPPER`, `DATABASE_URL`, and `SESSION_TOKEN_SECRET`.
   - Mount `/api/billing/webhooks/*` with `express.raw({ type: 'application/json' })` *before* global `express.json()`.
   - Verify `CORS_ALLOWED_ORIGINS=https://visaguide.vis6ky.com`.
3. **Frontend (`https://visaguide.vis6ky.com`) Static Build:**
   - Set `VITE_API_BASE_URL=https://api.visaguide.vis6ky.com`.
   - Optional future public publishable key (`VITE_STRIPE_PUBLISHABLE_KEY` if embedded checkout is used, or zero keys needed if backend-redirected Checkout URLs are used). **Never** add secret keys, webhook secrets, or `DATABASE_URL` to `frontend/`.
4. **Feature Flag Staging & Verification:**
   - Deploy with `COMMERCIAL_FEATURES_ENABLED=false` -> verify `/api/health` and core eligibility map -> flip `COMMERCIAL_FEATURES_ENABLED=true` -> test payment webhooks in provider sandbox/test mode before enabling live charges.
