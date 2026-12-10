# Commercial Foundation Phase 0 — Test Report

**Date:** 2026-12-10  
**Scope:** Automated verification of Phase 0 commercial modules, PostgreSQL DDL isolation, security boundaries, and full regression preservation across all existing Visaguide eligibility engines and frontend UI tests.

---

## 1. Execution Summary

| Suite | Files | Passed | Failed | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Backend (`@visaguide/backend` via `vitest run`)** | 14 | 120 | 0 | Includes all 110 existing engine/governance/security tests + 10 new `commercialPhase0.test.ts` suites |
| **Frontend (`@visaguide/frontend` via `vitest run`)** | 5 | 22 | 0 | Full preservation of React UI, MapLibre styling, API separation, and governance modal flows |
| **Total Platform Regression & Phase 0** | **19** | **142** | **0** | Zero broken contracts; core eligibility outputs 100% preserved |

---

## 2. Phase 0 Commercial Test Matrix (`backend/tests/commercialPhase0.test.ts`)

| # | Test Scenario | Verified Behavior | Result |
| :---: | :--- | :--- | :---: |
| **1** | Free, Plus & Pro Traveller Entitlements | Core map & official provenance remain free on all plans; verified webhooks upgrade entitlements server-side ($0 -> $4.99 -> $9.99 tiers). | **PASS** |
| **2** | Expired & Canceled Subscriptions | Elapsed billing periods and `customer.subscription.deleted` events automatically downgrade user entitlements back to `free`. | **PASS** |
| **3** | Failed Payment (`past_due`) & Dunning | `invoice.payment_failed` sets `past_due`, honors bounded grace window, reverts to `free` once `graceUntil` expires, and writes audit entry. | **PASS** |
| **4** | Duplicate Webhook Idempotency | Replayed `(provider, providerEventId)` payloads return `duplicate: true` with zero subscription state mutation and audit trail log. | **PASS** |
| **5** | Invalid Webhook HMAC Signature | Constant-time `crypto.timingSafeEqual` rejects forged/tampered HMAC signatures with `signatureVerified: false`, zero state mutation, and audit log. | **PASS** |
| **6** | Affiliate Gating, Open-Redirect Safety & Neutrality | `pending_approval` partners are excluded and rejected on click; approved partners generate server-resolved `https://` URLs with `vgclk_` token and mandatory disclosure. | **PASS** |
| **7** | B2B API Key Hashing, Rotation, Revocation & Admin Isolation | Plain-text keys are never stored (`HMAC-SHA256` hash + prefix only); rotated/revoked keys fail immediately; B2B keys are blocked from `/api/admin/*`. | **PASS** |
| **8** | B2B Rate Limits & Monthly Quotas | Per-minute burst limit and monthly quota caps reject excess traffic (`429`, `0` billed units) and report accurate `B2BUsageSummary`. | **PASS** |
| **9** | Cross-User IDOR, PII Rejection & GDPR Rights | Cross-user trip reads/deletes fail with `403`; `passportNumber` and sensitive PII are rejected; account export bundles JSON; account deletion cascades & anonymizes clicks. | **PASS** |
| **10** | Existing Eligibility Parity & Postgres DDL Checks | Production `IN` baseline (`225` official rules, `AE: visa_required`, `GE: evisa`) and combined UAE-resident evaluation (`GE: visa_free` via `residence`) match unchanged; DDL schema constraints verified. | **PASS** |
