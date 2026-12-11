import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountExportPayload,
  CommercialUserRecord,
  ResolvedUserEntitlements,
  SavedTripRecheckResponse,
  SavedTripRecord,
  SUBSCRIPTION_PLAN_CATALOG,
  TravellerProfileRecord,
} from '@visaguide/shared-types';
import { SUBSCRIPTION_PLAN_CATALOG as PLANS } from '@visaguide/shared-types';
import App from '../src/App';
import { AccountModal } from '../src/components/AccountModal';
import { parseGeospatialData } from '../src/lib/geo/loadBoundaries';
import type {
  AccountAuthSessionPayload,
  AccountMeResponse,
  VisaguideApiClient,
} from '../src/services/apiClient';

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

function makeUser(overrides: Partial<CommercialUserRecord> = {}): CommercialUserRecord {
  const now = '2026-12-10T10:00:00.000Z';
  return {
    userId: 'user-ui-001',
    email: 'family@example.com',
    displayName: 'Jordan Traveller',
    preferredCurrency: 'USD',
    defaultPurposeOfTravel: 'short_term_tourism_visitor',
    defaultPassportCode: 'US',
    defaultResidenceCode: 'GB',
    emailVerified: true,
    emailVerifiedAt: now,
    lastLoginAt: now,
    role: 'user',
    accountStatus: 'active',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

function makeEntitlements(
  planCode: keyof typeof SUBSCRIPTION_PLAN_CATALOG = 'plus'
): ResolvedUserEntitlements {
  return {
    userId: 'user-ui-001',
    effectivePlanCode: planCode,
    subscriptionStatus: planCode === 'free' ? 'none' : 'active',
    entitlements: PLANS[planCode],
    downgradedToFreeReason: null,
    evaluatedAt: '2026-12-10T10:00:00.000Z',
  };
}

describe('Commercial Phase 2 Frontend UI — Accounts, Family Profiles, Saved Trips & Guest Accessibility', () => {
  it('keeps the interactive map and TravelProfilePanel completely accessible to guest users with zero login gate', () => {
    const mockApi = {
      getSources: vi.fn().mockResolvedValue({ sources: [] }),
      evaluateEligibility: vi.fn(),
    } as unknown as VisaguideApiClient;

    render(<App initialGeoData={geoData} apiClient={mockApi} />);

    // Guest sees full TravelProfilePanel + Legend + Sign in / Saved Trips toolbar entries without modal blocking
    expect(screen.getByLabelText('Select passport citizenship')).toBeInTheDocument();
    expect(screen.getByLabelText('Visa eligibility color legend')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign in or create account/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Open saved trips and travel profiles/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Clicking Sign in opens optional account modal without storing anything in localStorage
    fireEvent.click(screen.getByRole('button', { name: /Sign in or create account/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('supports login, preferences update, personal/family traveller creation + Load on Map, saved trip live recheck diff + unknown state, export, and account deletion', async () => {
    const initialUser = makeUser();
    const entitlements = makeEntitlements('plus');
    const session: AccountAuthSessionPayload = {
      token: 'vg_usr_test_token',
      user: initialUser,
      entitlements,
    };

    const profilesState: TravellerProfileRecord[] = [
      {
        profileId: 'prof-self-1',
        userId: initialUser.userId,
        label: 'Jordan (US)',
        relationship: 'self',
        citizenshipCode: 'US',
        passportValidity: null,
        residenceCode: 'GB',
        residencePermit: null,
        additionalDocuments: [],
        purposeOfTravel: 'short_term_tourism_visitor',
        preferredCurrency: 'USD',
        isPrimary: true,
        defaultPreferences: { defaultStayDays: 14 },
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    ];

    const tripsState: SavedTripRecord[] = [
      {
        tripId: 'trip-1',
        userId: initialUser.userId,
        title: 'Spring Tokyo & Western Sahara Check',
        originCode: 'US',
        passportCode: 'US',
        residenceCode: 'GB',
        destinationCodes: ['JP', 'EH'],
        travellerProfileIds: ['prof-self-1'],
        plannedStayDays: 10,
        departureWindowStart: null,
        departureDate: '2027-04-01',
        returnDate: '2027-04-11',
        notes: 'Family holiday',
        lastEvaluatedAt: '2026-12-10T10:00:00.000Z',
        lastDatasetVersion: 'v2.6.0',
        savedEligibilitySnapshot: {
          evaluatedAt: '2026-12-10T10:00:00.000Z',
          datasetVersion: 'v2.6.0',
          byTraveller: [
            {
              profileId: 'prof-self-1',
              label: 'Jordan (US)',
              relationship: 'self',
              citizenshipCode: 'US',
              residenceCode: 'GB',
              purposeOfTravel: 'short_term_tourism_visitor',
              results: [
                {
                  destinationCode: 'JP',
                  category: 'evisa',
                  confidenceStatus: 'confirmed_official',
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
                      sourceId: 'src-jp-mofa',
                      sourceName: 'MOFA Japan',
                      url: 'https://www.mofa.go.jp',
                      tier: 1,
                    },
                  ],
                },
                {
                  destinationCode: 'EH',
                  category: 'unknown',
                  confidenceStatus: 'unverified',
                  freshnessStatus: 'no_data_available',
                  maxStayDays: null,
                  eligibilityBasis: 'unknown',
                  appliedBenefitLayer: 'none',
                  qualifyingDocumentLabel: null,
                  stayPeriodNotes: null,
                  unknownReason: 'no_rule_available',
                  unknownExplanation:
                    'No verified official rule is available for this destination; status stays unknown.',
                  sources: [],
                },
              ],
            },
          ],
        },
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    ];

    const recheckResponse: SavedTripRecheckResponse = {
      trip: {
        ...tripsState[0],
        savedEligibilitySnapshot: {
          ...tripsState[0].savedEligibilitySnapshot!,
          byTraveller: [
            {
              ...tripsState[0].savedEligibilitySnapshot!.byTraveller[0],
              results: [
                {
                  ...tripsState[0].savedEligibilitySnapshot!.byTraveller[0].results[0],
                  category: 'visa_free',
                },
                tripsState[0].savedEligibilitySnapshot!.byTraveller[0].results[1],
              ],
            },
          ],
        },
      },
      snapshot: {
        ...tripsState[0].savedEligibilitySnapshot!,
        byTraveller: [
          {
            ...tripsState[0].savedEligibilitySnapshot!.byTraveller[0],
            results: [
              {
                ...tripsState[0].savedEligibilitySnapshot!.byTraveller[0].results[0],
                category: 'visa_free',
              },
              tripsState[0].savedEligibilitySnapshot!.byTraveller[0].results[1],
            ],
          },
        ],
      },
      previousSnapshot: tripsState[0].savedEligibilitySnapshot!,
      changesDetected: [
        {
          profileId: 'prof-self-1',
          travellerLabel: 'Jordan (US)',
          destinationCode: 'JP',
          previousCategory: 'evisa',
          currentCategory: 'visa_free',
          previousMaxStayDays: 90,
          currentMaxStayDays: 90,
          previousConfidenceStatus: 'confirmed_official',
          currentConfidenceStatus: 'confirmed_official',
        },
      ],
    };

    const mockApi = {
      loginAccount: vi.fn().mockResolvedValue(session),
      getAccountMe: vi.fn().mockResolvedValue({
        user: initialUser,
        entitlements,
        travellerProfilesCount: 1,
        savedTripsCount: 1,
      } satisfies AccountMeResponse),
      updateAccountMe: vi.fn().mockResolvedValue({
        user: makeUser({ preferredCurrency: 'EUR', displayName: 'Jordan Updated' }),
      }),
      listTravellers: vi.fn().mockImplementation(async () => ({
        profiles: [...profilesState],
        travellers: [...profilesState],
      })),
      saveTraveller: vi.fn().mockImplementation(async (_token, payload) => {
        const created: TravellerProfileRecord = {
          profileId: 'prof-spouse-2',
          userId: initialUser.userId,
          label: payload.label,
          relationship: payload.relationship ?? 'spouse',
          citizenshipCode: payload.citizenshipCode,
          passportValidity: null,
          residenceCode: payload.residenceCode ?? null,
          residencePermit: null,
          additionalDocuments: [],
          purposeOfTravel: 'short_term_tourism_visitor',
          preferredCurrency: payload.preferredCurrency ?? 'GBP',
          isPrimary: false,
          defaultPreferences: payload.defaultPreferences ?? {},
          createdAt: '2026-12-10T10:05:00.000Z',
          updatedAt: '2026-12-10T10:05:00.000Z',
        };
        profilesState.push(created);
        return { profile: created, traveller: created };
      }),
      deleteTraveller: vi.fn().mockResolvedValue(undefined),
      listTrips: vi.fn().mockImplementation(async () => ({ trips: [...tripsState] })),
      recheckTrip: vi.fn().mockResolvedValue(recheckResponse),
      exportAccountData: vi.fn().mockResolvedValue({
        exportedAt: '2026-12-10T10:10:00.000Z',
        user: initialUser,
        travellerProfiles: profilesState,
        savedTrips: tripsState,
        notificationPreferences: null,
        subscriptions: [],
        effectiveEntitlements: makeEntitlements('plus'),
      } satisfies AccountExportPayload),
      deleteAccount: vi.fn().mockResolvedValue(undefined),
      logoutAccount: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as VisaguideApiClient;

    const onApplyToMap = vi.fn();
    const onClose = vi.fn();

    render(
      <AccountModal
        isOpen={true}
        catalog={geoData.catalog}
        currentMapProfile={{ citizenshipIso2: 'US', residenceIso2: 'GB' }}
        apiClient={mockApi}
        onApplyTravellerToMap={onApplyToMap}
        onClose={onClose}
      />
    );

    // 1. Login
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'family@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'ValidPassword!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Account Status & Defaults/i)).toBeInTheDocument();
    });

    // Ensure session token was NOT stored in localStorage / sessionStorage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    // 2. Update preferences
    fireEvent.change(screen.getByLabelText(/Preferred currency/i), { target: { value: 'EUR' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Preferences/i }));
    await waitFor(() => {
      expect(mockApi.updateAccountMe).toHaveBeenCalledWith(
        'vg_usr_test_token',
        expect.objectContaining({ preferredCurrency: 'EUR' })
      );
    });

    // 3. Travellers & Family CRUD + Load on Map
    fireEvent.click(screen.getByRole('button', { name: /Travellers & Family/i }));
    await waitFor(() => {
      expect(screen.getByText('Jordan (US)')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Traveller label/i), {
      target: { value: 'Priya (India)' },
    });
    fireEvent.change(screen.getByLabelText(/Relationship/i), { target: { value: 'spouse' } });
    fireEvent.change(screen.getByLabelText(/Passport nationality/i), { target: { value: 'IN' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Traveller/i }));

    await waitFor(() => {
      expect(screen.getByText('Priya (India)')).toBeInTheDocument();
    });

    // Click Load on Map for Jordan
    const loadButtons = screen.getAllByRole('button', { name: /Load on Map/i });
    fireEvent.click(loadButtons[0]);
    expect(onApplyToMap).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'prof-self-1' }));

    // 4. Saved Trips & Live Recheck Diff + Unknown Preservation
    fireEvent.click(screen.getByRole('button', { name: /Sign in|Account/i }));
    await waitFor(() => {
      expect(screen.getByText('Spring Tokyo & Western Sahara Check')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Recheck Eligibility/i }));
    await waitFor(() => {
      expect(screen.getByText(/Changes detected since prior snapshot:/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/evisa → visa_free/i)).toBeInTheDocument();
    expect(
      screen.getByText(/No verified official rule is available for this destination; status stays unknown\./i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /MOFA Japan/i })).toHaveAttribute(
      'href',
      'https://www.mofa.go.jp'
    );

    // 5. Privacy & GDPR Export + Account Deletion
    fireEvent.click(screen.getByRole('button', { name: /Privacy & Deletion/i }));
    fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
    await waitFor(() => {
      expect(mockApi.exportAccountData).toHaveBeenCalledWith('vg_usr_test_token');
    });

    fireEvent.change(screen.getByLabelText(/Confirm account email for deletion/i), {
      target: { value: 'family@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Delete Account/i }));

    await waitFor(() => {
      expect(mockApi.deleteAccount).toHaveBeenCalledWith(
        'vg_usr_test_token',
        'family@example.com'
      );
    });
    expect(
      screen.getByText(/Your account, traveller profiles, and saved trips have been deleted\./i)
    ).toBeInTheDocument();
  });
});
