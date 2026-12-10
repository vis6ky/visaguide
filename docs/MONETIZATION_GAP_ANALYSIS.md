# Monetization Gap Analysis

**Date:** 2026-12-10  
**Target State:** Hybrid Commercial Platform (Free Core Map + Travel Affiliates + Optional Plus/Pro Subscriptions + B2B Eligibility API)

---

## 1. Capability Gap Matrix

| Commercial Domain | Current State in Repo | Target Commercial State | Identified Gap & Complexity |
| :--- | :--- | :--- | :--- |
| **User Accounts & Auth** | Only single-tenant admin passcode auth (`admin-auth.json` + in-memory `sessions` Map) | Multi-user accounts (`users`, password hash or OAuth/session store), account deletion, GDPR JSON export | **High** — Need multi-user database schema, secure user session tokens, RBAC separating `user`, `b2b_customer`, and `admin` roles |
| **Saved Profiles & Trips** | Transient React state in `App.tsx` (lost on page refresh) | Saved traveller nationality/residence/document profiles (no passport numbers/scans) & multi-destination saved trips | **Medium** — Need PostgreSQL persistence (`traveller_profiles`, `saved_trips`) + ownership checks |
| **Subscriptions & Billing** | None | Free (`$0`), Plus (`$4.99/mo`), Pro Traveller (`$9.99/mo`); checkout sessions; idempotent webhook handler | **High** — Need server-side entitlement resolver, payment webhook signature verifier, `webhook_events` idempotency table, subscription lifecycle transitions (`active`, `past_due`, `canceled`, `expired`) |
| **Notification Preferences** | None | Email/in-app change alerts for saved trips and visa rule changes with explicit opt-in consent | **Medium** — Need `notification_preferences` schema + unsubscribe/consent audit timestamps |
| **Affiliate Architecture** | None | Central registry of travel partners (eVisa services, travel insurance, flights/hotels, eSIM) with strict `approved` gating, disclosures, and click attribution | **Medium** — Need `affiliate_partners` + `affiliate_clicks` tables, disclosure UI contracts, zero influence on eligibility engine outputs |
| **B2B Eligibility API** | Public `POST /api/eligibility/evaluate` (unmetered, unkeyed) | Versioned `/api/v1/eligibility/evaluate` with customer registration, SHA-256 hashed API keys (`vg_live_...`), rotation, revocation, tier rate limits, monthly usage metering | **High** — Need `b2b_clients`, `b2b_api_keys`, `b2b_usage_logs`, quota enforcement middleware, separate public B2B documentation |
| **Database Infrastructure** | Local JSON files (`visa-governance.json`) | PostgreSQL (e.g., Cloud SQL / managed Postgres) for commercial tables; JSON rule bundles retained for eligibility rules | **High** — Need SQL migrations, connection pooling, parameterized query layer |
| **Monitoring & Commercial Audit** | Rule governance audit trail only (`RuleChangeAuditEntry`) | Immutable `commercial_audit_logs` tracking plan changes, webhook events, API key lifecycle, account deletions, and data exports | **Medium** — Need append-only commercial audit sink |

---

## 2. Strategic Non-Goals & Guardrails

1. **No Core Map Paywall:** Free users must retain full access to the 199-passport, 241-destination interactive map, 3-layer evaluation, and source provenance inspector.
2. **Eligibility Neutrality:** Commercial affiliate partnerships, partner commission tiers, or user subscription tier must **never** alter `visa_free`, `visa_on_arrival`, `evisa`, `eta`, `visa_required`, `no_admission`, `more_information_required`, or `unknown` outputs.
3. **Zero PII Over-Collection:** Visaguide must never collect passport numbers, national ID numbers, dates of birth, or passport image scans.
4. **No Unverified Partner Claims:** Affiliate providers must carry `approvalStatus: 'pending_approval' | 'approved' | 'suspended' | 'rejected'` and omit commission rates unless contractually confirmed.

---

## 3. Estimated Pre-Launch Dependencies & Cost Drivers (Informational — No Paid Services Provisioned in Phase 0)

- **Managed PostgreSQL (e.g., Cloud SQL Developer / Supabase / Neon / RDS):** ~$0–$15/mo initial tier (scale-to-zero / micro instance).
- **Payment Processor (Stripe / Paddle):** Transaction fee (~2.9% + $0.30 per successful charge; $0 fixed monthly fee).
- **Transactional Email (Postmark / Resend / SES) for rule-change alerts & receipts:** Free tier up to 100–3,000 emails/mo, ~$10–$15/mo thereafter.
- **Independent Backend Hosting (Node.js 22 container / VPS):** Existing Node.js hosting budget (~$5–$20/mo).
- **Frontend Static Hosting:** Existing Hostinger Single plan ($0 incremental).
