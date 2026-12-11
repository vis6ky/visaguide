# Commercial Phase 5 Preferences, Quiet Hours & Email Delivery

## 1. Notification Preferences
- Users configure in-app and email delivery toggles, rule-change / saved-trip alert switches, preferred day thresholds, and IANA timezones.
- **Quiet Hours:** Supports optional quiet hours start/end times (e.g. `22:00` to `08:00`), deferring email dispatch until quiet hours conclude.
- **Free Tier Access:** Free-tier accounts retain full access to essential notifications and preference management.

## 2. Email Delivery & Retries
- Provider-independent `NotificationEmailProvider`:
  - `unconfigured` honest safe mode (logs dispatch attempts without fake sent statuses).
  - HTTP `webhook` adapter for secure transactional email webhooks.
- **Delivery Queue:** Persistent delivery queue (`notification_deliveries`) tracks attempt counts, max attempts, next retry timestamps, and exponential backoff.
- **Unsubscribe Links:** HMAC signed one-click unsubscribe URLs allow instant opt-out without requiring login.
