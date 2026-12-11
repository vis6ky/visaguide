import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AffiliateCampaignRecord,
  AffiliateLinkRecord,
  AffiliateOfferView,
  AffiliatePartnerCredentialSummary,
  AffiliatePartnerRecord,
  AffiliateReportingSummary,
  CommercialUserRecord,
  EligibilityResult,
  GovernanceDashboardResponse,
  ResolvedUserEntitlements,
  SavedTripRecord,
  TravellerProfileRecord,
} from '@visaguide/shared-types';
import { SUBSCRIPTION_PLAN_CATALOG as PLANS } from '@visaguide/shared-types';
import { AccountModal } from '../src/components/AccountModal';
import { AdminGovernanceModal } from '../src/components/AdminGovernanceModal';
import { CountryDetailPanel } from '../src/components/CountryDetailPanel';
import { parseGeospatialData as loadGeo } from '../src/lib/geo/loadBoundaries';
import type { AccountAuthSessionPayload, VisaguideApiClient } from '../src/services/apiClient';

const PUBLIC_DATA_DIR = path.resolve(import.meta.dirname, '..', 'public', 'data');
const countriesGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.geo.json'), 'utf8')
);
const microstatesGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'microstates.geo.json'), 'utf8')
);
const catalogRaw = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.catalog.json'), 'utf8')
);
const geoData = loadGeo(countriesGeo, microstatesGeo, catalogRaw);

