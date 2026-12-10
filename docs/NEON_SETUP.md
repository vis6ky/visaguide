# Neon PostgreSQL Setup Guide

Neon provides serverless PostgreSQL with built-in PgBouncer connection pooling and standard TLS. Visaguide supports Neon via configuration only (`DATABASE_PROVIDER=neon`), with zero Neon-specific SDK dependencies.

---

## 1. Provisioning Requirements

- **Database:** Any Neon Free or paid PostgreSQL 15/16+ project.
- **Connection Strings Needed from Neon Console:**
  1. **Pooled connection string (`DATABASE_URL`):** Hostname includes `-pooler` (e.g. `ep-xxxx-pooler.<region>.aws.neon.tech`). Used by the running Node.js API.
  2. **Direct connection string (`DIRECT_URL`):** Unpooled hostname (without `-pooler`). Used exclusively by `drizzle-kit` for schema migrations and DDL operations.

---

## 2. Environment Configuration

```env
DATABASE_PROVIDER=neon

# Pooled endpoint for runtime API requests
DATABASE_URL=postgresql://neondb_owner:<password>@ep-example-123456-pooler.eu-central-1.aws.neon.tech/visaguide?sslmode=require

# Unpooled direct endpoint for Drizzle schema migrations
DIRECT_URL=postgresql://neondb_owner:<password>@ep-example-123456.eu-central-1.aws.neon.tech/visaguide?sslmode=require

DB_SSL=require
DB_POOL_MAX=10
```

### Automatic Safeguards for Neon
- Even if `?sslmode=require` is accidentally omitted from `DATABASE_URL`, `src/db/config.ts` enforces TLS (`{ rejectUnauthorized: true }`) whenever `DATABASE_PROVIDER=neon` or the hostname ends with `.neon.tech`.
- `src/db/drizzle.config.ts` automatically selects `DIRECT_URL` ahead of `DATABASE_URL` so schema migrations bypass PgBouncer transaction-pooling limitations.
- `GET /api/health/database` reports `pooledRuntimeEndpoint: true` and `hasDirectMigrationUrl: true` for verification without exposing credentials.

---

## 3. Applying Commercial Schema & Verifying

1. **Push Commercial Tables to Neon (Fresh Neon DB):**
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
   Or apply SQL directly using `DIRECT_URL`:
   ```bash
   psql "$DIRECT_URL" -f backend/db/migrations/0001_commercial_schema.sql
   ```
   > **Note on Schema Namespace:** Drizzle (`src/db/schema.ts`) creates the 13 `commercial_*` tables in the `public` schema, matching `POSTGRES_COMMERCIAL_REPOSITORY` and staging Cloud SQL. Use `drizzle-kit push` (or `drizzle-kit generate` + `migrate`) for full schema parity with `PostgresCommercialRepository`.

2. **Seed Subscription Plans & Verify:**
   When `COMMERCIAL_STAGING_ENABLED=true`, `PostgresCommercialRepository.seedSubscriptionPlans()` idempotently upserts `free`, `plus`, and `pro_traveller` in `commercial_subscription_plans`.

3. **Verify Health Endpoint:**
   ```bash
   curl -s http://127.0.0.1:3001/api/health/database
   ```
   Expected: `provider: "neon"`, `sslEnabled: true`, `hasDirectMigrationUrl: true`, `commercialTablesFound: 13`.
