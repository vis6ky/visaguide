# Commercial Phase 5 — Mandatory Repository Audit Report

**Audit Date:** 2026-12-11  
**Scope:** Notifications, Visa-Rule Change Monitoring Alerts, Trip & Document Expiry Reminders, Notification Preferences, Provider-Independent Email Delivery Abstraction, Scheduler Integration, and Admin Notification Reporting.

---

## 1. Existing Assets Inspected & Reused

| Component | Current File / Symbol | Findings & Reuse Plan |
|---|---|---|
| Notification Preferences Table | `src/db/schema.ts` (`commercial_notification_preferences`) | Already exists with `user_id` PK (`ON DELETE CASCADE`), `rule_change_alerts_enabled`, `saved_trip_alerts_enabled`, `marketing_opt_in`, `email_verified_for_alerts`, `consent_recorded_at`, `unsubscribed_at`, `updated_at`. **Action:** Extend via additive `ALTER TABLE` instead of creating a parallel preferences table. |
| Traveller Profiles | `src/db/schema.ts` (`commercial_traveller_profiles`) | Already stores `citizenship_code`, `residence_code`, sanitized `passport_validity_json` (`documentValidityMode`, `expiryDate`), and `additional_documents_json` with DB-level `chk_traveller_profiles_no_sensitive_pii` regex blocking passport numbers, scans, DOB, card numbers, SSN. **Action:** Reuse `assertNoSensitivePii` pattern and add a dedicated `commercial_expiry_reminders` table for voluntarily managed passport/visa expiry alerts (plus DB `CHECK` constraint blocking `visa_number`, `passport_number`, `scan`, `dob`). |
| Saved Trips & Destinations | `src/db/schema.ts` (`commercial_saved_trips`, `commercial_saved_trip_destinations`, `commercial_saved_trip_travellers`) | Stores `departure_date`, `return_date`, `passport_code`, `residence_code`, `destination_codes`, and `saved_eligibility_snapshot_json`. **Gap:** Lacks a `trip_status` (`active` vs `cancelled`) column needed so cancelled trips do not emit reminders without requiring deletion. |
| Governance Publication Workflow | `backend/src/governance/governanceStore.ts` (`executePublish`, `approvePendingUpdate`, `publishPendingUpdate`, `rollbackToVersion`) | Verifies Tier 1/2 sources, detects diffs, requires admin review/approval, and publishes `ImmutableRuleVersionRecord` snapshots (`approvalStatus: 'published'`). **Action:** Add a non-invasive post-publish hook (`onRulePublished`) triggered exclusively from `executePublish` so unverified detections, rejections, or failed fetches never emit user notifications. |
| Background Monitoring Scheduler | `backend/src/monitoring/scheduler.ts` (`startMonitoringScheduler`) | Already manages interval scheduling (`VISA_DISABLE_SCHEDULER`, `VISA_MONITOR_INTERVAL_MS`) and marks `schedulerRuntimeStatus` honestly (`in_process_scheduler_active` vs `manual_or_external_cron_required`). **Action:** Attach the Phase 5 reminder/retry runner to the existing scheduler cycle and expose deterministic manual/admin job execution (`POST /api/admin/notifications/jobs/run`) for ephemeral/Cloud Run environments. |
| Account Auth & Cascade Deletion | `backend/src/commercial/postgresCommercialRepository.ts` (`deleteUserAccount`, `exportUserData`, `StagingSessionTokenService`) | Already isolates `/api/admin/*` from user/B2B tokens and runs transactional `commercial_users` cascade deletion. **Action:** Ensure all Phase 5 tables (`commercial_notifications`, `commercial_notification_deliveries`, `commercial_expiry_reminders`, `commercial_notification_preferences`) cascade cleanly on `user_id` deletion and are included in `exportUserData` and backup/restore snapshots. |
| Cloud SQL / PostgreSQL Provider Layer | `src/db/config.ts`, `src/db/index.ts` | Supports Google AI Studio Starter Tier Cloud SQL (`SQL_HOST`, `poolMax=5`) and external PostgreSQL/Neon (`DATABASE_URL`, `DIRECT_URL`). **Action:** Apply schema changes both in `src/db/schema.ts` (Drizzle + Cloud SQL `UpdateSchema`) and `backend/db/migrations/0004_commercial_phase5_notifications.sql`. |
| Frontend Account & Admin Modals | `frontend/src/components/AccountModal.tsx`, `frontend/src/components/AdminGovernanceModal.tsx`, `frontend/src/components/MapToolbar.tsx` | Account modal uses left-rail workspace tabs (`account`, `travellers`, `trips`, `privacy`); Admin modal uses tab navigation (`overview`, `inspect`, `pending`, `sources`, `versions`, `affiliates`); Toolbar preserves clean user-profile avatar button rightmost. **Action:** Extend `AccountModal` with `notifications` tab (Notification Centre + Preferences + Voluntary Expiry Reminders) and trip cancel/reactivate controls; extend `AdminGovernanceModal` with `notifications` reporting & job/retry controls. |

