# Data Versioning, Governance & Audit Architecture

## 1. Version History & Snapshots (`v2.0.0` – `v2.3.0+`)
Dataset versions are tracked in `public/data/rules/versions.json` and persisted in `data/db/visa-governance.json` (`VisaGovernanceStore`):
- **`v2.0.0`** (`2026-11-27`): Initial 199-passport ingestion with 38 verified official rules for India and 8 peer passports.
- **`v2.1.0`** (`2026-11-27`): Expanded India official verification to 94 rules (added CK, NU, MS territories; corrected PH, IR, KR, HK, WS, RW, TH).
- **`v2.2.0`** (`2026-11-30`): Resolved 131 India unknown destinations (**225** `verified_official`, **4** `conflicting`, **3** `unverified`), reconciled counter math (`241` total).
- **`v2.3.0`** (`2026-12-01`): Added global provenance tiers, verification cycle schedules, third-country/residence cross-references across all **199** bundles (**39,634** rules), **223**-source registry, and live governance/rollback APIs.

## 2. Authenticated Governance Workflow
Ordinary users can read eligibility rules, inspect official sources, and trigger non-destructive freshness checks (`POST /api/visa/refresh`). All write operations require administrator Bearer authentication (`server.ts` + `server/governanceStore.ts`):
- **Authentication:** Configured via `process.env.VISA_ADMIN_TOKEN` or a one-time `scrypt`-hashed first-run admin passcode setup (`POST /api/admin/auth/claim`), verified with constant-time comparison. Session tokens live only in React state memory on the client and expire server-side after 8 hours.
- **Submission & Tier 1/2 Gating:** Candidate changes are queued as `PendingRuleUpdate` (`POST /api/admin/updates`). Approving an update (`POST /api/admin/updates/:id/approve`) is **blocked** unless supported by a registered Tier 1 or Tier 2 official source. Approval atomically increments the patch version (e.g., `v2.3.0` -> `v2.3.1`), writes a full `RuleVersionSnapshot`, updates live `/api/passports/:code`, and appends a `RuleChangeAuditEntry`.
- **Rejection & Source Flagging:** Administrators can reject inaccurate candidates (`POST /api/admin/updates/:id/reject`), toggle source health (`POST /api/admin/sources/:sourceId/status`), or log manual re-verification requests (`POST /api/admin/rules/reverify`).
- **Rollback (`POST /api/admin/versions/rollback`):** Restores `ruleOverrides` to any prior `RuleVersionSnapshot`, creates a new monotonic rollback snapshot (never erasing history), and records the rollback actor and timestamp in `auditHistory`.
