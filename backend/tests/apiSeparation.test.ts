import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGovernanceApp } from '../src/app';
import { resolveBackendDataDir, resolveBackendRootDir } from '../src/config/paths';
import { VisaGovernanceStore } from '../src/governance/governanceStore';
import type { EvaluateEligibilityResponse, PassportRuleRecord } from '@visaguide/shared-types';

const BACKEND_ROOT = resolveBackendRootDir();
const DATA_DIR = resolveBackendDataDir();

async function sendHttp(
  server: http.Server,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; raw: string; json: Record<string, unknown> }> {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server is not bound to a TCP port');
  }
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers: {
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload).toString(),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
          } catch {
            parsed = {};
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            raw,
            json: parsed,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Phase 11 — Standalone Backend API Separation, Eligibility Evaluation & Strict CORS Security', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.CORS_ALLOWED_ORIGINS;
    delete process.env.NODE_ENV;
    delete process.env.VISA_ADMIN_TOKEN;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createIsolatedStore() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-api-sep-'));
    tempDirs.push(tmpDir);
    return {
      tmpDir,
      store: new VisaGovernanceStore({
        rootDir: BACKEND_ROOT,
        dataDir: DATA_DIR,
        governanceFilePath: path.join(tmpDir, 'governance.json'),
        authFilePath: path.join(tmpDir, 'auth.json'),
      }),
    };
  }

  it('exposes /api/health, /api/destinations, and server-side POST /api/eligibility/evaluate across all phases without serving frontend static assets', async () => {
    const { store } = createIsolatedStore();
    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      // Backend must not serve frontend root index.html
      const rootRes = await sendHttp(server, 'GET', '/');
      expect(rootRes.status).toBe(404);

      // Health endpoint
      const healthRes = await sendHttp(server, 'GET', '/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.json.status).toBe('ok');
      expect(healthRes.json.datasetVersion).toBe('v2.6.0');
      expect(Number(healthRes.json.sourceCount)).toBeGreaterThan(200);

      // Destinations catalog endpoint
      const destRes = await sendHttp(server, 'GET', '/api/destinations');
      expect(destRes.status).toBe(200);
      expect(destRes.json.totalDestinations).toBe(241);
      expect(destRes.json.supportedPassports).toBe(199);
      expect(Array.isArray(destRes.json.catalog)).toBe(true);

      // Baseline Indian passport evaluation
      const evalIn = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'IN',
      });
      expect(evalIn.status).toBe(200);
      const inPayload = evalIn.json as unknown as EvaluateEligibilityResponse;
      expect(inPayload.summary.confirmedOfficialCount).toBe(225);
      expect(inPayload.summary.counts.unknown).toBe(16);
      expect(inPayload.summary.results.GE?.category).toBe('evisa');
      expect(inPayload.summary.results.AE?.category).toBe('visa_required');

      // Combined multi-layer evaluation (IN + AE residence + US visa + plannedStayDays)
      const evalCombined = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'gcc_residence',
          statusCategory: 'standard',
        },
        additionalDocuments: [
          {
            documentId: 'us_visa',
            category: 'us_visa',
            issuingJurisdiction: 'US',
            documentType: 'United States visa',
            validityStatus: 'valid',
            entryAllowance: 'multiple',
            previouslyUsed: true,
            restrictions: ['unrestricted'],
          },
        ],
        plannedStayDays: 14,
      });
      expect(evalCombined.status).toBe(200);
      const combPayload = evalCombined.json as unknown as EvaluateEligibilityResponse;
      expect(combPayload.summary.results.GE?.category).toBe('visa_free');
      expect(combPayload.summary.results.TW?.category).toBe('eta');
      expect(combPayload.summary.results.US?.category).toBe('visa_held');
      expect(combPayload.summary.results.SA?.category).toBe('visa_on_arrival');

      // Phase isolation mode enforcement
      const evalPhase1 = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        phaseMode: 'phase1_passport_only',
      });
      expect(evalPhase1.status).toBe(200);
      const phase1Payload = evalPhase1.json as unknown as EvaluateEligibilityResponse;
      expect(phase1Payload.summary.activePhase).toBe('phase1_passport_only');
      expect(phase1Payload.summary.results.GE?.category).toBe('evisa');
      expect(phase1Payload.summary.results.AE?.category).toBe('visa_required');

      // Invalid payload / invalid passport returns 400; unsupported ISO-2 'ZZ' safely yields all unknown (never falls back to IN)
      const badBody = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {});
      expect(badBody.status).toBe(400);

      const invalidCode = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'INVALID',
      });
      expect(invalidCode.status).toBe(400);

      const unsupportedPassport = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'ZZ',
      });
      expect(unsupportedPassport.status).toBe(200);
      const zzPayload = unsupportedPassport.json as unknown as EvaluateEligibilityResponse;
      expect(zzPayload.summary.counts.unknown).toBe(241);
      expect(zzPayload.summary.confirmedOfficialCount).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('persists approved governance rule updates across VisaGovernanceStore restarts and immediately reflects them in POST /api/eligibility/evaluate', async () => {
    const { tmpDir, store } = createIsolatedStore();
    const governancePath = path.join(tmpDir, 'governance.json');
    const authPath = path.join(tmpDir, 'auth.json');

    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const claim = await sendHttp(server, 'POST', '/api/admin/auth/claim', {
        passcode: 'PersistSecretPass123!',
      });
      expect(claim.status).toBe(200);
      const token = String(claim.json.token);
      const authHeader = { Authorization: `Bearer ${token}` };

      const submit = await sendHttp(
        server,
        'POST',
        '/api/admin/updates',
        {
          passportCode: 'IN',
          destinationCode: 'SA',
          sourceId: 'src_in_mea_vffin',
          proposedCategory: 'evisa',
          proposedMaxStayDays: 90,
          proposedConditions: ['Official portal circular verified'],
          evidenceSummary: 'Persisted governance update verification',
          initialStatus: 'pending_review',
        },
        authHeader
      );
      expect(submit.status).toBe(201);
      const updId = String(submit.json.updateId);

      const approve = await sendHttp(
        server,
        'POST',
        `/api/admin/updates/${updId}/approve`,
        { publishNow: true },
        authHeader
      );
      expect(approve.status).toBe(200);

      const evalAfter = await sendHttp(server, 'POST', '/api/eligibility/evaluate', {
        citizenshipCode: 'IN',
        destinationCodes: ['SA'],
      });
      expect(evalAfter.status).toBe(200);
      expect(
        (evalAfter.json as unknown as EvaluateEligibilityResponse).summary.results.SA?.category
      ).toBe('evisa');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Re-instantiate store from disk to verify persistence across process restarts
    const reloadedStore = new VisaGovernanceStore({
      rootDir: BACKEND_ROOT,
      dataDir: DATA_DIR,
      governanceFilePath: governancePath,
      authFilePath: authPath,
    });
    const reloadedApp = createGovernanceApp(reloadedStore);
    const reloadedServer = http.createServer(reloadedApp);
    await new Promise<void>((resolve) => reloadedServer.listen(0, '127.0.0.1', resolve));

    try {
      const passportRes = await sendHttp(reloadedServer, 'GET', '/api/passports/IN');
      expect(passportRes.status).toBe(200);
      const saRule = (passportRes.json.rules as PassportRuleRecord[]).find(
        (r) => r.destinationCode === 'SA'
      );
      expect(saRule?.category).toBe('evisa');

      const evalReloaded = await sendHttp(
        reloadedServer,
        'POST',
        '/api/eligibility/evaluate',
        {
          citizenshipCode: 'IN',
          destinationCodes: ['SA'],
        }
      );
      expect(evalReloaded.status).toBe(200);
      expect(
        (evalReloaded.json as unknown as EvaluateEligibilityResponse).summary.results.SA?.category
      ).toBe('evisa');
    } finally {
      await new Promise<void>((resolve) => reloadedServer.close(() => resolve()));
    }
  });

  it('enforces strict CORS origin allowlist for https://visaguide.vis6ky.com and rejects unapproved origins', async () => {
    process.env.NODE_ENV = 'production';
    process.env.CORS_ALLOWED_ORIGINS = 'https://visaguide.vis6ky.com';

    const { store } = createIsolatedStore();
    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const allowedPreflight = await sendHttp(server, 'OPTIONS', '/api/eligibility/evaluate', undefined, {
        Origin: 'https://visaguide.vis6ky.com',
        'Access-Control-Request-Method': 'POST',
      });
      expect(allowedPreflight.status).toBe(204);
      expect(allowedPreflight.headers['access-control-allow-origin']).toBe(
        'https://visaguide.vis6ky.com'
      );
      expect(allowedPreflight.headers['vary']).toBe('Origin');

      const allowedReq = await sendHttp(
        server,
        'GET',
        '/api/health',
        undefined,
        { Origin: 'https://visaguide.vis6ky.com' }
      );
      expect(allowedReq.status).toBe(200);
      expect(allowedReq.headers['access-control-allow-origin']).toBe(
        'https://visaguide.vis6ky.com'
      );

      const evilPreflight = await sendHttp(server, 'OPTIONS', '/api/eligibility/evaluate', undefined, {
        Origin: 'https://evil.example.com',
        'Access-Control-Request-Method': 'POST',
      });
      expect(evilPreflight.status).toBe(403);
      expect(evilPreflight.headers['access-control-allow-origin']).toBeUndefined();

      const evilAdmin = await sendHttp(server, 'GET', '/api/admin/governance', undefined, {
        Origin: 'https://evil.example.com',
      });
      expect(evilAdmin.status).toBe(403);
      expect(evilAdmin.headers['access-control-allow-origin']).toBeUndefined();

      // Unauthenticated admin request from allowed origin still returns 401
      const unauthAllowed = await sendHttp(server, 'GET', '/api/admin/governance', undefined, {
        Origin: 'https://visaguide.vis6ky.com',
      });
      expect(unauthAllowed.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