---

## 2. Critical Gaps & Policy Conflicts Identified

1. **Missing Phase 5 Database Tables & Columns:**
   - No `commercial_notifications` table for user inbox items, categories, read/unread state, source citation metadata, or per-user idempotency (`UNIQUE (user_id, dedupe_key)`).
   - No `commercial_notification_deliveries` table for channel-level delivery tracking (`in_app` / `email`), retry counts, exponential backoff timestamps (`next_retry_at`), quiet-hours deferral, or provider error capture.
   - No `commercial_verified_rule_change_events` ledger to persist immutable, deduplicated governance publication events inside PostgreSQL across container restarts.
   - No `commercial_expiry_reminders` table to store voluntarily provided passport/visa expiry dates independently of map eligibility assumptions without PII leakage.
   - `commercial_notification_preferences` lacks granular Phase 5 toggles (`in_app_enabled`, `email_enabled`, `trip_reminders_enabled`, `passport_expiry_reminders_enabled`, `visa_expiry_reminders_enabled`, `trip_reminder_days`, `expiry_reminder_days`, `timezone`, `quiet_hours_enabled`, `quiet_hours_start`, `quiet_hours_end`, `unsubscribe_token`).
   - `commercial_saved_trips` lacks `trip_status` (`active | cancelled`).

2. **Free-Tier Entitlement Blocker in Existing Code (`postgresCommercialRepository.ts:1604-1612` & `commercialStore.ts:562-569`):**
   - `PostgresCommercialRepository.updateNotificationPreferences` currently rejects Free-plan users with HTTP `403` whenever `ruleChangeAlertsEnabled` or `savedTripAlertsEnabled` is set to `true`.
   - Phase 5 requires keeping essential visa-rule change notifications and core safety-relevant travel alerts available to **Free** users while preserving existing paid-tier priority frequency distinctions (`none` / `weekly_digest` / `real_time` for existing Phase 0/3 tests).
   - **Resolution:** Add `essentialAlertsAvailable: true` semantics on all plans, lift the `403` paywall restriction in `updateNotificationPreferences` so Free users can configure essential visa-rule, saved-destination, trip, and voluntary expiry alerts, while leaving `priorityAlertFrequency` and existing `PlanEntitlements.ruleChangeAlertsEnabled` (priority automated digest tier) intact for backwards compatibility with Phase 0/3 tests.

3. **No Email Provider SDK Configured:**
   - Neither `package.json` nor `backend/.env.example` configures SendGrid, Resend, SES, or SMTP libraries. Only `onAccountTokenIssued` callback hooks exist.
   - **Resolution:** Implement a strictly free, provider-independent `NotificationEmailProvider` interface (`NoopUnconfiguredEmailProvider` by default, plus optional generic webhook relay `WebhookNotificationEmailProvider` activated only when env variables are explicitly provided). Never fabricate `'sent'` delivery records when unconfigured; mark email deliveries honestly as `skipped_unconfigured` and surface provider status transparently in the Admin Dashboard.

4. **Starter Tier / Ephemeral Container Scheduling Reality:**
   - On Cloud Run / Starter Tier containers, instances can scale to zero when idle. In-process `setInterval` timers alone cannot guarantee execution while scaled down.
   - **Resolution:** Persist all notification events, trip/expiry dedupe keys, and retry schedules in PostgreSQL so container restarts never duplicate alerts or lose failed deliveries, attach the Phase 5 cycle to `startMonitoringScheduler` when running, and expose admin/cron-triggerable `POST /api/admin/notifications/jobs/run` + `POST /api/admin/notifications/deliveries/:deliveryId/retry`.

5. **Strict Engine & Governance Isolation Check:**
   - Eligibility engines (`passportEngine.ts`, `residenceEngine.ts`, `thirdCountryVisaEngine.ts`, `combinedResolver.ts`), `destinations.catalog.json`, map color tokens, and governance approval rules will **not** be modified.
