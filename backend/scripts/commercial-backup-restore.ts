import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { hasDatabaseConfig, pool } from '../../src/db/index.ts';
import { PostgresCommercialRepository } from '../src/commercial/postgresCommercialRepository.ts';

async function main() {
  if (!hasDatabaseConfig()) {
    console.error(
      'Missing PostgreSQL configuration. Provide DATABASE_URL, SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME, or DB_HOST/DB_NAME/DB_USER/DB_PASSWORD.'
    );
    process.exit(1);
  }

  const mode = process.argv[2] ?? 'backup';
  const fileArg = process.argv[3] ?? path.resolve(process.cwd(), 'tmp-commercial-backup.json');
  const repo = new PostgresCommercialRepository();

  try {
    if (mode === 'backup') {
      const snapshot = await repo.exportCommercialBackupSnapshot();
      fs.writeFileSync(fileArg, JSON.stringify(snapshot, null, 2), 'utf8');
      console.log(
        `Backup snapshot written to ${fileArg} (checksum=${snapshot.checksumSha256}, users=${snapshot.tables.users.length}, subscriptions=${snapshot.tables.userSubscriptions.length})`
      );
      return;
    }

    if (mode === 'restore') {
      const raw = fs.readFileSync(fileArg, 'utf8');
      const snapshot = JSON.parse(raw);
      const result = await repo.restoreCommercialBackupSnapshot(snapshot);
      console.log(
        `Restore verified (checksum=${result.verifiedChecksum}): ${JSON.stringify(result.restoredCounts)}`
      );
      return;
    }

    console.error('Usage: tsx scripts/commercial-backup-restore.ts <backup|restore> [snapshotPath]');
    process.exit(1);
  } finally {
    await pool.end();
  }
}

void main();
