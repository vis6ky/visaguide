import { describe, expect, it, vi } from 'vitest';
import type { EvaluateEligibilityResponse } from '@visaguide/shared-types';
import {
  ApiError,
  VisaguideApiClient,
  hydrateDatasetSnapshot,
  hydrateEvaluationSummary,
  resolveApiBaseUrl,
} from '../src/services/apiClient';

describe('Frontend VisaguideApiClient & Response Hydration', () => {
  it('normalizes trailing slashes in base URLs and builds absolute/relative endpoints accurately', () => {
    expect(resolveApiBaseUrl('https://api.visaguide.vis6ky.com///')).toBe(
      'https://api.visaguide.vis6ky.com'
    );
    expect(resolveApiBaseUrl('')).toBe('');

    const client = new VisaguideApiClient({
      baseUrl: 'https://api.visaguide.vis6ky.com/',
    });
    expect(client.buildUrl('/api/health')).toBe(
      'https://api.visaguide.vis6ky.com/api/health'
    );
    expect(client.buildUrl('api/eligibility/evaluate')).toBe(
      'https://api.visaguide.vis6ky.com/api/eligibility/evaluate'
    );
  });

  it('sends Authorization Bearer header only when admin token is supplied and propagates structured ApiError', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (String(url).endsWith('/api/health')) {
        expect(headers.get('Authorization')).toBeNull();
        return new Response(
          JSON.stringify({
            status: 'ok',
            uptimeSeconds: 12,
            timestamp: '2026-12-09T00:00:00Z',
            datasetVersion: 'v2.6.0',
            sourceCount: 224,
            sourcesBaselined: 10,
            lastScheduledCheckAt: null,
            nextScheduledCheckAt: null,
            lastSuccessfulRefreshAt: null,
            schedulerRuntimeStatus: 'manual_or_external_cron_required',
            lastMonitorReport: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).endsWith('/api/admin/governance')) {
        if (headers.get('Authorization') !== 'Bearer admin-tok-123') {
          return new Response(JSON.stringify({ error: 'Unauthorized admin request.' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            manifest: { currentVersion: 'v2.6.0', pendingUpdates: [], auditHistory: [] },
            sources: [],
            overrideCount: 0,
            overrides: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).endsWith('/api/html-error')) {
        return new Response('<html><body>Bad Gateway</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ error: 'Bad request payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const client = new VisaguideApiClient({
      baseUrl: 'https://api.visaguide.vis6ky.com',
      fetcher: fetcher as unknown as typeof fetch,
    });

    const health = await client.getHealth();
    expect(health.status).toBe('ok');
    expect(health.datasetVersion).toBe('v2.6.0');

    await expect(client.getGovernanceDashboard('wrong-tok')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Unauthorized admin request.',
    });

    const gov = await client.getGovernanceDashboard('admin-tok-123');
    expect(gov.overrideCount).toBe(0);

    await expect(
      client.evaluateEligibility({ citizenshipCode: 'INVALID' })
    ).rejects.toBeInstanceOf(ApiError);

    // Non-JSON 200 HTML response (e.g. misconfigured VITE_API_BASE_URL hitting static HTML) raises helpful ApiError
    const misconfigured = new VisaguideApiClient({
      baseUrl: 'https://api.visaguide.vis6ky.com',
      fetcher: (async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as unknown as typeof fetch,
    });
    await expect(misconfigured.getHealth()).rejects.toThrow(/VITE_API_BASE_URL/i);
  });

  it('hydrates SerializedEligibilityEvaluationSummary and EvaluateEligibilityResponse Maps cleanly', () => {
    const response: EvaluateEligibilityResponse = {
      datasetVersion: 'v2.6.0',
      latestVerifiedAt: '2026-12-01',
      bundleGeneratedAt: '2026-12-01T00:00:00Z',
      freshnessCounts: {
        recently_verified: 225,
        verification_due: 0,
        stale: 0,
        update_detected_pending_validation: 0,
        unverified: 16,
        source_unavailable: 0,
        no_data_available: 0,
      },
      staleCount: 0,
      pendingByPair: {},
      summary: {
        passportCode: 'IN',
        activePhase: 'combined',
        passportValidity: null,
        residenceCode: null,
        residencePermit: null,
        additionalDocuments: [],
        purposeOfTravel: 'short_term_tourism_visitor',
        plannedStayDays: null,
        evaluationDate: '2026-12-09',
        evaluatedAt: '2026-12-09T00:00:00Z',
        results: {
          TH: {
            destinationCode: 'TH',
            category: 'visa_free',
            confidenceStatus: 'verified_official',
            eligibilityBasis: 'passport_only',
            maxStayDays: 60,
            stayPeriodNotes: '60 days',
            conditions: [],
            sources: [],
            lastVerifiedAt: '2026-12-01',
            warnings: [],
            ruleId: 'r_in_th',
          },
        },
        counts: {
          visa_free: 1,
          visa_held: 0,
          visa_on_arrival: 0,
          evisa: 0,
          eta: 0,
          more_information_required: 0,
          visa_required: 0,
          no_admission: 0,
          unknown: 0,
        },
        confidenceDistribution: {
          verified_official: 1,
          partially_verified: 0,
          secondary_source_only: 0,
          unverified: 0,
          expired: 0,
          conflicting: 0,
          missing: 0,
        },
        confirmedOfficialCount: 1,
        residenceModifiedCount: 0,
        documentModifiedCount: 0,
        visaHeldCount: 0,
        moreInfoRequiredCount: 0,
        fromCache: false,
        evaluationDurationMs: 2,
      },
    };

    const hydratedSummary = hydrateEvaluationSummary(response.summary);
    expect(hydratedSummary.results).toBeInstanceOf(Map);
    expect(hydratedSummary.results.get('TH')?.category).toBe('visa_free');

    const snap = hydrateDatasetSnapshot(response);
    expect(snap.summary.results.get('TH')?.maxStayDays).toBe(60);
    expect(snap.datasetVersion).toBe('v2.6.0');
    expect(snap.pendingByPair).toBeInstanceOf(Map);
  });
});