function makeUser(): CommercialUserRecord {
  const now = '2026-12-10T10:00:00.000Z';
  return {
    userId: 'user-p4-ui-001',
    email: 'phase4-ui@example.com',
    displayName: 'Kenji Traveller',
    preferredCurrency: 'USD',
    defaultPurposeOfTravel: 'short_term_tourism_visitor',
    defaultPassportCode: 'US',
    defaultResidenceCode: null,
    emailVerified: true,
    emailVerifiedAt: now,
    lastLoginAt: now,
    role: 'user',
    accountStatus: 'active',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

function makeEntitlements(): ResolvedUserEntitlements {
  return {
    userId: 'user-p4-ui-001',
    effectivePlanCode: 'free',
    subscriptionStatus: 'none',
    entitlements: PLANS.free,
    downgradedToFreeReason: null,
    evaluatedAt: '2026-12-10T10:00:00.000Z',
  };
}

describe('Commercial Phase 4 Frontend UI — Partner Recommendations & Admin Affiliate Operations', () => {
  it('renders optional disclosed partner links in CountryDetailPanel strictly separated from official visa rules and uses safe redirect href without window.open', async () => {
    const japan = geoData.catalog.find((c) => c.countryCode === 'JP')!;
    const officialResult: EligibilityResult = {
      destinationCode: 'JP',
      category: 'visa_free',
      confidenceStatus: 'verified_official',
      freshnessStatus: 'recently_verified',
      eligibilityBasis: 'passport_only',
      maxStayDays: 90,
      stayPeriodNotes: '90 days short-term tourism.',
      conditions: [],
      sources: [
        {
          sourceId: 'src_mofa_jp',
          authorityName: 'Ministry of Foreign Affairs of Japan',
          sourceType: 'official_gov',
          url: 'https://www.mofa.go.jp/j_info/visit/visa/index.html',
          retrievedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      lastVerifiedAt: '2026-12-10T00:00:00.000Z',
      warnings: [],
      ruleId: 'r_jp_us',
    };

    const jpOffers: AffiliateOfferView[] = [
      {
        partnerId: 'partner_esim_demo',
        partnerName: 'AirData Travel eSIM',
        productCategory: 'esim',
        disclosureText:
          'Test / Sandbox Partner: Optional eSIM referral. Visaguide may earn a commission on qualifying purchases.',
        permittedProducts: ['Japan 10GB eSIM', '30-Day Data Pack'],
        commissionRateInfo: null,
        clickPath: '/api/affiliates/click',
        linkId: '11111111-1111-4111-8111-111111111111',
        campaignId: null,
        redirectPath: '/api/affiliate/redirect/11111111-1111-4111-8111-111111111111',
        affiliateNetwork: 'test_sandbox',
        isTestPartner: true,
      },
    ];

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const mockApi = {
      getAffiliateRecommendations: vi.fn().mockImplementation(async ({ destinationCode }) => ({
        offers: destinationCode === 'JP' ? jpOffers : [],
        recommendations: destinationCode === 'JP' ? jpOffers : [],
        disclosureNotice:
          'Optional third-party travel partner links. Visaguide may earn a commission on qualifying referrals.',
      })),
      buildUrl: (p: string) => `http://localhost:3001${p}`,
    } as unknown as VisaguideApiClient;

    const { rerender } = render(
      <CountryDetailPanel
        country={japan}
        visualState={{ countryCode: 'JP', category: 'visa_free', isTestSample: false }}
        eligibilityResult={officialResult}
        citizenshipName="United States"
        apiClient={mockApi}
        onClose={() => {}}
      />
    );

    // Official rule + source remain intact
    expect(screen.getByText(/Ministry of Foreign Affairs of Japan/i)).toBeInTheDocument();

    // Partner recommendation section renders cleanly below official details
    await waitFor(() => {
      expect(screen.getByText('AirData Travel eSIM')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/Test \/ Sandbox Partner/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Japan 10GB eSIM · 30-Day Data Pack/i)).toBeInTheDocument();

    const partnerLink = screen.getByRole('link', { name: /Visit partner/i });
    expect(partnerLink).toHaveAttribute('target', '_blank');
    expect(partnerLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(partnerLink.getAttribute('href')).toContain(
      '/api/affiliate/redirect/11111111-1111-4111-8111-111111111111'
    );
    expect(partnerLink.getAttribute('href')).toContain('consentGranted=false');

    // Enabling anonymous attribution opt-in updates the href parameter
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: /Allow anonymous referral attribution when opening external partner links/i,
      })
    );
    expect(partnerLink.getAttribute('href')).toContain('consentGranted=true');
    expect(openSpy).not.toHaveBeenCalled();

    // Country with zero active partners shows honest unconfigured empty state
    const bhutan = geoData.catalog.find((c) => c.countryCode === 'BT')!;
    rerender(
      <CountryDetailPanel
        country={bhutan}
        visualState={{ countryCode: 'BT', category: 'visa_required', isTestSample: false }}
        eligibilityResult={{
          ...officialResult,
          destinationCode: 'BT',
          category: 'visa_required',
        }}
        citizenshipName="United States"
        apiClient={mockApi}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No active travel partner offers are configured for Bhutan yet\./i)
      ).toBeInTheDocument();
    });

    openSpy.mockRestore();
  });

  it('loads trip destination partner offers inside AccountModal Saved Trips expanded panel', async () => {
    const user = makeUser();
    const entitlements = makeEntitlements();
    const session: AccountAuthSessionPayload = {
      token: 'vg_usr_p4_test',
      user,
      entitlements,
    };

    const trip: SavedTripRecord = {
      tripId: 'trip-p4-1',
      userId: user.userId,
      title: 'Kyoto Cultural Week',
      originCode: 'US',
      passportCode: 'US',
      residenceCode: null,
      destinationCodes: ['JP'],
      travellerProfileIds: [],
      plannedStayDays: 7,
      departureWindowStart: '2026-11-10',
      departureDate: '2026-11-10',
      returnDate: '2026-11-17',
      notes: null,
      lastEvaluatedAt: '2026-12-10T10:00:00.000Z',
      lastDatasetVersion: 'v2.6.0',
      savedEligibilitySnapshot: {
        evaluatedAt: '2026-12-10T10:00:00.000Z',
        datasetVersion: 'v2.6.0',
        byTraveller: [
          {
            profileId: 'prof-self-1',
            label: 'Kenji (US)',
            relationship: 'self',
            citizenshipCode: 'US',
            residenceCode: null,
            purposeOfTravel: 'short_term_tourism_visitor',
            results: [
              {
                destinationCode: 'JP',
                category: 'visa_free',
                confidenceStatus: 'verified_official',
                freshnessStatus: 'recently_verified',
                maxStayDays: 90,
                eligibilityBasis: 'passport_only',
                appliedBenefitLayer: 'passport',
                qualifyingDocumentLabel: null,
                stayPeriodNotes: '90 days',
                unknownReason: null,
                unknownExplanation: null,
                sources: [
                  {
                    sourceId: 'src_mofa_jp',
                    sourceName: 'MOFA Japan',
                    url: 'https://www.mofa.go.jp',
                    tier: 1,
                  },
                ],
              },
            ],
          },
        ],
      },
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    };

    const mockApi = {
      loginAccount: vi.fn().mockResolvedValue(session),
      getAccountMe: vi.fn().mockResolvedValue({
        user,
        entitlements,
        travellerProfilesCount: 0,
        savedTripsCount: 1,
      }),
      listTravellers: vi.fn().mockResolvedValue({
        profiles: [] as TravellerProfileRecord[],
        travellers: [] as TravellerProfileRecord[],
      }),
      listTrips: vi.fn().mockResolvedValue({ trips: [trip] }),
      getSubscriptionPlans: vi.fn().mockResolvedValue({ plans: Object.values(PLANS) }),
      getSubscriptionStatus: vi.fn().mockResolvedValue({ subscription: null, entitlements }),
      getAffiliateRecommendations: vi.fn().mockImplementation(async () => {
        const offers: AffiliateOfferView[] = [
          {
            partnerId: 'partner_hotels_jp',
            partnerName: 'Tokyo Stay Sandbox',
            productCategory: 'hotels',
            disclosureText: 'Test Partner: Optional hotel referral for Japan.',
            permittedProducts: ['Flexible Hotel Booking'],
            commissionRateInfo: null,
            clickPath: '/api/affiliates/click',
            linkId: '22222222-2222-4222-8222-222222222222',
            campaignId: null,
            redirectPath: '/api/affiliate/redirect/22222222-2222-4222-8222-222222222222',
            affiliateNetwork: 'test_sandbox',
            isTestPartner: true,
          },
        ];
        return {
          offers,
          recommendations: offers,
          disclosureNotice: 'Optional third-party travel partner links for saved trips.',
        };
      }),
      buildUrl: (p: string) => p,
    } as unknown as VisaguideApiClient;

    render(
      <AccountModal
        isOpen
        initialTab="trips"
        catalog={geoData.catalog}
        currentMapProfile={{
          citizenshipIso2: 'US',
          residenceIso2: null,
          residencePermit: null,
          passportValidity: null,
          additionalDocuments: [],
          purposeOfTravel: 'short_term_tourism_visitor',
          plannedStayDays: null,
        }}
        apiClient={mockApi}
        onClose={() => {}}
      />
    );

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'phase4-ui@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'ValidPassword!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    await waitFor(() => {
      expect(screen.getByText('Kyoto Cultural Week')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /View Results/i }));

    await waitFor(() => {
      expect(screen.getByText('Tokyo Stay Sandbox')).toBeInTheDocument();
    });
    expect(screen.getByText(/Test Partner: Optional hotel referral for Japan\./i)).toBeInTheDocument();
    const tripLink = screen.getByRole('link', { name: /^Open$/i });
    expect(tripLink.getAttribute('href')).toContain('referrerSurface=saved_trips');
  });

  it('supports Admin Affiliates & Revenue KPI reporting, partner lifecycle, write-only credentials, campaigns, and links without storing secrets', async () => {
    const partnersState: AffiliatePartnerRecord[] = [
      {
        partnerId: 'partner_p4_admin',
        partnerName: 'SafeFlight Sandbox',
        productCategory: 'flights',
        approvalStatus: 'draft',
        permittedProducts: ['Flexible Airfare'],
        affiliateUrlTemplate: 'https://flights-sandbox.example.com/go?dest={destinationCode}',
        trackingParams: {},
        disclosureText: 'Test Partner: Optional flight search referral.',
        geoAvailability: ['JP'],
        approvedDestinationMarkets: ['JP'],
        supportedCurrencies: ['USD'],
        commissionRateInfo: null,
        commissionModel: null,
        attributionWindowDays: 30,
        trackingRequirements: null,
        affiliateNetwork: 'test_sandbox',
        websiteUrl: 'https://flights-sandbox.example.com',
        affiliateProgramUrl: null,
        approvedDomains: ['flights-sandbox.example.com'],
        isActive: false,
        isTestPartner: true,
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    ];
    const credSummariesState: AffiliatePartnerCredentialSummary[] = [];
    const campaignsState: AffiliateCampaignRecord[] = [];
    const linksState: AffiliateLinkRecord[] = [];

    const reportFixture: AffiliateReportingSummary = {
      generatedAt: '2026-12-10T12:00:00.000Z',
      dateFrom: null,
      dateTo: null,
      currency: 'USD',
      totals: {
        totalPartners: 1,
        activeApprovedPartners: 0,
        totalCampaigns: 0,
        totalLinks: 0,
        totalClicks: 4,
        totalConversions: 2,
        totalReversals: 1,
        estimatedCommissionCents: 350,
        pendingCommissionCents: 1200,
        confirmedCommissionCents: 4500,
        reversedCommissionCents: 600,
        paidCommissionCents: 2000,
      },
      byPartner: [
        {
          key: 'partner_p4_admin',
          label: 'SafeFlight Sandbox',
          clickCount: 4,
          conversionCount: 2,
          reversalCount: 1,
          estimatedCommissionCents: 350,
          pendingCommissionCents: 1200,
          confirmedCommissionCents: 4500,
          reversedCommissionCents: 600,
          paidCommissionCents: 2000,
        },
      ],
      byCategory: [],
      byDestination: [],
      recentConversions: [],
    };

    const govDashboard: GovernanceDashboardResponse = {
      manifest: {
        schemaVersion: '1.0',
        currentVersion: 'v2.6.0',
        lastScheduledCheckAt: '2026-12-10T00:00:00.000Z',
        lastSuccessfulRefreshAt: '2026-12-10T00:00:00.000Z',
        snapshots: [],
        pendingUpdates: [],
        auditHistory: [],
      },
      sources: [],
      overrideCount: 0,
      overrides: [],
      dashboard: {
        generatedAt: '2026-12-10T00:00:00Z',
        datasetVersion: 'v2.6.0',
        totalSupportedPassports: 199,
        totalDestinations: 241,
        destinationRegistryNote: '241 non-AQ destinations',
        passportLayer: {
          layer: 'passport',
          layerLabel: 'Layer 1 — Passport Eligibility Rules',
          totalRules: 47959,
          officiallyVerifiedRules: 34000,
          partiallyVerifiedRules: 1000,
          secondarySourceOnlyRules: 2000,
          unverifiedRules: 1000,
          conditionalRules: 0,
          conflictingRules: 50,
          expiredRules: 0,
          unknownRules: 10959,
          jurisdictionsCovered: 199,
          destinationsCovered: 241,
          denominatorCount: 47959,
          denominatorExplanation: '199 passports × 241 destinations',
        },
        residenceLayer: {
          layer: 'residence',
          layerLabel: 'Layer 2 — Legal Residence Exemption Rules',
          totalRules: 1360,
          officiallyVerifiedRules: 1360,
          partiallyVerifiedRules: 0,
          secondarySourceOnlyRules: 0,
          unverifiedRules: 0,
          conditionalRules: 0,
          conflictingRules: 0,
          expiredRules: 0,
          unknownRules: 0,
          jurisdictionsCovered: 28,
          destinationsCovered: 55,
          denominatorCount: 1360,
          denominatorExplanation: 'Verified residence permit rules',
        },
        thirdCountryVisaLayer: {
          layer: 'third_country_visa',
          layerLabel: 'Layer 3 — Third-Country Visa Recognition Rules',
          totalRules: 58,
          officiallyVerifiedRules: 58,
          partiallyVerifiedRules: 0,
          secondarySourceOnlyRules: 0,
          unverifiedRules: 0,
          conditionalRules: 0,
          conflictingRules: 0,
          expiredRules: 0,
          unknownRules: 0,
          jurisdictionsCovered: 6,
          destinationsCovered: 32,
          denominatorCount: 58,
          denominatorExplanation: 'Verified third-country visa rules',
        },
        rulesPendingReview: 0,
        sourcesTotal: 224,
        sourcesSuccessfullyMonitored: 224,
        sourcesRequiringAttention: 0,
        lastSuccessfulDataRefresh: '2026-12-10',
        lastScheduledCheckAt: '2026-12-10',
        schedulerRuntimeStatus: 'manual_or_external_cron_required',
      },
      alerts: [],
      ruleVersionHistory: [],
    };

    const mockApi = {
      getAdminAuthStatus: vi.fn().mockResolvedValue({
        configured: true,
        requiresFirstRunClaim: false,
        productionMode: false,
        adminSetupDisabled: false,
      }),
      loginAdmin: vi.fn().mockResolvedValue({
        token: 'adm_test_tok',
        actor: 'admin',
        expiresAt: '2026-12-11T00:00:00.000Z',
      }),
      logoutAdmin: vi.fn().mockResolvedValue({ ok: true }),
      getGovernanceDashboard: vi.fn().mockResolvedValue(govDashboard),
      listAdminAffiliatePartners: vi.fn().mockImplementation(async () => ({
        partners: [...partnersState],
        credentialSummaries: [...credSummariesState],
      })),
      updateAdminAffiliatePartner: vi.fn().mockImplementation(async (partnerId, patch) => {
        const found = partnersState.find((p) => p.partnerId === partnerId)!;
        Object.assign(found, patch);
        return { partner: { ...found } };
      }),
      saveAdminAffiliateCredentials: vi.fn().mockImplementation(async (partnerId, payload) => {
        const summary: AffiliatePartnerCredentialSummary = {
          credentialId: 'cred-ui-1',
          partnerId,
          keyLabel: payload.keyLabel,
          hasWebhookSecret: Boolean(payload.webhookSecret),
          hasApiKey: Boolean(payload.apiKey),
          encryptionKeyVersion: 'v1',
          updatedAt: '2026-12-10T12:00:00.000Z',
        };
        credSummariesState.splice(0, credSummariesState.length, summary);
        return { credentialSummary: summary };
      }),
      listAdminAffiliateCampaigns: vi.fn().mockImplementation(async () => ({
        campaigns: [...campaignsState],
      })),
      createAdminAffiliateCampaign: vi.fn().mockImplementation(async (payload) => {
        const created: AffiliateCampaignRecord = {
          campaignId: '33333333-3333-4333-8333-333333333333',
          partnerId: payload.partnerId,
          campaignName: payload.campaignName,
          productCategory: payload.productCategory ?? 'flights',
          destinationMarkets: payload.destinationMarkets ?? ['JP'],
          status: payload.status ?? 'active',
          startsAt: null,
          endsAt: null,
          notes: null,
          createdAt: '2026-12-10T12:00:00.000Z',
          updatedAt: '2026-12-10T12:00:00.000Z',
        };
        campaignsState.push(created);
        return { campaign: created };
      }),
      listAdminAffiliateLinks: vi.fn().mockImplementation(async () => ({
        links: [...linksState],
      })),
      createAdminAffiliateLink: vi.fn().mockImplementation(async (payload) => {
        const created: AffiliateLinkRecord = {
          linkId: '44444444-4444-4444-8444-444444444444',
          partnerId: payload.partnerId,
          campaignId: payload.campaignId ?? null,
          linkLabel: payload.linkLabel,
          productCategory: payload.productCategory ?? 'flights',
          targetUrlTemplate: payload.targetUrlTemplate,
          destinationCodes: payload.destinationCodes ?? ['JP'],
          trackingParams: {},
          status: payload.status ?? 'active',
          expiresAt: null,
          createdAt: '2026-12-10T12:00:00.000Z',
          updatedAt: '2026-12-10T12:00:00.000Z',
        };
        linksState.push(created);
        return { link: created };
      }),
      getAdminAffiliateReports: vi.fn().mockResolvedValue(reportFixture),
    } as unknown as VisaguideApiClient;

    render(
      <AdminGovernanceModal
        isOpen
        catalog={geoData.catalog}
        activePassportCode="US"
        activeDestinationCode="JP"
        apiClient={mockApi}
        onClose={() => {}}
        onGovernanceMutation={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Administrator Passcode/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Administrator Passcode/i), {
      target: { value: 'AdminSecret!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Unlock Governance Console/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Affiliates & Revenue/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Affiliates & Revenue/i }));

    // Verify separated KPI totals render
    await waitFor(() => {
      expect(screen.getByText(/Est: USD 3\.50/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Pending: USD 12\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Conf: USD 45\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Paid: USD 20\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Rev: USD 6\.00/i)).toBeInTheDocument();

    // Update approval status to approved
    fireEvent.change(screen.getByLabelText(/Approval status for SafeFlight Sandbox/i), {
      target: { value: 'approved' },
    });
    await waitFor(() => {
      expect(mockApi.updateAdminAffiliatePartner).toHaveBeenCalledWith(
        'adm_test_tok',
        'partner_p4_admin',
        { approvalStatus: 'approved' }
      );
    });

    // Save encrypted write-only credentials
    fireEvent.click(screen.getByRole('button', { name: /^Credentials$/i }));
    fireEvent.change(screen.getByPlaceholderText(/New HMAC webhook secret/i), {
      target: { value: 'super-secret-hmac-value' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Encrypted Secret/i }));
    await waitFor(() => {
      expect(mockApi.saveAdminAffiliateCredentials).toHaveBeenCalledWith(
        'adm_test_tok',
        'partner_p4_admin',
        expect.objectContaining({ webhookSecret: 'super-secret-hmac-value' })
      );
    });

    // Create campaign & link
    fireEvent.click(screen.getByRole('button', { name: /Add Campaign/i }));
    fireEvent.change(screen.getByPlaceholderText(/Campaign name/i), {
      target: { value: 'Tokyo Spring Promo' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Campaign/i }));
    await waitFor(() => {
      expect(mockApi.createAdminAffiliateCampaign).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Add Link/i }));
    fireEvent.change(screen.getByPlaceholderText(/Link label/i), {
      target: { value: 'Japan Flight Link' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/approved-partner\.example\.com/i),
      { target: { value: 'https://flights-sandbox.example.com/jp?dest={destinationCode}' } }
    );
    fireEvent.click(screen.getByRole('button', { name: /Save Link/i }));
    await waitFor(() => {
      expect(mockApi.createAdminAffiliateLink).toHaveBeenCalled();
    });

    // Ensure no credentials or admin tokens were leaked to browser storage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
