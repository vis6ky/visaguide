# Visaguide Commercial Phase 3 — Webhook & Event Lifecycle

## Webhook Security & Idempotency
- **Raw Body Verification:** Stripe webhook routes (`/api/billing/webhooks/stripe`) are registered with `express.raw({ type: 'application/json' })` prior to any JSON parsing middleware to preserve exact raw payload byte sequence for HMAC SHA-256 signature verification (`stripe-signature`).
- **Idempotency Ledger:** Each event ID (`event.id`) is recorded in `commercial_payment_webhook_events`. Duplicate deliveries return HTTP 200 with `{ duplicate: true }` and log a `webhook.duplicate_ignored` audit entry without re-triggering state mutations.

## Event Handlers
- `checkout.session.completed`: Associates Stripe customer ID with user and activates initial subscription.
- `customer.subscription.created` / `updated`: Synchronizes subscription plan, period start/end, and status (`active`, `past_due`, `canceled`, `incomplete`).
- `customer.subscription.deleted`: Marks subscription as `canceled` or `expired` and logs billing compliance audit.
- `invoice.paid`: Ensures period renewal and active status.
- `invoice.payment_failed`: Transitions subscription status to `past_due`.
