# Environment Configuration Reference

Frontend and backend configuration are strictly isolated. Never expose backend environment variables in `frontend/.env` or `VITE_*` variables.

---

## Frontend Environment Variables (`frontend/.env.example`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | **Yes in production** | Unset (uses `/api` relative path) | Origin of the standalone Visaguide backend API without trailing slash (e.g. `https://api.visaguide.vis6ky.com`). |
| `VITE_DEV_PROXY_TARGET` | Dev only | `http://127.0.0.1:3001` | Vite dev-server `/api` proxy target when `VITE_API_BASE_URL` is unset. |
| `PORT` | Dev only | `3000` | Port for local `vite` dev server. |
| `DISABLE_HMR` | Dev only | `false` | Set `"true"` in environments where WebSocket HMR is disabled. |

**Security Rule:** Only `VITE_*` variables are bundled into browser JavaScript by Vite. Never place `VISA_ADMIN_TOKEN`, `VISA_BOOTSTRAP_SECRET`, or private API keys in `VITE_*` variables.

---

## Backend Environment Variables (`backend/.env.example`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | Recommended | `3001` | TCP port the Express server binds on `0.0.0.0`. |
| `NODE_ENV` | **Yes in production** | `development` | Set `production` to enforce strict CORS defaults, disable public first-run admin claiming, and enforce proxy/lockdown guards. |
| `CORS_ALLOWED_ORIGINS` | Recommended | `https://visaguide.vis6ky.com` (prod), `http://localhost:3000,http://127.0.0.1:3000` (dev) | Comma-separated exact origins allowed by CORS. Wildcard `*` is forbidden. |
| `TRUST_PROXY` | Behind reverse proxy | `false` | Set `"true"` behind Nginx/Cloudflare/load balancers so `req.ip` rate limiters read `X-Forwarded-For` accurately. |
| `VISA_ADMIN_TOKEN` | **Yes in production** | Unset | Server-side administrator bearer credential protecting `/api/admin/*` routes. Minimum 8 characters recommended (16+ in production). |
| `VISA_BOOTSTRAP_SECRET` | Optional | Unset | Optional one-time secret allowing first-run `/api/admin/auth/claim` in production when `VISA_ADMIN_TOKEN` is unset. |
| `VISA_MONITOR_INTERVAL_MS` | Optional | `900000` | Background official source monitoring batch interval in ms (`900000` = 15 minutes). |
| `VISA_DISABLE_SCHEDULER` | Optional | `false` | Set `"true"` to disable the in-process timer (e.g. when triggering `npm --prefix backend run verify:sources` via external cron). |
| `VISA_DATA_DIR` | Optional | `backend/data` | Override root path for rule datasets and catalog files. |
| `VISA_GOVERNANCE_DB_PATH` | Optional | `backend/data/db/visa-governance.json` | Override file path for persistent governance manifest, overrides, and audit history. |
| `VISA_AUTH_DB_PATH` | Optional | `backend/data/db/admin-auth.json` | Override file path for salted scrypt administrator passcode hash (when claimed dynamically). |

---

## Root Local Development (`dev.mjs` / `.env.example`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | Frontend Vite port launched by `npm run dev`. |
| `BACKEND_PORT` | `3001` | Backend Express port launched by `npm run dev`. |
| `VITE_DEV_PROXY_TARGET` | `http://127.0.0.1:3001` | Proxy target wired between frontend `:3000` and backend `:3001`. |
