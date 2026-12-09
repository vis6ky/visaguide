import type {
  AdminAuthStatusResponse,
  AdminSessionResponse,
  ApiErrorResponse,
  DestinationsResponse,
  EligibilityEvaluationSummary,
  EligibilityResult,
  EvaluateEligibilityRequest,
  EvaluateEligibilityResponse,
  GlobalDatasetSnapshot,
  GovernanceDashboardResponse,
  GovernanceLayer,
  HealthResponse,
  ImpactPreviewRequest,
  MonitorRunRequest,
  PendingRuleUpdate,
  RefreshResult,
  ReverifyRuleRequest,
  RuleApprovalWorkflowStatus,
  RuleStateResponse,
  RuleVersionComparison,
  RuleVersionSnapshot,
  ScheduledMonitoringJobReport,
  SerializedEligibilityEvaluationSummary,
  SourceRegistryBundle,
  SourceRegistryRecord,
  SourceRegisterRequest,
  SourceStatusRequest,
  SubmitUpdateRequest,
  UpdateImpactAnalysis,
} from '@visaguide/shared-types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly payload?: ApiErrorResponse | Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    payload?: ApiErrorResponse | Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export function resolveApiBaseUrl(explicitBaseUrl?: string): string {
  const raw =
    explicitBaseUrl !== undefined
      ? explicitBaseUrl
      : (import.meta.env?.VITE_API_BASE_URL ?? '');
  return String(raw).trim().replace(/\/+$/, '');
}

export function hydrateEvaluationSummary(
  serialized: SerializedEligibilityEvaluationSummary
): EligibilityEvaluationSummary {
  const results = new Map<string, EligibilityResult>(
    Object.entries(serialized.results ?? {})
  );
  return {
    ...serialized,
    results,
  };
}

export function hydrateDatasetSnapshot(
  response: EvaluateEligibilityResponse
): GlobalDatasetSnapshot {
  const summary = hydrateEvaluationSummary(response.summary);
  const pendingByPair = new Map<string, PendingRuleUpdate>(
    Object.entries(response.pendingByPair ?? {})
  );
  return {
    summary,
    bundle: null,
    sourcesById: new Map<string, SourceRegistryRecord>(),
    pendingByPair,
    freshnessCounts: response.freshnessCounts,
    latestVerifiedAt: response.latestVerifiedAt,
    datasetVersion: response.datasetVersion,
    staleCount: response.staleCount,
  };
}

