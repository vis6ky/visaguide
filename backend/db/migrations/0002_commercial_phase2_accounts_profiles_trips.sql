-- Visaguide Commercial Phase 2: User Accounts, Family Traveller Profiles & Saved Trips
-- Additive, non-destructive migration preserving all Phase 1 tables, seeded plans, and audit logs.
-- Targets public.commercial_* tables (managed identically across Cloud SQL, Neon, and PostgreSQL).

-- 1. Extend commercial_users with Phase 2 preferences, verification, and session revocation
ALTER TABLE public.commercial_users
  ADD COLUMN IF NOT EXISTS display_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS preferred_currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS default_purpose_of_travel TEXT NOT NULL DEFAULT 'short_term_tourism_visitor',
  ADD COLUMN IF NOT EXISTS default_passport_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS default_residence_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS session_revoked_before TIMESTAMPTZ NULL;

-- 2. Persistent hashed one-time tokens for email verification and password recovery
CREATE TABLE IF NOT EXISTS public.commercial_account_tokens (
  token_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.commercial_users(user_id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('email_verification', 'password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_account_tokens_user_type
  ON public.commercial_account_tokens (user_id, token_type, expires_at);

-- 3. Extend commercial_traveller_profiles for personal + family profiles
ALTER TABLE public.commercial_traveller_profiles
  ADD COLUMN IF NOT EXISTS relationship TEXT NOT NULL DEFAULT 'self',
  ADD COLUMN IF NOT EXISTS preferred_currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_traveller_profiles_relationship'
  ) THEN
    ALTER TABLE public.commercial_traveller_profiles
      ADD CONSTRAINT chk_traveller_profiles_relationship
      CHECK (relationship IN ('self', 'spouse', 'child', 'other'));
  END IF;
END $$;

-- 4. Extend commercial_saved_trips with multi-traveller, dates, origin, and eligibility snapshot
ALTER TABLE public.commercial_saved_trips
  ADD COLUMN IF NOT EXISTS origin_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS traveller_profile_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS departure_date TEXT NULL,
  ADD COLUMN IF NOT EXISTS return_date TEXT NULL,
  ADD COLUMN IF NOT EXISTS last_evaluated_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_dataset_version TEXT NULL,
  ADD COLUMN IF NOT EXISTS saved_eligibility_snapshot_json JSONB NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_saved_trips_date_order'
  ) THEN
    ALTER TABLE public.commercial_saved_trips
      ADD CONSTRAINT chk_saved_trips_date_order
      CHECK (departure_date IS NULL OR return_date IS NULL OR return_date >= departure_date);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_commercial_saved_trips_user_departure
  ON public.commercial_saved_trips (user_id, departure_date);

-- 5. Relational junction tables for normalized saved-trip travellers and ordered destinations
CREATE TABLE IF NOT EXISTS public.commercial_saved_trip_travellers (
  trip_id UUID NOT NULL REFERENCES public.commercial_saved_trips(trip_id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES public.commercial_traveller_profiles(profile_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_commercial_saved_trip_travellers PRIMARY KEY (trip_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_commercial_saved_trip_travellers_profile
  ON public.commercial_saved_trip_travellers (profile_id);

CREATE TABLE IF NOT EXISTS public.commercial_saved_trip_destinations (
  trip_id UUID NOT NULL REFERENCES public.commercial_saved_trips(trip_id) ON DELETE CASCADE,
  destination_code TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_commercial_saved_trip_destinations PRIMARY KEY (trip_id, destination_code)
);

CREATE INDEX IF NOT EXISTS idx_commercial_saved_trip_destinations_order
  ON public.commercial_saved_trip_destinations (trip_id, sort_order);

-- Down migration reference (additive rollback only when rolling back Phase 2 cleanly):
-- DROP TABLE IF EXISTS public.commercial_saved_trip_destinations;
-- DROP TABLE IF EXISTS public.commercial_saved_trip_travellers;
-- DROP TABLE IF EXISTS public.commercial_account_tokens;
