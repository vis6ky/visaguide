# Phase 1 Staging Database Report

**Date:** 2026-12-10  
**Status:** Provisioned, Migrated, Verified & Isolated from Production Eligibility Data

---

## 1. Actual Database Provider & Hosting Configuration

| Property | Staging Configuration Value |
| :--- | :--- |
| **Provider / Service** | Google Cloud SQL for PostgreSQL (Developer Edition) |
| **GCP Project ID** | `adroit-banner-jsjh2` |
| **Cloud Region** | `europe-west3` |
| **Instance Name** | `ai-studio-56547773` |
| **Database Name** | `cloud_sql_development_database` |
| **Connection Transport** | Cloud SQL Auth Proxy Unix domain socket (`SQL_HOST=/app/cloudsql/adroit-banner-jsjh2:europe-west3:ai-studio-56547773`, `ssl: false`) |
| **ORM & Pool Driver** | `drizzle-orm` (`drizzle-orm/node-postgres`) + `pg.Pool` (`max: 10`, lazy connection on demand via `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) |
| **Authentication Integration** | Firebase Authentication configured on `adroit-banner-jsjh2` (`firebase-applet-config.json`), verified server-side via `firebase-admin/app` + `adminAuth.verifyIdToken()` |

---

## 2. Production Eligibility Isolation Verification

- **Zero Visa Rule Tables in PostgreSQL:** All 13 PostgreSQL tables use the `commercial_*` prefix (`commercial_users`, `commercial_traveller_profiles`, `commercial_saved_trips`, etc.). No visa eligibility bundles or governance overrides reside in PostgreSQL.
- **Unmodified Engines & Data:** `backend/data/rules/**`, `backend/data/db/visa-governance.json`, `PassportEligibilityEngine`, `ResidenceEligibilityEngine`, `ThirdCountryVisaEligibilityEngine`, and `CombinedEligibilityResolver` remain completely untouched.

---

## 3. Verification Summary

- **Constraints Validated:** `chk_traveller_profiles_no_sensitive_pii` confirmed to block direct SQL insertion of `passportNumber`, `passportScan`, `nationalId`, and `dateOfBirth`.
- **Indexes & Foreign Keys Validated:** All 13 `commercial_*` tables and B-tree/unique indexes verified in `pg_indexes` and `information_schema.columns`.
- **Cascading Deletion & GDPR Export Verified:** Deleting a user row inside a transaction cascades across `commercial_traveller_profiles`, `commercial_saved_trips`, `commercial_notification_preferences`, `commercial_user_subscriptions`, `commercial_b2b_clients`, and `commercial_b2b_api_keys` while setting `commercial_affiliate_clicks.user_id` to `NULL` for anonymized attribution preservation.
- **Seeded Plan Catalog:** Verified `commercial_subscription_plans` rows (`free`: `$0`, `plus`: `$4.99`, `pro_traveller`: `$9.99`).
