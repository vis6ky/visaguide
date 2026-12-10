# Commercial Privacy and Security Design

**Baseline Preserved:** Admin `scrypt` hardening, `ssrfGuard.ts`, exact-origin CORS (`https://visaguide.vis6ky.com`), and security headers remain unchanged.

---

## 1. Privacy by Design & PII Minimization

| Data Policy | Enforcement Mechanism |
| :--- | :--- |
| **No Sensitive Identity Documents** | Zod schemas, `assertNoSensitivePii()`, and PostgreSQL `CHECK` constraints (`chk_no_sensitive_passport_pii`) reject `passportNumber`, `passportScan`, `nationalId`, `dateOfBirth`, `dob`, `cardNumber`, `cvv`, and `ssn`. |
| **No Raw Payment Card Data** | Stripe/Paddle hosted checkout and client tokens handle PAN/CVV; backend persists only opaque `provider_customer_id`, `provider_subscription_id`, and `payload_sha256`. |
| **User Rights (GDPR Export & Erasure)** | `exportUserData(userId)` bundles all user profiles, trips, notification settings, and subscriptions in portable JSON. `deleteUserAccount(userId)` cascades deletions across profiles/trips/preferences/subscriptions and anonymizes historical affiliate click rows (`user_id = NULL`). |
| **Explicit Notification Consent** | `rule_change_alerts_enabled`, `saved_trip_alerts_enabled`, and `marketing_opt_in` default to `false`, recording `consent_recorded_at` and `unsubscribed_at` audit timestamps. |

---

## 2. Authentication, RBAC & Isolation Controls

1. **Three-Way Actor Separation:**
   - `admin`: Governance operators authenticating via existing `VisaGovernanceStore` (`admin-auth.json`) — exclusive access to `/api/admin/*`.
   - `user` / `b2b_customer`: Commercial users authenticating via Postgres-backed sessions — restricted to `/api/account/*`, `/api/billing/*`, and `/api/b2b/*` (self-owned resources only).
   - `b2b_api_key`: Programmatic `X-API-Key` callers — strictly scoped to `/api/v1/*` and explicitly blocked from `/api/admin/*`, `/api/account/*`, and `/api/billing/*`.
2. **IDOR Prevention:** Every profile, saved trip, subscription, B2B client, and API key lookup verifies `record.userId === req.auth.userId` (or `client.ownerUserId === req.auth.userId`) server-side, rejecting cross-tenant access with `403`.
3. **Secret Hygiene:**
   - Passwords hashed with random `16`-byte salt + `scrypt` (64-byte key) verified via `crypto.timingSafeEqual`.
   - API keys hashed via `HMAC-SHA256` with server-only `B2B_API_KEY_PEPPER`.
   - Payment webhooks verified against raw HTTP body bytes via `HMAC-SHA256` + `crypto.timingSafeEqual` **before** JSON deserialization or state mutation.
4. **Open Redirect Prevention:** `POST /api/affiliates/click` never redirects to client-supplied URLs; all outbound `https://` redirect targets are compiled strictly server-side from approved `affiliate_partners` templates.
5. **Immutable Commercial Audit Trail:** Sensitive mutations (`user.deleted`, `user.exported`, `subscription.payment_failed`, `webhook.signature_rejected`, `b2b.key_revoked`, `b2b.unauthorized_scope_blocked`) append immutable records to `commercial.commercial_audit_logs`.
