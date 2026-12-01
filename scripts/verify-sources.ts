import { VisaGovernanceStore } from '../server/governanceStore.ts';
import type { UpdateCadence } from '../src/engine/types.ts';

async function main() {
  const arg = process.argv.find((a) => a.startsWith('--cadence='));
  const rawCadence = arg ? arg.slice('--cadence='.length) : 'daily';
  const cadence: UpdateCadence | 'all' =
    rawCadence === 'weekly' || rawCadence === 'monthly' || rawCadence === 'all'
      ? rawCadence
      : 'daily';

  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.slice('--limit='.length)) || 15 : 15;

  const store = new VisaGovernanceStore();
  const report = await store.runScheduledBatch(cadence, limit);
  console.log(JSON.stringify({ cadence, ...report }, null, 2));
}

void main();
