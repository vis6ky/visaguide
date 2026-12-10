# Backup and Recovery Report (Staging PostgreSQL)

**Date:** 2026-12-10  
**Instance:** Cloud SQL PostgreSQL `adroit-banner-jsjh2:europe-west3:ai-studio-56547773` (`cloud_sql_development_database`)  
**Tooling:** `backend/scripts/commercial-backup-restore.ts` (`npm --prefix backend run backup:commercial`) & `PostgresCommercialRepository`

---

## 1. Backup & Checksum Verification Architecture

1. **Logical Checksummed Export (`exportCommercialBackupSnapshot`):**
   - Exports all 13 `commercial_*` tables in JSON format while preserving password hashes (`scrypt`), API key hashes (`HMAC-SHA256`), and anonymized click logs (never exposing plain-text user passwords or API secrets).
   - Computes deterministic `SHA-256` digest over serialized `tables` payload (`checksumSha256`).
2. **Integrity-Verified Transactional Restore (`restoreCommercialBackupSnapshot`):**
   - Recomputes `SHA-256` checksum before modifying any database row and aborts cleanly with `CommercialValidationError` if tampering or corruption is detected.
   - Restores all tables inside a single atomic PostgreSQL transaction in strict foreign-key dependency order (`commercial_subscription_plans` -> `commercial_users` -> child profiles, trips, preferences, subscriptions, webhooks, affiliates, B2B clients, keys, usage logs).

---

## 2. Live Staging Restoration Demonstration Results

Executed both programmatically (`phase1StagingIntegration.test.ts` Test 4) and via CLI (`npm --prefix backend run backup:commercial`):

1. **Programmatic Wipe & Recovery Test (PASS):**
   - Registered staging user + saved trip (`Restore Verification Trip`) -> exported checksummed snapshot -> executed `DELETE FROM commercial_users` (cascade-deleting child trip) -> confirmed `0` rows remained -> rejected intentionally corrupted checksum snapshot (`0000...`) -> restored valid snapshot -> verified user and saved trip restored identically (`1` row).
2. **CLI Backup/Restore Execution (PASS):**
   - `tsx scripts/commercial-backup-restore.ts backup /tmp/visaguide-staging-backup.json` succeeded with SHA-256 checksum `ae28c4fdcc0d2d25049e6691e7161bc9b72b9b2bf035e5287e6502e2618d49d8`.
   - `tsx scripts/commercial-backup-restore.ts restore /tmp/visaguide-staging-backup.json` verified `checksum=true` across all 12 operational tables (`subscriptionPlans: 3`).
