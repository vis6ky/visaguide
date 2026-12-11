# Visaguide Commercial Phase 3 — Stripe Test-Mode Setup & Configuration

## Overview
Visaguide operates exclusively in **Stripe Test Mode** (`sk_test_*` and `whsec_*`). Live payments are strictly prohibited and blocked by server-side guardrails (`assertStripeTestModeKey`).

## Environment Variables
Configure the following in your backend `.env` / environment:
- `STRIPE_SECRET_KEY=sk_test_...`
- `STRIPE_WEBHOOK_SECRET=whsec_...`
- `STRIPE_TEST_PRICE_PLUS=price_...`
- `STRIPE_TEST_PRICE_PRO=price_...`

## Stripe Dashboard Setup Instructions
1. Log in to your Stripe Test Mode Dashboard.
2. Create Products & Prices:
   - **Plus Plan:** Recurring monthly price at `$4.99 USD`. Copy the Price ID (`price_...`) to `STRIPE_TEST_PRICE_PLUS`.
   - **Pro Traveller Plan:** Recurring monthly price at `$9.99 USD`. Copy the Price ID (`price_...`) to `STRIPE_TEST_PRICE_PRO`.
3. Configure Webhook Endpoint:
   - Endpoint URL: `https://<your-domain>/api/billing/webhooks/stripe`
   - Events to listen for:
     - `checkout.session.completed`
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `invoice.paid`
     - `invoice.payment_failed`
   - Copy the Signing Secret (`whsec_...`) to `STRIPE_WEBHOOK_SECRET`.
