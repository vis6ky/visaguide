import type {
  AccountExportPayload,
  AdditionalTravelDocument,
  AdminAuthStatusResponse,
  AdminNotificationReportSummary,
  AdminSessionResponse,
  AffiliateCampaignRecord,
  AffiliateCampaignStatus,
  AffiliateClickRecord,
  AffiliateClickRequest,
  AffiliateLinkRecord,
  AffiliateLinkStatus,
  AffiliateOfferView,
  AffiliatePartnerApprovalStatus,
  AffiliatePartnerCredentialSummary,
  AffiliatePartnerRecord,
  AffiliateProductCategory,
  AffiliateReportingSummary,
  ApiErrorResponse,
  CommercialUserRecord,
  DestinationsResponse,
  EligibilityEvaluationSummary,
  EligibilityResult,
  EvaluateEligibilityRequest,
  EvaluateEligibilityResponse,
  ExpiryDocumentKind,
  ExpiryReminderRecord,
  GlobalDatasetSnapshot,
  GovernanceDashboardResponse,
  GovernanceLayer,
  HealthResponse,
  ImpactPreviewRequest,
  MonitorRunRequest,
  NotificationCategory,
  NotificationDeliveryRecord,
  NotificationJobRunResult,
  NotificationPreferenceRecord,
  PassportValidityProfile,
  PendingRuleUpdate,
  RefreshResult,
  ResidencePermitProfile,
  ResolvedUserEntitlements,
  ReverifyRuleRequest,
  RuleApprovalWorkflowStatus,
  RuleStateResponse,
  RuleVersionComparison,
  RuleVersionSnapshot,
  SavedTripRecheckResponse,
  SavedTripRecord,
  SavedTripStatus,
  ScheduledMonitoringJobReport,
  SerializedEligibilityEvaluationSummary,
  SourceRegistryBundle,
  SourceRegistryRecord,
  SourceRegisterRequest,
  SourceStatusRequest,
  SubmitUpdateRequest,
  TravelPurposeScope,
  TravellerDefaultPreferences,
  TravellerProfileRecord,
  TravellerRelationship,
  UpdateImpactAnalysis,
  UserNotificationRecord,
} from '@visaguide/shared-types';

export interface AccountAuthSessionPayload {
  token: string;
  user: CommercialUserRecord;
  entitlements: ResolvedUserEntitlements;
}

export interface AccountMeResponse {
  user: CommercialUserRecord;
  entitlements: ResolvedUserEntitlements;
  travellerProfilesCount: number;
  savedTripsCount: number;
}

export interface SaveTravellerProfilePayload {
  profileId?: string;
  label: string;
  relationship?: TravellerRelationship;
  citizenshipCode: string;
  passportValidity?: PassportValidityProfile | null;
  residenceCode?: string | null;
  residencePermit?: ResidencePermitProfile | null;
  additionalDocuments?: AdditionalTravelDocument[];
  purposeOfTravel?: TravelPurposeScope;
  preferredCurrency?: string;
  isPrimary?: boolean;
  defaultPreferences?: TravellerDefaultPreferences;
}

export interface CreateSavedTripPayload {
  title: string;
  originCode?: string | null;
  passportCode: string;
  residenceCode?: string | null;
  destinationCodes: string[];
  travellerProfileIds?: string[];
  plannedStayDays?: number | null;
  departureWindowStart?: string | null;
  departureDate?: string | null;
  returnDate?: string | null;
  notes?: string | null;
  evaluateInitial?: boolean;
}

export interface UpdateSavedTripPayload {
  title?: string;
  originCode?: string | null;
  passportCode?: string;
  residenceCode?: string | null;
  destinationCodes?: string[];
  travellerProfileIds?: string[];
  plannedStayDays?: number | null;
  departureWindowStart?: string | null;
  departureDate?: string | null;
  returnDate?: string | null;
  tripStatus?: SavedTripStatus;
  notes?: string | null;
}

export interface UpdateNotificationPreferencesPayload {
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
  ruleChangeAlertsEnabled?: boolean;
  savedTripAlertsEnabled?: boolean;
  tripRemindersEnabled?: boolean;
  passportExpiryRemindersEnabled?: boolean;
  visaExpiryRemindersEnabled?: boolean;
  tripReminderDays?: number[];
  expiryReminderDays?: number[];
  timezone?: string;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  marketingOptIn?: boolean;
  unsubscribeAll?: boolean;
}

