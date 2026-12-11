import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  DatabaseConfigurationError,
  checkDatabaseHealth,
  db,
  getDatabaseDiagnosticsSummary,
  hasDatabaseConfig,
  pool,
  resolveDatabaseMigrationConfig,
  resolveDatabaseProvider,
  resolveDatabaseRuntimeConfig,
  toPgPoolConfig,
} from '../../src/db/index.ts';
import { subscriptionPlans } from '../../src/db/schema.ts';
import { createGovernanceApp } from '../src/app.ts';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths.ts';
import { VisaGovernanceStore } from '../src/governance/governanceStore.ts';

async function sendGet(
  server: http.Server,
  reqPath: string
): Promise<{ status: number; raw: string; json: Record<string, unknown> }> {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server is not bound to a TCP port');
  }
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method: 'GET',
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json: Record<string, unknown> = {};
          try {
            json = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
          } catch {
            json = {};
          }
          resolve({ status: res.statusCode ?? 0, raw, json });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('Phase 1A — Provider-Independent PostgreSQL Configuration & Portability', () => {
  it('supports explicit DATABASE_PROVIDER values, rejects invalid ones, and auto-detects providers safely', () => {
    expect(resolveDatabaseProvider({ DATABASE_PROVIDER: 'cloudsql' })).toBe('cloudsql');
    expect(resolveDatabaseProvider({ DATABASE_PROVIDER: 'NEON' })).toBe('neon');
    expect(resolveDatabaseProvider({ DATABASE_PROVIDER: 'postgres' })).toBe('postgres');

    expect(() =>
      resolveDatabaseProvider({ DATABASE_PROVIDER: 'mysql' })
    ).toThrow(DatabaseConfigurationError);

    expect(
      resolveDatabaseProvider({
        DATABASE_URL: 'postgresql://user:secret@ep-cool-fog-123-pooler.us-east-2.aws.neon.tech/neondb',
      })
    ).toBe('neon');

    expect(
      resolveDatabaseProvider({
        SQL_HOST: '/app/cloudsql/project-id:europe-west3:instance-id',
        SQL_DB_NAME: 'appdb',
        SQL_USER: 'appuser',
        SQL_PASSWORD: 'secret',
      })
    ).toBe('cloudsql');

    expect(
      resolveDatabaseProvider({
        DB_HOST: 'postgres.internal',
        DB_NAME: 'appdb',
        DB_USER: 'appuser',
        DB_PASSWORD: 'secret',
      })
    ).toBe('postgres');

    // Platform-injected AI Studio Starter Tier Cloud SQL requires zero manual DB_* or URL vars
    const managedCloudSql = resolveDatabaseRuntimeConfig({
      SQL_HOST: '/app/cloudsql/project-id:europe-west3:instance-id',
      SQL_DB_NAME: 'cloud_sql_development_database',
      SQL_USER: 'ai_studio_app',
      SQL_PASSWORD: 'injected-password',
    });
    expect(managedCloudSql.provider).toBe('cloudsql');
    expect(managedCloudSql.source).toBe('cloudsql_env');
    expect(managedCloudSql.transport).toBe('unix_socket');
    expect(managedCloudSql.poolMax).toBe(5);
    expect(managedCloudSql.ssl).toBe(false);
  });

  it('enforces priority order: DATABASE_URL > provider-specific SQL_* > standard DB_* fallback', () => {
    // 1. DATABASE_URL wins even when SQL_* and DB_* are present
    const urlWins = resolveDatabaseRuntimeConfig({
      DATABASE_PROVIDER: 'cloudsql',
      DATABASE_URL: 'postgresql://url_user:url_pass@pg-primary.internal:5433/visaguide_url?sslmode=require',
      SQL_HOST: '/app/cloudsql/proj:reg:inst',
      SQL_USER: 'sql_user',
      SQL_PASSWORD: 'sql_password',
      SQL_DB_NAME: 'sql_db',
      DB_HOST: 'fallback.internal',
      DB_USER: 'fb_user',
      DB_PASSWORD: 'fb_password',
      DB_NAME: 'fb_db',
      DB_POOL_MAX: '20',
    });
    expect(urlWins.source).toBe('database_url');
    expect(urlWins.databaseName).toBe('visaguide_url');
    expect(urlWins.hostLabel).toBe('pg-primary.internal');
    expect(urlWins.poolMax).toBe(20);
    expect(urlWins.ssl).toEqual({ rejectUnauthorized: true });

    // 2. Provider-specific SQL_* overrides DB_* fallback for cloudsql when DATABASE_URL is absent
    const cloudSqlWins = resolveDatabaseRuntimeConfig({
      DATABASE_PROVIDER: 'cloudsql',
      SQL_HOST: '/app/cloudsql/proj:reg:inst',
      SQL_USER: 'sql_user',
      SQL_PASSWORD: 'sql_password',
      SQL_DB_NAME: 'cloudsql_db',
      DB_HOST: 'fallback.internal',
      DB_USER: 'fb_user',
      DB_PASSWORD: 'fb_password',
      DB_NAME: 'fb_db',
    });
    expect(cloudSqlWins.source).toBe('cloudsql_env');
    expect(cloudSqlWins.transport).toBe('unix_socket');
    expect(cloudSqlWins.databaseName).toBe('cloudsql_db');
    expect(cloudSqlWins.hostLabel).toBe('cloudsql-unix-socket');
    expect(cloudSqlWins.ssl).toBe(false);
    expect(cloudSqlWins.poolMax).toBe(5);
    expect(toPgPoolConfig(cloudSqlWins).idleTimeoutMillis).toBe(15000);

    // 3. Standard DB_* fallback works when DATABASE_PROVIDER=postgres and DATABASE_URL is absent
    const fallbackPg = resolveDatabaseRuntimeConfig({
      DATABASE_PROVIDER: 'postgres',
      SQL_HOST: '/app/cloudsql/unrelated:reg:inst',
      SQL_USER: 'ignored',
      SQL_PASSWORD: 'ignored',
      SQL_DB_NAME: 'ignored',
      DB_HOST: 'db.example.internal',
      DB_PORT: '5434',
      DB_NAME: 'visaguide_pg',
      DB_USER: 'pg_user',
      DB_PASSWORD: 'pg_secret_value',
      DB_SSL: 'no-verify',
      DB_POOL_MAX: '15',
    });
    expect(fallbackPg.source).toBe('postgres_env');
    expect(fallbackPg.transport).toBe('tcp');
    expect(fallbackPg.databaseName).toBe('visaguide_pg');
    expect(fallbackPg.hostLabel).toBe('db.example.internal');
    expect(fallbackPg.port).toBe(5434);
    expect(fallbackPg.poolMax).toBe(15);
    expect(fallbackPg.ssl).toEqual({ rejectUnauthorized: false });
    expect(fallbackPg.sslMode).toBe('no-verify');

    const pgPoolCfg = toPgPoolConfig(fallbackPg);
    expect(pgPoolCfg.host).toBe('db.example.internal');
    expect(pgPoolCfg.port).toBe(5434);
    expect(pgPoolCfg.max).toBe(15);
    expect(pgPoolCfg.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('supports Neon pooled DATABASE_URL for runtime and unpooled DIRECT_URL for Drizzle migrations with TLS enabled', () => {
    const neonEnv = {
      DATABASE_PROVIDER: 'neon',
      DATABASE_URL:
        'postgresql://neondb_owner:SuperSecretNeonPass@ep-amber-bird-123456-pooler.eu-central-1.aws.neon.tech/visaguide?sslmode=require',
      DIRECT_URL:
        'postgresql://neondb_owner:SuperSecretNeonPass@ep-amber-bird-123456.eu-central-1.aws.neon.tech/visaguide',
      DB_POOL_MAX: '12',
    };

    const runtimeCfg = resolveDatabaseRuntimeConfig(neonEnv);
    expect(runtimeCfg.provider).toBe('neon');
    expect(runtimeCfg.source).toBe('database_url');
    expect(runtimeCfg.pooledRuntimeEndpoint).toBe(true);
    expect(runtimeCfg.hasDirectMigrationUrl).toBe(true);
    expect(runtimeCfg.ssl).toEqual({ rejectUnauthorized: true });
    expect(runtimeCfg.sslMode).toBe('require');
    expect(runtimeCfg.poolMax).toBe(12);
    expect(runtimeCfg.hostLabel).toBe(
      'ep-amber-bird-123456-pooler.eu-central-1.aws.neon.tech'
    );

    const migrationCfg = resolveDatabaseMigrationConfig(neonEnv);
    expect(migrationCfg.provider).toBe('neon');
    expect(migrationCfg.source).toBe('direct_url');
    expect(migrationCfg.sslMode).toBe('require');
    expect('url' in migrationCfg.credentials).toBe(true);
    if ('url' in migrationCfg.credentials) {
      expect(migrationCfg.credentials.url).toContain(
        'ep-amber-bird-123456.eu-central-1.aws.neon.tech'
      );
      expect(migrationCfg.credentials.url).not.toContain('-pooler.');
      expect(migrationCfg.credentials.url).toContain('sslmode=require');
    }

    // Fallback to DATABASE_URL for migrations when DIRECT_URL is omitted
    const migrationFallback = resolveDatabaseMigrationConfig({
      DATABASE_PROVIDER: 'neon',
      DATABASE_URL: neonEnv.DATABASE_URL,
    });
    expect(migrationFallback.source).toBe('database_url');
    expect(migrationFallback.sslMode).toBe('require');
  });

  it('validates invalid DB_SSL, DB_POOL_MAX, DB_PORT, and malformed connection URLs without leaking secrets', () => {
    expect(() =>
      resolveDatabaseRuntimeConfig({
        DATABASE_PROVIDER: 'postgres',
        DATABASE_URL: 'http://user:MegaSecretPassword999@host/db',
      })
    ).toThrow(DatabaseConfigurationError);

    try {
      resolveDatabaseRuntimeConfig({
        DATABASE_PROVIDER: 'postgres',
        DATABASE_URL: 'http://user:MegaSecretPassword999@host/db',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).not.toContain('MegaSecretPassword999');
      expect(msg).not.toContain('http://user:');
    }

    expect(() =>
      resolveDatabaseRuntimeConfig({
        DATABASE_PROVIDER: 'postgres',
        DB_HOST: 'localhost',
        DB_NAME: 'app',
        DB_USER: 'user',
        DB_PASSWORD: 'pw',
        DB_SSL: 'bad_ssl_mode',
      })
    ).toThrow(DatabaseConfigurationError);

    expect(() =>
      resolveDatabaseRuntimeConfig({
        DATABASE_PROVIDER: 'postgres',
        DB_HOST: 'localhost',
        DB_NAME: 'app',
        DB_USER: 'user',
        DB_PASSWORD: 'pw',
        DB_POOL_MAX: '500',
      })
    ).toThrow(DatabaseConfigurationError);

    expect(() =>
      resolveDatabaseRuntimeConfig({
        DATABASE_PROVIDER: 'postgres',
        DB_HOST: 'localhost',
        DB_NAME: 'app',
        DB_USER: 'user',
        DB_PASSWORD: 'pw',
        DB_PORT: 'not-a-port',
      })
    ).toThrow(DatabaseConfigurationError);
  });

  it('produces sanitized diagnostics summaries and redacts errors on unreachable pools', async () => {
    const summary = getDatabaseDiagnosticsSummary({
      DATABASE_PROVIDER: 'neon',
      DATABASE_URL:
        'postgresql://neondb_owner:TopSecretToken@ep-demo.us-east-2.aws.neon.tech/visaguide?sslmode=require',
      DIRECT_URL:
        'postgresql://neondb_owner:TopSecretToken@ep-demo-direct.us-east-2.aws.neon.tech/visaguide?sslmode=require',
    });

    const serialized = JSON.stringify(summary);
    expect(summary.configured).toBe(true);
    expect(summary.provider).toBe('neon');
    expect(summary.sslEnabled).toBe(true);
    expect(summary.hasDirectMigrationUrl).toBe(true);
    expect(serialized).not.toContain('TopSecretToken');
    expect(serialized).not.toContain('neondb_owner');
    expect(serialized).not.toContain('postgresql://');

    const fakePool = {
      query: async () => {
        throw new Error(
          'connect failed for postgresql://admin:HiddenPass@10.0.0.1/db password=HiddenPass'
        );
      },
    } as unknown as Pool;

    const health = await checkDatabaseHealth(fakePool, {
      DATABASE_PROVIDER: 'postgres',
      DB_HOST: '127.0.0.1',
      DB_NAME: 'visaguide',
      DB_USER: 'postgres',
      DB_PASSWORD: 'HiddenPass',
    });
    expect(health.status).toBe('unreachable');
    expect(health.reachable).toBe(false);
    expect(health.error).not.toContain('HiddenPass');
    expect(health.error).toContain('[redacted-connection-url]');
  });

  it('resolves Drizzle migration config across Cloud SQL, Neon, and standard PostgreSQL', () => {
    const cloudSqlMig = resolveDatabaseMigrationConfig({
      DATABASE_PROVIDER: 'cloudsql',
      SQL_HOST: '/app/cloudsql/proj:reg:inst',
      SQL_DB_NAME: 'cloud_sql_development_database',
      SQL_ADMIN_USER: 'postgres',
      SQL_ADMIN_PASSWORD: 'admin_password',
    });
    expect(cloudSqlMig.source).toBe('cloudsql_env');
    expect('host' in cloudSqlMig.credentials).toBe(true);

    const stdPgMig = resolveDatabaseMigrationConfig({
      DATABASE_PROVIDER: 'postgres',
      DB_HOST: 'pg.example.com',
      DB_PORT: '5432',
      DB_NAME: 'visaguide',
      DB_USER: 'migrator',
      DB_PASSWORD: 'migrator_password',
      DB_SSL: 'require',
    });
    expect(stdPgMig.source).toBe('postgres_env');
    expect('host' in stdPgMig.credentials).toBe(true);
    if ('host' in stdPgMig.credentials) {
      expect(stdPgMig.credentials.ssl).toBe('require');
    }
  });
});

describe.skipIf(!hasDatabaseConfig())(
  'Phase 1A — Live Staging Cloud SQL Verification via Portable Adapter',
  () => {
    it('verifies live Cloud SQL connection, pooling, schema parity, transactions, repository queries, and /api/health/database without leaking secrets', async () => {
      const diagnostics = await checkDatabaseHealth();
      expect(diagnostics.configured).toBe(true);
      expect(diagnostics.provider).toBe('cloudsql');
      expect(diagnostics.status).toBe('healthy');
      expect(diagnostics.reachable).toBe(true);
      expect(diagnostics.commercialTablesFound).toBeGreaterThanOrEqual(13);
      if (!process.env.DB_POOL_MAX) {
        expect(diagnostics.poolMax).toBe(5);
      }

      // Verify transaction isolation, PostgreSQL 18 Starter Tier runtime & clean rollback
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const verRes = await client.query<{ version: string }>('SELECT version() AS version');
        expect(verRes.rows[0]?.version).toMatch(/^PostgreSQL 18\./);
        await client.query('SELECT COUNT(*)::int AS cnt FROM commercial_subscription_plans');
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }

      // Verify Drizzle ORM reads existing seeded plans through portable adapter (read-only)
      const plans = await db.select().from(subscriptionPlans);
      expect(plans.map((p) => p.planCode).sort()).toEqual([
        'free',
        'plus',
        'pro_traveller',
      ]);

      // Verify HTTP health & database readiness routes emit zero secrets
      const store = new VisaGovernanceStore({
        rootDir: resolveBackendRootDir(),
        dataDir: resolveBackendDataDir(),
      });
      const app = createGovernanceApp(store);
      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

      try {
        const healthRes = await sendGet(server, '/api/health');
        expect(healthRes.status).toBe(200);
        expect(healthRes.json.status).toBe('ok');
        expect((healthRes.json.database as Record<string, unknown>)?.provider).toBe('cloudsql');

        const dbHealthRes = await sendGet(server, '/api/health/database');
        expect(dbHealthRes.status).toBe(200);
        expect(dbHealthRes.json.status).toBe('healthy');
        expect(dbHealthRes.json.reachable).toBe(true);
        expect(dbHealthRes.json.commercialTablesFound).toBeGreaterThanOrEqual(13);

        // Must never expose passwords, usernames, or Cloud SQL project/instance IDs
        if (process.env.SQL_PASSWORD) {
          expect(dbHealthRes.raw).not.toContain(process.env.SQL_PASSWORD);
        }
        if (process.env.SQL_HOST) {
          expect(dbHealthRes.raw).not.toContain(process.env.SQL_HOST);
        }
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  }
);
