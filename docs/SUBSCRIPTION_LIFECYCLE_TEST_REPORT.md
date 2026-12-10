# Subscription Lifecycle Test Report

**Date:** 2026-12-10  
**Test Suites:** `backend/tests/commercialPhase0.test.ts` & `backend/tests/phase1StagingIntegration.test.ts` (against live Cloud SQL PostgreSQL)

---

## 1. Verified End-to-End Lifecycle Transitions

| Lifecycle Event / State | Trigger Tested | Database & Entitlement Result | Status |
| :--- | :--- | :--- | :---: |
| **Baseline Free Account** | `POST /api/account/register` | Resolves `free` (`coreEligibilityMapFree: true`, `maxSavedTrips: 3`) | **PASS** |
| **Checkout Activation** | Signed `checkout.session.completed` webhook (`cs_test_*`, `plus`) | Creates `commercial_user_subscriptions` (`status='active'`, `cus_test_*`, `sub_test_*`); `GET /api/billing/subscription` resolves `plus` | **PASS** |
| **Renewal & Plan Upgrade** | Signed `invoice.paid` (`pro_traveller`, extended `current_period_end`) | Updates subscription `planCode='pro_traveller'`, clears `graceUntil`, resolves `pro_traveller` (`maxSavedTrips: 100`) | **PASS** |
| **Payment Failure (Dunning)** | Signed `invoice.payment_failed` -> `past_due` with `graceUntil` | Keeps paid access strictly within bounded `graceUntil`; downgrades to `free` (`payment_failed_grace_expired`) once elapsed | **PASS** |
| **Expiration** | `current_period_end < now` | `resolveUserEntitlements` detects elapsed period and reverts entitlements automatically to `free` | **PASS** |
| **Refund Handling** | Signed `charge.refunded` webhook | Stamps `refunded_at`, marks `status='canceled'`, immediately revokes paid entitlements back to `free` (`subscription_refunded`) | **PASS** |
| **Explicit Cancellation** | Signed `customer.subscription.deleted` webhook | Marks `status='canceled'`, resets `planCode='free'`, writes `subscription.canceled` audit event | **PASS** |
| **Webhook Replay (Idempotency)** | Exact duplicate `event.id` (`evt_act_*`) re-sent over HTTP | Unique index `(provider, provider_event_id)` blocks double execution (`duplicate: true`), logs `webhook.duplicate_ignored` | **PASS** |
| **Forged Webhook Signature** | Tampered `Stripe-Signature` header over HTTP | Returns HTTP `401`, logs `webhook.signature_rejected`, leaves user subscription unchanged | **PASS** |
