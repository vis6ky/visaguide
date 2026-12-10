# Commercial API Specification (Phase 0 Contract)

**Status:** Phase 0 Contract Specification (Unmounted in `backend/src/app.ts` until Phase 1 approval; existing `/api/*` eligibility & `/api/admin/*` routes remain unchanged).

---

## 1. Existing Public & Admin Endpoints (Retained Unchanged)

- Existing public endpoints (`GET /api/health`, `GET /api/destinations`, `GET /api/passports/:passportCode`, `POST /api/eligibility/evaluate`, `GET /api/rules/*`, `GET /api/sources`, `POST /api/visa/refresh`, etc.) remain **unmetered and free** for the Visaguide web platform.
- Existing `/api/admin/*` endpoints remain exclusively protected by `VisaGovernanceStore` admin tokens and **must explicitly reject** user sessions and B2B `X-API-Key` tokens.

---

## 2. Account, Profile & Saved Trip Contracts

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `POST /api/account/register` | Public (Rate-limited) | `{ email, password (min 10 chars) }` | `201 Created` `{ user: CommercialUserRecord }` |
| `POST /api/account/login` | Public (Exponential Auth Limiter) | `{ email, password }` | `200 OK` `{ token, user, entitlements }` |
| `GET /api/account/me` | `Bearer <user_session>` | — | `200 OK` `{ user, entitlements, notificationPreferences }` |
| `POST /api/account/export` | `Bearer <user_session>` | — | `200 OK` `AccountExportPayload` (full JSON GDPR export) |
| `DELETE /api/account` | `Bearer <user_session>` | `{ confirmEmail }` | `204 No Content` (cascades profiles, trips, prefs; anonymizes clicks) |
| `GET /api/account/profiles` | `Bearer <user_session>` | — | `200 OK` `{ profiles: TravellerProfileRecord[] }` |
| `PUT /api/account/profiles/:profileId?` | `Bearer <user_session>` | `{ label, citizenshipCode, passportValidity?, residenceCode?, residencePermit?, additionalDocuments[] }` (rejects `passportNumber`/`passportScan`) | `200 OK` / `201 Created` `{ profile }` / `403` plan limit |
| `GET /api/account/trips` | `Bearer <user_session>` | — | `200 OK` `{ trips: SavedTripRecord[] }` |
| `POST /api/account/trips` | `Bearer <user_session>` | `{ title, passportCode, residenceCode?, destinationCodes[], plannedStayDays? }` | `201 Created` `{ trip }` / `403` plan limit |
| `DELETE /api/account/trips/:tripId` | `Bearer <user_session>` | Ownership verified server-side | `204 No Content` / `403` / `404` |
| `PATCH /api/account/notifications` | `Bearer <user_session>` | `{ ruleChangeAlertsEnabled?, savedTripAlertsEnabled?, marketingOptIn?, unsubscribeAll? }` | `200 OK` `NotificationPreferenceRecord` (`403` if Free plan enables paid alerts) |

---

## 3. Subscription Plans, Checkout & Payment Webhooks

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/billing/plans` | Public | — | `200 OK` `{ plans: PlanEntitlements[] }` (`free`, `plus`, `pro_traveller`) |
| `GET /api/billing/subscription` | `Bearer <user_session>` | — | `200 OK` `{ subscription, resolvedEntitlements }` |
| `POST /api/billing/checkout-session` | `Bearer <user_session>` | `{ planCode: 'plus' \| 'pro_traveller', successUrl, cancelUrl }` (redirect URLs allowlisted to `CORS_ALLOWED_ORIGINS`) | `201 Created` `{ checkoutUrl, sessionId }` |
| `POST /api/billing/portal-session` | `Bearer <user_session>` | `{ returnUrl }` | `201 Created` `{ portalUrl }` |
| `POST /api/billing/webhooks/:provider` | Raw-body HMAC Signature (`Stripe-Signature` / `Paddle-Signature`) | Raw JSON `Buffer` verified **before** `express.json()`; payload parsed into `PaymentWebhookPayload` | `200 OK` (`processed` or `ignored_duplicate`), `400` malformed, `401` invalid signature |

---

## 4. Affiliate Discovery & Click Tracking Contracts

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/affiliates/offers` | Public | Query: `?destinationCode=JP&productCategory=esim` | `200 OK` `{ offers: AffiliateOfferView[] }` (strictly returns `approved && isActive` partners with `disclosureText`) |
| `POST /api/affiliates/click` | Optional `Bearer <user_session>` | `{ partnerId, destinationCode, eligibilityCategorySnapshot, referrerSurface }` (never accepts client `targetUrl`) | `201 Created` `{ clickToken, resolvedRedirectUrl, disclosureText }` / `403` unapproved partner |

---

## 5. B2B Customer API Key Management & Versioned Public API

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `POST /api/b2b/clients` | `Bearer <user_session>` | `{ companyName, billingEmail, planTier }` | `201 Created` `{ client: B2BClientRecord }` |
| `GET /api/b2b/clients/:clientId/keys` | `Bearer <user_session>` (Owner) | — | `200 OK` `{ keys: B2BApiKeyRecord[] }` (prefixes & metadata only; never hashes or secrets) |
| `POST /api/b2b/clients/:clientId/keys` | `Bearer <user_session>` (Owner) | `{ label, scopes?, expiresAt? }` | `201 Created` `{ keyRecord, rawApiKey }` (secret returned once) |
| `POST /api/b2b/keys/:keyId/rotate` | `Bearer <user_session>` (Owner) | — | `201 Created` `{ keyRecord, rawApiKey }` (previous key marked `rotated` immediately) |
| `DELETE /api/b2b/keys/:keyId` | `Bearer <user_session>` (Owner) | — | `200 OK` `{ keyRecord }` (`status: 'revoked'`) |
| `GET /api/b2b/clients/:clientId/usage` | `Bearer <user_session>` (Owner) | — | `200 OK` `B2BUsageSummary` |
| `POST /api/v1/eligibility/evaluate` | `X-API-Key: vg_live_...` (`eligibility:read`) | `EvaluateEligibilityRequest` | `200 OK` `EvaluateEligibilityResponse` + rate-limit headers (`X-RateLimit-Remaining`, `X-Quota-Remaining`) or `401`/`403`/`429` |
| `GET /api/v1/destinations` | `X-API-Key: vg_live_...` (`destinations:read`) | — | `200 OK` `DestinationsResponse` |
