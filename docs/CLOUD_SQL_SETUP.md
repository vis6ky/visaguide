# Google Cloud SQL Setup Guide

## 1. Current Staging Configuration (Preserved)

Visaguide Commercial Phase 1 staging runs on Google Cloud SQL for PostgreSQL **18** (Developer Edition Starter Tier: `0.5 vCPU`, `2 GB RAM`, `1 GB storage`, automatic scale-to-zero, max 2 apps):
- **GCP Project:** `adroit-banner-jsjh2`
- **Region:** `europe-west3`
- **Instance:** `ai-studio-56547773`
- **Database:** `cloud_sql_development_database`
- **Transport:** Managed Unix domain socket (`/app/cloudsql/adroit-banner-jsjh2:europe-west3:ai-studio-56547773`)
- **Pool Tuning:** Defaults to `DB_POOL_MAX=5` and `15s` idle timeout when `DATABASE_PROVIDER=cloudsql` to fit `0.5 vCPU / 2 GB RAM` and automatic scale-to-zero.
- **Schema Status:** All 13 `public.commercial_*` tables deployed and verified; 3 subscription plans seeded (`free`, `plus`, `pro_traveller`).

---

## 2. Deployment & Connection Options

### Option A: Managed Cloud SQL Unix Socket (Current Staging / Cloud Run / App Engine)
Set `DATABASE_PROVIDER=cloudsql` (or omit to auto-detect from `SQL_HOST`):

```env
DATABASE_PROVIDER=cloudsql
SQL_HOST=/cloudsql/PROJECT_ID:REGION:INSTANCE_ID
SQL_DB_NAME=cloud_sql_development_database
SQL_USER=visaguide_app
SQL_PASSWORD=<secret>
SQL_ADMIN_USER=postgres
SQL_ADMIN_PASSWORD=<secret>
DB_POOL_MAX=5
```

Alternatively, pass a socket `DATABASE_URL`:
```env
DATABASE_PROVIDER=cloudsql
DATABASE_URL=postgresql://visaguide_app:<secret>@localhost/cloud_sql_development_database?host=/cloudsql/PROJECT_ID:REGION:INSTANCE_ID
```

### Option B: Cloud SQL Auth Proxy (TCP Sidecar / External Host)
When running the Cloud SQL Auth Proxy locally or in Kubernetes (`cloud-sql-proxy PROJECT_ID:REGION:INSTANCE_ID --port=5432`):

```env
DATABASE_PROVIDER=cloudsql
DATABASE_URL=postgresql://visaguide_app:<secret>@127.0.0.1:5432/cloud_sql_development_database?sslmode=disable
DB_POOL_MAX=10
```

> **Optional Connector Note:** Applications deployed directly without a Cloud SQL proxy socket can alternatively mount Cloud SQL Auth Proxy as a sidecar or wrap `@google-cloud/cloud-sql-connector` if Cloud SQL IAM authentication is desired. The current codebase requires no GCP IAM assumptions or extra vendor SDK packages.

---

## 3. Running Schema Migrations & Verifying Readiness

1. **Push / Diff Schema (Never re-run destructively against existing staging data):**
   ```bash
   npx drizzle-kit check --config=src/db/drizzle.config.ts
   ```
   (For a fresh Cloud SQL instance only: `npx drizzle-kit push --config=src/db/drizzle.config.ts`.)

2. **Verify Runtime Health Endpoint:**
   ```bash
   curl -s http://127.0.0.1:3001/api/health/database
   ```
   Expected response (`status: "healthy"`, `provider: "cloudsql"`, `transport: "unix_socket"`, `commercialTablesFound: 13`, with zero credentials or socket IDs exposed).

3. **Backup & Restore Verification:**
   ```bash
   npm --prefix backend run backup:commercial -- backup ./tmp-commercial-backup.json
   npm --prefix backend run backup:commercial -- restore ./tmp-commercial-backup.json
   ```
