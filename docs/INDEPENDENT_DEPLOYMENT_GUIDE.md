# Independent Deployment Guide

Visaguide is designed so the static frontend (`https://visaguide.vis6ky.com`) and the Node.js API server (`https://api.visaguide.vis6ky.com`) deploy completely independently.

---

## 1. Backend Deployment (`https://api.visaguide.vis6ky.com`)

**Target Runtime:** Any Node.js 22 hosting platform (VPS/Docker/Render/Railway/Fly.io/systemd behind Nginx or Cloudflare).

### Build & Start Commands

Run from repository root (or inside `shared/types` and `backend` using a Node.js 22 environment):

```bash
npm --prefix shared/types ci
npm --prefix shared/types run build
npm --prefix backend ci
npm --prefix backend run build
```

Start the compiled server:

```bash
NODE_ENV=production npm --prefix backend start
# Executes: node dist/server.js
```

### Required Production Environment Variables

Configure these environment variables on your Node.js host (see `backend/.env.example`):

```env
NODE_ENV=production
PORT=3001
TRUST_PROXY=true
CORS_ALLOWED_ORIGINS=https://visaguide.vis6ky.com
VISA_ADMIN_TOKEN=<strong-random-passcode-min-16-chars>
VISA_MONITOR_INTERVAL_MS=900000
VISA_DISABLE_SCHEDULER=false
```

### Persistent Storage Recommendations

Mount a persistent volume for mutable governance state if your host uses ephemeral containers:

```env
VISA_GOVERNANCE_DB_PATH=/var/lib/visaguide/db/visa-governance.json
VISA_AUTH_DB_PATH=/var/lib/visaguide/db/admin-auth.json
```

If omitted, the backend stores state under `backend/data/db/` relative to the `backend` package root.

### Post-Deploy Backend Verification

```bash
curl -fsS https://api.visaguide.vis6ky.com/api/health
curl -fsS https://api.visaguide.vis6ky.com/api/destinations | head -c 300
```

Verify that `https://api.visaguide.vis6ky.com/` (root path) returns `404` and unauthenticated `GET https://api.visaguide.vis6ky.com/api/admin/governance` returns `401`.

---

## 2. Frontend Deployment (`https://visaguide.vis6ky.com` on Hostinger Single)

**Target Hosting:** Hostinger Single static hosting (`public_html/visaguide/`).

### Manual Build Steps

```bash
npm --prefix shared/types ci
npm --prefix shared/types run build
npm --prefix frontend ci
VITE_API_BASE_URL=https://api.visaguide.vis6ky.com npm --prefix frontend run build
```

Upload the contents of `frontend/dist/` ONLY to `/public_html/visaguide/`.

### Automated CI/CD (GitHub Actions)

`.github/workflows/deploy.yml` runs automatically on pushes to `main`:
1. Installs and builds `shared/types`.
2. Installs, lints, and runs all tests for both `backend` and `frontend`.
3. Builds `frontend` with `VITE_API_BASE_URL=https://api.visaguide.vis6ky.com` (overrideable via GitHub repository variable `vars.VITE_API_BASE_URL`).
4. Verifies `frontend/dist/` contains `index.html` and the 3 static geospatial JSONs while containing zero rule bundles, secrets, `127.0.0.1`, or `localhost` URLs.
5. Mirrors `./frontend/dist/` to `/public_html/visaguide/` via `lftp` using `secrets.FTP_SERVER`, `secrets.FTP_USERNAME`, and `secrets.FTP_PASSWORD`.

### Hostinger `.htaccess` SPA Note

Because Visaguide renders client-side without multi-path URL routing (`/` serves `index.html` cleanly), standard Hostinger static hosting serves `index.html`, `/assets/*`, and `/data/*.json` directly with zero Node.js server required on Hostinger.
