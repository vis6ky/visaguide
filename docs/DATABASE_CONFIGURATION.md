# Visaguide Database Configuration Reference

Visaguide supports three PostgreSQL runtime modes selected via environment variables without altering application code:

- `DATABASE_PROVIDER=cloudsql` — Google Cloud SQL for PostgreSQL (current staging database)
- `DATABASE_PROVIDER=neon` — Neon serverless PostgreSQL (pooled runtime + direct migration URL)
- `DATABASE_PROVIDER=postgres` — Any standard PostgreSQL 14+ instance (RDS, Supabase, Railway, self-hosted, local Docker)

---

## 1. Configuration Resolution Priority

### Runtime Application Pool (`resolveDatabaseRuntimeConfig`)
1. **`DATABASE_URL`** — Always checked first across all providers.
2. **Provider-Specific Variables (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`)** — Used for `cloudsql` (or auto-detected Cloud SQL sockets) when `DATABASE_URL` is absent.
3. **Standard PostgreSQL Variables (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`)** — Fallback when neither `DATABASE_URL` nor active Cloud SQL variables apply.

### Schema Migrations (`resolveDatabaseMigrationConfig` in `src/db/drizzle.config.ts`)
1. **`DIRECT_URL`** — Preferred for migrations (required when runtime `DATABASE_URL` uses Neon PgBouncer `-pooler` or external connection poolers).
2. **`DATABASE_URL`** — Used if `DIRECT_URL` is not set.
3. **Cloud SQL Variables (`SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER` or `SQL_USER`, `SQL_ADMIN_PASSWORD` or `SQL_PASSWORD`)** — Used for `cloudsql` when URLs are absent.
4. **Standard PostgreSQL Variables (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`)** — Fallback.

---

## 2. Environment Variable Reference

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_PROVIDER` | Optional | Auto-detected | Must be `cloudsql`, `neon`, or `postgres`. Invalid values fail fast with `DatabaseConfigurationError`. |
| `DATABASE_URL` | Priority 1 | — | Full `postgresql://` or `postgres://` connection string for runtime queries. |
| `DIRECT_URL` | Recommended for Neon | — | Unpooled direct `postgresql://` connection string for `drizzle-kit` migrations. |
| `DB_HOST` | Fallback | — | PostgreSQL hostname, IP, or Unix domain socket path. |
| `DB_PORT` | Fallback | `5432` | TCP port (`1`–`65535`). Ignored on Unix sockets. |
| `DB_NAME` | Fallback | — | Target database name. |
| `DB_USER` | Fallback | — | Database username. |
| `DB_PASSWORD` | Fallback | — | Database password. Never commit to git or expose to frontend. |
| `DB_SSL` | Optional | Provider default | `disable` / `false`, `require` / `true` / `verify-full`, or `no-verify`. |
| `DB_POOL_MAX` | Optional | `5` (`cloudsql`) / `10` (others) | Maximum connections per `pg.Pool` (`1`–`100`). Tuned small (`5`) for Cloud SQL Starter Tier (`0.5 vCPU`, `2 GB RAM`). |
| `SQL_HOST` | Cloud SQL | — | Cloud SQL Unix socket path (`/app/cloudsql/...` or `/cloudsql/...`) or host. |
| `SQL_DB_NAME` | Cloud SQL | — | Cloud SQL database name. |
| `SQL_USER` | Cloud SQL | — | Cloud SQL runtime application user. |
| `SQL_PASSWORD` | Cloud SQL | — | Cloud SQL runtime password. |
| `SQL_ADMIN_USER` | Cloud SQL migrations | `SQL_USER` | Optional elevated admin user for Drizzle schema pushes. |
| `SQL_ADMIN_PASSWORD` | Cloud SQL migrations | `SQL_PASSWORD` | Optional elevated admin password for Drizzle schema pushes. |

---

## 3. SSL & Auto-Detection Rules

- **Auto-Detection (when `DATABASE_PROVIDER` is unset):**
  - `.neon.tech` in `DATABASE_URL` or `DIRECT_URL` -> `neon`
  - `/app/cloudsql/` or `/cloudsql/` in `SQL_HOST` (or complete `SQL_*` set) -> `cloudsql`
  - Otherwise -> `postgres`
- **SSL Resolution Precedence:**
  1. Explicit `DB_SSL` environment variable (overrides URL `sslmode` cleanly).
  2. `sslmode=` query parameter inside `DATABASE_URL` / `DIRECT_URL`.
  3. Safe defaults:
     - Unix domain sockets -> `ssl: false`
     - Neon (`DATABASE_PROVIDER=neon` or `*.neon.tech`) -> `ssl: { rejectUnauthorized: true }` (`require`)
     - `localhost` / `127.0.0.1` -> `ssl: false`

---

## 4. Health & Readiness Diagnostics

- **`GET /api/health`:** Includes a non-blocking `database` configuration summary (`configured`, `provider`, `source`, `transport`, `hostLabel`, `databaseName`, `sslEnabled`, `sslMode`, `poolMax`, `hasDirectMigrationUrl`, `pooledRuntimeEndpoint`) with zero DB queries executed.
- **`GET /api/health/database`:** Runs `SELECT 1` and counts `public.commercial_*` tables, returning HTTP `200` (`healthy` or `unconfigured`) or HTTP `503` (`unreachable`). Passwords, raw URLs, usernames, and Cloud SQL socket paths are strictly masked/omitted.
