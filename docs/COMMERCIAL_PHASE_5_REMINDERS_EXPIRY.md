# Commercial Phase 5 Trip Reminders & Voluntary Expiry Management

## 1. Upcoming Trip Reminders
- Evaluates active saved trips with a valid `departureDate`.
- Triggers reminders at exact offset milestones (`30, 14, 7, 3, 1` days before departure).
- Skips cancelled (`tripStatus = 'cancelled'`) or deleted trips.
- Respects user IANA timezones and calculates exact day differences.

## 2. Voluntary Expiry Reminders
- Allows users to register passport and visa expiration dates with voluntary labels (e.g. "Primary Passport", "Schengen Visa").
- Strictly prohibits storing passport numbers, biometric data, or scans (enforced at API and PostgreSQL schema check constraint levels).
- Includes clear disclaimers separating personal expiration alerts from official destination validity rules.
