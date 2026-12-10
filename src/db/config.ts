import type { PoolConfig } from 'pg';

export type DatabaseProvider = 'cloudsql' | 'neon' | 'postgres';
export type DatabaseTransport = 'unix_socket' | 'tcp';
export type DatabaseSslMode = 'disable' | 'require' | 'no-verify';
export type DatabaseConfigSource = 'database_url' | 'cloudsql_env' | 'postgres_env';
export type DatabaseMigrationSource =
  | 'direct_url'
  | 'database_url'
  | 'cloudsql_env'
  | 'postgres_env';

export type DatabaseSslOption = false | { rejectUnauthorized: boolean };

export type EnvRecord = Record<string, string | undefined>;

export class DatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigurationError';
  }
}

export interface DatabaseRuntimeConfig {
  provider: DatabaseProvider;
  source: DatabaseConfigSource;
  transport: DatabaseTransport;
  hostLabel: string;
  databaseName: string;
  ssl: DatabaseSslOption;
  sslMode: DatabaseSslMode;
  poolMax: number;
  pooledRuntimeEndpoint: boolean;
  hasDirectMigrationUrl: boolean;
  connectionString?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
}

export type DrizzlePgCredentials =
  | {
      url: string;
    }
  | {
      host: string;
      port?: number;
      user: string;
      password: string;
      database: string;
      ssl?: boolean | 'require' | 'allow' | 'prefer' | 'verify-full';
    };

export interface DatabaseMigrationConfig {
  provider: DatabaseProvider;
  source: DatabaseMigrationSource;
  transport: DatabaseTransport;
  hostLabel: string;
  databaseName: string;
  sslMode: DatabaseSslMode;
  credentials: DrizzlePgCredentials;
}

export interface DatabaseDiagnosticsSummary {
  configured: boolean;
  provider: DatabaseProvider | null;
  source: DatabaseConfigSource | 'unconfigured';
  transport: DatabaseTransport | null;
  hostLabel: string | null;
  databaseName: string | null;
  sslEnabled: boolean;
  sslMode: DatabaseSslMode | null;
  poolMax: number | null;
  hasDirectMigrationUrl: boolean;
  pooledRuntimeEndpoint: boolean;
  configurationError: string | null;
}

const VALID_PROVIDERS = new Set<DatabaseProvider>(['cloudsql', 'neon', 'postgres']);

