import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { createGovernanceApp } from './app.ts';
import { VisaGovernanceStore } from './governance/governanceStore.ts';
import { startMonitoringScheduler } from './monitoring/scheduler.ts';

export async function startServer() {
  const store = new VisaGovernanceStore();
  const authStatus = store.getAuthStatus();
  if (authStatus.productionMode && authStatus.adminSetupDisabled) {
    console.warn(
      'ADMIN SETUP WARNING: Neither VISA_ADMIN_TOKEN nor admin-auth.json is present; public claiming is disabled and admin console is locked until VISA_ADMIN_TOKEN is configured.'
    );
  }

  const app = createGovernanceApp(store);

  // Mount built frontend static assets if available (production / full-stack deployment)
  const candidateDistDirs = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(process.cwd(), 'frontend/dist'),
    path.resolve(process.cwd(), '../frontend/dist'),
    path.resolve(import.meta.dirname, '../../dist'),
    path.resolve(import.meta.dirname, '../../frontend/dist'),
    path.resolve(import.meta.dirname, '../dist'),
  ];
  const distDir = candidateDistDirs.find((d) => fs.existsSync(path.join(d, 'index.html')));
  if (distDir) {
    console.log(`[server] Serving static frontend from ${distDir}`);
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3001;
  const httpServer = http.createServer(app);
  const schedulerHandle = startMonitoringScheduler(
    store,
    app.locals.notificationService ?? null
  );

  const shutdown = () => {
    schedulerHandle?.stop();
    httpServer.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await new Promise<void>((resolve) => {
    httpServer.listen(port, '0.0.0.0', () => {
      console.log(`Visaguide API server listening on http://0.0.0.0:${port}`);
      resolve();
    });
  });

  return { app, httpServer, store, stop: shutdown };
}

const isMainEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  void startServer();
}
