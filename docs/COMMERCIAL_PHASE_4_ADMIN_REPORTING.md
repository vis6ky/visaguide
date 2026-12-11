# Visaguide Commercial Phase 4 — Admin Governance & Revenue Reporting

## 1. Strict Governance-Admin RBAC Isolation

All Phase 4 partner management, campaign/link authoring, credential storage, and revenue analytics endpoints live under `/api/admin/affiliate/*` in `backend/src/routes/adminRoutes.ts` and are guarded by `requireAdmin` (`VisaGovernanceStore.verifySessionToken`):

- **Allowed:** Valid governance admin session tokens issued by `/api/admin/auth/login` (or `VISA_ADMIN_TOKEN`).
- **Rejected (`HTTP 401` / `403`):** Unauthenticated requests, consumer account bearer tokens (`vg_usr_*`), B2B API tokens (`vg_live_*`), and `X-API-Key` credentials cannot access `/api/admin/affiliate/*`.

## 2. Admin Affiliate API Endpoints

- `GET /api/admin/affiliate/partners` — Lists all partners across every lifecycle state (`draft`, `pending_approval`, `approved`, `active`, `paused`, `suspended`, `rejected`, `terminated`) plus write-only `credentialSummaries`.
- `POST /api/admin/affiliate/partners` & `PATCH /api/admin/affiliate/partners/:partnerId` — Register partners, transition approval status, toggle `isActive`, manage `approvedDomains`, and configure verified commission models / attribution windows.
- `POST /api/admin/affiliate/partners/:partnerId/credentials` — Stores write-only AES-256-GCM encrypted `webhookSecret` and `apiKey`.
- `GET / POST / PATCH /api/admin/affiliate/campaigns` — Manage destination-targeted campaigns and active windows (`startsAt` / `endsAt`).
- `GET / POST / PATCH /api/admin/affiliate/links` — Manage HTTPS link templates (validated against partner `approvedDomains`) and link statuses (`active`, `paused`, `expired`, `revoked`).
- `GET /api/admin/affiliate/reports?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD` — Aggregates tracked clicks and conversion events across optional UTC date bounds.

## 3. Affiliates & Revenue Console Tab (`AdminGovernanceModal.tsx`)

The governance modal includes an **Affiliates & Revenue** tab (`activeTab === 'affiliates'`) containing:

1. **Date-Window Filters & Honest Empty/Zero Notice:** Optional `dateFrom` / `dateTo` filters and an explicit notice confirming *"Real tracked events only — zero fabricated projections."*
2. **KPI Summary Cards:**
   - **Partners / Links:** Total registered partners alongside active count.
   - **Tracked Clicks / Conversions:** Total outbound clicks, conversions, and reversals.
   - **Estimated & Pending:** Separated `estimatedCommissionCents` and `pendingCommissionCents`.
   - **Confirmed, Paid & Reversed:** Separated `confirmedCommissionCents`, `paidCommissionCents`, and `reversedCommissionCents`.
3. **Segmented Breakdown Views:** Switchable tables for **By Partner**, **By Category**, **By Destination**, and **Recent Conversions** (`externalEventId`, `eventType`, `commissionStatus`, `destinationCode`, `commissionAmountCents`, `occurredAt`).
4. **Partner, Campaign & Link Controls:** Forms and inline actions to register partners, update approval status dropdowns, pause/enable partners/campaigns/links, and rotate write-only encrypted webhook/API secrets.

## 4. Zero Fabricated Revenue Guarantee

Commission reporting aggregates solely persisted PostgreSQL rows in `commercial_affiliate_clicks` and `commercial_affiliate_conversions`. When no events have occurred in the selected range, totals report `0` (`$0.00`) without synthetic forecasts, mocked payouts, or placeholder conversion logs.