function readTrimmedEnv(env: EnvRecord, key: string): string | undefined {
  const value = env[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function hasAnyCloudSqlRuntimeVars(env: EnvRecord): boolean {
  return Boolean(
    readTrimmedEnv(env, 'SQL_HOST') ||
      readTrimmedEnv(env, 'SQL_USER') ||
      readTrimmedEnv(env, 'SQL_PASSWORD') ||
      readTrimmedEnv(env, 'SQL_DB_NAME')
  );
}

function hasCompleteCloudSqlRuntimeVars(env: EnvRecord): boolean {
  return Boolean(
    readTrimmedEnv(env, 'SQL_HOST') &&
      readTrimmedEnv(env, 'SQL_USER') &&
      readTrimmedEnv(env, 'SQL_PASSWORD') &&
      readTrimmedEnv(env, 'SQL_DB_NAME')
  );
}

function hasAnyCloudSqlMigrationVars(env: EnvRecord): boolean {
  return Boolean(
    readTrimmedEnv(env, 'SQL_HOST') ||
      readTrimmedEnv(env, 'SQL_ADMIN_USER') ||
      readTrimmedEnv(env, 'SQL_ADMIN_PASSWORD') ||
      readTrimmedEnv(env, 'SQL_USER') ||
      readTrimmedEnv(env, 'SQL_PASSWORD') ||
      readTrimmedEnv(env, 'SQL_DB_NAME')
  );
}

function hasAnyStandardPostgresVars(env: EnvRecord): boolean {
  return Boolean(
    readTrimmedEnv(env, 'DB_HOST') ||
      readTrimmedEnv(env, 'DB_USER') ||
      readTrimmedEnv(env, 'DB_PASSWORD') ||
      readTrimmedEnv(env, 'DB_NAME')
  );
}

export function resolveDatabaseProvider(env: EnvRecord = process.env): DatabaseProvider {
  const explicit = readTrimmedEnv(env, 'DATABASE_PROVIDER');
  if (explicit) {
    const normalized = explicit.toLowerCase() as DatabaseProvider;
    if (!VALID_PROVIDERS.has(normalized)) {
      throw new DatabaseConfigurationError(
        `Unsupported DATABASE_PROVIDER "${explicit}". Expected one of: cloudsql, neon, postgres.`
      );
    }
    return normalized;
  }

  const databaseUrl = readTrimmedEnv(env, 'DATABASE_URL');
  const directUrl = readTrimmedEnv(env, 'DIRECT_URL');
  if (
    (databaseUrl && databaseUrl.toLowerCase().includes('.neon.tech')) ||
    (directUrl && directUrl.toLowerCase().includes('.neon.tech'))
  ) {
    return 'neon';
  }

  const sqlHost = readTrimmedEnv(env, 'SQL_HOST');
  if (
    sqlHost &&
    (sqlHost.startsWith('/app/cloudsql/') ||
      sqlHost.startsWith('/cloudsql/') ||
      hasCompleteCloudSqlRuntimeVars(env))
  ) {
    return 'cloudsql';
  }

  return 'postgres';
}

export function parseDbPoolMax(
  env: EnvRecord = process.env,
  provider?: DatabaseProvider
): number {
  const raw = readTrimmedEnv(env, 'DB_POOL_MAX');
  if (!raw) return provider === 'cloudsql' ? 5 : 10;
  if (!/^\d+$/.test(raw)) {
    throw new DatabaseConfigurationError(
      'Invalid DB_POOL_MAX value. Must be an integer between 1 and 100.'
    );
  }
  const parsed = Number.parseInt(raw, 10);
  if (parsed < 1 || parsed > 100) {
    throw new DatabaseConfigurationError(
      'Invalid DB_POOL_MAX value. Must be an integer between 1 and 100.'
    );
  }
  return parsed;
}

export function parseDbPort(env: EnvRecord = process.env): number {
  const raw = readTrimmedEnv(env, 'DB_PORT');
  if (!raw) return 5432;
  if (!/^\d+$/.test(raw)) {
    throw new DatabaseConfigurationError(
      'Invalid DB_PORT value. Must be an integer between 1 and 65535.'
    );
  }
  const parsed = Number.parseInt(raw, 10);
  if (parsed < 1 || parsed > 65535) {
    throw new DatabaseConfigurationError(
      'Invalid DB_PORT value. Must be an integer between 1 and 65535.'
    );
  }
  return parsed;
}

export function sanitizeHostForDiagnostics(
  host: string | undefined,
  provider?: DatabaseProvider
): string {
  if (!host) return 'unconfigured';
  const trimmed = host.trim();
  if (trimmed.startsWith('/')) {
    if (
      provider === 'cloudsql' ||
      trimmed.startsWith('/app/cloudsql/') ||
      trimmed.startsWith('/cloudsql/')
    ) {
      return 'cloudsql-unix-socket';
    }
    return 'unix-socket';
  }
  // Strip any accidental credential prefix or port
  const withoutCreds = trimmed.includes('@') ? trimmed.split('@').pop() ?? trimmed : trimmed;
  return withoutCreds.split('/')[0].split(':')[0] || 'unknown-host';
}

interface ParsedUrlInfo {
  parsedUrl: URL;
  hostname: string;
  socketHostParam: string | undefined;
  databaseName: string;
  urlSslMode: string | undefined;
  transport: DatabaseTransport;
  isPooledEndpoint: boolean;
}

function parsePostgresConnectionString(rawUrl: string, envVarName: string): ParsedUrlInfo {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new DatabaseConfigurationError(
      `${envVarName} is not a valid PostgreSQL connection URL.`
    );
  }

  if (parsedUrl.protocol !== 'postgres:' && parsedUrl.protocol !== 'postgresql:') {
    throw new DatabaseConfigurationError(
      `${envVarName} must use the postgres:// or postgresql:// protocol.`
    );
  }

  const socketHostParam = readTrimmedEnv(
    { host: parsedUrl.searchParams.get('host') ?? undefined },
    'host'
  );
  const hostname = parsedUrl.hostname;
  if (!hostname && !socketHostParam) {
    throw new DatabaseConfigurationError(`${envVarName} is missing a database hostname.`);
  }

  const databaseName = parsedUrl.pathname.replace(/^\/+/, '');
  if (!databaseName) {
    throw new DatabaseConfigurationError(`${envVarName} is missing a database name in its path.`);
  }

  const urlSslMode = parsedUrl.searchParams.get('sslmode')?.trim().toLowerCase() || undefined;
  const transport: DatabaseTransport =
    socketHostParam?.startsWith('/') || hostname.startsWith('/') ? 'unix_socket' : 'tcp';
  const isPooledEndpoint =
    hostname.includes('-pooler.') ||
    parsedUrl.searchParams.get('pgbouncer') === 'true';

  return {
    parsedUrl,
    hostname,
    socketHostParam,
    databaseName,
    urlSslMode,
    transport,
    isPooledEndpoint,
  };
}

function resolveSslSettings(params: {
  rawDbSsl?: string;
  urlSslMode?: string;
  hostForCheck: string;
  provider: DatabaseProvider;
  transport: DatabaseTransport;
}): { ssl: DatabaseSslOption; sslMode: DatabaseSslMode } {
  const { rawDbSsl, urlSslMode, hostForCheck, provider, transport } = params;

  if (rawDbSsl) {
    const normalized = rawDbSsl.toLowerCase();
    if (
      normalized === 'false' ||
      normalized === 'disable' ||
      normalized === '0' ||
      normalized === 'off'
    ) {
      return { ssl: false, sslMode: 'disable' };
    }
    if (
      normalized === 'true' ||
      normalized === 'require' ||
      normalized === '1' ||
      normalized === 'on' ||
      normalized === 'verify-full'
    ) {
      return { ssl: { rejectUnauthorized: true }, sslMode: 'require' };
    }
    if (
      normalized === 'no-verify' ||
      normalized === 'allow' ||
      normalized === 'prefer'
    ) {
      return { ssl: { rejectUnauthorized: false }, sslMode: 'no-verify' };
    }
    throw new DatabaseConfigurationError(
      `Invalid DB_SSL value "${rawDbSsl}". Expected true, false, require, verify-full, no-verify, or disable.`
    );
  }

  if (urlSslMode) {
    if (urlSslMode === 'disable') {
      return { ssl: false, sslMode: 'disable' };
    }
    if (urlSslMode === 'no-verify' || urlSslMode === 'allow' || urlSslMode === 'prefer') {
      return { ssl: { rejectUnauthorized: false }, sslMode: 'no-verify' };
    }
    if (
      urlSslMode === 'require' ||
      urlSslMode === 'verify-ca' ||
      urlSslMode === 'verify-full'
    ) {
      return { ssl: { rejectUnauthorized: true }, sslMode: 'require' };
    }
    throw new DatabaseConfigurationError(
      `Unsupported sslmode "${urlSslMode}" in PostgreSQL connection URL.`
    );
  }

  if (transport === 'unix_socket') {
    return { ssl: false, sslMode: 'disable' };
  }

  const lowerHost = hostForCheck.toLowerCase();
  if (provider === 'neon' || lowerHost.endsWith('.neon.tech')) {
    return { ssl: { rejectUnauthorized: true }, sslMode: 'require' };
  }

  if (lowerHost === 'localhost' || lowerHost === '127.0.0.1' || lowerHost === '::1') {
    return { ssl: false, sslMode: 'disable' };
  }

  return { ssl: false, sslMode: 'disable' };
}

function applySslModeToConnectionString(
  rawUrl: string,
  sslMode: DatabaseSslMode,
  forceOverride: boolean
): string {
  const url = new URL(rawUrl);
  if (forceOverride) {
    if (sslMode === 'disable') {
      url.searchParams.set('sslmode', 'disable');
    } else if (sslMode === 'no-verify') {
      url.searchParams.set('sslmode', 'no-verify');
    } else {
      url.searchParams.set('sslmode', 'require');
    }
  } else if (!url.searchParams.has('sslmode') && sslMode !== 'disable') {
    url.searchParams.set('sslmode', sslMode === 'no-verify' ? 'no-verify' : 'require');
  }
  return url.toString();
}

export function resolveDatabaseRuntimeConfig(
  env: EnvRecord = process.env
): DatabaseRuntimeConfig {
  const provider = resolveDatabaseProvider(env);
  const poolMax = parseDbPoolMax(env, provider);
  const rawDbSsl = readTrimmedEnv(env, 'DB_SSL');
  const databaseUrl = readTrimmedEnv(env, 'DATABASE_URL');
  const directUrl = readTrimmedEnv(env, 'DIRECT_URL');
  const hasDirectMigrationUrl = Boolean(directUrl);

  // Priority 1: DATABASE_URL (if provided)
  if (databaseUrl) {
    const info = parsePostgresConnectionString(databaseUrl, 'DATABASE_URL');
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      urlSslMode: info.urlSslMode,
      hostForCheck: info.socketHostParam ?? info.hostname,
      provider,
      transport: info.transport,
    });

    // Ensure pg's connection string parser cannot silently override an explicit DB_SSL
    const effectiveConnectionString = applySslModeToConnectionString(
      databaseUrl,
      sslResolved.sslMode,
      Boolean(rawDbSsl)
    );

    return {
      provider,
      source: 'database_url',
      transport: info.transport,
      hostLabel: sanitizeHostForDiagnostics(info.socketHostParam ?? info.hostname, provider),
      databaseName: info.databaseName,
      ssl: sslResolved.ssl,
      sslMode: sslResolved.sslMode,
      poolMax,
      pooledRuntimeEndpoint: info.isPooledEndpoint,
      hasDirectMigrationUrl,
      connectionString: effectiveConnectionString,
    };
  }

  // Priority 2: Provider-specific Cloud SQL config (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME)
  const shouldUseCloudSqlVars =
    (provider === 'cloudsql' && hasAnyCloudSqlRuntimeVars(env)) ||
    (!readTrimmedEnv(env, 'DATABASE_PROVIDER') && hasCompleteCloudSqlRuntimeVars(env));

  if (shouldUseCloudSqlVars) {
    const host = readTrimmedEnv(env, 'SQL_HOST');
    const user = readTrimmedEnv(env, 'SQL_USER');
    const password = readTrimmedEnv(env, 'SQL_PASSWORD');
    const database = readTrimmedEnv(env, 'SQL_DB_NAME');
    const missing: string[] = [];
    if (!host) missing.push('SQL_HOST');
    if (!user) missing.push('SQL_USER');
    if (!password) missing.push('SQL_PASSWORD');
    if (!database) missing.push('SQL_DB_NAME');
    if (missing.length > 0) {
      throw new DatabaseConfigurationError(
        `Incomplete Cloud SQL database configuration. Missing: ${missing.join(', ')}.`
      );
    }

    const resolvedHost = host as string;
    const resolvedDb = database as string;
    const transport: DatabaseTransport = resolvedHost.startsWith('/') ? 'unix_socket' : 'tcp';
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      hostForCheck: resolvedHost,
      provider,
      transport,
    });

    return {
      provider,
      source: 'cloudsql_env',
      transport,
      hostLabel: sanitizeHostForDiagnostics(resolvedHost, provider),
      databaseName: resolvedDb,
      ssl: sslResolved.ssl,
      sslMode: sslResolved.sslMode,
      poolMax,
      pooledRuntimeEndpoint: false,
      hasDirectMigrationUrl,
      host: resolvedHost,
      port: transport === 'tcp' ? parseDbPort(env) : undefined,
      user,
      password,
    };
  }

  // Priority 3: Standard PostgreSQL fallback environment variables (DB_*)
  if (hasAnyStandardPostgresVars(env)) {
    const host = readTrimmedEnv(env, 'DB_HOST');
    const user = readTrimmedEnv(env, 'DB_USER');
    const password = readTrimmedEnv(env, 'DB_PASSWORD');
    const database = readTrimmedEnv(env, 'DB_NAME');
    const missing: string[] = [];
    if (!host) missing.push('DB_HOST');
    if (!user) missing.push('DB_USER');
    if (!password) missing.push('DB_PASSWORD');
    if (!database) missing.push('DB_NAME');
    if (missing.length > 0) {
      throw new DatabaseConfigurationError(
        `Incomplete PostgreSQL database configuration. Missing: ${missing.join(', ')}.`
      );
    }

    const resolvedHost = host as string;
    const resolvedDb = database as string;
    const transport: DatabaseTransport = resolvedHost.startsWith('/') ? 'unix_socket' : 'tcp';
    const port = parseDbPort(env);
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      hostForCheck: resolvedHost,
      provider,
      transport,
    });

    return {
      provider,
      source: 'postgres_env',
      transport,
      hostLabel: sanitizeHostForDiagnostics(resolvedHost, provider),
      databaseName: resolvedDb,
      ssl: sslResolved.ssl,
      sslMode: sslResolved.sslMode,
      poolMax,
      pooledRuntimeEndpoint: false,
      hasDirectMigrationUrl,
      host: resolvedHost,
      port: transport === 'tcp' ? port : undefined,
      user,
      password,
    };
  }

  throw new DatabaseConfigurationError(
    provider === 'neon'
      ? 'Neon database configuration missing. Provide DATABASE_URL (and DIRECT_URL for migrations).'
      : provider === 'cloudsql'
        ? 'Cloud SQL database configuration missing. Provide DATABASE_URL or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME.'
        : 'PostgreSQL database configuration missing. Provide DATABASE_URL or DB_HOST/DB_NAME/DB_USER/DB_PASSWORD.'
  );
}

