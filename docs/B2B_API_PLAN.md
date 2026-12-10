# B2B Eligibility API Plan

**Target Endpoints:** Versioned `/api/v1/eligibility/evaluate`, `/api/v1/destinations`, `/api/v1/rules/:passportCode/:destinationCode`  
**Audience:** Online travel agencies (OTAs), airlines, relocation platforms, corporate travel tools, and visa concierge services.

---

## 1. B2B Tiers & Quotas

| Tier Enum | Monthly Quota (Requests) | Per-Minute Burst Limit | Key Features |
| :--- | :--- | :--- | :--- |
| `b2b_starter` | `25,000 / mo` | `60 req/min` | Single-passport & 3-layer combined eligibility API, provenance metadata |
| `b2b_growth` | `250,000 / mo` | `300 req/min` | Multi-key rotation, destination catalog sync, usage dashboard |
| `b2b_enterprise` | `2,500,000 / mo` | `1,500 req/min` | Custom SLA, webhook rule-change feeds, dedicated commercial support |

> *Commercial pricing for B2B plans is intentionally unfinalized in Phase 0 and awaits stakeholder commercial sign-off.*

---

## 2. API Key Lifecycle & Storage Security

1. **Key Format:** `vg_live_<8-char-hex-prefix>_<32-char-base64url-secret>`.
2. **Hash-Only Storage:** Plain-text secrets are **never** stored in PostgreSQL or logs. The backend computes `HMAC-SHA256(rawKey, B2B_API_KEY_PEPPER)` and stores only `key_prefix` and `key_hash`. The full secret is shown exactly once in the creation/rotation HTTP response.
3. **Instant Rotation & Revocation:**
   - Calling `rotateB2BApiKey` marks the prior key `rotated` with an immediate `revoked_at` timestamp and returns a brand-new key.
   - Calling `revokeB2BApiKey` sets `status = 'revoked'` immediately; subsequent requests return `401 Unauthorized`.
4. **Strict Admin Isolation:** `authenticateB2BApiKey` explicitly checks and blocks any request path beginning with `/api/admin` (`403 Forbidden` + `b2b.unauthorized_scope_blocked` audit log). B2B keys can only access read-only scoped `/api/v1/*` routes matching their `scopes` array.

---

## 3. Metering & Rate-Limit Enforcement

- Every authenticated `/api/v1/*` call evaluates:
  1. Per-minute burst window (`lastMinuteCount + 1 <= perMinuteLimit`).
  2. Monthly quota (`currentMonthUsed + requestUnits <= monthlyQuota`).
- Exceeding either limit writes a `429` telemetry event to `commercial.b2b_usage_logs` (with `0` billed `request_units`), emits a `b2b.quota_exceeded` audit record, and rejects the request cleanly with standard rate-limit headers.
- Usage summaries (`GET /api/b2b/clients/:clientId/usage`) report `usedUnits`, `remainingUnits`, `monthlyQuota`, `perMinuteLimit`, and `activeKeysCount` for self-service transparency and invoicing.
