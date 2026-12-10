# Phase 1 Stripe Test-Mode Integration Report

**Date:** 2026-12-10  
**Scope:** Staging Test-Mode Billing (`StripeTestModeBillingService`) — **No Live Payments Enabled**

---

## 1. Stripe Test-Mode Safeguards & Products

- **Live Key Prohibition (`assertStripeTestModeKey`):** Startup and service initialization explicitly reject `sk_live_*` and `rk_live_*` keys (`StripeLiveModeForbiddenError`). Only `sk_test_*` keys (or offline Stripe SDK test-mode simulation when network credentials are not configured) are permitted.
- **Live Event Rejection:** Webhook processing checks `event.livemode === true` and rejects any accidental live-mode webhook payload in staging with an audit entry (`webhook.signature_rejected`).
- **Configured Product Tiers (`commercial_subscription_plans`):**
  - `free` (`Free Explorer`): **$0 / mo** (`0` cents) — core visa map, 3-layer eligibility, provenance inspector, 1 profile, 3 saved trips.
  - `plus` (`Plus`): **$4.99 / mo** (`499` cents, test price `price_test_plus_499`) — 5 profiles, 25 saved trips, weekly rule-change alerts, ad-free.
  - `pro_traveller` (`Pro Traveller`): **$9.99 / mo** (`999` cents, test price `price_test_pro_999`) — 15 profiles, 100 saved trips, real-time rule-change alerts, ad-free.

---

## 2. Implemented Billing Flows (`backend/src/commercial/stripeBillingService.ts`)

1. **Test Checkout Sessions (`POST /api/billing/checkout-session`):**
   - Requires authenticated commercial user; validates `planCode` (`plus` or `pro_traveller`).
   - Validates `successUrl` and `cancelUrl` against `CORS_ALLOWED_ORIGINS` allowlist (preventing open-redirect abuse).
   - Creates Stripe `mode: 'subscription'` test session (`cs_test_...`).
2. **Customer Portal (`POST /api/billing/portal-session`):**
   - Verifies active `providerCustomerId` from PostgreSQL and validates `returnUrl` against allowlisted origins (`bps_test_...`).
3. **Raw-Body Webhook Verification (`POST /api/billing/webhooks/stripe`):**
   - Mounted strictly **before** global `express.json()` using `express.raw({ type: 'application/json', limit: '256kb' })`.
   - Verifies `Stripe-Signature` header (`t=...,v1=...`) over the exact raw `Buffer` via official `stripe.webhooks.constructEvent(..., 300)` (enforcing HMAC-SHA256 + 300s timestamp replay tolerance).
4. **Backend-Only Entitlement Resolution (`resolveUserEntitlements`):**
   - Computed exclusively from `commercial_user_subscriptions` status, `current_period_end`, `grace_until`, and `refunded_at`. Client-supplied plan claims are ignored completely.