export function resolveDatabaseMigrationConfig(
  env: EnvRecord = process.env
): DatabaseMigrationConfig {
  const provider = resolveDatabaseProvider(env);
  const rawDbSsl = readTrimmedEnv(env, 'DB_SSL');
  const directUrl = readTrimmedEnv(env, 'DIRECT_URL');
  const databaseUrl = readTrimmedEnv(env, 'DATABASE_URL');

  // Priority 1 for migrations: DIRECT_URL (required for Neon pooled runtimes), else DATABASE_URL
  const chosenUrl = directUrl ?? databaseUrl;
  const chosenEnvName = directUrl ? 'DIRECT_URL' : 'DATABASE_URL';
  if (chosenUrl) {
    const info = parsePostgresConnectionString(chosenUrl, chosenEnvName);
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      urlSslMode: info.urlSslMode,
      hostForCheck: info.socketHostParam ?? info.hostname,
      provider,
      transport: info.transport,
    });
    const normalizedUrl = applySslModeToConnectionString(
      chosenUrl,
      sslResolved.sslMode,
      Boolean(rawDbSsl)
    );

    return {
      provider,
      source: directUrl ? 'direct_url' : 'database_url',
      transport: info.transport,
      hostLabel: sanitizeHostForDiagnostics(info.socketHostParam ?? info.hostname, provider),
      databaseName: info.databaseName,
      sslMode: sslResolved.sslMode,
      credentials: {
        url: normalizedUrl,
      },
    };
  }

  // Priority 2: Cloud SQL migration vars (SQL_ADMIN_USER/SQL_ADMIN_PASSWORD preferred, fallback to SQL_USER/SQL_PASSWORD)
  const shouldUseCloudSqlVars =
    (provider === 'cloudsql' && hasAnyCloudSqlMigrationVars(env)) ||
    (!readTrimmedEnv(env, 'DATABASE_PROVIDER') && hasAnyCloudSqlMigrationVars(env));

  if (shouldUseCloudSqlVars) {
    const host = readTrimmedEnv(env, 'SQL_HOST');
    const database = readTrimmedEnv(env, 'SQL_DB_NAME');
    const user = readTrimmedEnv(env, 'SQL_ADMIN_USER') ?? readTrimmedEnv(env, 'SQL_USER');
    const password =
      readTrimmedEnv(env, 'SQL_ADMIN_PASSWORD') ?? readTrimmedEnv(env, 'SQL_PASSWORD');

    const missing: string[] = [];
    if (!host) missing.push('SQL_HOST');
    if (!database) missing.push('SQL_DB_NAME');
    if (!user) missing.push('SQL_ADMIN_USER (or SQL_USER)');
    if (!password) missing.push('SQL_ADMIN_PASSWORD (or SQL_PASSWORD)');
    if (missing.length > 0) {
      throw new DatabaseConfigurationError(
        `Incomplete Cloud SQL migration configuration. Missing: ${missing.join(', ')}.`
      );
    }

    const resolvedHost = host as string;
    const resolvedDb = database as string;
    const transport: DatabaseTransport = resolvedHost.startsWith('/') ? 'unix_socket' : 'tcp';
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      hostForCheck: resolvedHost,
      provider,
      transport,
    });

    return {
      provider,
      source: 'cloudsql_env',
      transport,
      hostLabel: sanitizeHostForDiagnostics(resolvedHost, provider),
      databaseName: resolvedDb,
      sslMode: sslResolved.sslMode,
      credentials: {
        host: resolvedHost,
        ...(transport === 'tcp' ? { port: parseDbPort(env) } : {}),
        user: user as string,
        password: password as string,
        database: resolvedDb,
        ssl: sslResolved.ssl === false ? false : 'require',
      },
    };
  }

  // Priority 3: Standard PostgreSQL fallback variables
  if (hasAnyStandardPostgresVars(env)) {
    const host = readTrimmedEnv(env, 'DB_HOST');
    const database = readTrimmedEnv(env, 'DB_NAME');
    const user = readTrimmedEnv(env, 'DB_USER');
    const password = readTrimmedEnv(env, 'DB_PASSWORD');

    const missing: string[] = [];
    if (!host) missing.push('DB_HOST');
    if (!database) missing.push('DB_NAME');
    if (!user) missing.push('DB_USER');
    if (!password) missing.push('DB_PASSWORD');
    if (missing.length > 0) {
      throw new DatabaseConfigurationError(
        `Incomplete PostgreSQL migration configuration. Missing: ${missing.join(', ')}.`
      );
    }

    const resolvedHost = host as string;
    const resolvedDb = database as string;
    const transport: DatabaseTransport = resolvedHost.startsWith('/') ? 'unix_socket' : 'tcp';
    const port = parseDbPort(env);
    const sslResolved = resolveSslSettings({
      rawDbSsl,
      hostForCheck: resolvedHost,
      provider,
      transport,
    });

    return {
      provider,
      source: 'postgres_env',
      transport,
      hostLabel: sanitizeHostForDiagnostics(resolvedHost, provider),
      databaseName: resolvedDb,
      sslMode: sslResolved.sslMode,
      credentials: {
        host: resolvedHost,
        ...(transport === 'tcp' ? { port } : {}),
        user: user as string,
        password: password as string,
        database: resolvedDb,
        ssl:
          sslResolved.ssl === false
            ? false
            : sslResolved.sslMode === 'no-verify'
              ? 'prefer'
              : 'require',
      },
    };
  }

  throw new DatabaseConfigurationError(
    'Database migration configuration missing. Provide DIRECT_URL, DATABASE_URL, SQL_HOST/SQL_DB_NAME/SQL_ADMIN_USER/SQL_ADMIN_PASSWORD, or DB_HOST/DB_NAME/DB_USER/DB_PASSWORD.'
  );
}

