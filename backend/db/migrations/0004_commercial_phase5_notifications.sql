-- Visaguide Commercial Phase 5: Notifications, Verified Rule-Change Alerts, Trip & Expiry Reminders
-- Additive, non-destructive migration preserving all existing commercial tables, accounts, trips, and subscriptions.

-- 1. Add trip_status to commercial_saved_trips so cancelled trips never trigger upcoming reminders
ALTER TABLE public.commercial_saved_trips
  ADD COLUMN IF NOT EXISTS trip_status TEXT NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_saved_trips_status') THEN
    ALTER TABLE public.commercial_saved_trips
      ADD CONSTRAINT chk_saved_trips_status
      CHECK (trip_status IN ('active', 'cancelled'));
  END IF;
END $$;

-- 2. Extend existing commercial_notification_preferences with Phase 5 channels, categories, schedule & quiet hours
ALTER TABLE public.commercial_notification_preferences
  ADD COLUMN IF NOT EXISTS in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS trip_reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS passport_expiry_reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS visa_expiry_reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS trip_reminder_days JSONB NOT NULL DEFAULT '[30,14,7,3,1]'::jsonb,
  ADD COLUMN IF NOT EXISTS expiry_reminder_days JSONB NOT NULL DEFAULT '[180,90,60,30]'::jsonb,
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS quiet_hours_start TEXT NULL,
  ADD COLUMN IF NOT EXISTS quiet_hours_end TEXT NULL;

-- 3. Voluntary passport/visa expiry reminders (strictly date + label/country only; zero document numbers/scans/DOB)
CREATE TABLE IF NOT EXISTS public.commercial_expiry_reminders (
  expiry_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.commercial_users(user_id) ON DELETE CASCADE,
  profile_id UUID NULL REFERENCES public.commercial_traveller_profiles(profile_id) ON DELETE SET NULL,
  document_kind TEXT NOT NULL CHECK (document_kind IN ('passport', 'visa')),
  label TEXT NOT NULL,
  country_code TEXT NULL,
  expiry_date TEXT NOT NULL CHECK (expiry_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  reminder_days JSONB NOT NULL DEFAULT '[180,90,60,30]'::jsonb,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_expiry_reminders_no_sensitive_pii CHECK (
    NOT (
      COALESCE(label, '') ~* '(passport_?number|visa_?number|passport_?scan|national_?id|date_?of_?birth|dob|ssn|cvv)'
      OR COALESCE(notes, '') ~* '(passport_?number|visa_?number|passport_?scan|national_?id|date_?of_?birth|dob|ssn|cvv)'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_commercial_expiry_reminders_user
  ON public.commercial_expiry_reminders (user_id, expiry_date);

-- 4. Persisted ledger of verified, published governance rule-change events
CREATE TABLE IF NOT EXISTS public.commercial_verified_rule_change_events (
  event_id UUID PRIMARY KEY,
  source_version_ref TEXT NOT NULL UNIQUE,
  rule_id TEXT NOT NULL,
  layer TEXT NOT NULL CHECK (layer IN ('passport', 'residence', 'third_country_visa')),
  passport_code TEXT NULL,
  issuing_jurisdiction TEXT NULL,
  destination_code TEXT NOT NULL,
  previous_category TEXT NULL,
  new_category TEXT NOT NULL,
  previous_max_stay_days INTEGER NULL,
  new_max_stay_days INTEGER NULL,
  dataset_version_id TEXT NOT NULL,
  verification_date TEXT NOT NULL,
  effective_date TEXT NULL,
  source_authority TEXT NOT NULL,
  source_url TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_verified_rule_events_dest
  ON public.commercial_verified_rule_change_events (destination_code, published_at);

-- 5. User notification inbox with strict per-user idempotency (user_id, dedupe_key)
CREATE TABLE IF NOT EXISTS public.commercial_notifications (
  notification_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.commercial_users(user_id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('visa_rule_change', 'saved_destination_update', 'trip_reminder', 'passport_expiry', 'visa_expiry')),
  dedupe_key TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  destination_code TEXT NULL,
  trip_id UUID NULL REFERENCES public.commercial_saved_trips(trip_id) ON DELETE SET NULL,
  profile_id UUID NULL REFERENCES public.commercial_traveller_profiles(profile_id) ON DELETE SET NULL,
  expiry_reminder_id UUID NULL REFERENCES public.commercial_expiry_reminders(expiry_id) ON DELETE SET NULL,
  rule_event_id UUID NULL REFERENCES public.commercial_verified_rule_change_events(event_id) ON DELETE SET NULL,
  source_url TEXT NULL,
  source_authority TEXT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_commercial_notifications_user_dedupe
  ON public.commercial_notifications (user_id, dedupe_key);

CREATE INDEX IF NOT EXISTS idx_commercial_notifications_user_created
  ON public.commercial_notifications (user_id, is_read, created_at);

-- 6. Delivery channel tracking, retries, quiet-hours deferral & error log
CREATE TABLE IF NOT EXISTS public.commercial_notification_deliveries (
  delivery_id UUID PRIMARY KEY,
  notification_id UUID NOT NULL REFERENCES public.commercial_notifications(notification_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.commercial_users(user_id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'deferred_quiet_hours', 'sent', 'failed', 'skipped_unconfigured', 'skipped_unsubscribed', 'skipped_disabled')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ NULL,
  last_attempt_at TIMESTAMPTZ NULL,
  sent_at TIMESTAMPTZ NULL,
  provider_name TEXT NULL,
  provider_message_id TEXT NULL,
  last_error TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_commercial_notification_deliveries_channel
  ON public.commercial_notification_deliveries (notification_id, channel);

CREATE INDEX IF NOT EXISTS idx_commercial_notification_deliveries_retry
  ON public.commercial_notification_deliveries (channel, status, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_commercial_notification_deliveries_user
  ON public.commercial_notification_deliveries (user_id, created_at);
