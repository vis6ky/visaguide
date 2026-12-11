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

## 4. Affiliate Discovery, Safe Redirects & Conversion Webhooks (Phase 4)

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/affiliate/recommendations` (`GET /api/affiliates/offers` alias) | Public | Query: `?destinationCode=JP&productCategory=esim` (accepts `flights`, `hotels`, `travel_insurance`, `esim`, `airport_transfer`, `activities`, `evisa_service`) | `200 OK` `{ offers, recommendations, disclosureNotice }` (strictly returns `isActive && approvalStatus IN ('approved', 'active')` partners) |
| `POST /api/affiliate/click` (`POST /api/affiliates/click` alias) | Optional `Bearer <user_session>` | `.strict()` body `{ partnerId, linkId?, campaignId?, destinationCode, eligibilityCategorySnapshot, referrerSurface, sessionAnonHash?, consentGranted? }` (rejects client `targetUrl`) | `201 Created` `{ clickId, clickToken, resolvedRedirectUrl, disclosureText }` / `400` invalid / `403` unapproved, paused, or expired |
| `GET /api/affiliate/redirect/:id` | Optional `Bearer <user_session>` | Target `:id` is an approved `partnerId` or active `linkId` UUID; query `?destinationCode=JP&eligibilityCategorySnapshot=...&referrerSurface=...&consentGranted=false` (rejects `targetUrl`/`redirectUrl`/`redirect`/`url`/`next`/`to`) | `302 Found` (`Location: https://...&vg_click=vgclk_...&vg_dest=JP`) / `400` forbidden redirect param / `403` paused or expired / `404` missing |
| `POST /api/affiliate/conversions/webhook/:partnerId` | Raw-body HMAC-SHA256 (`X-Affiliate-Signature` or `X-Signature-256`) | `{ externalEventId, eventType, clickToken?, commissionStatus?, grossAmountCents?, commissionAmountCents, currency?, destinationCode?, occurredAt? }` | `200 OK` `{ accepted, duplicate, signatureVerified, conversion, reason }` / `401` invalid or missing HMAC signature |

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

---

## 6. Admin Affiliate Management & Revenue Reporting (Governance Admin Only)

All `/api/admin/affiliate/*` endpoints require a valid `VisaGovernanceStore` administrator token (`Bearer <admin_token>`) and explicitly reject user sessions (`vg_usr_*`) and B2B API keys (`vg_live_*` / `X-API-Key`) with HTTP `403`.

| Method & Path | Request Summary | Response / Status Codes |
| :--- | :--- | :--- |
| `GET /api/admin/affiliate/partners` | Lists all partners (including unapproved/draft/paused) and write-only credential summaries | `200 OK` `{ partners, credentialSummaries }` (never exposes plaintext secrets) |
| `POST /api/admin/affiliate/partners` | Registers a partner (`partnerId`, `partnerName`, `productCategory`, HTTPS `affiliateUrlTemplate`, `disclosureText`, etc.) | `201 Created` `{ partner }` / `400` non-HTTPS or private/SSRF host |
| `PATCH /api/admin/affiliate/partners/:partnerId` | Updates partner metadata, 8-state `approvalStatus`, `isActive`, `approvedDomains`, or markets | `200 OK` `{ partner }` / `404` |
| `POST /api/admin/affiliate/partners/:partnerId/credentials` | Encrypts partner `webhookSecret` / `apiKey` via AES-256-GCM at rest (`write-only`) | `200 OK` `{ credentialSummary }` |
| `GET /api/admin/affiliate/campaigns` | Optional `?partnerId=` filter | `200 OK` `{ campaigns }` |
| `POST /api/admin/affiliate/campaigns` | Creates campaign (`partnerId`, `campaignName`, `status`, `destinationMarkets`) | `201 Created` `{ campaign }` |
| `PATCH /api/admin/affiliate/campaigns/:campaignId` | Updates campaign status/markets/dates | `200 OK` `{ campaign }` |
| `GET /api/admin/affiliate/links` | Optional `?partnerId=` filter | `200 OK` `{ links }` |
| `POST /api/admin/affiliate/links` | Creates HTTPS link validated against partner `approvedDomains` | `201 Created` `{ link }` / `400` domain mismatch |
| `PATCH /api/admin/affiliate/links/:linkId` | Pauses, activates, expires, or updates destination link template | `200 OK` `{ link }` |
| `GET /api/admin/affiliate/reports` | Optional `?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD` | `200 OK` `AffiliateReportingSummary` (KPI totals + `byPartner`, `byCategory`, `byDestination`, `recentConversions`) |

---

## 7. Notifications, Travel Intelligence & Expiry Reminders (Phase 5)

| Method & Path | Auth | Request Summary | Response / Status Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/notifications` | `Bearer <user_session>` | Query: `?category=visa_rule_change&unreadOnly=true&limit=50&offset=0` | `200 OK` `{ notifications, totalCount, unreadCount, limit, offset }` |
| `PATCH /api/notifications/:notificationId/read` | `Bearer <user_session>` | `{ isRead: boolean }` | `200 OK` `{ notification }` / `403` / `404` |
| `PATCH /api/notifications/read-all` | `Bearer <user_session>` | — | `200 OK` `{ updatedCount }` |
| `DELETE /api/notifications/:notificationId` | `Bearer <user_session>` | — | `204 No Content` / `403` / `404` |
| `GET /api/notifications/unread-count` | `Bearer <user_session>` | — | `200 OK` `{ unreadCount }` |
| `GET /api/account/preferences` | `Bearer <user_session>` | — | `200 OK` `{ preferences: NotificationPreferenceRecord }` |
| `PUT /api/account/preferences` | `Bearer <user_session>` | `{ ruleChangeAlertsEnabled?, savedTripAlertsEnabled?, tripRemindersEnabled?, passportExpiryAlertsEnabled?, visaExpiryAlertsEnabled?, emailEnabled?, inAppEnabled?, preferredDaysBeforeTrip?, passportDaysBeforeExpiry?, visaDaysBeforeExpiry?, timezone?, quietHoursStart?, quietHoursEnd?, unsubscribeAll? }` | `200 OK` `{ preferences }` |
| `GET /api/account/expiry-reminders` | `Bearer <user_session>` | — | `200 OK` `{ reminders: ExpiryReminderRecord[] }` |
| `POST /api/account/expiry-reminders` | `Bearer <user_session>` | `{ reminderType: 'passport' \| 'visa', label, expiryDate, profileId? }` (rejects passport numbers/PII) | `201 Created` `{ reminder }` |
| `DELETE /api/account/expiry-reminders/:reminderId` | `Bearer <user_session>` | — | `204 No Content` / `403` / `404` |
| `GET /api/account/unsubscribe` | Public (Signed HMAC) | Query: `?email=...&token=...&sig=...` | `200 OK` `{ success: true, email }` (one-click unsubscribe) |
| `GET /api/admin/notifications/report` | `Bearer <admin_token>` | — | `200 OK` `NotificationReportPayload` (gateway status, totals, byCategory, recentRuleEvents, recentDeliveries) |
| `POST /api/admin/notifications/run-job` | `Bearer <admin_token>` | — | `200 OK` `AdminJobRunResult` (runs reminder & delivery retry cycle) |
| `POST /api/admin/notifications/deliveries/:deliveryId/retry` | `Bearer <admin_token>` | — | `200 OK` `{ delivery }` (forces manual delivery retry) |
