import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AdminNotificationReportSummary,
  CommercialUserRecord,
  ExpiryReminderRecord,
  GovernanceDashboardResponse,
  NotificationPreferenceRecord,
  ResolvedUserEntitlements,
  SavedTripRecord,
  UserNotificationRecord,
} from '@visaguide/shared-types';
import { SUBSCRIPTION_PLAN_CATALOG as PLANS } from '@visaguide/shared-types';
import { AccountModal } from '../src/components/AccountModal';
import { AdminGovernanceModal } from '../src/components/AdminGovernanceModal';
import { MapToolbar } from '../src/components/MapToolbar';
import { parseGeospatialData as loadGeo } from '../src/lib/geo/loadBoundaries';
import type { VisaguideApiClient } from '../src/services/apiClient';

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
    userId: 'user-p5-ui-001',
    email: 'phase5-ui@example.com',
    displayName: 'Nadia Traveller',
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
    userId: 'user-p5-ui-001',
    effectivePlanCode: 'free',
    subscriptionStatus: 'none',
    entitlements: PLANS.free,
    downgradedToFreeReason: null,
    evaluatedAt: '2026-12-10T10:00:00.000Z',
  };
}

function makePrefs(overrides: Partial<NotificationPreferenceRecord> = {}): NotificationPreferenceRecord {
  return {
    userId: 'user-p5-ui-001',
    inAppEnabled: true,
    emailEnabled: false,
    ruleChangeAlertsEnabled: true,
    savedTripAlertsEnabled: true,
    tripRemindersEnabled: true,
    passportExpiryRemindersEnabled: true,
    visaExpiryRemindersEnabled: true,
    tripReminderDays: [30, 14, 7, 3, 1],
    expiryReminderDays: [180, 90, 60, 30],
    timezone: 'UTC',
    quietHoursEnabled: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    marketingOptIn: false,
    emailVerifiedForAlerts: true,
    consentRecordedAt: null,
    unsubscribedAt: null,
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('Commercial Phase 5 Frontend UI — Notification Centre, Expiry Reminders, Trip Cancellation & Admin Reporting', () => {
  it('renders Notification Centre, allows filtering, read toggles, map navigation, voluntary expiry reminders, and preference updates', async () => {
    const notificationsState: UserNotificationRecord[] = [
      {
        notificationId: 'notif-1',
        userId: 'user-p5-ui-001',
        category: 'visa_rule_change',
        title: 'Visa rule changed for Japan (JP)',
        message: 'US passport holders now require eTA pre-authorization.',
        destinationCode: 'JP',
        tripId: 'trip-p5-1',
        profileId: null,
        expiryReminderId: null,
        ruleEventId: 'evt-1',
        sourceUrl: 'https://www.mofa.go.jp/j_info/visit/visa/index.html',
        sourceAuthority: 'Ministry of Foreign Affairs of Japan',
        isRead: false,
        readAt: null,
        metadata: {
          newCategory: 'eta',
          disclaimer:
            'Confirm official entry requirements with the destination government, embassy, or airline before departure.',
        },
        createdAt: '2026-12-10T10:00:00.000Z',
      },
      {
        notificationId: 'notif-2',
        userId: 'user-p5-ui-001',
        category: 'trip_reminder',
        title: 'Upcoming trip to Japan in 7 days',
        message: 'Review entry requirements for Tokyo Spring.',
        destinationCode: 'JP',
        tripId: 'trip-p5-1',
        profileId: null,
        expiryReminderId: null,
        ruleEventId: null,
        sourceUrl: null,
        sourceAuthority: null,
        isRead: true,
        readAt: '2026-12-10T09:00:00.000Z',
        metadata: {},
        createdAt: '2026-12-10T08:00:00.000Z',
      },
    ];

    const remindersState: ExpiryReminderRecord[] = [];
    let prefsState = makePrefs();

    const onSelectDestinationFromNotification = vi.fn();
    const onNotificationsChanged = vi.fn();

    const mockApi = {
      getAccountMe: vi.fn().mockResolvedValue({
        user: makeUser(),
        entitlements: makeEntitlements(),
        travellerProfilesCount: 0,
        savedTripsCount: 1,
      }),
      listTravellers: vi.fn().mockResolvedValue({ profiles: [] }),
      listTrips: vi.fn().mockResolvedValue({
        trips: [
          {
            tripId: 'trip-p5-1',
            userId: 'user-p5-ui-001',
            title: 'Tokyo Spring',
            originCode: 'US',
            passportCode: 'US',
            residenceCode: null,
            destinationCodes: ['JP'],
            travellerProfileIds: [],
            plannedStayDays: 10,
            departureWindowStart: null,
            departureDate: '2026-12-17',
            returnDate: '2026-12-27',
            tripStatus: 'active',
            notes: null,
            lastEvaluatedAt: null,
            lastDatasetVersion: null,
            savedEligibilitySnapshot: null,
            createdAt: '2026-12-10T00:00:00.000Z',
            updatedAt: '2026-12-10T00:00:00.000Z',
          } satisfies SavedTripRecord,
        ],
      }),
      getUnreadNotificationCount: vi.fn().mockImplementation(async () => ({
        unreadCount: notificationsState.filter((n) => !n.isRead).length,
      })),
      listNotifications: vi.fn().mockImplementation(async (_token, opts) => {
        const filtered = notificationsState.filter((n) => {
          if (opts?.category && n.category !== opts.category) return false;
          if (opts?.unreadOnly && n.isRead) return false;
          return true;
        });
        return {
          notifications: filtered,
          total: filtered.length,
          unreadCount: notificationsState.filter((n) => !n.isRead).length,
          limit: 10,
          offset: 0,
        };
      }),
      markNotificationRead: vi.fn().mockImplementation(async (_token, id, isRead) => {
        const item = notificationsState.find((n) => n.notificationId === id)!;
        item.isRead = isRead;
        return { notification: item };
      }),
      markAllNotificationsRead: vi.fn().mockImplementation(async () => {
        for (const n of notificationsState) n.isRead = true;
        return { updatedCount: 1 };
      }),
      deleteNotification: vi.fn().mockResolvedValue(undefined),
      getNotificationPreferences: vi.fn().mockImplementation(async () => ({
        preferences: prefsState,
        emailProviderStatus: {
          configured: false,
          providerName: 'unconfigured',
          detail: 'No external email gateway configured.',
        },
      })),
      updateNotificationPreferences: vi.fn().mockImplementation(async (_token, payload) => {
        prefsState = { ...prefsState, ...payload };
        return { preferences: prefsState };
      }),
      listExpiryReminders: vi.fn().mockImplementation(async () => ({
        reminders: [...remindersState],
      })),
      saveExpiryReminder: vi.fn().mockImplementation(async (_token, payload) => {
        const created: ExpiryReminderRecord = {
          expiryId: 'exp-p5-1',
          userId: 'user-p5-ui-001',
          profileId: payload.profileId ?? null,
          documentKind: payload.documentKind,
          label: payload.label,
          countryCode: payload.countryCode ?? null,
          expiryDate: payload.expiryDate,
          reminderDays: payload.reminderDays ?? [180, 90, 60, 30],
          notes: payload.notes ?? null,
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        };
        remindersState.push(created);
        return { reminder: created };
      }),
      deleteExpiryReminder: vi.fn().mockResolvedValue(undefined),
      updateTrip: vi.fn().mockImplementation(async (_token, tripId, payload) => ({
        trip: {
          tripId,
          userId: 'user-p5-ui-001',
          title: 'Tokyo Spring',
          originCode: 'US',
          passportCode: 'US',
          residenceCode: null,
          destinationCodes: ['JP'],
          travellerProfileIds: [],
          plannedStayDays: 10,
          departureWindowStart: null,
          departureDate: '2026-12-17',
          returnDate: '2026-12-27',
          tripStatus: payload.tripStatus ?? 'active',
          notes: null,
          lastEvaluatedAt: null,
          lastDatasetVersion: null,
          savedEligibilitySnapshot: null,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        },
      })),
    } as unknown as VisaguideApiClient;

    render(
      <AccountModal
        isOpen={true}
        catalog={geoData.catalog}
        currentMapProfile={{
          citizenshipIso2: 'US',
          passportValidity: null,
          residenceIso2: null,
          residencePermit: null,
          additionalDocuments: [],
        }}
        apiClient={mockApi}
        initialTab="notifications"
        sessionToken="vg_usr_token"
        sessionUser={makeUser()}
        sessionEntitlements={makeEntitlements()}
        onSelectDestinationFromNotification={onSelectDestinationFromNotification}
        onNotificationsChanged={onNotificationsChanged}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Visa rule changed for Japan (JP)')).toBeInTheDocument();
    });

    // Official source link + View on Map button
    const sourceLink = screen.getByRole('link', {
      name: /Ministry of Foreign Affairs of Japan/i,
    });
    expect(sourceLink).toHaveAttribute('target', '_blank');
    expect(sourceLink).toHaveAttribute('rel', 'noopener noreferrer');

    fireEvent.click(screen.getAllByRole('button', { name: /View on Map \(JP\)/i })[0]);
    expect(onSelectDestinationFromNotification).toHaveBeenCalledWith('JP');

    // Mark notification as read
    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(mockApi.markNotificationRead).toHaveBeenCalledWith('vg_usr_token', 'notif-1', true);
      expect(onNotificationsChanged).toHaveBeenCalled();
    });

    // Add voluntary passport expiry reminder
    fireEvent.change(screen.getByLabelText('Non-sensitive label'), {
      target: { value: 'Personal US Passport' },
    });
    fireEvent.change(screen.getByLabelText('Expiry date'), {
      target: { value: '2028-06-15' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Expiry Reminder/i }));

    await waitFor(() => {
      expect(mockApi.saveExpiryReminder).toHaveBeenCalledWith(
        'vg_usr_token',
        expect.objectContaining({
          documentKind: 'passport',
          label: 'Personal US Passport',
          expiryDate: '2028-06-15',
        })
      );
      expect(screen.getByText('Personal US Passport')).toBeInTheDocument();
    });

    // Save preferences (enable email opt-in & timezone)
    fireEvent.change(screen.getByLabelText('Timezone (IANA)'), {
      target: { value: 'Europe/London' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Optional Email Alerts/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /Save Notification Preferences/i }));

    await waitFor(() => {
      expect(mockApi.updateNotificationPreferences).toHaveBeenCalledWith(
        'vg_usr_token',
        expect.objectContaining({
          emailEnabled: true,
          timezone: 'Europe/London',
        })
      );
    });

    // Switch to Saved Trips tab and toggle Cancel Trip
    fireEvent.click(screen.getByRole('button', { name: /Saved Trips/i }));
    await waitFor(() => {
      expect(screen.getByText('Tokyo Spring')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Trip' }));
    await waitFor(() => {
      expect(mockApi.updateTrip).toHaveBeenCalledWith('vg_usr_token', 'trip-p5-1', {
        tripStatus: 'cancelled',
      });
      expect(screen.getByText('Cancelled')).toBeInTheDocument();
    });
  });

  it('displays unread notification count badge in MapToolbar and routes click to notifications tab', () => {
    const onOpenAccount = vi.fn();
    render(
      <MapToolbar
        catalog={geoData.catalog}
        projection="mercator"
        accountUserLabel="Nadia"
        unreadNotificationCount={4}
        onChangeProjection={() => {}}
        onSelectSearchCountry={() => {}}
        onOpenAccount={onOpenAccount}
      />
    );

    const avatarButton = screen.getByRole('button', {
      name: /Account & Notifications \(4 unread\): Nadia/i,
    });
    expect(screen.getByText('4')).toBeInTheDocument();
    fireEvent.click(avatarButton);
    expect(onOpenAccount).toHaveBeenCalledWith('notifications');
  });

  it('renders Admin Notification Reporting Dashboard and allows manual job runs and delivery retries', async () => {
    const reportPayload: AdminNotificationReportSummary = {
      generatedAt: '2026-12-10T10:00:00.000Z',
      emailProviderStatus: {
        configured: false,
        providerName: 'unconfigured',
        detail: 'No HTTP email webhook or gateway configured.',
      },
      totals: {
        totalNotifications: 12,
        unreadNotifications: 5,
        inAppSent: 12,
        emailSent: 0,
        emailPending: 0,
        emailDeferredQuietHours: 1,
        emailFailed: 1,
        emailSkippedUnconfigured: 2,
        totalRetryAttempts: 3,
        verifiedRuleEventsCount: 2,
        activeExpiryRemindersCount: 4,
      },
      byCategory: [
        { category: 'visa_rule_change', total: 4, unread: 2 },
        { category: 'saved_destination_update', total: 1, unread: 0 },
        { category: 'trip_reminder', total: 4, unread: 2 },
        { category: 'passport_expiry', total: 2, unread: 1 },
        { category: 'visa_expiry', total: 1, unread: 0 },
      ],
      recentRuleEvents: [
        {
          eventId: 'evt-p5-1',
          sourceVersionRef: 'passport:r_us_jp:2026.12.10',
          ruleId: 'r_us_jp',
          layer: 'passport',
          passportCode: 'US',
          issuingJurisdiction: null,
          destinationCode: 'JP',
          previousCategory: 'visa_free',
          newCategory: 'eta',
          previousMaxStayDays: 90,
          newMaxStayDays: 90,
          datasetVersionId: '2026.12.10',
          verificationDate: '2026-12-10',
          effectiveDate: null,
          sourceAuthority: 'MOFA Japan',
          sourceUrl: 'https://www.mofa.go.jp/j_info/visit/visa/index.html',
          changeSummary: 'eTA requirement published',
          publishedAt: '2026-12-10T09:30:00.000Z',
          createdAt: '2026-12-10T09:30:00.000Z',
        },
      ],
      recentDeliveries: [
        {
          deliveryId: 'del-failed-1',
          notificationId: 'notif-1',
          userId: 'user-p5-ui-001',
          channel: 'email',
          status: 'failed',
          attemptCount: 1,
          maxAttempts: 5,
          nextRetryAt: '2026-12-10T10:15:00.000Z',
          lastAttemptAt: '2026-12-10T10:00:00.000Z',
          sentAt: null,
          providerName: 'webhook',
          providerMessageId: null,
          lastError: 'Email gateway HTTP 500',
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
          category: 'visa_rule_change',
          title: 'Visa rule changed for Japan (JP)',
          destinationCode: 'JP',
        },
      ],
    };

    const mockDash = {
      manifest: {
        currentVersion: '2026.12.10',
        lastUpdated: '2026-12-10T00:00:00.000Z',
        pendingUpdates: [],
        snapshots: [],
      },
      sources: [],
      overrideCount: 0,
      overrides: [],
      dashboard: {
        totalSupportedPassports: 199,
        totalDestinations: 249,
        rulesPendingReview: 0,
        sourcesTotal: 100,
        sourcesBaselined: 100,
        sourcesSuccessfullyMonitored: 100,
        sourcesRequiringAttention: 0,
        lastSuccessfulDataRefresh: '2026-12-10T00:00:00.000Z',
        schedulerRuntimeStatus: 'in_process_scheduler_active',
        nextScheduledCheckAt: null,
        layers: [],
        passportLayer: {
          layer: 'passport',
          layerLabel: 'Global Passport Eligibility',
          denominatorExplanation: '199 passports x 249 destinations',
          totalRules: 49551,
          officiallyVerifiedRules: 49551,
          secondarySourceOnlyRules: 0,
          unknownRules: 0,
          conditionalRules: 0,
          expiredRules: 0,
          conflictingRules: 0,
          verificationCompletenessPct: 100,
        },
        residenceLayer: {
          layer: 'residence',
          layerLabel: 'Residence Permit Eligibility',
          denominatorExplanation: '249 residence jurisdictions',
          totalRules: 249,
          officiallyVerifiedRules: 249,
          secondarySourceOnlyRules: 0,
          unknownRules: 0,
          conditionalRules: 0,
          expiredRules: 0,
          conflictingRules: 0,
          verificationCompletenessPct: 100,
        },
        thirdCountryVisaLayer: {
          layer: 'third_country_visa',
          layerLabel: 'Third-Country Visa & Residencey',
          denominatorExplanation: 'Cross-border corridors',
          totalRules: 100,
          officiallyVerifiedRules: 100,
          secondarySourceOnlyRules: 0,
          unknownRules: 0,
          conditionalRules: 0,
          expiredRules: 0,
          conflictingRules: 0,
          verificationCompletenessPct: 100,
        },
      },
      alerts: [],
      ruleVersionHistory: [],
    };

    const mockApi = {
      getAdminAuthStatus: vi.fn().mockResolvedValue({
        requiresFirstRunClaim: false,
        adminSetupDisabled: false,
      }),
      loginAdmin: vi.fn().mockResolvedValue({
        token: 'adm-token-p5',
        actor: 'admin',
      }),
      getGovernanceDashboard: vi.fn().mockResolvedValue(mockDash as unknown as GovernanceDashboardResponse),
      getAdminNotificationReports: vi.fn().mockResolvedValue(reportPayload),
      runAdminNotificationJob: vi.fn().mockResolvedValue({
        ranAt: '2026-12-10T10:05:00.000Z',
        evaluationDate: '2026-12-10',
        ruleEventsProcessed: 1,
        ruleNotificationsCreated: 0,
        tripRemindersCreated: 2,
        expiryRemindersCreated: 1,
        deliveriesProcessed: 3,
        deliveriesSent: 0,
        deliveriesDeferredQuietHours: 0,
        deliveriesFailed: 0,
        deliveriesSkippedUnconfigured: 3,
      }),
      retryAdminNotificationDelivery: vi.fn().mockResolvedValue({
        delivery: {
          ...reportPayload.recentDeliveries[0],
          status: 'sent',
          attemptCount: 2,
        },
      }),
    } as unknown as VisaguideApiClient;

    render(
      <AdminGovernanceModal
        isOpen={true}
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
      target: { value: 'SecretPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Unlock Governance Console/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications & Delivery' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Notifications & Delivery' }));

    await waitFor(() => {
      expect(screen.getByText('Visa rule changed for Japan (JP)')).toBeInTheDocument();
      expect(screen.getByText('12')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Run Reminders & Delivery Cycle/i }));
    await waitFor(() => {
      expect(mockApi.runAdminNotificationJob).toHaveBeenCalledWith('adm-token-p5');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mockApi.retryAdminNotificationDelivery).toHaveBeenCalledWith(
        'adm-token-p5',
        'del-failed-1'
      );
    });
  });
});
