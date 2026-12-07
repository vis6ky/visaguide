# Admin Security & Access Control

## 1. Role Separation: Public Users vs Authenticated Administrators

| Surface / Capability | Public User Access | Administrator Access (`requireAdmin`) |
| :--- | :---: | :---: |
| Map inspection, Layer 1–3 eligibility calculation | Full read-only | Full read-only |
| `GET /api/passports/:code`, `/api/visa/coverage`, `/api/visa/sources`, `/api/visa/alerts`, `/api/visa/rule-state/:p/:d` | Permitted (`200`) | Permitted (`200`) |
| `POST /api/visa/refresh` (check official source status) | Rate-limited (`20/min` per IP + `30s` corridor cooldown); queues only pending review without altering live rules | Same safe check |
| `GET /api/admin/governance`, `/api/admin/coverage`, `/api/admin/alerts`, `/api/admin/updates/:id/impact`, `/api/admin/rules/:ruleId/*` | Rejected (`401`) | Permitted with valid Bearer token |
| `POST /api/admin/sources`, `/sources/:id/check`, `/sources/:id/status`, `/monitor/run`, `/impact-preview`, `/updates`, `/updates/:id/transition`, `/updates/:id/approve`, `/updates/:id/publish`, `/updates/:id/reject`, `/versions/rollback` | Rejected (`401`) | Permitted with valid Bearer token |

---

## 2. Credential Storage, Session Management & Client Handling

1. **No Hardcoded Secrets:** Passcodes and tokens are never hardcoded in client or server code.
2. **Environment Variable or First-Run Claim:**
   - When `VISA_ADMIN_TOKEN` is set in the server environment, `/api/admin/auth/login` verifies passcodes against `process.env.VISA_ADMIN_TOKEN` using `crypto.timingSafeEqual` on UTF-8 byte buffers and disables first-run claims.
   - When `VISA_ADMIN_TOKEN` is unset, first-run `/api/admin/auth/claim` requires at least 8 characters, generates a 16-byte random salt, hashes with `crypto.scryptSync(passcode, saltHex, 64)`, stores only `{ saltHex, hashHex, claimedAt }` in `data/db/admin-auth.json` (`0600`), and locks out subsequent claim calls (`403`).
3. **Opaque Server Session Tokens:** Login and claim issue a 256-bit `crypto.randomBytes(32).toString('hex')` bearer token held in server memory with an 8-hour expiration window (`8 * 60 * 60 * 1000 ms`).
4. **Client Memory Only:** `AdminGovernanceModal.tsx` stores `adminToken` strictly inside React component state (`useState`). No credentials or session tokens are written to `localStorage`, `sessionStorage`, cookies, or URL parameters.

---

## 3. Input Validation, SSRF Guard & Path Confinement

- **Zod Schema Validation:** Every Express route validates route params (`PassportCodeParamSchema`, `DestCodeParamSchema`) and JSON request payloads (`SubmitUpdateBodySchema`, `ImpactPreviewBodySchema`, `TransitionBodySchema`, `ReviewBodySchema`, `SourceRegisterBodySchema`, `MonitorRunBodySchema`, etc.) with strict length and enum bounds (`express.json({ limit: '256kb' })`).
- **Outbound URL Safety (`isSafeOfficialHttpsUrl`):** Both source registration and outbound fetches require valid `https://` URLs and reject `http://`, `localhost`, `.local`, `.internal`, `::1`, loopback (`127.*`), link-local (`169.254.*`), and RFC1918 private ranges (`10.*`, `192.168.*`, `172.16–31.*`).
- **Path Traversal Confinement:** `getPassportBundleWithOverrides()` normalizes ISO-2 codes with `/^[A-Z]{2}$/` and verifies `targetPath.startsWith(this.passportsDir + path.sep)` before reading disk bundles.
- **No Raw HTML Rendering or Unsafe Browser APIs:** All portal excerpts and audit notes render via safe React JSX text bindings with zero `dangerouslySetInnerHTML`, `window.alert`, or `window.open`.
