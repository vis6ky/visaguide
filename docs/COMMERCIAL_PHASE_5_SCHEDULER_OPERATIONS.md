# Commercial Phase 5 Scheduler & Operations

## 1. Background Monitoring Scheduler
- Integrated into the existing monitoring scheduler (`startMonitoringScheduler`).
- Periodically executes reminder evaluation cycles (upcoming trips and document expiry dates).
- Processes delivery queue retry attempts with exponential backoff.

## 2. Admin Operational Controls
- Administrators can trigger manual reminder and delivery cycles via `POST /api/admin/notifications/run-job`.
- Individual failed deliveries can be manually retried via `POST /api/admin/notifications/deliveries/:deliveryId/retry`.