export class VisaguideApiClient {
  private readonly baseUrl: string;
  private readonly customFetcher?: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = resolveApiBaseUrl(options.baseUrl);
    this.customFetcher = options.fetcher;
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  public buildUrl(apiPath: string): string {
    const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  private async request<T>(
    apiPath: string,
    init: RequestInit & { token?: string | null } = {}
  ): Promise<T> {
    const url = this.buildUrl(apiPath);
    const fetcher =
      this.customFetcher ??
      (typeof globalThis.fetch === 'function'
        ? globalThis.fetch.bind(globalThis)
        : null);

    if (!fetcher) {
      throw new ApiError('Network client unavailable.', 0);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.token) {
      headers.set('Authorization', `Bearer ${init.token}`);
    }

    try {
      const response = await fetcher(url, {
        ...init,
        headers,
        signal: init.signal ?? controller.signal,
      });

      const contentType = response.headers?.get?.('content-type') ?? '';
      let parsedBody: unknown = null;
      if (contentType.includes('application/json') || !contentType) {
        try {
          parsedBody = await response.json();
        } catch {
          parsedBody = null;
        }
      } else {
        const text = await response.text().catch(() => '');
        if (!response.ok) {
          throw new ApiError(
            text.slice(0, 200) || `API request failed (HTTP ${response.status})`,
            response.status
          );
        }
        throw new ApiError(
          'API returned non-JSON response. Verify VITE_API_BASE_URL points to the Visaguide backend API.',
          response.status
        );
      }

      if (!response.ok) {
        const errPayload =
          parsedBody && typeof parsedBody === 'object'
            ? (parsedBody as ApiErrorResponse)
            : undefined;
        throw new ApiError(
          errPayload?.error ||
            errPayload?.message ||
            `Request failed with status ${response.status}`,
          response.status,
          errPayload
        );
      }

      return parsedBody as T;
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError('Request timed out contacting Visaguide API.', 408);
      }
      throw new ApiError(
        err instanceof Error ? err.message : 'Unable to reach Visaguide API.',
        0
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  public getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/api/health');
  }

  public getDestinations(): Promise<DestinationsResponse> {
    return this.request<DestinationsResponse>('/api/destinations');
  }

  public async evaluateEligibility(
    payload: EvaluateEligibilityRequest
  ): Promise<EvaluateEligibilityResponse> {
    return this.request<EvaluateEligibilityResponse>('/api/eligibility/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public getSources(): Promise<SourceRegistryBundle> {
    return this.request<SourceRegistryBundle>('/api/visa/sources');
  }

  public refreshDestination(
    passportCode: string,
    destinationCode: string
  ): Promise<RefreshResult> {
    return this.request<RefreshResult>('/api/visa/refresh', {
      method: 'POST',
      body: JSON.stringify({
        passportCode: passportCode.trim().toUpperCase(),
        destinationCode: destinationCode.trim().toUpperCase(),
      }),
    });
  }

  public inspectRule(params: {
    layer: GovernanceLayer;
    destinationCode: string;
    passportCode?: string | null;
    issuingJurisdiction?: string | null;
    ruleId?: string | null;
  }): Promise<RuleStateResponse> {
    const query = new URLSearchParams({
      layer: params.layer,
      destinationCode: params.destinationCode.trim().toUpperCase(),
    });
    if (params.passportCode) {
      query.set('passportCode', params.passportCode.trim().toUpperCase());
    }
    if (params.issuingJurisdiction) {
      query.set('issuingJurisdiction', params.issuingJurisdiction.trim().toUpperCase());
    }
    if (params.ruleId) {
      query.set('ruleId', params.ruleId.trim());
    }
    return this.request<RuleStateResponse>(
      `/api/visa/rule-inspector?${query.toString()}`
    );
  }

  public getAdminAuthStatus(): Promise<AdminAuthStatusResponse> {
    return this.request<AdminAuthStatusResponse>('/api/admin/auth/status');
  }

  public claimAdminPasscode(
    passcode: string,
    bootstrapSecret?: string
  ): Promise<AdminSessionResponse> {
    return this.request<AdminSessionResponse>('/api/admin/auth/claim', {
      method: 'POST',
      body: JSON.stringify(
        bootstrapSecret ? { passcode, bootstrapSecret } : { passcode }
      ),
    });
  }

  public loginAdmin(passcode: string): Promise<AdminSessionResponse> {
    return this.request<AdminSessionResponse>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  }

  public logoutAdmin(token: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('/api/admin/auth/logout', {
      method: 'POST',
      token,
    });
  }

  public getGovernanceDashboard(token: string): Promise<GovernanceDashboardResponse> {
    return this.request<GovernanceDashboardResponse>('/api/admin/governance', {
      token,
    });
  }

  public runMonitorBatch(
    token: string,
    payload: MonitorRunRequest = { cadence: 'daily', limit: 10 }
  ): Promise<ScheduledMonitoringJobReport> {
    return this.request<ScheduledMonitoringJobReport>('/api/admin/monitor/run', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public previewImpact(
    token: string,
    payload: ImpactPreviewRequest
  ): Promise<UpdateImpactAnalysis> {
    return this.request<UpdateImpactAnalysis>('/api/admin/impact-preview', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public getUpdateImpact(
    token: string,
    updateId: string
  ): Promise<UpdateImpactAnalysis> {
    return this.request<UpdateImpactAnalysis>(
      `/api/admin/updates/${encodeURIComponent(updateId)}/impact`,
      { token }
    );
  }

  public submitUpdate(
    token: string,
    payload: SubmitUpdateRequest
  ): Promise<PendingRuleUpdate> {
    return this.request<PendingRuleUpdate>('/api/admin/updates', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public transitionUpdate(
    token: string,
    updateId: string,
    status: Extract<
      RuleApprovalWorkflowStatus,
      'pending_review' | 'under_verification' | 'deferred'
    >,
    notes?: string
  ): Promise<PendingRuleUpdate> {
    return this.request<PendingRuleUpdate>(
      `/api/admin/updates/${encodeURIComponent(updateId)}/transition`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ status, notes }),
      }
    );
  }

  public approveUpdate(
    token: string,
    updateId: string,
    options: { reviewNotes?: string; publishNow?: boolean } = {}
  ): Promise<{ versionId: string; status: RuleApprovalWorkflowStatus; update: PendingRuleUpdate }> {
    return this.request(`/api/admin/updates/${encodeURIComponent(updateId)}/approve`, {
      method: 'POST',
      token,
      body: JSON.stringify(options),
    });
  }

  public publishUpdate(
    token: string,
    updateId: string,
    reviewNotes?: string
  ): Promise<{ versionId: string; status: RuleApprovalWorkflowStatus; update: PendingRuleUpdate }> {
    return this.request(`/api/admin/updates/${encodeURIComponent(updateId)}/publish`, {
      method: 'POST',
      token,
      body: JSON.stringify({ reviewNotes }),
    });
  }

  public rejectUpdate(
    token: string,
    updateId: string,
    reviewNotes: string
  ): Promise<PendingRuleUpdate> {
    return this.request<PendingRuleUpdate>(
      `/api/admin/updates/${encodeURIComponent(updateId)}/reject`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ reviewNotes }),
      }
    );
  }

  public registerSource(
    token: string,
    payload: SourceRegisterRequest
  ): Promise<SourceRegistryRecord> {
    return this.request<SourceRegistryRecord>('/api/admin/sources', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public checkSource(
    token: string,
    sourceId: string
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      `/api/admin/sources/${encodeURIComponent(sourceId)}/check`,
      {
        method: 'POST',
        token,
      }
    );
  }

  public setSourceStatus(
    token: string,
    sourceId: string,
    payload: SourceStatusRequest
  ): Promise<SourceRegistryRecord> {
    return this.request<SourceRegistryRecord>(
      `/api/admin/sources/${encodeURIComponent(sourceId)}/status`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public requestReverification(
    token: string,
    payload: ReverifyRuleRequest
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('/api/admin/rules/reverify', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public compareRuleVersions(
    token: string,
    ruleId: string,
    fromVersionId: string,
    toVersionId: string
  ): Promise<RuleVersionComparison> {
    const query = new URLSearchParams({ from: fromVersionId, to: toVersionId });
    return this.request<RuleVersionComparison>(
      `/api/admin/rules/${encodeURIComponent(ruleId)}/compare?${query.toString()}`,
      { token }
    );
  }

  public rollbackVersion(
    token: string,
    versionId: string
  ): Promise<RuleVersionSnapshot> {
    return this.request<RuleVersionSnapshot>('/api/admin/versions/rollback', {
      method: 'POST',
      token,
      body: JSON.stringify({ versionId }),
    });
  }
}

export const apiClient = new VisaguideApiClient();