export interface SaveExpiryReminderPayload {
  expiryId?: string;
  profileId?: string | null;
  documentKind: ExpiryDocumentKind;
  label: string;
  countryCode?: string | null;
  expiryDate: string;
  reminderDays?: number[];
  notes?: string | null;
}

export interface NotificationEmailProviderStatusView {
  configured: boolean;
  providerName: string;
  detail: string;
}

export interface AffiliateRecommendationsResponse {
  offers: AffiliateOfferView[];
  recommendations: AffiliateOfferView[];
  disclosureNotice: string;
}

export interface CreateAffiliatePartnerPayload {
  partnerId: string;
  partnerName: string;
  productCategory: AffiliateProductCategory;
  approvalStatus?: AffiliatePartnerApprovalStatus;
  permittedProducts?: string[];
  affiliateUrlTemplate: string;
  trackingParams?: Record<string, string>;
  disclosureText: string;
  geoAvailability?: string[];
  approvedDestinationMarkets?: string[];
  supportedCurrencies?: string[];
  commissionRateInfo?: string | null;
  commissionModel?: string | null;
  attributionWindowDays?: number | null;
  trackingRequirements?: string | null;
  affiliateNetwork?: string | null;
  websiteUrl?: string | null;
  affiliateProgramUrl?: string | null;
  approvedDomains?: string[];
  isActive?: boolean;
  isTestPartner?: boolean;
}

export type UpdateAffiliatePartnerPayload = Partial<
  Omit<CreateAffiliatePartnerPayload, 'partnerId'>
>;

export interface SaveAffiliateCredentialsPayload {
  keyLabel?: string;
  webhookSecret?: string | null;
  apiKey?: string | null;
}

export interface CreateAffiliateCampaignPayload {
  partnerId: string;
  campaignName: string;
  productCategory?: AffiliateProductCategory;
  destinationMarkets?: string[];
  status?: AffiliateCampaignStatus;
  startsAt?: string | null;
  endsAt?: string | null;
  notes?: string | null;
}

export type UpdateAffiliateCampaignPayload = Partial<
  Omit<CreateAffiliateCampaignPayload, 'partnerId'>
>;

export interface CreateAffiliateLinkPayload {
  partnerId: string;
  campaignId?: string | null;
  linkLabel: string;
  productCategory?: AffiliateProductCategory;
  targetUrlTemplate: string;
  destinationCodes?: string[];
  trackingParams?: Record<string, string>;
  status?: AffiliateLinkStatus;
  expiresAt?: string | null;
}

export type UpdateAffiliateLinkPayload = Partial<
  Omit<CreateAffiliateLinkPayload, 'partnerId' | 'campaignId'>
