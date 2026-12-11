# Visaguide Commercial Phase 3 — Security Audit & Threat Mitigation

## Security Verification Summary
1. **Unauthorized Checkout Prevention:** All checkout session creation endpoints (`POST /api/billing/checkout-session`) require a valid authenticated commercial user session (`requireCommercialUser`).
2. **Price Manipulation Protection:** Frontend never transmits prices or plan entitlements. Plan selection is restricted to Enum validation (`plus`, `pro_traveller`), and prices are resolved server-side from Stripe price configurations.
3. **Cross-User Access Protection (IDOR):** All subscription and portal endpoints verify that the target user ID strictly matches the authenticated session (`req.commercialAuth.userId`).
4. **Webhook Signature Verification & Replay Protection:** Raw body HMAC verification rejects invalid signatures (`401 Unauthorized`), and idempotency tracking prevents duplicate event execution (`200 OK` with duplicate flag).
5. **Secret Hygiene:** No Stripe secret keys or webhook secrets are exposed to the frontend or included in build artifacts.
