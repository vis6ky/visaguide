import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import {
  getDatabaseDiagnosticsSummary,
  hasDatabaseConfig,
  resolveDatabaseRuntimeConfig,
  toPgPoolConfig,
  type DatabaseDiagnosticsSummary,
  type EnvRecord,
} from './config.ts';

export * from './config.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function hasSqlConnectionConfig(env: EnvRecord = process.env): boolean {
  return hasDatabaseConfig(env);
}

export function createConfiguredPool(env: EnvRecord = process.env): Pool {
  const runtimeConfig = resolveDatabaseRuntimeConfig(env);
  const configuredPool = new Pool(toPgPoolConfig(runtimeConfig));
  configuredPool.on('error', (err) => {
    console.error('Unexpected error on idle PostgreSQL pool client:', err.message);
  });
  return configuredPool;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    if (hasDatabaseConfig(process.env)) {
      global._postgresPool = createConfiguredPool(process.env);
    } else {
      // Lazy dormant pool so unit/integration tests that do not configure a DB
      // can import application modules cleanly without opening a socket on boot.
      global._postgresPool = new Pool({
        max: 1,
        connectionTimeoutMillis: 15000,
      });
      global._postgresPool.on('error', (err) => {
        console.error('Unexpected error on idle PostgreSQL pool client:', err.message);
      });
    }
  }
  return global._postgresPool;
};

function sanitizeDatabaseErrorMessage(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-connection-url]')
    .replace(/password\s*=\s*[^\s'"]+/gi, 'password=[redacted]');
}

export interface DatabaseHealthCheckResult extends DatabaseDiagnosticsSummary {
  status: 'healthy' | 'unconfigured' | 'unreachable';
  reachable: boolean;
  latencyMs: number | null;
  commercialTablesFound: number;
  error: string | null;
}

export async function checkDatabaseHealth(
  targetPool?: Pool,
  env: EnvRecord = process.env
): Promise<DatabaseHealthCheckResult> {
  const summary = getDatabaseDiagnosticsSummary(env);
  if (!summary.configured) {
    return {
      ...summary,
      status: 'unconfigured',
      reachable: false,
      latencyMs: null,
      commercialTablesFound: 0,
      error: summary.configurationError,
    };
  }

  const activePool = targetPool ?? createPool();
  const startedAt = Date.now();
  try {
    await activePool.query('SELECT 1 AS ok');
    const tablesRes = await activePool.query<{ cnt: number }>(
      "SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'commercial_%'"
    );
    const commercialTablesFound = Number(tablesRes.rows[0]?.cnt ?? 0);
    return {
      ...summary,
      status: 'healthy',
      reachable: true,
      latencyMs: Date.now() - startedAt,
      commercialTablesFound,
      error: null,
    };
  } catch (err) {
    return {
      ...summary,
      status: 'unreachable',
      reachable: false,
      latencyMs: Date.now() - startedAt,
      commercialTablesFound: 0,
      error: sanitizeDatabaseErrorMessage(
        err instanceof Error ? err.message : 'Database connectivity check failed.'
      ),
    };
  }
}

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };
