# Subscription and Entitlement Policy

**Core Commitment:** The Visaguide global visa eligibility map (199 passports, 241 destinations, 3-layer combined evaluation, and official source provenance inspector) remains **100% free forever**.

---

## 1. Plan Catalog & Monthly Pricing (`SUBSCRIPTION_PLAN_CATALOG`)

| Feature / Entitlement | Free Explorer (`free`) | Plus (`plus`) | Pro Traveller (`pro_traveller`) |
| :--- | :--- | :--- | :--- |
| **Monthly Price** | **$0** | **$4.99 / mo** | **$9.99 / mo** |
| **Core Global Eligibility Map** | Included (`true`) | Included (`true`) | Included (`true`) |
| **3-Layer Evaluation (Passport + Residence + 3rd-Country Visas)** | Included (`true`) | Included (`true`) | Included (`true`) |
| **Official Source Citations & Provenance Inspector** | Included (`true`) | Included (`true`) | Included (`true`) |
| **Max Saved Traveller Profiles** | `1` | `5` | `15` |
| **Max Saved Multi-Destination Trips** | `3` | `25` | `100` |
| **Multi-Destination Comparison Limit** | `3` | `15` | `50` |
| **Automated Visa Rule-Change Alerts** | Disabled (`false`) | Weekly Digest (`weekly_digest`) | Real-Time Alerts (`real_time`) |
| **Ad-Free Experience (No Future Ad Slots)** | `false` | `true` | `true` |

---

## 2. Server-Side Entitlement Resolution Rules

Client-supplied plan badges or flags are **never trusted**. Every authenticated request resolves entitlements dynamically in `resolveUserEntitlements(userId)`:

| Subscription State | Condition | Effective Plan | Reason Code |
| :--- | :--- | :--- | :--- |
| **No Subscription** | No row in `user_subscriptions` | `free` | `null` |
| **`active`** | `now <= current_period_end` | Subscribed plan (`plus` / `pro_traveller`) | `null` |
| **`active`** | `now > current_period_end` (renewal missed) | **`free`** (auto-downgraded) | `subscription_period_elapsed` |
| **`canceled`** | `cancel_at_period_end === true` AND `now <= current_period_end` | Subscribed plan until period ends | `null` |
| **`canceled`** | `cancel_at_period_end === false` OR `now > current_period_end` | **`free`** | `subscription_canceled` |
| **`past_due`** | `grace_until !== null` AND `now <= grace_until` | Subscribed plan (dunning grace period) | `null` |
| **`past_due`** | `grace_until === null` OR `now > grace_until` | **`free`** | `payment_failed_grace_expired` |
| **`expired` / `incomplete`** | Any | **`free`** | `subscription_expired` / `subscription_incomplete` |

---

## 3. Webhook Lifecycle & Idempotency Rules

1. **Signature First:** Verify `Stripe-Signature` / `Paddle-Signature` over the raw byte buffer using `crypto.timingSafeEqual` before parsing business effects. Invalid signatures are logged to `commercial_audit_logs` (`webhook.signature_rejected`) and rejected with HTTP `401`.
2. **Idempotent Replay:** Every webhook carries `(provider, providerEventId)` checked against `commercial.payment_webhook_events`. Replayed events return `200 OK` (`duplicate: true`) with zero database mutation.
3. **Supported Events:**
   - `invoice.payment_succeeded` -> sets `status = 'active'`, clears `graceUntil`, updates billing period timestamps.
   - `invoice.payment_failed` -> sets `status = 'past_due'`, applies optional bounded grace window (`graceUntil`) or immediately triggers downgrade once expired.
   - `customer.subscription.updated` -> syncs plan upgrade/downgrade and `cancelAtPeriodEnd`.
   - `customer.subscription.deleted` -> marks `status = 'canceled'`, resets `planCode = 'free'`, disables paid alert notifications on next evaluation.
