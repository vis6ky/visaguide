# Environment Variables Reference (Phase 1 Staging Updated)

**Security Rule:** Variables marked **Backend Only (Secret)** must **NEVER** be prefixed with `VITE_`, committed to Git, or bundled into `frontend/dist`.

---

## 1. Existing Core Platform Variables (Active)

| Variable | Scope | Example / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | Backend | `3001` | Node HTTP bind port |
| `NODE_ENV` | Backend | `production` / `development` | Enables strict CORS allowlist & production security locks |
| `CORS_ALLOWED_ORIGINS` | Backend | `https://visaguide.vis6ky.com` | Exact allowed frontend origins & Stripe redirect origin allowlist |
| `TRUST_PROXY` | Backend | `true` | Required behind reverse proxies so rate limiters read real client IP |
| `VISA_ADMIN_TOKEN` | Backend (Secret) | `<random-hex>` | Operator governance token for `/api/admin/*` |
| `VISA_BOOTSTRAP_SECRET` | Backend (Secret) | `<optional-hex>` | One-time secret for initial admin claim in production |
| `VISA_MONITOR_INTERVAL_MS` | Backend | `900000` | Official source monitoring cadence (15 min) |
| `VISA_DISABLE_SCHEDULER` | Backend | `false` | Disables background monitor scheduler in serverless/test runs |
| `VITE_API_BASE_URL` | Frontend (Public) | `https://api.visaguide.vis6ky.com` | Target API origin compiled into Vite static bundle |

---

## 2. Cloud SQL Staging Database & Auth Variables (Phase 1 Active)

| Variable | Scope | Secret? | Purpose |
| :--- | :--- | :--- | :--- |
| `SQL_HOST` | Backend / Drizzle | No | Cloud SQL Unix socket path (`/app/cloudsql/adroit-banner-jsjh2:europe-west3:ai-studio-56547773`) |
| `SQL_DB_NAME` | Backend / Drizzle | No | Provisioned database (`cloud_sql_development_database` in staging) |
| `SQL_USER` | Backend Runtime | No | Least-privilege data read/write PostgreSQL role |
| `SQL_PASSWORD` | Backend Only | **YES** | Password for `SQL_USER` |
| `SQL_ADMIN_USER` | Migration CLI Only | No | Admin role used exclusively by `src/db/drizzle.config.ts` (`UpdateSchema`) |
| `SQL_ADMIN_PASSWORD` | Migration CLI Only | **YES** | Admin password used exclusively during schema pushes |
| `firebase-applet-config.json` | Backend / Auth | Public Web Config | Non-secret Firebase project identifiers (`adroit-banner-jsjh2`) used by `firebase-admin` ID token verification |

---

## 3. Commercial Staging & Stripe Test-Mode Variables (Phase 1)

| Variable | Scope | Secret? | Purpose |
| :--- | :--- | :--- | :--- |
| `COMMERCIAL_STAGING_ENABLED` | Backend | No | Feature flag (`false` by default in production; `true` in staging) controlling commercial route mounting |
| `B2B_API_KEY_PEPPER` | Backend Only | **YES** | 256-bit HMAC pepper for hashing `vg_live_*` B2B API keys (`backend/.env.example`) |
| `STRIPE_SECRET_KEY` | Backend Only | **YES** | **Test-mode only (`sk_test_*`)**; `sk_live_*` is explicitly rejected (`StripeLiveModeForbiddenError`) |
| `STRIPE_WEBHOOK_SECRET` | Backend Only | **YES** | Stripe webhook endpoint signing secret (`whsec_...`) verified over raw HTTP buffer |
| `STRIPE_TEST_PRICE_PLUS` | Backend | No | Optional Stripe Test Mode recurring price ID for Plus (`$4.99/mo`) |
| `STRIPE_TEST_PRICE_PRO` | Backend | No | Optional Stripe Test Mode recurring price ID for Pro Traveller (`$9.99/mo`) |
| `SESSION_TOKEN_SECRET` | Backend Only | **YES** | Server-side HMAC key for `vg_usr_*` staging sessions (auto-falls back to in-memory `crypto.randomBytes(32)`) |
