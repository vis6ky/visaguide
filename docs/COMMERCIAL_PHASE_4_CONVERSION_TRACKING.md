# Visaguide Commercial Phase 4 — Conversion Webhook Ingestion & Commission Lifecycle

## 1. Webhook Endpoint & Raw-Body Signature Verification

- **Endpoint:** `POST /api/affiliate/conversions/webhook/:partnerId`
- **Headers:** `X-Affiliate-Signature` (preferred) or `X-Signature-256`, formatted as hex or `sha256=<64-hex-chars>`.
- **Verification:** `app.ts` preserves the exact raw HTTP request bytes on `req.rawBody` inside `express.json({ verify })` (or raw `Buffer` if passed directly). `GenericWebhookAffiliateAdapter.verifyPostbackSignature` resolves the partner's decrypted `webhookSecret` from `commercial_affiliate_partner_credentials` (falling back to `AFFILIATE_WEBHOOK_SECRET` when unconfigured per-partner) and performs timing-safe `crypto.timingSafeEqual` verification over HMAC-SHA256.
- Unverified or missing signatures return `HTTP 401` and log `affiliate.conversion_signature_rejected` without inserting conversion records.

## 2. Idempotent Deduplication

`commercial_affiliate_conversions` enforces a database unique index `uq_affiliate_conversions_partner_event` on `(partner_id, external_event_id)`.

- Replaying an already-processed webhook postback returns `HTTP 200` with `{ accepted: true, duplicate: true }` and records an `affiliate.conversion_duplicate_ignored` audit event.
- Concurrent identical postbacks hit the unique index catch path and also return `duplicate: true` without double-counting commissions.

## 3. Click Correlation & Commission Lifecycle Separation

- When `clickToken` is included in the postback payload, `ingestAffiliateConversion` correlates it against `commercial_affiliate_clicks` for that `partnerId` and populates `clickId` and fallback `destinationCode`.
- Commission amounts are stored in integer minor units (`commissionAmountCents`, `grossAmountCents`) alongside ISO currency and never conflated across statuses:
  - `estimated`: projected referral signal (`click` / `referral` events).
  - `pending`: partner-reported conversion awaiting partner/network validation window.
  - `confirmed`: approved commission payable by partner/network.
  - `reversed`: cancelled, refunded, or chargeback event (`eventType: 'reversal'` always normalizes to `commissionStatus: 'reversed'` with positive `reversedCommissionCents` accounting).
  - `paid`: settled payout confirmed by partner.

## 4. Supported Event Types

`click`, `referral`, `conversion`, `reversal`, `commission_adjustment`. All values are normalized via `normalizePostbackPayload` and persisted with `payloadSha256` integrity digests.
