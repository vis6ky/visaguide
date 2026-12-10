# Database Schema and PostgreSQL Migration Plan

**Migration Artifact:** `backend/db/migrations/0001_commercial_schema.sql`  
**Schema Namespace:** `commercial` (strictly isolated from visa eligibility rule files and `visa-governance.json`)

---

## 1. Persistence Separation Rationale

| Data Domain | Storage Mechanism | Reason |
| :--- | :--- | :--- |
| Visa Eligibility Rules (`backend/data/rules/**`) | Immutable versioned JSON bundles + `VisaGovernanceStore` | Deterministic read-only evaluation, Git provenance, zero network DB latency during map color sweeps |
| Commercial Platform Data (`commercial.*`) | **PostgreSQL 15+** | Transactional ACID guarantees, unique constraints for idempotent payment webhooks, indexed user/B2B usage queries, relational cascade deletes for GDPR deletion |

---

## 2. Schema Entity Summary (`0001_commercial_schema.sql`)

| Table | Primary Key | Key Constraints & Indexes | Data Retention Policy |
| :--- | :--- | :--- | :--- |
| `commercial.users` | `user_id (UUID)` | `email UNIQUE`, `role IN ('user','b2b_customer')`, partial index on active email | Retained while active; PII anonymized/purged immediately on `DELETE /api/account` |
| `commercial.traveller_profiles` | `profile_id (UUID)` | FK `user_id` `ON DELETE CASCADE`, `chk_no_sensitive_passport_pii` rejecting `passportNumber`, `passportScan`, `nationalId`, `dateOfBirth` | Deleted immediately on account deletion |
| `commercial.saved_trips` | `trip_id (UUID)` | FK `user_id` `ON DELETE CASCADE`, `planned_stay_days BETWEEN 1 AND 365`, index `(user_id, created_at DESC)` | Deleted immediately on account deletion |
| `commercial.notification_preferences` | `user_id (UUID)` | FK `user_id` `ON DELETE CASCADE`, opt-in booleans default `FALSE`, consent & unsubscribe timestamps | Deleted immediately on account deletion |
| `commercial.subscription_plans` | `plan_code (TEXT)` | `CHECK (plan_code IN ('free','plus','pro_traveller'))`, `monthly_price_cents >= 0` | Static reference catalog |
| `commercial.user_subscriptions` | `subscription_id (UUID)` | FK `user_id` `ON DELETE CASCADE`, `provider_subscription_id UNIQUE`, `chk_subscription_period_order` | Active period + billing lifecycle; deleted/anonymized per tax rules on purge |
| `commercial.payment_webhook_events` | `event_pk (UUID)` | `UNIQUE (provider, provider_event_id)` guaranteeing idempotent replay rejection; stores `payload_sha256` (no raw card data) | 180 days rolling retention for webhook replay protection |
| `commercial.affiliate_partners` | `partner_id (TEXT)` | `approval_status IN ('pending_approval','approved','suspended','rejected')`, `https://` template check, `is_active DEFAULT FALSE` | Retained for historical attribution integrity |
| `commercial.affiliate_clicks` | `click_id (UUID)` | FK `partner_id`, FK `user_id ON DELETE SET NULL`, `click_token UNIQUE`, `https://` redirect check | 365 days (`user_id` nulled on user deletion) |
| `commercial.b2b_clients` | `client_id (UUID)` | FK `owner_user_id ON DELETE RESTRICT`, `plan_tier` check, positive quotas | Retained for billing/invoicing lifecycle |
| `commercial.b2b_api_keys` | `key_id (UUID)` | FK `client_id ON DELETE CASCADE`, `key_hash UNIQUE`, `status IN ('active','rotated','revoked')` (no plain-text secret column) | Active + rotated/revoked audit visibility for 12 months |
| `commercial.b2b_usage_logs` | `usage_id (UUID)` | FK `client_id ON DELETE CASCADE`, FK `key_id ON DELETE SET NULL`, index `(client_id, billing_period_month, created_at DESC)` | 24 months for invoicing & usage reconciliation |
| `commercial.commercial_audit_logs` | `audit_id (UUID)` | Append-only event ledger tracking actor, action, target, IP hash, metadata | Minimum 7 years for financial & security compliance |

---

## 3. Safe Migration Execution Plan (Phase 1+)

1. **Provision Isolated PostgreSQL Instance:** Run migrations against an empty `commercial` schema without touching `backend/data/rules/` or `visa-governance.json`.
2. **Idempotent Up Migration:** Execute `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0001_commercial_schema.sql` using `CREATE SCHEMA IF NOT EXISTS` and `CREATE TABLE IF NOT EXISTS`.
3. **Seed Reference Plans:** Upsert `free` (`$0`), `plus` (`$4.99`), and `pro_traveller` (`$9.99`) into `commercial.subscription_plans` matching `SUBSCRIPTION_PLAN_CATALOG` in `shared/types/src/commercial.ts`.
4. **Zero-Downtime Rollout:** Deploy backend code with `COMMERCIAL_FEATURES_ENABLED=false` first, verify DB connectivity via readiness check, then enable commercial routes incrementally.
5. **Rollback Strategy:** Because `commercial` tables are cleanly decoupled from public visa routes, disabling commercial endpoints (`COMMERCIAL_FEATURES_ENABLED=false`) reverts runtime behavior to Phase 0 instantly without schema loss or eligibility downtime.
