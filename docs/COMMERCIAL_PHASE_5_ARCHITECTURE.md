# Commercial Phase 5 Architecture — Notifications & Travel Intelligence

## 1. Overview
Commercial Phase 5 introduces a provider-independent notification and travel intelligence platform to Visaguide. It provides:
- Verified visa-rule change notifications tied strictly to admin governance publication.
- Timezone-aware upcoming trip reminders (`30, 14, 7, 3, 1` days before departure).
- Voluntary passport and visa expiry reminders with strict privacy isolation (zero sensitive passport numbers, scans, or PII).
- In-app Notification Centre with unread counters, category filtering, mark read/delete actions, and direct map destination navigation.
- Granular notification preferences and quiet hours management.
- Provider-independent email delivery (`unconfigured` safe mode and HTTP webhook adapter) with exponential backoff retries and HMAC signed unsubscribe links.
- Admin Reporting Dashboard and manual scheduler job controls.

## 2. Architectural Principles
1. **Separation of Concerns:** Notifications never modify or influence underlying visa eligibility calculation engines or governance verification workflows.
2. **Strict Verification Gating:** Rule-change notifications are generated solely after official admin publication of verified updates, never on unverified crawler detections, rejected drafts, or failed checks.
3. **Provider Independence:** Email dispatch is decoupled via `NotificationEmailProvider`, defaulting to an honest `unconfigured` safe mode or supporting secure webhook postback delivery without paid third-party SDK dependencies.
4. **Privacy-First Expiry Reminders:** Expiry tracking relies solely on user-supplied expiration dates and labels, prohibiting storage or collection of passport numbers, biometric scans, or dates of birth.
