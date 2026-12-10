# Migrating Commercial Data Between PostgreSQL Providers

Because Visaguide isolates all commercial tables (`public.commercial_*`) behind standard Drizzle ORM schemas (`src/db/schema.ts`), moving between **Google Cloud SQL**, **Neon**, and **standard PostgreSQL** requires zero code changes.

> **Important:** Core visa eligibility datasets (`backend/data/rules/**`, governance state, and source monitoring manifests) live independently of PostgreSQL and do **not** require migration when changing PostgreSQL providers.

---

## 1. Pre-Migration Checklist

1. Confirm target database is PostgreSQL 14+ and empty (or dedicated to Visaguide commercial tables).
2. Verify `DIRECT_URL` (for Neon) or target admin credentials are configured for schema creation.
3. Put staging/target commercial endpoints into maintenance or pause Stripe webhook delivery retries briefly during cutover so no events arrive mid-copy.
4. Take a verified logical backup from the source database first.

---

## 2. Option A — Application-Level Verified Snapshot (`commercial-backup-restore.ts`)

Recommended for small/staging datasets where row-level SHA-256 checksum verification is desired:

1. **Export from Source (e.g. Cloud SQL):**
   ```bash
   npm --prefix backend run backup:commercial -- backup ./commercial-snapshot.json
   ```
   Confirm the printed `checksum=<sha256>` and row counts.

2. **Prepare Schema on Target (e.g. Neon or Standard PostgreSQL):**
   Update environment variables (`DATABASE_PROVIDER`, `DATABASE_URL`, `DIRECT_URL`), then push schema:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```

3. **Restore into Target & Verify Checksum:**
   ```bash
   npm --prefix backend run backup:commercial -- restore ./commercial-snapshot.json
   ```

---

## 3. Option B — PostgreSQL Native `pg_dump` / `pg_restore` (Recommended for Larger Datasets)

1. **Dump `public.commercial_*` Tables from Source:**
   ```bash
   pg_dump "$SOURCE_DIRECT_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --table='public.commercial_*' \
     --file=visaguide_commercial.dump
   ```

2. **Restore into Target PostgreSQL:**
   ```bash
   pg_restore "$TARGET_DIRECT_URL" \
     --no-owner \
     --no-privileges \
     --clean \
     --if-exists \
     visaguide_commercial.dump
   ```

---

## 4. Cutover & Post-Migration Verification

1. Switch backend environment variables (`DATABASE_PROVIDER`, `DATABASE_URL`, `DIRECT_URL`, `DB_SSL`, `DB_POOL_MAX`) to the target provider and restart the backend process.
2. Probe readiness:
   ```bash
   curl -s http://127.0.0.1:3001/api/health/database
   ```
   Confirm `status: "healthy"`, expected `provider`, `reachable: true`, and `commercialTablesFound: 13`.
3. Verify `commercial_subscription_plans` (`free`, `plus`, `pro_traveller`) and Stripe test-mode webhook replay protection (`commercial_payment_webhook_events`) before resuming traffic.
4. Keep the source database intact as a rollback snapshot until target traffic is verified.
