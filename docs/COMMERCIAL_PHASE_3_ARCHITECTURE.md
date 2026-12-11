# Visaguide Commercial Phase 3 — Architecture Specification

## Overview
Commercial Phase 3 establishes the complete, production-grade subscription and entitlement architecture for Visaguide. Built on top of Google AI Studio Starter Tier Cloud SQL (PostgreSQL 18.6) and Stripe Test Mode, this architecture provides secure, backend-authoritative tier resolution, checkout orchestration, customer portal management, and robust webhook event reconciliation.

## Core Architectural Principles
1. **Backend-Authoritative Entitlements:** The frontend never resolves or trusts its own subscription state. All feature gating and quota enforcement are evaluated server-side via `PostgresCommercialRepository.resolveUserEntitlements()`.
2. **Strict Visa Eligibility Independence:** Core visa eligibility computation (Passport, Residence, Third-Country Visas, and Combined Resolver) is **100% free and open to all users**. Subscription levels govern value-add collaboration features (e.g., saved trips quotas, family traveller profiles, rule change alerts) but never restrict visa rule accuracy or transparency.
3. **Provider Independence:** Database operations use Drizzle ORM over standard PostgreSQL connections compatible with Google Cloud SQL, Neon, and local PostgreSQL instances without vendor lock-in.
4. **Idempotent Webhook Processing:** All Stripe webhooks are verified using raw body signature checking (`stripe-signature`) and ledger-recorded event tracking (`payment_webhook_events`) to prevent duplicate processing or replay attacks.

## Component Stack
- **API Layer:** Express.js REST API with strict CORS, security headers, IP rate limiting, and Bearer token session authentication (`StagingSessionTokenService`).
- **Billing Service:** `StripeTestModeBillingService` wrapping official `stripe` SDK for test-mode (`sk_test_*`) checkout and customer portal sessions.
- **Repository Layer:** `PostgresCommercialRepository` executing Drizzle transactions for subscriptions, plans, audit logs, and entitlements.
- **Frontend Layer:** React 19 + Tailwind CSS single-page application integrating `AccountModal` with subscription plan comparison, Stripe Checkout redirection, and billing status dashboard.
