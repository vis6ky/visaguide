# Visaguide Commercial Phase 4 — Affiliate Partner Registry & Lifecycle

## 1. Supported Travel Service Categories

Initial categories supported across database validation, Zod schemas, shared types, and frontend display:

1. **Flights** (`flights`)
2. **Hotels** (`hotels`)
3. **Travel Insurance** (`travel_insurance`)
4. **eSIM** (`esim`)
5. **Airport Transfers** (`airport_transfer`, API input alias `airport_transfers` normalized automatically)
6. **Activities & Experiences** (`activities`)
7. **Visa Assistance Services** (`evisa_service`) — always displayed separately below direct official government application links.

## 2. Partner Approval Lifecycle & Gating

Every partner holds an explicit `approvalStatus` and boolean `isActive` flag:

| Status | Public Recommendation Visibility | Outbound Redirect / Click Allowed | Intended Use |
| :--- | :--- | :--- | :--- |
| `draft` | Hidden | Blocked (`403`) | Initial partner entry before submitting application |
| `pending_approval` | Hidden | Blocked (`403`) | Default status when awaiting affiliate network approval |
| `approved` | Visible if `isActive=true` | Allowed | Program approved; ready for campaign activation |
| `active` | Visible if `isActive=true` | Allowed | Actively running partner program |
| `paused` | Hidden | Blocked (`403`) | Temporarily halted by Visaguide admin |
| `suspended` | Hidden | Blocked (`403`) | Compliance or tracking issue under investigation |
| `rejected` | Hidden | Blocked (`403`) | Affiliate application declined |
| `terminated` | Hidden | Blocked (`403`) | Program agreement ended permanently |

Repository guard `isPartnerPubliclyActive` enforces:

```ts
partner.isActive && (partner.approvalStatus === 'approved' || partner.approvalStatus === 'active')
```

If an admin attempts to register or update a partner with `isActive: true` while `approvalStatus` is `draft`, `pending_approval`, `paused`, `suspended`, `rejected`, or `terminated`, the repository forces `isActive = false`.

## 3. Partner Registry Metadata

Partners store only factual, verifiable program metadata:
- Identity & network: `partnerId`, `partnerName`, `affiliateNetwork`, `productCategory`
- URLs & domain allowlist: `affiliateUrlTemplate`, `websiteUrl`, `affiliateProgramUrl`, `approvedDomains`
- Commercial & market scope: `approvedDestinationMarkets`, `supportedCurrencies`, `permittedProducts`, `disclosureText`, `commissionModel` (nullable until verified), `attributionWindowDays` (nullable until verified), `trackingRequirements`
- Sandbox marker: `isTestPartner` (`boolean`) so non-production fixtures are transparently labeled `Test / Sandbox Partner` in UI cards.

## 4. Encrypted Partner Credentials (Write-Only)

Partner API keys and HMAC webhook secrets are encrypted server-side using `AffiliateCredentialCipher` (`AES-256-GCM`, 12-byte random IV, 16-byte authentication tag) keyed from `AFFILIATE_CREDENTIAL_ENCRYPTION_KEY` before saving to `commercial_affiliate_partner_credentials`. Admin read endpoints return `AffiliatePartnerCredentialSummary` booleans (`hasWebhookSecret`, `hasApiKey`, `encryptionKeyVersion`, `keyLabel`, `updatedAt`) and never expose plaintext secrets.
