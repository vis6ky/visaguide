import { VisaGovernanceStore } from '../src/governance/governanceStore.ts';
import type { UpdateCadence } from '@visaguide/shared-types';

async function main() {
  const args = process.argv.slice(2);
  const isBaseline = args.includes('--baseline');
  const checkRobots = args.includes('--robots') || isBaseline;
  const crawlAll = args.includes('--all');

  const cadenceArg = args.find((a) => a.startsWith('--cadence='));
  const rawCadence = cadenceArg ? cadenceArg.slice('--cadence='.length) : isBaseline ? 'all' : 'daily';
  const cadence: UpdateCadence | 'all' =
    rawCadence === 'daily' || rawCadence === 'weekly' || rawCadence === 'monthly' || rawCadence === 'all'
      ? rawCadence
      : 'daily';

  const limitArg = args.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Math.max(1, Number(limitArg.slice('--limit='.length)) || 25) : isBaseline ? 50 : 15;

  const delayArg = args.find((a) => a.startsWith('--delay='));
  const delayMs = delayArg ? Math.max(0, Number(delayArg.slice('--delay='.length)) || 0) : 250;

  const store = new VisaGovernanceStore();

  if (isBaseline) {
    if (crawlAll) {
      const summaries = [];
      for (;;) {
        const report = await store.runBaselineCollection({
          cadence,
          limit,
          onlyUnbaselined: true,
          interRequestDelayMs: delayMs,
          checkRobots,
          respectBackoff: true,
          runtimeStatus: 'external_cron_attached',
        });
        summaries.push(report);
        if (!report.lockAcquired || report.checkedCount === 0) {
          break;
        }
      }
      console.log(JSON.stringify({ batches: summaries.length, reports: summaries }, null, 2));
      return;
    }

    const report = await store.runBaselineCollection({
      cadence,
      limit,
      onlyUnbaselined: true,
      interRequestDelayMs: delayMs,
      checkRobots,
      respectBackoff: true,
      runtimeStatus: 'external_cron_attached',
    });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const report = await store.runScheduledBatch(cadence, limit, {
    respectBackoff: true,
    cooldownMs: 0,
    runtimeStatus: 'external_cron_attached',
    interRequestDelayMs: delayMs,
  });
  console.log(JSON.stringify(report, null, 2));
}

void main();
