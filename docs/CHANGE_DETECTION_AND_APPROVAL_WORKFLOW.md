# Change Detection & Controlled Approval Workflow

## 1. Normalized Content Comparison Pipeline (`server/sourceMonitor.ts`)

Official government web pages frequently inject server timestamps, CSRF nonces, inline `<style>` / `<script>` changes, navigation menus, and HTML comments. Naive raw-HTML hashing creates false-positive noise.

Before computing `normalizedContentHash` (`SHA-256`):
1. `normalizeSourcePayload()` strips HTML comments, `<script>`, `<style>`, `<noscript>`, `<svg>`, `<header>`, `<footer>`, and `<nav>` chrome, decodes common entities, strips ISO timestamps (`YYYY-MM-DDTHH:MM:SSZ`) and `csrf`/`nonce`/`session`/`buildId`/`requestId` tokens, and collapses whitespace. JSON payloads undergo key-sorted canonical serialization excluding `generatedAt`, `timestamp`, `requestId`, and `etag`.
2. Initial checks without a prior `normalizedContentHash` store the normalized baseline and return `no_meaningful_change` (`unchanged_current`).
3. Subsequent checks where `rawHash` differs but `normalizedHash` matches are logged as `formatting_only_no_change` and **never** enqueue false rule updates.

---

## 2. Change Classification Taxonomy

When `normalizedContentHash` changes, `classifyContentDiff()` assigns one of 10 explicit classifications:

| Classification | Trigger / Domain Signal |
| :--- | :--- |
| `no_meaningful_change` | Baseline capture or unchanged normalized text (`formatting_only_no_change` on raw-only churn). |
| `visa_category_change` | Shift between `visa-free`, `visa on arrival`, `eVisa`, `eTA`, or `visa required`. |
| `third_country_visa_recognition_change` | Mentions of Schengen/US/UK/CA/AU/JP visas or Layer 3 source edits. |
| `residence_condition_change` | Mentions of residence permits, GCC/Emirates ID, BRP, or Layer 2 source edits. |
| `stay_duration_change` | Numeric stay-period token shifts (days/months). |
| `document_validity_change` | Passport validity months / blank-page / machine-readable requirement edits. |
| `source_superseded` | HTTP `410` or retirement/decommissioned notice detected on source page. |
| `source_unavailable` | Retrieval timeout, HTTP 5xx, HTTP 401/403/429, or `robots_restricted`. |
| `potential_contradiction` | Contradictory/suspended guidance detected on official portal. |
| `possible_eligibility_change` | General normalized content update requiring human review. |

**Duplicate Suppression:** If an open review item (`detected`, `pending_validation`, `pending_review`, `under_verification`, `deferred`, `approved`) already matches `(sourceId, normalizedContentHash)` or corridor `pending_validation`, duplicate queue creation is suppressed.

---

## 3. Approval Workflow State Machine

All changes progress through an explicit, auditable state machine:

```
detected / pending_validation
        │
        ├──► under_verification ◄──► deferred
        │            │
        │            ├──► rejected (final; live rule untouched)
        │            │
        │            └──► approved (staged; live rule STILL untouched!)
        │                       │
        │                       └──► published (requires Tier 1 or Tier 2 source)
        │                                  │
        │                                  └──► superseded (on newer publication)
```

- **Staged vs Atomic Publication:** `POST /api/admin/updates/:id/approve` accepts `{ publishNow: false }` for strict two-step staging (`status: 'approved'` without altering `/api/passports/:code`), followed by `POST /api/admin/updates/:id/publish` after impact review, or defaults `publishNow: true` when an administrator clicks **Approve & Publish**.
- **Pre-Approval Impact Analysis:** `POST /api/admin/impact-preview` and `GET /api/admin/updates/:id/impact` compute affected passports, Layer 2 residence rules, Layer 3 third-country visa rules, old vs proposed classification, stay-duration deltas, counter deltas, and cache invalidation requirements before publication.
