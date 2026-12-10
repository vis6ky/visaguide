# Visaguide Commercial Database Architecture (Phase 1A)

## 1. Initial Phase 1A Repository Audit Findings

Before modifying the database integration, a full repository audit was performed across `src/db/`, `backend/src/commercial/`, `backend/src/routes/`, `backend/scripts/`, `backend/db/migrations/`, and `.env.example` templates.

### What Was Already Implemented & Reusable
- **Portable Drizzle Schema (`src/db/schema.ts`):** All 13 commercial tables (`commercial_users`, `commercial_traveller_profiles`, `commercial_saved_trips`, `commercial_subscription_plans`, `commercial_user_subscriptions`, `commercial_affiliate_partners`, `commercial_affiliate_clicks`, `commercial_notification_preferences`, `commercial_b2b_clients`, `commercial_b2b_api_keys`, `commercial_b2b_usage_logs`, `commercial_payment_webhook_events`, `commercial_audit_logs`) use standard `drizzle-orm/pg-core` types, constraints, and indexes with zero Cloud SQL-specific SQL extensions or vendor lock-in.
- **Portable Repository & Billing Services (`backend/src/commercial/`):** `PostgresCommercialRepository` (`postgresCommercialRepository.ts`) and `StripeTestModeBillingService` (`stripeBillingService.ts`) exclusively rely on Drizzle ORM queries and transaction callbacks, requiring zero vendor-specific business logic changes.
- **SQL Reference DDL (`backend/db/migrations/0001_commercial_schema.sql`):** Standard PostgreSQL DDL matching the commercial domain model.

### What Was Missing / Tightly Coupled
1. **Cloud SQL-Only Runtime Pool (`src/db/index.ts`):** Previously read only `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` with a fixed pool size (`max: 10`) and no `DATABASE_PROVIDER`, `DATABASE_URL`, `DIRECT_URL`, `DB_*`, or SSL option handling.
2. **Cloud SQL-Only Drizzle Config (`src/db/drizzle.config.ts`):** Previously threw immediately if `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, or `SQL_ADMIN_PASSWORD` were missing, blocking `drizzle-kit` usage against Neon (`DIRECT_URL`) or standard PostgreSQL (`DATABASE_URL` / `DB_*`).
3. **Database Diagnostics:** `/api/health` reported only visa governance/monitoring metadata and lacked sanitized database readiness/provider diagnostics.
4. **Backup CLI Gate (`backend/scripts/commercial-backup-restore.ts`):** Previously gated strictly on `SQL_*` environment variables.

### Necessary Changes Implemented
- Created centralized configuration resolver (`src/db/config.ts`).
- Refactored `src/db/index.ts` to build lazy `pg.Pool` instances using `resolveDatabaseRuntimeConfig()` and added `checkDatabaseHealth()`.
- Refactored `src/db/drizzle.config.ts` to use `resolveDatabaseMigrationConfig()`.
- Updated `backend/scripts/commercial-backup-restore.ts` to use `hasDatabaseConfig()`.
- Extended `backend/src/routes/healthRoutes.ts` with sanitized database summary on `GET /api/health` and live probe on `GET /api/health/database`.

---

## 2. Domain Isolation Guarantee

| Domain | Storage Mechanism | Touchpoints |
| --- | --- | --- |
| **Eligibility Engines & Visa Rules** | Immutable JSON rule datasets (`backend/data/**`) + `VisaGovernanceStore` | Unchanged; zero dependency on PostgreSQL or `src/db/` |
| **Commercial Accounts, Billing, B2B & Trips** | PostgreSQL via `src/db/index.ts` (`public.commercial_*`) | Completely isolated in `PostgresCommercialRepository` & `commercialStagingRoutes.ts` |

Visa eligibility evaluation (`POST /api/eligibility/evaluate`), passport rules, residence rules, third-country visa rules, combined resolver, governance approvals, and official source monitoring never query commercial tables or alter outputs based on user plans.

---

## 3. Provider-Independent Adapter Layer

```text
Environment Variables (DATABASE_PROVIDER, DATABASE_URL, DIRECT_URL, SQL_*, DB_*)
        │
        ▼
src/db/config.ts
  ├─ resolveDatabaseProvider()       -> 'cloudsql' | 'neon' | 'postgres'
  ├─ resolveDatabaseRuntimeConfig()  -> Runtime PoolConfig + sanitized metadata
  ├─ resolveDatabaseMigrationConfig()-> Drizzle-Kit credentials (DIRECT_URL first)
  └─ getDatabaseDiagnosticsSummary() -> Non-blocking sanitized config snapshot
        │
        ├──▶ src/db/index.ts
        │      ├─ createPool() / createConfiguredPool() (lazy pg.Pool, no boot connect)
        │      ├─ db = drizzle(pool, { schema })
        │      └─ checkDatabaseHealth() (SELECT 1 + table count + redacted errors)
        │
        ├──▶ src/db/drizzle.config.ts
        │      └─ defineConfig({ dbCredentials: migrationConfig.credentials })
        │
        └──▶ backend/src/commercial/postgresCommercialRepository.ts
               └─ Provider-agnostic Drizzle transactions & queries
```

### Key Architectural Properties
- **Lazy Pool Initialization:** Importing `src/db/index.ts` never executes `pool.connect()` or opens sockets at module import time. Test suites and serverless boots without DB configuration remain fast and side-effect free.
- **Pooled Runtime vs. Direct Migration Separation:** Supports a pooled endpoint in `DATABASE_URL` (e.g., Neon `-pooler` / PgBouncer) alongside an unpooled `DIRECT_URL` reserved for `drizzle-kit` schema migrations.
- **Credential-Free Diagnostics:** `sanitizeHostForDiagnostics()` and `sanitizeDatabaseErrorMessage()` strip usernames, passwords, query parameters, connection strings, and Cloud SQL socket paths before emitting health payloads or error messages.
