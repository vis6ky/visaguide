import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AdminAuthStatusResponse,
  AdminSessionResponse,
  EligibilityResult,
  GovernanceDashboardResponse,
  PassportRuleRecord,
  PendingRuleUpdate,
  RuleStateResponse,
  RuleVersionComparison,
  SourceRegistryRecord,
  UnknownReasonCategory,
  UpdateImpactAnalysis,
} from '@visaguide/shared-types';
import { AdminGovernanceModal } from '../src/components/AdminGovernanceModal';
import { CategoryLegend } from '../src/components/CategoryLegend';
import { CountryDetailPanel } from '../src/components/CountryDetailPanel';
import { MapToolbar } from '../src/components/MapToolbar';
import { TravelProfilePanel } from '../src/components/TravelProfilePanel';
import { parseGeospatialData } from '../src/lib/geo/loadBoundaries';
import type { VisaguideApiClient } from '../src/services/apiClient';
import type { TravelProfileSelection } from '../src/types/map';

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
const geoData = parseGeospatialData(countriesGeo, microstatesGeo, catalogRaw);

describe('Frontend UI Components — Legend, Detail Panel, Toolbar & Governance Modal', () => {
  it('keeps CategoryLegend header totals synchronized, renders single-line categories, and explains distinct Unknown reasons in CountryDetailPanel', () => {
    const onToggle = vi.fn();
    render(
      <CategoryLegend
        counts={{
          visa_free: 28,
          visa_held: 0,
          visa_on_arrival: 19,
          evisa: 53,
          eta: 5,
          more_information_required: 0,
          visa_required: 120,
          no_admission: 0,
          unknown: 16,
        }}
        overlayMode="engine"
        citizenshipIso2="IN"
        visaHeldCount={0}
        moreInfoRequiredCount={0}
        verifiedCount={225}
        activeFilterCategory={null}
        onToggleFilterCategory={onToggle}
      />
    );

    const legend = screen.getByLabelText('Visa eligibility color legend');
    expect(legend).toHaveTextContent('225 official');
    expect(legend).toHaveTextContent('16 unknown');

    const cases: Array<{
      code: string;
      unknownReason: UnknownReasonCategory;
      expectedStatusRegex: RegExp;
    }> = [
      { code: 'GM', unknownReason: 'conflicting_rules', expectedStatusRegex: /Conflicting rules detected/i },
      { code: 'PS', unknownReason: 'jurisdiction_mismatch', expectedStatusRegex: /Jurisdiction \/ border control conflict/i },
      { code: 'LS', unknownReason: 'source_unavailable', expectedStatusRegex: /Official source currently unavailable/i },
      { code: 'EH', unknownReason: 'no_rule_available', expectedStatusRegex: /No verified rule available/i },
    ];

    for (const item of cases) {
      const country = geoData.catalog.find((c) => c.countryCode === item.code)!;
      const result: EligibilityResult = {
        destinationCode: item.code,
        category: 'unknown',
        confidenceStatus: 'unverified',
        eligibilityBasis: 'unknown',
        maxStayDays: null,
        stayPeriodNotes: null,
        conditions: [],
        sources: [],
        lastVerifiedAt: null,
        warnings: [],
        unknownReason: item.unknownReason,
        researchRecord: {
          rawRequirement: 'visa_free',
          proposedCategory: 'visa_free',
          confidenceStatus: 'secondary_source_only',
          sourceName: 'Unverified Tier 3 Candidate',
          sourceUrl: 'https://example.org/candidate',
        },
        ruleId: null,
      };

      const { unmount } = render(
        <CountryDetailPanel
          country={country}
          visualState={{ countryCode: item.code, category: 'unknown', isTestSample: false }}
          eligibilityResult={result}
          citizenshipName="India"
          onClose={vi.fn()}
        />
      );

      const unknownBox = screen.getByLabelText('Unknown eligibility explanation');
      expect(unknownBox).toHaveTextContent(/Eligibility Not Yet Officially Verified/i);
      expect(unknownBox).toHaveTextContent(item.expectedStatusRegex);
      expect(unknownBox).toHaveTextContent(/Research status:/i);
      expect(unknownBox).toHaveTextContent(/Unknown does NOT mean visa required/i);
      expect(unknownBox).not.toHaveTextContent(/recommended|visa_free/i);

      unmount();
    }

    fireEvent.click(screen.getByRole('button', { name: /Unknown/i }));
    expect(onToggle).toHaveBeenCalledWith('unknown');
  });

  it('renders freshness status, on-demand refresh interaction, legend version metadata, and multi-category search UI', async () => {
    const onRefresh = vi.fn();
    const onSelectPassport = vi.fn();
    const onOpenGov = vi.fn();
    const countryTh = geoData.catalog.find((c) => c.countryCode === 'TH')!;

    const resultsMap = new Map<string, EligibilityResult>([
      [
        'TH',
        {
          destinationCode: 'TH',
          category: 'visa_free',
          confidenceStatus: 'verified_official',
          eligibilityBasis: 'passport_only',
          maxStayDays: 60,
          stayPeriodNotes: '60 days',
          conditions: [],
          sources: [
            {
              sourceId: 'src_th',
              authorityName: 'Thai MFA',
              sourceType: 'official_gov',
              url: 'https://www.thaievisa.go.th',
              retrievedAt: '2026-12-01',
            },
          ],
          lastVerifiedAt: '2026-12-01',
          lastChangedAt: '2026-11-15',
          freshnessStatus: 'update_detected_pending_validation',
          provenanceTier: 1,
          hasPendingUpdate: true,
          warnings: [],
          ruleId: 'r_th',
        },
      ],
    ]);

    render(
      <>
        <CategoryLegend
          counts={{
            visa_free: 21,
            visa_held: 0,
            visa_on_arrival: 20,
            evisa: 60,
            eta: 4,
            more_information_required: 0,
            visa_required: 120,
            no_admission: 0,
            unknown: 16,
          }}
          overlayMode="engine"
          citizenshipIso2="IN"
          verifiedCount={225}
          datasetVersion="v2.3.0"
          lastUpdatedAt="2026-12-01"
          activeFilterCategory={null}
          onToggleFilterCategory={vi.fn()}
        />
        <MapToolbar
          catalog={geoData.catalog}
          projection="mercator"
          eligibilityResults={resultsMap}
          onChangeProjection={vi.fn()}
          onSelectSearchCountry={vi.fn()}
          onSelectPassportFromSearch={onSelectPassport}
          onOpenGovernance={onOpenGov}
          onZoomIn={vi.fn()}
          onZoomOut={vi.fn()}
          onResetView={vi.fn()}
        />
        <CountryDetailPanel
          country={countryTh}
          visualState={{
            countryCode: 'TH',
            category: 'visa_free',
            confidenceStatus: 'verified_official',
            maxStayDays: 60,
            isTestSample: false,
          }}
          eligibilityResult={resultsMap.get('TH')!}
          citizenshipName="India"
          isRefreshingDestination={false}
          onRefreshDestination={onRefresh}
          onClose={vi.fn()}
        />
      </>
    );

    expect(screen.getByText(/v2\.3\.0 · Updated 2026-12-01/i)).toBeInTheDocument();
    expect(screen.getByText(/Update detected — awaiting validation/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Check latest information/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Open data governance/i }));
    expect(onOpenGov).toHaveBeenCalledTimes(1);

    const searchInput = screen.getByLabelText('Search destination country');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'United Arab Emirates' } });
    const passBtn = await screen.findByRole('button', { name: /United Arab Emirates Passport/i });
    fireEvent.mouseDown(passBtn);
    await waitFor(() => {
      expect(onSelectPassport).toHaveBeenCalledWith('AE');
    });
  });

  it('supports end-to-end AdminGovernanceModal UI workflow over VisaguideApiClient without storing credentials in web storage', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();

    const sources: SourceRegistryRecord[] = [
      {
        sourceId: 'src_in_mea_vffin',
        authorityName: 'Ministry of External Affairs India',
        countryOrJurisdiction: 'IN',
        sourceCategory: 'foreign_ministry',
        tier: 1,
        sourceType: 'official_gov',
        url: 'https://www.mea.gov.in/VFFIN.htm',
        license: 'Government Public Notice',
        updateFrequency: 'weekly',
        status: 'active',
        lastCheckedAt: '2026-12-01',
        etag: null,
        httpStatus: 200,
        contentHash: 'hash1',
        failureCount: 0,
        lastError: null,
      },
    ];

    const pendingUpdates: PendingRuleUpdate[] = [];
    const onGovernanceMutation = vi.fn();

    const basePassportSnapshot = (cat: 'visa_required' | 'evisa'): PassportRuleRecord => ({
      ruleId: 'r_in_sa',
      passportCode: 'IN',
      destinationCode: 'SA',
      rawRequirement: cat === 'evisa' ? 'e-visa' : 'visa required',
      proposedCategory: cat,
      category: cat,
      maxStayDays: cat === 'evisa' ? 90 : null,
      stayPeriodNotes: cat === 'evisa' ? '90 days' : null,
      confidenceStatus: 'verified_official',
      conditions: [],
      sources: [],
      effectiveFrom: '2025-01-01',
      effectiveUntil: null,
      lastVerifiedAt: '2026-12-01',
      notes: null,
    });

    const mockClient = {
      getAdminAuthStatus: vi.fn(async (): Promise<AdminAuthStatusResponse> => ({
        configured: false,
        requiresFirstRunClaim: true,
        productionMode: false,
        adminSetupDisabled: false,
      })),
      claimAdminPasscode: vi.fn(async (): Promise<AdminSessionResponse> => ({
        token: 'ephemeral-mem-token',
        expiresAt: '2026-12-10T00:00:00Z',
        actor: 'admin',
      })),
      getGovernanceDashboard: vi.fn(async (): Promise<GovernanceDashboardResponse> => ({
        manifest: {
          schemaVersion: '1.0',
          currentVersion: 'v2.6.0',
          lastScheduledCheckAt: '2026-12-01T00:00:00Z',
          failedRefreshCount: 0,
          pendingUpdates: [...pendingUpdates],
          snapshots: [
            {
              versionId: 'v2.6.0',
              createdAt: '2026-12-01T00:00:00Z',
              author: 'system',
              summary: 'Baseline',
              totalRules: 32000,
              verifiedCount: 32000,
              passportCodesUpdated: ['IN'],
            },
          ],
          auditHistory: [],
        },
        sources: [...sources],
        overrideCount: 0,
        overrides: [],
        dashboard: {
          generatedAt: '2026-12-01T00:00:00Z',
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
          rulesPendingReview: pendingUpdates.length,
          sourcesTotal: 224,
          sourcesSuccessfullyMonitored: 224,
          sourcesRequiringAttention: 0,
          lastSuccessfulDataRefresh: '2026-12-01',
          lastScheduledCheckAt: '2026-12-01',
          schedulerRuntimeStatus: 'manual_or_external_cron_required',
        },
        alerts: [],
        ruleVersionHistory: [
          {
            ruleVersionId: 'rv_sa_v1',
            ruleId: 'r_in_sa',
            layer: 'passport',
            passportCode: 'IN',
            destinationCode: 'SA',
            versionNumber: 1,
            previousVersionRef: null,
            newVersionRef: 'rv_sa_v2',
            datasetVersionId: 'v2.6.0',
            sourceEvidence: [],
            effectiveDate: '2025-01-01',
            retrievalDate: '2026-11-01',
            verificationDate: '2026-11-01',
            changeDescription: 'Baseline',
            approvalStatus: 'superseded',
            approvingAuthority: 'system',
            reasonForModification: 'Baseline',
            createdAt: '2026-11-01',
            ruleSnapshot: basePassportSnapshot('visa_required'),
          },
          {
            ruleVersionId: 'rv_sa_v2',
            ruleId: 'r_in_sa',
            layer: 'passport',
            passportCode: 'IN',
            destinationCode: 'SA',
            versionNumber: 2,
            previousVersionRef: 'rv_sa_v1',
            newVersionRef: null,
            datasetVersionId: 'v2.6.0',
            sourceEvidence: [],
            effectiveDate: '2026-12-01',
            retrievalDate: '2026-12-01',
            verificationDate: '2026-12-01',
            changeDescription: 'Updated KSA portal',
            approvalStatus: 'published',
            approvingAuthority: 'admin',
            reasonForModification: 'Updated KSA portal',
            createdAt: '2026-12-01',
            ruleSnapshot: basePassportSnapshot('evisa'),
          },
        ],
      })),
      inspectRule: vi.fn(async (): Promise<RuleStateResponse> => ({
        datasetVersion: 'v2.6.0',
        layer: 'passport',
        rule: basePassportSnapshot('visa_required'),
        pendingUpdate: null,
        history: [],
      })),
      previewImpact: vi.fn(async (): Promise<UpdateImpactAnalysis> => ({
        layer: 'passport',
        destinationCode: 'SA',
        affectedPassports: ['IN'],
        affectedPassportCount: 1,
        affectedResidenceProfiles: ['AE residence'],
        affectedThirdCountryVisaProfiles: ['US visa'],
        affectedEligibilityPathways: ['passport', 'residence', 'third_country_visa'],
        oldClassification: 'visa_required',
        proposedClassification: 'evisa',
        oldConfidenceStatus: 'verified_official',
        proposedConfidenceStatus: 'verified_official',
        oldMaxStayDays: null,
        proposedMaxStayDays: 90,
        estimatedCounterDeltas: { visa_required: -1, evisa: 1 },
        requiresCacheInvalidation: true,
        calculatedAt: '2026-12-09T00:00:00Z',
        notes: ['Passport baseline upgraded from visa_required to evisa.'],
      })),
      submitUpdate: vi.fn(async (_t, req): Promise<PendingRuleUpdate> => {
        const upd: PendingRuleUpdate = {
          updateId: 'upd_ui_1',
          layer: 'passport',
          passportCode: req.passportCode ?? 'IN',
          destinationCode: req.destinationCode,
          detectedAt: '2026-12-09T00:00:00Z',
          sourceId: req.sourceId,
          sourceUrl: 'https://www.mea.gov.in/VFFIN.htm',
          previousCategory: 'visa_required',
          proposedCategory: req.proposedCategory,
          proposedMaxStayDays: req.proposedMaxStayDays,
          proposedConditions: req.proposedConditions ?? [],
          proposedNotes: req.proposedNotes ?? null,
          evidenceSummary: req.evidenceSummary,
          contentHash: 'abc',
          status: 'pending_review',
        };
        pendingUpdates.push(upd);
        return upd;
      }),
      approveUpdate: vi.fn(async (_t, updateId, opts) => {
        const upd = pendingUpdates.find((u) => u.updateId === updateId)!;
        upd.status = opts?.publishNow ? 'published' : 'approved';
        return { versionId: 'v2.6.1', status: upd.status, update: upd };
      }),
      publishUpdate: vi.fn(async (_t, updateId) => {
        const upd = pendingUpdates.find((u) => u.updateId === updateId)!;
        upd.status = 'published';
        return { versionId: 'v2.6.1', status: 'published' as const, update: upd };
      }),
      compareRuleVersions: vi.fn(async (): Promise<RuleVersionComparison> => ({
        ruleId: 'r_in_sa',
        fromVersion: {
          ruleVersionId: 'rv_sa_v1',
          ruleId: 'r_in_sa',
          layer: 'passport',
          passportCode: 'IN',
          destinationCode: 'SA',
          versionNumber: 1,
          previousVersionRef: null,
          newVersionRef: 'rv_sa_v2',
          datasetVersionId: 'v2.6.0',
          sourceEvidence: [],
          effectiveDate: '2025-01-01',
          retrievalDate: '2026-11-01',
          verificationDate: '2026-11-01',
          changeDescription: 'Baseline',
          approvalStatus: 'superseded',
          approvingAuthority: 'system',
          reasonForModification: 'Baseline',
          createdAt: '2026-11-01',
          ruleSnapshot: basePassportSnapshot('visa_required'),
        },
        toVersion: {
          ruleVersionId: 'rv_sa_v2',
          ruleId: 'r_in_sa',
          layer: 'passport',
          passportCode: 'IN',
          destinationCode: 'SA',
          versionNumber: 2,
          previousVersionRef: 'rv_sa_v1',
          newVersionRef: null,
          datasetVersionId: 'v2.6.0',
          sourceEvidence: [],
          effectiveDate: '2026-12-01',
          retrievalDate: '2026-12-01',
          verificationDate: '2026-12-01',
          changeDescription: 'Updated',
          approvalStatus: 'published',
          approvingAuthority: 'admin',
          reasonForModification: 'Updated',
          createdAt: '2026-12-01',
          ruleSnapshot: basePassportSnapshot('evisa'),
        },
        fields: [
          {
            field: 'confidenceStatus',
            before: 'unverified',
            after: 'verified_official',
            changed: true,
          },
        ],
      })),
      registerSource: vi.fn(async (_t, req): Promise<SourceRegistryRecord> => {
        const rec: SourceRegistryRecord = {
          sourceId: req.sourceId,
          authorityName: req.authorityName,
          countryOrJurisdiction: req.countryOrJurisdiction,
          sourceCategory: req.sourceCategory,
          tier: req.tier,
          sourceType: req.sourceType,
          url: req.url,
          license: 'Government Public Notice',
          updateFrequency: 'weekly',
          status: 'active',
          lastCheckedAt: null,
          etag: null,
          httpStatus: null,
          contentHash: null,
          failureCount: 0,
          lastError: null,
        };
        sources.push(rec);
        return rec;
      }),
    } as unknown as VisaguideApiClient;

    render(
      <AdminGovernanceModal
        isOpen={true}
        catalog={geoData.catalog}
        activePassportCode="IN"
        activeDestinationCode="SA"
        apiClient={mockClient}
        onClose={vi.fn()}
        onGovernanceMutation={onGovernanceMutation}
      />
    );

    const passInput = await screen.findByLabelText(/New Administrator Passcode/i);
    fireEvent.change(passInput, { target: { value: 'StrongGovPass2026!' } });
    fireEvent.click(screen.getByRole('button', { name: /Claim Admin Access/i }));

    expect(
      await screen.findByText(/Layer-Separated Rule Coverage & Verification Audit/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Layer 1 — Passport Eligibility Rules/i)).toBeInTheDocument();
    expect(screen.getByText(/Layer 2 — Legal Residence Exemption Rules/i)).toBeInTheDocument();
    expect(screen.getByText(/Layer 3 — Third-Country Visa Recognition Rules/i)).toBeInTheDocument();

    // Token must remain strictly in React memory
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /Rule Inspector & Submit/i }));
    expect(await screen.findByText(/IN → SA/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Summarize circular/i), {
      target: { value: 'Official KSA eVisa expansion notice verified.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Calculate Impact/i }));
    expect(await screen.findByText(/Pre-Submission Impact Preview \(SA\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Queue Update for Review/i }));

    expect(await screen.findByRole('button', { name: /Stage Approval/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Stage Approval/i }));
    await waitFor(() => {
      expect(screen.getByText(/staged for publication/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Approved \(Ready to Publish\)/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Publish Live/i }));

    await waitFor(() => {
      expect(onGovernanceMutation).toHaveBeenCalledWith('IN');
    });

    fireEvent.click(screen.getByRole('button', { name: /Versions, Diff & Audit/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Compare Versions/i }));
    expect(await screen.findByText(/Immutable Rule Version Comparison/i)).toBeInTheDocument();
    expect(await screen.findByText('confidenceStatus')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sources \(/i }));
    fireEvent.click(screen.getByRole('button', { name: /Register Official Source/i }));
    fireEvent.change(screen.getByPlaceholderText(/Source ID/i), {
      target: { value: 'src_sg_ica_ui_test' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Authority Name/i), {
      target: { value: 'Immigration & Checkpoints Authority Singapore' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Jurisdiction ISO/i), {
      target: { value: 'SG' },
    });
    fireEvent.change(screen.getByPlaceholderText(/https:\/\/official-portal/i), {
      target: { value: 'https://www.ica.gov.sg/enter-transit-depart' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Source Record/i }));
    await waitFor(() => {
      expect(screen.getByText(/Registered source src_sg_ica_ui_test/i)).toBeInTheDocument();
    });
  });

  it('shows optional passport expiry input when Custom Expiry is selected and hides it again when returning to Assume 6 Months', () => {
    let currentProfile: TravelProfileSelection = {
      citizenshipIso2: 'IN',
      residenceIso2: null,
      residencePermit: null,
      passportValidity: {
        documentValidityMode: 'assume_6_months',
        expiryDate: null,
      },
      additionalDocuments: [],
      purposeOfTravel: 'short_term_tourism_visitor',
      plannedStayDays: null,
    };

    const { rerender } = render(
      <TravelProfilePanel
        catalog={geoData.catalog}
        profile={currentProfile}
        overlayMode="engine"
        isMobileOpen={true}
        onSetMobileOpen={vi.fn()}
        onChangeCitizenship={vi.fn()}
        onChangeResidence={vi.fn()}
        onChangePassportValidity={(nextValidity) => {
          currentProfile = {
            ...currentProfile,
            passportValidity: nextValidity,
          };
        }}
        onAddAdditionalDocument={vi.fn()}
        onRemoveAdditionalDocument={vi.fn()}
        onChangeOverlayMode={vi.fn()}
        onResetProfile={vi.fn()}
      />
    );

    // Hidden initially on Assume 6 Months
    expect(screen.queryByLabelText(/Passport Expiry Date/i)).not.toBeInTheDocument();

    // Selecting Custom Expiry shows the passport expiry input
    fireEvent.click(screen.getByRole('button', { name: 'Custom Expiry' }));
    rerender(
      <TravelProfilePanel
        catalog={geoData.catalog}
        profile={currentProfile}
        overlayMode="engine"
        isMobileOpen={true}
        onSetMobileOpen={vi.fn()}
        onChangeCitizenship={vi.fn()}
        onChangeResidence={vi.fn()}
        onChangePassportValidity={(nextValidity) => {
          currentProfile = {
            ...currentProfile,
            passportValidity: nextValidity,
          };
        }}
        onAddAdditionalDocument={vi.fn()}
        onRemoveAdditionalDocument={vi.fn()}
        onChangeOverlayMode={vi.fn()}
        onResetProfile={vi.fn()}
      />
    );
    expect(screen.getByLabelText(/Passport Expiry Date/i)).toBeInTheDocument();

    // Returning back to Assume 6 Months hides it again
    fireEvent.click(screen.getByRole('button', { name: 'Assume 6 Months' }));
    rerender(
      <TravelProfilePanel
        catalog={geoData.catalog}
        profile={currentProfile}
        overlayMode="engine"
        isMobileOpen={true}
        onSetMobileOpen={vi.fn()}
        onChangeCitizenship={vi.fn()}
        onChangeResidence={vi.fn()}
        onChangePassportValidity={(nextValidity) => {
          currentProfile = {
            ...currentProfile,
            passportValidity: nextValidity,
          };
        }}
        onAddAdditionalDocument={vi.fn()}
        onRemoveAdditionalDocument={vi.fn()}
        onChangeOverlayMode={vi.fn()}
        onResetProfile={vi.fn()}
      />
    );
    expect(screen.queryByLabelText(/Passport Expiry Date/i)).not.toBeInTheDocument();
  });
});
