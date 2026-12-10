# Affiliate Integration Plan

**Principle:** Commercial neutrality is non-negotiable. Affiliate partners never alter visa eligibility outcomes, categories, conditions, or confidence ratings.

---

## 1. Strict Commercial Neutrality Rules

1. **Eligibility Independence:** `CombinedEligibilityResolver` and Layer 1–3 engines receive zero knowledge of affiliate partners or commission agreements. A country requiring `visa_required` or `evisa` never changes category or sorting priority to promote an affiliate offer.
2. **Official Source Priority:** Official government portals (`official_gov`, `official_embassy`, `intergovernmental`) listed in `Result.sources` remain the primary citations in `CountryDetailPanel`. Any optional commercial partner link (e.g., third-party eVisa concierge or travel insurance) is rendered in a clearly separated **"Travel Services (Partner Offer)"** container below official citations.
3. **No Invented Approvals or Commission Claims:** Every partner record defaults to `approvalStatus: 'pending_approval'`, `isActive: false`, and `commissionRateInfo: null`. Public `GET /api/affiliates/offers` strictly filters out any partner without `approvalStatus === 'approved' && isActive === true`.

---

## 2. Candidate Product Verticals (Schema-Supported, Pending Commercial Sign-Off)

| Category Enum | Target Traveller Need | Eligibility Context When Relevant | Required Disclosure |
| :--- | :--- | :--- | :--- |
| `evisa_service` | Optional third-party assistance for `evisa` / `eta` / `visa_required` | Shown separately alongside free official portal link | *"Optional paid partner service. You can always apply directly via the official government link above. Visaguide may earn a commission."* |
| `travel_insurance` | Schengen / medical coverage proof often required by entry conditions | Destinations noting travel/health insurance conditions | *"Sponsored travel insurance partner. Compare independently; Visaguide may earn an affiliate commission."* |
| `esim` | International mobile connectivity | Any international destination (`destinationCode`) | *"Partner offer: Visaguide may earn a commission on eSIM purchases."* |
| `flights` / `hotels` | Proof of onward ticket or confirmed hotel booking (`QA`, Schengen, etc.) | Context-aware optional planning section | *"Partner travel booking link. Visaguide may earn a referral commission."* |

---

## 3. Open-Redirect-Safe Click Attribution Flow

1. Frontend requests offers via `GET /api/affiliates/offers?destinationCode=TH`.
2. User clicks a clearly disclosed partner CTA (`"Affiliate Link — External Partner"`).
3. Frontend calls `POST /api/affiliates/click` with `{ partnerId, destinationCode, eligibilityCategorySnapshot, referrerSurface }` — **never** supplying a redirect URL.
4. Backend looks up `partnerId` in `commercial.affiliate_partners`, confirms `approvalStatus === 'approved' && isActive === true`, validates the stored `https://` template URL, injects server-generated `clickToken` (`vgclk_...`), persists `commercial.affiliate_clicks`, and returns `{ resolvedRedirectUrl, disclosureText }` (or HTTP `302` if invoked as a redirect route).
5. Postback / conversion reconciliation (Phase 2) matches network-confirmed conversions back to `clickToken` without storing traveller passport PII.
