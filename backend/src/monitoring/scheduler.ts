import type { NotificationIntelligenceService } from '../commercial/notificationService.ts';
import { VisaGovernanceStore } from '../governance/governanceStore.ts';

export interface MonitorSchedulerHandle {
  stop: () => void;
}

export function startMonitoringScheduler(
  store: VisaGovernanceStore,
  notificationService?: NotificationIntelligenceService | null
): MonitorSchedulerHandle | null {
  if (process.env.VISA_DISABLE_SCHEDULER === 'true') {
    return null;
  }

  const parsedInterval = Number(process.env.VISA_MONITOR_INTERVAL_MS);
  const intervalMs =
    Number.isFinite(parsedInterval) && parsedInterval >= 60_000
      ? parsedInterval
      : 15 * 60 * 1000;

  store.markSchedulerRuntime('in_process_scheduler_active', intervalMs);

  const runCycle = async () => {
    try {
      await store.runScheduledBatch('daily', 15, {
        respectBackoff: true,
        schedulerIntervalMs: intervalMs,
        runtimeStatus: 'in_process_scheduler_active',
        interRequestDelayMs: 250,
      });
    } catch (err) {
      console.error(
        'Scheduled source verification cycle error:',
        err instanceof Error ? err.message : 'Unknown error'
      );
    }

    if (notificationService) {
      try {
        await notificationService.runIntelligenceCycle();
      } catch (err) {
        console.error(
          'Scheduled notification intelligence cycle error:',
          err instanceof Error ? err.message : 'Unknown error'
        );
      }
    }
  };

  const initialTimer = setTimeout(() => {
    void runCycle();
  }, 10_000);
  initialTimer.unref?.();

  const recurringTimer = setInterval(() => {
    void runCycle();
  }, intervalMs);
  recurringTimer.unref?.();

  return {
    stop: () => {
      clearTimeout(initialTimer);
      clearInterval(recurringTimer);
    },
  };
}
