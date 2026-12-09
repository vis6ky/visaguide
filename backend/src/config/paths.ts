import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves the backend root directory whether running directly from TypeScript source
 * (`backend/src/...`), Vitest (`backend/tests/...`), or the compiled bundle (`backend/dist/server.js`).
 */
export function resolveBackendRootDir(): string {
  const candidates = [
    path.resolve(import.meta.dirname, '..', '..'),
    path.resolve(import.meta.dirname, '..'),
    path.resolve(process.cwd(), 'backend'),
    process.cwd(),
  ];

  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'data', 'countries.catalog.json')) ||
      fs.existsSync(path.join(candidate, 'data', 'rules', 'sources.json'))
    ) {
      return candidate;
    }
  }

  return path.resolve(import.meta.dirname, '..', '..');
}

export function resolveBackendDataDir(explicitDataDir?: string): string {
  if (explicitDataDir) {
    return path.resolve(explicitDataDir);
  }
  const envDir = process.env.VISA_DATA_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  return path.join(resolveBackendRootDir(), 'data');
}

export function resolveGovernanceDbPath(
  explicitPath?: string,
  dataDir: string = resolveBackendDataDir()
): string {
  if (explicitPath) {
    return path.resolve(explicitPath);
  }
  const envPath = process.env.VISA_GOVERNANCE_DB_PATH?.trim();
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(dataDir, 'db', 'visa-governance.json');
}

export function resolveAuthDbPath(
  explicitPath?: string,
  dataDir: string = resolveBackendDataDir()
): string {
  if (explicitPath) {
    return path.resolve(explicitPath);
  }
  const envPath = process.env.VISA_AUTH_DB_PATH?.trim();
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(dataDir, 'db', 'admin-auth.json');
}
