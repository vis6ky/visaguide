# Rule Versioning & Immutable History Policy

## 1. Immutable Versioning Principle

Phase 5 enforces strict **append-only rule versioning**:

- Published rules are **never deleted or overwritten in place**.
- Whenever an update to any rule is published (`executePublish`), if no prior immutable record exists for that `ruleId`, `VisaGovernanceStore` first snapshots the pre-existing production rule as **`v1` (`approvalStatus: 'superseded'`)** before writing the newly published rule as **`v2` (`approvalStatus: 'published'`)**.
- Subsequent updates increment `versionNumber` (`v3`, `v4`, ...) and chain bidirectional references (`previousVersionRef` and `newVersionRef`), preserving exact historical states, source URLs, retrieval dates, verification dates, approving authority, and change rationale.

---

## 2. Immutable Rule Version Schema (`ImmutableRuleVersionRecord`)

Every version record stored under `manifest.ruleVersionHistory` captures:

| Field | Description |
| :--- | :--- |
| `ruleVersionId` | Deterministic version identifier (e.g., `rv_rule_in_sa_v1`, `rv_rule_in_sa_v2`). |
| `ruleId` | Stable canonical rule identifier across edits. |
| `layer` | Eligibility layer (`passport`, `residence`, `third_country_visa`). |
| `passportCode` / `destinationCode` | ISO-2 / sub-territory corridor identifiers. |
| `versionNumber` | Monotonic integer (`1, 2, 3, ...`). |
| `previousVersionRef` / `newVersionRef` | Linked version chain pointers. |
| `datasetVersionId` | Dataset snapshot release (`v2.6.0`, `v2.6.1`, ...). |
| `sourceEvidence` | Array of `RuleSourceRef` citations attached at approval time. |
| `effectiveDate`, `retrievalDate`, `verificationDate` | Temporal validity and verification timestamps. |
| `changeDescription` & `reasonForModification` | Human-readable delta summary and supporting evidence note. |
| `approvalStatus` | `approved`, `published`, `superseded`, or `rolled_back`. |
| `approvingAuthority` | Authenticated administrator identity (`admin`, `admin-env`). |
| `ruleSnapshot` | Complete immutable `PassportRuleRecord` snapshot at that version. |

---

## 3. Version Comparison & Historical Diff

- **Endpoint:** `GET /api/admin/rules/:ruleId/compare?from=<verA>&to=<verB>` (and `compareRuleVersions()` in `VisaGovernanceStore`).
- **Compared Fields:** `category`, `confidenceStatus`, `maxStayDays`, `conditions`, `effectiveFrom`, `effectiveUntil`, `lastVerifiedAt`, `sources`, and `notes`.
- **UI Support:** The **Versions, Diff & Audit** tab inside `AdminGovernanceModal` provides dropdown pickers for any rule's recorded versions and renders a field-by-field table highlighting changed attributes cleanly.

---

## 4. Safe Snapshot Rollback Policy

- **Endpoint:** `POST /api/admin/versions/rollback` (`{ versionId }`).
- Rolling back restores `ruleOverrides`, `residenceOverrides`, and `documentOverrides` from the target `RuleVersionSnapshot` and creates a **new** patch dataset snapshot (`v2.6.1 -> v2.6.2`) rather than deleting history.
- Active `'published'` immutable rule entries are marked `'superseded'`, restored override rules receive fresh immutable entries with `approvalStatus: 'rolled_back'`, and an immutable `'rollback'` audit log entry is appended.
- Frontend clients (`AdminGovernanceModal` -> `onGovernanceMutation`) clear `GlobalVisaDataService`, `CombinedEligibilityResolver`, and passport bundle repository caches immediately so live map colors revert deterministically.
