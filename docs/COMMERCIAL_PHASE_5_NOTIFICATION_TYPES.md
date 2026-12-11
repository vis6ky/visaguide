# Commercial Phase 5 Notification Types & Inbox System

## 1. Supported Categories
Visaguide supports five distinct notification categories:
1. `visa_rule_change`: Verified policy adjustments affecting users' active saved trips/destinations.
2. `saved_destination_update`: General updates to bookmarked destinations.
3. `trip_reminder`: Upcoming departure countdown reminders (`30, 14, 7, 3, 1` days).
4. `passport_expiry`: Voluntary passport document expiration warnings.
5. `visa_expiry`: Voluntary visa or permit expiration warnings.

## 2. In-App Notification Centre
- Displays unread badge counter (`tabular-nums` badge on user avatar button).
- Supports filtering by category (`All`, `Visa Rule Change`, `Trip Reminder`, `Document Expiry`) and unread status.
- Actions: Mark single read/unread, mark all read, delete notification.
- Direct Navigation: Clicking destination badges or alerts flies the interactive map directly to the destination and highlights the selected country.