>;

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

      if (response.status === 204) {
        return undefined as T;
      }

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

  // ---------------------------------------------------------------------------
  // Commercial Phase 2: User Accounts, Traveller Profiles & Saved Trips
  // ---------------------------------------------------------------------------

  public registerAccount(payload: {
    email: string;
    password: string;
    displayName?: string | null;
    preferredCurrency?: string;
  }): Promise<AccountAuthSessionPayload> {
    return this.request<AccountAuthSessionPayload>('/api/account/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public loginAccount(payload: {
    email: string;
    password: string;
  }): Promise<AccountAuthSessionPayload> {
    return this.request<AccountAuthSessionPayload>('/api/account/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public logoutAccount(token: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('/api/account/logout', {
      method: 'POST',
      token,
    });
  }

  public requestEmailVerification(email: string): Promise<{ accepted: boolean; message: string }> {
    return this.request<{ accepted: boolean; message: string }>(
      '/api/account/verify-email/request',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
  }

  public confirmEmailVerification(
    token: string
  ): Promise<{ verified: boolean; user: CommercialUserRecord }> {
    return this.request<{ verified: boolean; user: CommercialUserRecord }>(
      '/api/account/verify-email/confirm',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      }
    );
  }

  public requestPasswordRecovery(email: string): Promise<{ accepted: boolean; message: string }> {
    return this.request<{ accepted: boolean; message: string }>(
      '/api/account/password-recovery/request',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
  }

  public confirmPasswordReset(
    token: string,
    newPassword: string
  ): Promise<{ reset: boolean; user: CommercialUserRecord }> {
    return this.request<{ reset: boolean; user: CommercialUserRecord }>(
      '/api/account/password-recovery/confirm',
      {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      }
    );
  }

  public getAccountMe(token: string): Promise<AccountMeResponse> {
    return this.request<AccountMeResponse>('/api/account/me', { token });
  }

  public updateAccountMe(
    token: string,
    payload: {
      displayName?: string | null;
      preferredCurrency?: string;
      defaultPurposeOfTravel?: TravelPurposeScope;
      defaultPassportCode?: string | null;
      defaultResidenceCode?: string | null;
    }
  ): Promise<{ user: CommercialUserRecord }> {
    return this.request<{ user: CommercialUserRecord }>('/api/account/me', {
      method: 'PATCH',
      token,
      body: JSON.stringify(payload),
    });
  }

  public exportAccountData(token: string): Promise<AccountExportPayload> {
    return this.request<AccountExportPayload>('/api/account/export', {
      method: 'POST',
      token,
    });
  }

  public deleteAccount(token: string, confirmEmail: string): Promise<void> {
    return this.request<void>('/api/account/me', {
      method: 'DELETE',
      token,
      body: JSON.stringify({ confirmEmail }),
    });
  }

  public listTravellers(
    token: string
  ): Promise<{ profiles: TravellerProfileRecord[]; travellers: TravellerProfileRecord[] }> {
    return this.request<{ profiles: TravellerProfileRecord[]; travellers: TravellerProfileRecord[] }>(
      '/api/account/travellers',
      { token }
    );
  }

  public saveTraveller(
    token: string,
    payload: SaveTravellerProfilePayload
  ): Promise<{ profile: TravellerProfileRecord; traveller: TravellerProfileRecord }> {
    if (payload.profileId) {
      return this.request<{ profile: TravellerProfileRecord; traveller: TravellerProfileRecord }>(
        `/api/account/travellers/${encodeURIComponent(payload.profileId)}`,
        {
          method: 'PATCH',
          token,
          body: JSON.stringify(payload),
        }
      );
    }
    return this.request<{ profile: TravellerProfileRecord; traveller: TravellerProfileRecord }>(
      '/api/account/travellers',
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public deleteTraveller(token: string, profileId: string): Promise<void> {
    return this.request<void>(
      `/api/account/travellers/${encodeURIComponent(profileId)}`,
      {
        method: 'DELETE',
        token,
      }
    );
  }

  public listTrips(token: string): Promise<{ trips: SavedTripRecord[] }> {
    return this.request<{ trips: SavedTripRecord[] }>('/api/account/trips', { token });
  }

  public createTrip(
    token: string,
    payload: CreateSavedTripPayload
  ): Promise<{ trip: SavedTripRecord }> {
    return this.request<{ trip: SavedTripRecord }>('/api/account/trips', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public updateTrip(
    token: string,
    tripId: string,
    payload: UpdateSavedTripPayload
  ): Promise<{ trip: SavedTripRecord }> {
    return this.request<{ trip: SavedTripRecord }>(
      `/api/account/trips/${encodeURIComponent(tripId)}`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public deleteTrip(token: string, tripId: string): Promise<void> {
    return this.request<void>(
      `/api/account/trips/${encodeURIComponent(tripId)}`,
      {
        method: 'DELETE',
        token,
      }
    );
  }

  public recheckTrip(token: string, tripId: string): Promise<SavedTripRecheckResponse> {
    return this.request<SavedTripRecheckResponse>(
      `/api/account/trips/${encodeURIComponent(tripId)}/recheck`,
      {
        method: 'POST',
        token,
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Commercial Phase 4: Affiliate Recommendations, Clicks & Admin Reporting
  // ---------------------------------------------------------------------------

  public getAffiliateRecommendations(options?: {
    destinationCode?: string | null;
    productCategory?: AffiliateProductCategory;
  }): Promise<AffiliateRecommendationsResponse> {
    const query = new URLSearchParams();
    if (options?.destinationCode) {
      query.set('destinationCode', options.destinationCode.trim().toUpperCase());
    }
    if (options?.productCategory) {
      query.set('productCategory', options.productCategory);
    }
    const qs = query.toString();
    return this.request<AffiliateRecommendationsResponse>(
      `/api/affiliate/recommendations${qs ? `?${qs}` : ''}`
    );
  }

  public recordAffiliateClick(
    payload: AffiliateClickRequest,
    token?: string | null
  ): Promise<AffiliateClickRecord> {
    return this.request<AffiliateClickRecord>('/api/affiliate/click', {
      method: 'POST',
      token: token ?? undefined,
      body: JSON.stringify(payload),
    });
  }

  public listAdminAffiliatePartners(token: string): Promise<{
    partners: AffiliatePartnerRecord[];
    credentialSummaries: AffiliatePartnerCredentialSummary[];
  }> {
    return this.request('/api/admin/affiliate/partners', { token });
  }

  public createAdminAffiliatePartner(
    token: string,
    payload: CreateAffiliatePartnerPayload
  ): Promise<{ partner: AffiliatePartnerRecord }> {
    return this.request('/api/admin/affiliate/partners', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public updateAdminAffiliatePartner(
    token: string,
    partnerId: string,
    payload: UpdateAffiliatePartnerPayload
  ): Promise<{ partner: AffiliatePartnerRecord }> {
    return this.request(
      `/api/admin/affiliate/partners/${encodeURIComponent(partnerId)}`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public saveAdminAffiliateCredentials(
    token: string,
    partnerId: string,
    payload: SaveAffiliateCredentialsPayload
  ): Promise<{ credentialSummary: AffiliatePartnerCredentialSummary }> {
    return this.request(
      `/api/admin/affiliate/partners/${encodeURIComponent(partnerId)}/credentials`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public listAdminAffiliateCampaigns(
    token: string,
    partnerId?: string
  ): Promise<{ campaigns: AffiliateCampaignRecord[] }> {
    const qs = partnerId ? `?partnerId=${encodeURIComponent(partnerId)}` : '';
    return this.request(`/api/admin/affiliate/campaigns${qs}`, { token });
  }

  public createAdminAffiliateCampaign(
    token: string,
    payload: CreateAffiliateCampaignPayload
  ): Promise<{ campaign: AffiliateCampaignRecord }> {
    return this.request('/api/admin/affiliate/campaigns', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public updateAdminAffiliateCampaign(
    token: string,
    campaignId: string,
    payload: UpdateAffiliateCampaignPayload
  ): Promise<{ campaign: AffiliateCampaignRecord }> {
    return this.request(
      `/api/admin/affiliate/campaigns/${encodeURIComponent(campaignId)}`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public listAdminAffiliateLinks(
    token: string,
    partnerId?: string
  ): Promise<{ links: AffiliateLinkRecord[] }> {
    const qs = partnerId ? `?partnerId=${encodeURIComponent(partnerId)}` : '';
    return this.request(`/api/admin/affiliate/links${qs}`, { token });
  }

  public createAdminAffiliateLink(
    token: string,
    payload: CreateAffiliateLinkPayload
  ): Promise<{ link: AffiliateLinkRecord }> {
    return this.request('/api/admin/affiliate/links', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public updateAdminAffiliateLink(
    token: string,
    linkId: string,
    payload: UpdateAffiliateLinkPayload
  ): Promise<{ link: AffiliateLinkRecord }> {
    return this.request(
      `/api/admin/affiliate/links/${encodeURIComponent(linkId)}`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify(payload),
      }
    );
  }

  public getAdminAffiliateReports(
    token: string,
    options?: { dateFrom?: string | null; dateTo?: string | null }
  ): Promise<AffiliateReportingSummary> {
    const query = new URLSearchParams();
    if (options?.dateFrom) query.set('dateFrom', options.dateFrom);
    if (options?.dateTo) query.set('dateTo', options.dateTo);
    const qs = query.toString();
    return this.request<AffiliateReportingSummary>(
      `/api/admin/affiliate/reports${qs ? `?${qs}` : ''}`,
      { token }
    );
  }

  public listNotifications(
    token: string,
    options?: {
      category?: NotificationCategory | null;
      unreadOnly?: boolean;
      limit?: number;
      offset?: number;
    }
  ): Promise<{
    notifications: UserNotificationRecord[];
    total: number;
    unreadCount: number;
    limit: number;
    offset: number;
  }> {
    const query = new URLSearchParams();
    if (options?.category) query.set('category', options.category);
    if (options?.unreadOnly) query.set('unreadOnly', 'true');
    if (options?.limit !== undefined) query.set('limit', String(options.limit));
    if (options?.offset !== undefined) query.set('offset', String(options.offset));
    const qs = query.toString();
    return this.request(`/api/notifications${qs ? `?${qs}` : ''}`, { token });
  }

  public getUnreadNotificationCount(token: string): Promise<{ unreadCount: number }> {
    return this.request('/api/notifications/unread-count', { token });
  }

  public markNotificationRead(
    token: string,
    notificationId: string,
    isRead = true
  ): Promise<{ notification: UserNotificationRecord }> {
    return this.request(
      `/api/notifications/${encodeURIComponent(notificationId)}/read`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify({ isRead }),
      }
    );
  }

  public markAllNotificationsRead(token: string): Promise<{ updatedCount: number }> {
    return this.request('/api/notifications/read-all', {
      method: 'POST',
      token,
      body: JSON.stringify({}),
    });
  }

  public deleteNotification(token: string, notificationId: string): Promise<void> {
    return this.request(`/api/notifications/${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
      token,
    });
  }

  public getNotificationPreferences(token: string): Promise<{
    preferences: NotificationPreferenceRecord;
    emailProviderStatus: NotificationEmailProviderStatusView;
  }> {
    return this.request('/api/notifications/preferences', { token });
  }

  public updateNotificationPreferences(
    token: string,
    payload: UpdateNotificationPreferencesPayload
  ): Promise<{ preferences: NotificationPreferenceRecord }> {
    return this.request('/api/notifications/preferences', {
      method: 'PATCH',
      token,
      body: JSON.stringify(payload),
    });
  }

  public listExpiryReminders(token: string): Promise<{ reminders: ExpiryReminderRecord[] }> {
    return this.request('/api/notifications/expiry-reminders', { token });
  }

  public saveExpiryReminder(
    token: string,
    payload: SaveExpiryReminderPayload
  ): Promise<{ reminder: ExpiryReminderRecord }> {
    const isEdit = Boolean(payload.expiryId);
    const path = isEdit
      ? `/api/notifications/expiry-reminders/${encodeURIComponent(payload.expiryId!)}`
      : '/api/notifications/expiry-reminders';
    return this.request(path, {
      method: isEdit ? 'PATCH' : 'POST',
      token,
      body: JSON.stringify(payload),
    });
  }

  public deleteExpiryReminder(token: string, expiryId: string): Promise<void> {
    return this.request(`/api/notifications/expiry-reminders/${encodeURIComponent(expiryId)}`, {
      method: 'DELETE',
      token,
    });
  }

  public unsubscribeEmailNotifications(options: {
    token?: string | null;
    unsubscribeToken?: string;
  }): Promise<{ unsubscribed: boolean; preferences: NotificationPreferenceRecord }> {
    return this.request('/api/notifications/unsubscribe', {
      method: 'POST',
      token: options.token ?? undefined,
      body: JSON.stringify(
        options.unsubscribeToken ? { token: options.unsubscribeToken } : {}
      ),
    });
  }

  public getAdminNotificationReports(token: string): Promise<AdminNotificationReportSummary> {
    return this.request<AdminNotificationReportSummary>('/api/admin/notifications/reports', {
      token,
    });
  }

  public runAdminNotificationJob(
    token: string,
    evaluationTimestamp?: string
  ): Promise<NotificationJobRunResult> {
    return this.request<NotificationJobRunResult>('/api/admin/notifications/jobs/run', {
      method: 'POST',
      token,
      body: JSON.stringify(evaluationTimestamp ? { evaluationTimestamp } : {}),
    });
  }

  public retryAdminNotificationDelivery(
    token: string,
    deliveryId: string
  ): Promise<{ delivery: NotificationDeliveryRecord }> {
    return this.request(
      `/api/admin/notifications/deliveries/${encodeURIComponent(deliveryId)}/retry`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({}),
      }
    );
  }
}

export const apiClient = new VisaguideApiClient();
