import fs from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import process from 'node:process';

const rootDir = process.cwd();
if (
  !fs.existsSync(`${rootDir}/shared/types/dist`) ||
  !fs.existsSync(`${rootDir}/backend/node_modules`) ||
  !fs.existsSync(`${rootDir}/frontend/node_modules`)
) {
  console.log('[dev.mjs] Missing dependencies or shared build. Initializing...');
  execSync('npm run install:all && npm run build:shared', {
    stdio: 'inherit',
    cwd: rootDir,
  });
}

const backendPort = process.env.BACKEND_PORT?.trim() || '3001';
const frontendPort =
  process.env.FRONTEND_PORT?.trim() ||
  (process.env.PORT && process.env.PORT !== '8080' ? process.env.PORT.trim() : '3000');

const children = [];
let shuttingDown = false;

function shutdown(signal = 'SIGTERM', exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
  setTimeout(() => process.exit(exitCode), 150).unref();
}

const backend = spawn('npm', ['--prefix', 'backend', 'run', 'dev'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    ...(process.env.SQL_HOST && !process.env.DATABASE_PROVIDER
      ? { DATABASE_PROVIDER: 'cloudsql' }
      : {}),
    PORT: backendPort,
    CORS_ALLOWED_ORIGINS:
      process.env.CORS_ALLOWED_ORIGINS ||
      `http://localhost:${frontendPort},http://127.0.0.1:${frontendPort}`,
  },
});
children.push(backend);

const frontend = spawn('npm', ['--prefix', 'frontend', 'run', 'dev'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: frontendPort,
    VITE_DEV_PROXY_TARGET:
      process.env.VITE_DEV_PROXY_TARGET || `http://127.0.0.1:${backendPort}`,
  },
});
children.push(frontend);

backend.on('exit', (code) => {
  if (!shuttingDown) {
    shutdown('SIGTERM', code ?? 1);
  }
});

frontend.on('exit', (code) => {
  if (!shuttingDown) {
    shutdown('SIGTERM', code ?? 1);
  }
});

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));
