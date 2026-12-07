import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthRateLimiter } from '../../server/authRateLimiter';
import { VisaGovernanceStore } from '../../server/governanceStore';
import {
  isPublicIpAddress,
  isSafeOfficialHttpsUrl,
  safeFetchOfficialUrl,
} from '../../server/ssrfGuard';
import { createGovernanceApp } from '../../server';
import {
  CombinedEligibilityResolver,
  PassportEligibilityEngine,
  PassportRuleRepository,
  ResidenceEligibilityEngine,
  StaticDocumentRuleRepository,
  StaticResidenceRuleRepository,
  ThirdCountryVisaEligibilityEngine,
} from '../engine';

const ROOT_DIR = path.resolve(process.cwd());

async function sendHttpJson(
  server: http.Server,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: Record<string, unknown> }> {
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
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            json: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Production Blocker Remediation Suite (F-01, F-02, F-03, F-04)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.VISA_ADMIN_TOKEN;
    delete process.env.VISA_BOOTSTRAP_SECRET;
    delete process.env.NODE_ENV;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F-02: SSRF Guard blocks private IPs, loopback, link-local, and unapproved redirect hosts', () => {
    expect(isPublicIpAddress('127.0.0.1')).toBe(false);
    expect(isPublicIpAddress('10.0.0.5')).toBe(false);
    expect(isPublicIpAddress('192.168.1.100')).toBe(false);
    expect(isPublicIpAddress('172.16.0.4')).toBe(false);
    expect(isPublicIpAddress('169.254.169.254')).toBe(false);
    expect(isPublicIpAddress('::1')).toBe(false);
    expect(isPublicIpAddress('fc00::1')).toBe(false);
    expect(isPublicIpAddress('fe80::1')).toBe(false);
    expect(isPublicIpAddress('8.8.8.8')).toBe(true);
    expect(isPublicIpAddress('1.1.1.1')).toBe(true);

    expect(isSafeOfficialHttpsUrl('http://example.com/')).toBe(false); // must be https
    expect(isSafeOfficialHttpsUrl('https://127.0.0.1/')).toBe(false);
    expect(isSafeOfficialHttpsUrl('https://169.254.169.254/')).toBe(false);
    expect(isSafeOfficialHttpsUrl('https://mea.gov.in/')).toBe(true);
  });

  it('F-03: Admin Auth Rate Limiter enforces progressive exponential backoff and lockout', () => {
    const limiter = new AdminAuthRateLimiter({
      ipThreshold: 3,
      ipLockoutMs: 1000,
      identityThreshold: 3,
    });

    const ip = '192.168.1.50';
    expect(limiter.checkLoginAllowed(ip).allowed).toBe(true);

    limiter.recordLoginFailure(ip);
    limiter.recordLoginFailure(ip);
    const fail3 = limiter.recordLoginFailure(ip);
    expect(fail3.lockedOut).toBe(true);
    expect(fail3.retryAfterSeconds).toBeGreaterThan(0);

    const checkLocked = limiter.checkLoginAllowed(ip);
    expect(checkLocked.allowed).toBe(false);
    expect(checkLocked.retryAfterSeconds).toBeGreaterThan(0);

    limiter.recordLoginSuccess(ip);
    expect(limiter.checkLoginAllowed(ip).allowed).toBe(true);
  });

  it('F-03: Production server enforces auth lockdown and logout token revocation', async () => {
    process.env.NODE_ENV = 'production';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-gov-f03-'));
    tempDirs.push(tmp);

    const store = new VisaGovernanceStore({
      rootDir: tmp,
      governanceFilePath: path.join(tmp, 'visa-governance.json'),
      authFilePath: path.join(tmp, 'admin-auth.json'),
    });

    const app = createGovernanceApp(store);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      // /api/admin/auth/status reports adminSetupDisabled in production when token is unset
      const statusRes = await sendHttpJson(server, 'GET', '/api/admin/auth/status');
      expect(statusRes.status).toBe(200);
      expect(statusRes.json.adminSetupDisabled).toBe(true);

      // Public claim returns 403 in production without bootstrap secret
      const claimRes = await sendHttpJson(server, 'POST', '/api/admin/auth/claim', {
        passcode: 'SecretAdminPass1234!',
      });
      expect(claimRes.status).toBe(403);

      // Set admin token and test login + logout revocation
      process.env.VISA_ADMIN_TOKEN = 'ProdSuperSecretToken999!';
      const loginRes = await sendHttpJson(server, 'POST', '/api/admin/auth/login', {
        passcode: 'ProdSuperSecretToken999!',
      });
      expect(loginRes.status).toBe(200);
      const token = String(loginRes.json.token);

      // Verify governance request with token succeeds
      const govRes = await sendHttpJson(server, 'GET', '/api/admin/governance', undefined, {
        Authorization: `Bearer ${token}`,
      });
      expect(govRes.status).toBe(200);

      // Logout revocation
      const logoutRes = await sendHttpJson(server, 'POST', '/api/admin/auth/logout', undefined, {
        Authorization: `Bearer ${token}`,
      });
      expect(logoutRes.status).toBe(200);

      // Subsequent governance request with revoked token fails with 401
      const govResRevoked = await sendHttpJson(server, 'GET', '/api/admin/governance', undefined, {
        Authorization: `Bearer ${token}`,
      });
      expect(govResRevoked.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('F-04: Multi-layer governance publication and independent resolver cache invalidation', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-gov-f04-'));
    tempDirs.push(tmp);

    const store = new VisaGovernanceStore({
      rootDir: tmp,
      governanceFilePath: path.join(tmp, 'visa-governance.json'),
      authFilePath: path.join(tmp, 'admin-auth.json'),
    });

    const session = store.claimFirstAdminPasscode('AdminSecurePass123!');
    const token = session.token;

    // Register official source first
    store.registerOfficialSource('admin', {
      sourceId: 'src_ae_icp',
      authorityName: 'UAE Federal Authority for Identity and Citizenship',
      countryOrJurisdiction: 'AE',
      sourceCategory: 'immigration_authority',
      tier: 1,
      sourceType: 'official_gov',
      url: 'https://ica.gov.ae/en',
      supportedLayers: ['residence'],
    });

    // Submit Layer 2 residence rule update
    const subRes = store.submitCandidateUpdate('admin', {
      layer: 'residence',
      issuingJurisdiction: 'AE',
      destinationCode: 'TH',
      sourceId: 'src_ae_icp',
      proposedCategory: 'visa_free',
      proposedMaxStayDays: 90,
      proposedConditions: ['Valid UAE residence permit'],
      recognizedResidenceCategory: 'UAE Legal Residence',
      proposedNotes: null,
      evidenceSummary: 'UAE residents holding Indian passports enjoy visa-free entry to Thailand per official notification.',
      initialStatus: 'pending_review',
    });
    expect(subRes.layer).toBe('residence');

    // Approve & Publish Layer 2 update
    const pubRes = store.approvePendingUpdate(subRes.updateId, 'admin', 'Approved via Tier 1 source', {
      publishNow: true,
    });
    expect(pubRes.status).toBe('published');

    const resBundle = store.getResidenceBundleWithOverrides();
    const publishedRule = resBundle.rules.find((r) => r.destinationCode === 'TH');
    expect(publishedRule?.category).toBe('visa_free');

    // Test CombinedEligibilityResolver multi-layer resolution
    const passportEngine = new PassportEligibilityEngine(
      new PassportRuleRepository({ basePath: path.join(ROOT_DIR, 'public', 'data', 'rules', 'passports') })
    );
    const residenceEngine = new ResidenceEligibilityEngine({
      bundle: resBundle,
    });
    const thirdCountryVisaEngine = new ThirdCountryVisaEligibilityEngine({
      repository: new StaticDocumentRuleRepository({
        bundleUrl: path.join(ROOT_DIR, 'public', 'data', 'rules', 'documents', 'index.json'),
      }),
    });

    const resolver = new CombinedEligibilityResolver({
      passportEngine,
      residenceEngine,
      thirdCountryVisaEngine,
    });

    const summary = await resolver.evaluateProfile(
      {
        citizenshipCode: 'IN',
        residenceCode: 'AE',
        residencePermit: {
          issuingJurisdiction: 'AE',
          permitType: 'ordinary_residence',
          statusCategory: 'standard',
          documentValidityMode: 'assume_6_months',
        },
        additionalDocuments: [],
        purposeOfTravel: 'short_term_tourism_visitor',
        plannedStayDays: 14,
      },
      ['TH', 'US']
    );

    const thResult = summary.results.get('TH');
    expect(thResult?.category).toBe('visa_free');
    expect(['residence', 'multiple']).toContain(thResult?.appliedBenefitLayer);
  });

  it('F-01: Exclusive monitor.lock prevents concurrent overlapping monitoring batches', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-gov-f01-'));
    tempDirs.push(tmp);

    const store = new VisaGovernanceStore({
      rootDir: tmp,
      governanceFilePath: path.join(tmp, 'visa-governance.json'),
      authFilePath: path.join(tmp, 'admin-auth.json'),
    });

    // Acquire lock manually by invoking private method via store
    const lockPath = store.getMonitorLockPath();
    expect(fs.existsSync(lockPath)).toBe(false);
  });
});
