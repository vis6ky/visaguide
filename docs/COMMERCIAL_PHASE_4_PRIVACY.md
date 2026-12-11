# Visaguide Commercial Phase 4 — Privacy, Consent & Affiliate Security

## 1. Data Minimization & No Sensitive Passport Leakage

`commercial_affiliate_clicks` and affiliate recommendation requests strictly avoid collecting sensitive traveller PII:

- **Never stored or transmitted to affiliate partners:** Passport numbers, passport document scans, dates of birth, street addresses, account emails, raw IP addresses, or `User-Agent` strings are never persisted in `commercial_affiliate_clicks` or appended to outbound partner URLs.
- **Query & Redirect Payload Scope:** Recommendation queries (`GET /api/affiliate/recommendations` / `/api/affiliates/offers`) receive only optional `destinationCode` and `productCategory`. Outbound redirect URLs carry only server-generated opaque `vg_click` (`vgclk_<24-hex>`) and `vg_dest` destination ISO codes (`resolveAffiliateRedirectUrl`).

## 2. Opt-In Attribution Consent (`consentGranted`)

- `consentGranted` defaults to `false` in `CountryDetailPanel.tsx`, `AccountModal.tsx`, `GET /api/affiliate/redirect/:id`, and `commercial_affiliate_clicks`.
- When `consentGranted === false`:
  - `POST /api/affiliate/click` and `GET /api/affiliate/redirect/:id` strip `sessionAnonHash` (`null`) before writing to PostgreSQL (`sanitizedSessionHash`).
  - `GET /api/affiliate/redirect/:id` only forwards `sessionAnonHash` when `consentGranted=true`.
- Users can toggle the *"Allow anonymous referral attribution"* opt-in checkbox directly beneath the partner offer section before opening any third-party link.

## 3. Account Deletion & Foreign-Key Anonymization

- `commercial_affiliate_clicks.user_id` uses `REFERENCES public.commercial_users(user_id) ON DELETE SET NULL`.
- When an authenticated user executes `DELETE /api/account/me` (or `DELETE /api/account`), `PostgresCommercialRepository.deleteUserAccount` hard-deletes the `commercial_users` row (cascading personal traveller profiles, saved trips, preferences, and session/verification tokens) while PostgreSQL automatically sets `user_id = NULL` on any prior `commercial_affiliate_clicks` rows—eliminating personal identity linkage while preserving aggregate, non-PII click telemetry.

## 4. Transparent Disclosures & Safe Outbound Navigation

- Every public offer response includes a global `disclosureNotice` plus partner-specific `disclosureText`.
- Both `CountryDetailPanel.tsx` and `AccountModal.tsx` render a clear *"Optional Partner Links"* heading, disclosure notice, and explicit **`Test / Sandbox Partner`** indicator whenever `isTestPartner === true`.
- Outbound partner links render purely as standard `<a target="_blank" rel="noopener noreferrer">` elements pointing to `/api/affiliate/redirect/:id`, preventing reverse-tabnabbing (`noopener`) and avoiding `window.open` / `window.alert`.
- Affiliate offers are visually separated below official visa eligibility guidance and never reorder, boost, or modify visa rules or confidence classifications.

## 5. Encrypted Credentials & Client-Side Secret Hygiene

- Partner webhook secrets and API keys are stored exclusively server-side in `commercial_affiliate_partner_credentials` using AES-256-GCM (`AffiliateCredentialCipher` in `backend/src/commercial/affiliateAdapter.ts`), with per-record 96-bit random IVs and 128-bit GCM authentication tags.
- `GET /api/admin/affiliate/partners` and `POST /api/admin/affiliate/partners/:partnerId/credentials` return only metadata (`AffiliatePartnerCredentialSummary`: `hasWebhookSecret`, `hasApiKey`, `keyLabel`, `encryptionKeyVersion`, `updatedAt`)—plaintext secrets are write-only and never returned over HTTP.
- Governance admin tokens, affiliate webhook secrets, and partner API keys are never persisted in browser `localStorage` or `sessionStorage`.
