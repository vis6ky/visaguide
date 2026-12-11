-- Visaguide Commercial Phase 4: Affiliate Integration, Partner Campaigns, Links & Conversion Tracking
-- Additive, non-destructive migration preserving all existing commercial tables, staging accounts, and subscriptions.

-- 1. Extend commercial_affiliate_partners with full partner registry metadata
ALTER TABLE public.commercial_affiliate_partners
  ADD COLUMN IF NOT EXISTS affiliate_network TEXT NULL,
  ADD COLUMN IF NOT EXISTS website_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS affiliate_program_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS approved_destination_markets JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS supported_currencies JSONB NOT NULL DEFAULT '["USD"]'::jsonb,
  ADD COLUMN IF NOT EXISTS commission_model TEXT NULL,
  ADD COLUMN IF NOT EXISTS attribution_window_days INTEGER NULL,
  ADD COLUMN IF NOT EXISTS tracking_requirements TEXT NULL,
  ADD COLUMN IF NOT EXISTS approved_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_test_partner BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.commercial_affiliate_partners
  DROP CONSTRAINT IF EXISTS chk_affiliate_approval_status;

ALTER TABLE public.commercial_affiliate_partners
  DROP CONSTRAINT IF EXISTS chk_affiliate_partner_approval_status;

ALTER TABLE public.commercial_affiliate_partners
  ADD CONSTRAINT chk_affiliate_partner_approval_status
  CHECK (approval_status IN ('draft', 'pending_approval', 'approved', 'active', 'paused', 'suspended', 'rejected', 'terminated'));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_affiliate_website_https') THEN
    ALTER TABLE public.commercial_affiliate_partners
      ADD CONSTRAINT chk_affiliate_website_https
      CHECK (website_url IS NULL OR website_url ~ '^https://');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_affiliate_program_https') THEN
    ALTER TABLE public.commercial_affiliate_partners
      ADD CONSTRAINT chk_affiliate_program_https
      CHECK (affiliate_program_url IS NULL OR affiliate_program_url ~ '^https://');
  END IF;
END $$;

-- 2. Affiliate campaigns
CREATE TABLE IF NOT EXISTS public.commercial_affiliate_campaigns (
  campaign_id UUID PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES public.commercial_affiliate_partners(partner_id) ON DELETE CASCADE,
  campaign_name TEXT NOT NULL,
  product_category TEXT NOT NULL,
  destination_markets JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  starts_at TIMESTAMPTZ NULL,
  ends_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_affiliate_campaigns_partner
  ON public.commercial_affiliate_campaigns (partner_id, status);

-- 3. Affiliate links with HTTPS & expiry enforcement
CREATE TABLE IF NOT EXISTS public.commercial_affiliate_links (
  link_id UUID PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES public.commercial_affiliate_partners(partner_id) ON DELETE CASCADE,
  campaign_id UUID NULL REFERENCES public.commercial_affiliate_campaigns(campaign_id) ON DELETE SET NULL,
  link_label TEXT NOT NULL,
  product_category TEXT NOT NULL,
  target_url_template TEXT NOT NULL CHECK (target_url_template ~ '^https://'),
  destination_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  tracking_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'expired', 'revoked')),
  expires_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_affiliate_links_partner
  ON public.commercial_affiliate_links (partner_id, status);

-- 4. Extend commercial_affiliate_clicks with link/campaign references and consent signal
ALTER TABLE public.commercial_affiliate_clicks
  ADD COLUMN IF NOT EXISTS link_id UUID NULL REFERENCES public.commercial_affiliate_links(link_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_id UUID NULL REFERENCES public.commercial_affiliate_campaigns(campaign_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS consent_granted BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Idempotent conversion & commission lifecycle tracking
CREATE TABLE IF NOT EXISTS public.commercial_affiliate_conversions (
  conversion_id UUID PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES public.commercial_affiliate_partners(partner_id) ON DELETE CASCADE,
  click_id UUID NULL REFERENCES public.commercial_affiliate_clicks(click_id) ON DELETE SET NULL,
  click_token TEXT NULL,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('click', 'referral', 'conversion', 'reversal', 'commission_adjustment')),
  commission_status TEXT NOT NULL CHECK (commission_status IN ('estimated', 'pending', 'confirmed', 'reversed', 'paid')),
  gross_amount_cents INTEGER NULL,
  commission_amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  destination_code TEXT NULL,
  product_category TEXT NOT NULL,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  payload_sha256 TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_affiliate_conversions_partner_event
  ON public.commercial_affiliate_conversions (partner_id, external_event_id);

CREATE INDEX IF NOT EXISTS idx_commercial_affiliate_conversions_partner_occurred
  ON public.commercial_affiliate_conversions (partner_id, occurred_at);

-- 6. Server-side AES-256-GCM encrypted partner credential store (never exposed in frontend responses)
CREATE TABLE IF NOT EXISTS public.commercial_affiliate_partner_credentials (
  credential_id UUID PRIMARY KEY,
  partner_id TEXT NOT NULL UNIQUE REFERENCES public.commercial_affiliate_partners(partner_id) ON DELETE CASCADE,
  key_label TEXT NOT NULL,
  encrypted_payload TEXT NOT NULL,
  encryption_iv TEXT NOT NULL,
  encryption_tag TEXT NOT NULL,
  encryption_key_version TEXT NOT NULL DEFAULT 'v1',
  has_webhook_secret BOOLEAN NOT NULL DEFAULT FALSE,
  has_api_key BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
