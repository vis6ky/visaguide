# Visaguide Commercial Phase 4 — Affiliate Architecture

## 1. Core Architectural Principles

1. **Zero Eligibility Engine Coupling:** Visaguide's Layer 1 (Passport), Layer 2 (Residence), Layer 3 (Third-Country Visa), and Combined Eligibility Resolver operate strictly on verified government/embassy rules (`VisaGovernanceStore`). Affiliate partners, links, campaigns, and commission metrics have zero influence over visa categories, confidence badges, freshness timestamps, sorting, or source citations.
2. **Provider-Independent Foundation:** Partner integration runs behind `AffiliateProviderAdapter` and `AffiliateAdapterRegistry` in `backend/src/commercial/affiliateAdapter.ts`. Network-specific behaviors (outbound link decoration, HMAC postback verification, commission normalization) are cleanly encapsulated without locking Visaguide into a single third-party affiliate network.
3. **No Live Partnership Fabrication:** Visaguide ships zero hardcoded live partner approvals, commission payouts, pricing quotes, or booking availability. When no approved partner matches a destination, the UI renders an honest empty state. Test/sandbox fixtures are explicitly labeled `isTestPartner: true`.
4. **Zero Added Cost:** Runs directly on the existing Express + TypeScript backend, React + Vite frontend, and Google AI Studio Starter Tier Cloud SQL PostgreSQL 18 instance (`0003_commercial_phase4_affiliate_platform.sql`).

## 2. Database Schema Extensions (PostgreSQL)

Migration `backend/db/migrations/0003_commercial_phase4_affiliate_platform.sql` and `src/db/schema.ts` extend the commercial schema from 16 to 20 tables:

- `commercial_affiliate_partners` (extended): partner lifecycle status (`draft`, `pending_approval`, `approved`, `active`, `paused`, `suspended`, `rejected`, `terminated`), `affiliate_network`, `website_url`, `affiliate_program_url`, `approved_destination_markets`, `supported_currencies`, `commission_model`, `attribution_window_days`, `tracking_requirements`, `approved_domains`, `is_test_partner`, plus SQL `CHECK` constraints requiring `^https://` on all external URLs.
- `commercial_affiliate_campaigns`: campaign grouping per partner, target category, destination markets, active window (`starts_at`, `ends_at`), and status (`draft`, `active`, `paused`, `archived`).
- `commercial_affiliate_links`: destination-level HTTPS referral templates validated against partner `approved_domains`, status (`active`, `paused`, `expired`, `revoked`), optional `expires_at`, and campaign association.
- `commercial_affiliate_clicks` (extended): privacy-minimized referral log storing `link_id`, `campaign_id`, `consent_granted`, `session_anon_hash` (null when consent denied), `destination_code`, `eligibility_category_snapshot`, server-generated `click_token` (`vgclk_...`), `resolved_redirect_url`, and `referrer_surface`.
- `commercial_affiliate_conversions`: idempotent conversion and reversal ledger keyed by unique `(partner_id, external_event_id)`, linked optionally via `click_id` / `click_token`, storing separated `commission_status` (`estimated`, `pending`, `confirmed`, `reversed`, `paid`), `event_type`, `commission_amount_cents`, `currency`, `signature_verified`, and `payload_sha256`.
- `commercial_affiliate_partner_credentials`: write-only AES-256-GCM encrypted store (`encrypted_payload`, `encryption_iv`, `encryption_tag`, `encryption_key_version`) for partner webhook secrets and API keys.

## 3. Component Boundaries

- **Shared Contracts (`shared/types/src/commercial.ts`):** Canonical TypeScript interfaces shared across backend and frontend (`AffiliatePartnerRecord`, `AffiliateCampaignRecord`, `AffiliateLinkRecord`, `AffiliateOfferView`, `AffiliateClickRecord`, `AffiliateConversionRecord`, `AffiliateReportingSummary`, `AffiliatePartnerCredentialSummary`).
- **Adapter & Security Layer (`backend/src/commercial/affiliateAdapter.ts`):** HTTPS/SSRF validation, domain allowlist checking, URL template resolution, AES-256-GCM cipher (`AffiliateCredentialCipher`), and timing-safe HMAC-SHA256 verification.
- **Repository (`backend/src/commercial/postgresCommercialRepository.ts`):** Transactional PostgreSQL persistence, approval gating, idempotent webhook ingestion, audit logging, and revenue aggregation.
- **Public & Admin API Surfaces:**
  - `backend/src/routes/commercialStagingRoutes.ts`: Public recommendations, click logging, server-side `302` redirect handler, and HMAC conversion webhook receiver.
  - `backend/src/routes/adminRoutes.ts`: Governance-admin-only `/api/admin/affiliate/*` management and reporting routes.
- **Frontend UI (`CountryDetailPanel.tsx`, `AccountModal.tsx`, `AdminGovernanceModal.tsx`):** Calm, clearly disclosed referral cards strictly separated from official visa rules, plus the **Affiliates & Revenue** console tab.
