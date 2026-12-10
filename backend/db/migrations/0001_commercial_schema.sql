-- Visaguide Commercial Foundation & Monetization — Phase 0 PostgreSQL Schema
-- Isolation Guarantee:
--   All commercial entities live strictly in the `commercial` schema and MUST NEVER
--   reference, modify, or replace visa eligibility rule JSON bundles or governance stores.
-- PII Minimization Guarantee:
--   No passport numbers, national ID numbers, dates of birth, passport scans, or raw
--   payment card numbers are permitted in any column.

CREATE SCHEMA IF NOT EXISTS commercial;

-- 1. Multi-user commercial accounts (travellers & B2B owners; distinct from admin-auth.json)
CREATE TABLE IF NOT EXISTS commercial.users (
  user_id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'b2b_customer')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_commercial_users_email_active
  ON commercial.users (email)
  WHERE account_status = 'active';

-- 2. Saved traveller profiles (explicitly forbids sensitive document PII keys)
CREATE TABLE IF NOT EXISTS commercial.traveller_profiles (
  profile_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES commercial.users(user_id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  citizenship_code TEXT NOT NULL CHECK (citizenship_code ~ '^[A-Z]{2}(-[A-Z0-9]{2,4})?$'),
  passport_validity_json JSONB NULL,
  residence_code TEXT NULL CHECK (residence_code IS NULL OR residence_code ~ '^[A-Z]{2}(-[A-Z0-9]{2,4})?$'),
  residence_permit_json JSONB NULL,
  additional_documents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  purpose_of_travel TEXT NOT NULL DEFAULT 'short_term_tourism_visitor',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_no_sensitive_passport_pii CHECK (
    NOT (
      COALESCE(passport_validity_json::text, '') ~* '"(passportNumber|passportScan|nationalId|dateOfBirth)"'
      OR COALESCE(residence_permit_json::text, '') ~* '"(passportNumber|passportScan|nationalId|dateOfBirth)"'
      OR COALESCE(additional_documents_json::text, '') ~* '"(passportNumber|passportScan|nationalId|dateOfBirth)"'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_traveller_profiles_user_id
  ON commercial.traveller_profiles (user_id);

-- 3. Saved multi-destination trips
CREATE TABLE IF NOT EXISTS commercial.saved_trips (
  trip_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES commercial.users(user_id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  passport_code TEXT NOT NULL CHECK (passport_code ~ '^[A-Z]{2}(-[A-Z0-9]{2,4})?$'),
  residence_code TEXT NULL,
  destination_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  planned_stay_days INTEGER NULL CHECK (planned_stay_days IS NULL OR (planned_stay_days >= 1 AND planned_stay_days <= 365)),
  departure_window_start DATE NULL,
  notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_trips_user_created
  ON commercial.saved_trips (user_id, created_at DESC);

-- 4. Notification & consent preferences
CREATE TABLE IF NOT EXISTS commercial.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES commercial.users(user_id) ON DELETE CASCADE,
  rule_change_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  saved_trip_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_for_alerts BOOLEAN NOT NULL DEFAULT FALSE,
  consent_recorded_at TIMESTAMPTZ NULL,
  unsubscribed_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Subscription plan catalog (seed reference; never locks core visa map)
CREATE TABLE IF NOT EXISTS commercial.subscription_plans (
  plan_code TEXT PRIMARY KEY CHECK (plan_code IN ('free', 'plus', 'pro_traveller')),
  display_name TEXT NOT NULL,
  monthly_price_cents INTEGER NOT NULL CHECK (monthly_price_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  entitlements_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. User subscriptions (never stores raw card PAN/CVV; stores provider tokens only)
CREATE TABLE IF NOT EXISTS commercial.user_subscriptions (
  subscription_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES commercial.users(user_id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL REFERENCES commercial.subscription_plans(plan_code),
  provider TEXT NOT NULL CHECK (provider IN ('stripe', 'paddle', 'manual')),
  provider_customer_id TEXT NULL,
  provider_subscription_id TEXT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'canceled', 'expired', 'incomplete')),
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  grace_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_subscription_period_order CHECK (current_period_end >= current_period_start)
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_status
  ON commercial.user_subscriptions (user_id, status, current_period_end DESC);

-- 7. Idempotent payment provider webhook ledger
CREATE TABLE IF NOT EXISTS commercial.payment_webhook_events (
  event_pk UUID PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('stripe', 'paddle')),
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  signature_verified BOOLEAN NOT NULL,
  payload_sha256 TEXT NOT NULL,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'ignored_duplicate', 'rejected_signature', 'failed')),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_provider_webhook_event UNIQUE (provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_processed_at
  ON commercial.payment_webhook_events (processed_at DESC);

-- 8. Affiliate partner registry (neutrality & approval gated)
CREATE TABLE IF NOT EXISTS commercial.affiliate_partners (
  partner_id TEXT PRIMARY KEY,
  partner_name TEXT NOT NULL,
  product_category TEXT NOT NULL CHECK (
    product_category IN ('evisa_service', 'travel_insurance', 'flights', 'hotels', 'esim', 'airport_transfer')
  ),
  approval_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (
    approval_status IN ('pending_approval', 'approved', 'suspended', 'rejected')
  ),
  permitted_products JSONB NOT NULL DEFAULT '[]'::jsonb,
  affiliate_url_template TEXT NOT NULL CHECK (affiliate_url_template ~ '^https://'),
  tracking_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  disclosure_text TEXT NOT NULL CHECK (char_length(disclosure_text) >= 10),
  geo_availability JSONB NOT NULL DEFAULT '[]'::jsonb,
  commission_rate_info TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Affiliate click attribution log (retention target: 365 days; anonymized user ref on deletion)
CREATE TABLE IF NOT EXISTS commercial.affiliate_clicks (
  click_id UUID PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES commercial.affiliate_partners(partner_id),
  user_id UUID NULL REFERENCES commercial.users(user_id) ON DELETE SET NULL,
  session_anon_hash TEXT NULL,
  destination_code TEXT NOT NULL,
  eligibility_category_snapshot TEXT NOT NULL,
  click_token TEXT NOT NULL UNIQUE,
  resolved_redirect_url TEXT NOT NULL CHECK (resolved_redirect_url ~ '^https://'),
  referrer_surface TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_partner_created
  ON commercial.affiliate_clicks (partner_id, created_at DESC);

-- 10. B2B API customers
CREATE TABLE IF NOT EXISTS commercial.b2b_clients (
  client_id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES commercial.users(user_id) ON DELETE RESTRICT,
  company_name TEXT NOT NULL,
  billing_email TEXT NOT NULL,
  plan_tier TEXT NOT NULL CHECK (plan_tier IN ('b2b_starter', 'b2b_growth', 'b2b_enterprise')),
  monthly_quota INTEGER NOT NULL CHECK (monthly_quota > 0),
  per_minute_limit INTEGER NOT NULL CHECK (per_minute_limit > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_b2b_clients_owner
  ON commercial.b2b_clients (owner_user_id);

-- 11. Hashed B2B API keys (plain-text keys MUST NEVER be stored)
CREATE TABLE IF NOT EXISTS commercial.b2b_api_keys (
  key_id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES commercial.b2b_clients(client_id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes JSONB NOT NULL DEFAULT '["eligibility:read","destinations:read"]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'rotated', 'revoked')),
  expires_at TIMESTAMPTZ NULL,
  last_used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_b2b_api_keys_client_status
  ON commercial.b2b_api_keys (client_id, status);

-- 12. B2B API usage metering logs (retention target: 24 months for billing reconciliation)
CREATE TABLE IF NOT EXISTS commercial.b2b_usage_logs (
  usage_id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES commercial.b2b_clients(client_id) ON DELETE CASCADE,
  key_id UUID NULL REFERENCES commercial.b2b_api_keys(key_id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  request_units INTEGER NOT NULL DEFAULT 1 CHECK (request_units >= 0),
  latency_ms INTEGER NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  billing_period_month TEXT NOT NULL CHECK (billing_period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_b2b_usage_client_month
  ON commercial.b2b_usage_logs (client_id, billing_period_month, created_at DESC);

-- 13. Append-only commercial audit log (retained minimum 7 years for billing & compliance accountability)
CREATE TABLE IF NOT EXISTS commercial.commercial_audit_logs (
  audit_id UUID PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'b2b_client', 'webhook', 'system', 'admin')),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  ip_hash TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_audit_created
  ON commercial.commercial_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commercial_audit_actor
  ON commercial.commercial_audit_logs (actor_type, actor_id, created_at DESC);