export function toPgPoolConfig(config: DatabaseRuntimeConfig): PoolConfig {
  const base: PoolConfig = {
    max: config.poolMax,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: config.provider === 'cloudsql' ? 15000 : 30000,
    ssl: config.ssl,
  };

  if (config.connectionString) {
    return {
      ...base,
      connectionString: config.connectionString,
    };
  }

  return {
    ...base,
    host: config.host,
    ...(config.port ? { port: config.port } : {}),
    user: config.user,
    password: config.password,
    database: config.databaseName,
  };
}

export function hasDatabaseConfig(env: EnvRecord = process.env): boolean {
  try {
    resolveDatabaseRuntimeConfig(env);
    return true;
  } catch {
    return false;
  }
}

export function getDatabaseDiagnosticsSummary(
  env: EnvRecord = process.env
): DatabaseDiagnosticsSummary {
  const hasDirectMigrationUrl = Boolean(readTrimmedEnv(env, 'DIRECT_URL'));
  try {
    const resolved = resolveDatabaseRuntimeConfig(env);
    return {
      configured: true,
      provider: resolved.provider,
      source: resolved.source,
      transport: resolved.transport,
      hostLabel: resolved.hostLabel,
      databaseName: resolved.databaseName,
      sslEnabled: resolved.ssl !== false,
      sslMode: resolved.sslMode,
      poolMax: resolved.poolMax,
      hasDirectMigrationUrl: resolved.hasDirectMigrationUrl,
      pooledRuntimeEndpoint: resolved.pooledRuntimeEndpoint,
      configurationError: null,
    };
  } catch (error) {
    let parsedProvider: DatabaseProvider | null = null;
    try {
      parsedProvider = resolveDatabaseProvider(env);
    } catch {
      parsedProvider = null;
    }

    return {
      configured: false,
      provider: parsedProvider,
      source: 'unconfigured',
      transport: null,
      hostLabel: null,
      databaseName: null,
      sslEnabled: false,
      sslMode: null,
      poolMax: null,
      hasDirectMigrationUrl,
      pooledRuntimeEndpoint: false,
      configurationError:
        error instanceof Error ? error.message : 'Database configuration invalid.',
    };
  }
}
