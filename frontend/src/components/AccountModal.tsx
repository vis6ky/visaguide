import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Pencil,
  Plane,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AffiliateOfferView,
  AffiliateProductCategory,
  CommercialUserRecord,
  ExpiryDocumentKind,
  ExpiryReminderRecord,
  NotificationCategory,
  NotificationPreferenceRecord,
  ResolvedUserEntitlements,
  SavedTripCategoryChange,
  SavedTripRecord,
  TravellerProfileRecord,
  TravellerRelationship,
  UserNotificationRecord,
} from '@visaguide/shared-types';
import { isFirebaseAuthConfigured, signInWithGooglePopup, signOutFirebaseSession } from '../lib/firebaseAuth';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import { CATEGORY_META_MAP } from '../lib/map/colorScale';
import {
  ApiError,
  VisaguideApiClient,
  apiClient as defaultApiClient,
  type AccountAuthSessionPayload,
  type NotificationEmailProviderStatusView,
} from '../services/apiClient';
import type { TravelProfileSelection } from '../types/map';

export type AccountAuthMode = 'login' | 'register' | 'recovery';
export type AccountWorkspaceTab =
  | 'account'
  | 'travellers'
  | 'trips'
  | 'notifications'
  | 'privacy';

export interface AccountModalProps {
  isOpen: boolean;
  catalog: NormalizedCountryProperties[];
  currentMapProfile: TravelProfileSelection;
  selectedMapDestinationCode?: string | null;
  apiClient?: VisaguideApiClient;
  initialTab?: AccountWorkspaceTab;
  sessionToken?: string | null;
  sessionUser?: CommercialUserRecord | null;
  sessionEntitlements?: ResolvedUserEntitlements | null;
  onSessionChange?: (session: AccountAuthSessionPayload | null) => void;
  onUserUpdated?: (user: CommercialUserRecord) => void;
  onApplyTravellerToMap?: (profile: TravellerProfileRecord) => void;
  onSelectDestinationFromNotification?: (destinationCode: string) => void;
  onNotificationsChanged?: () => void;
  onClose: () => void;
}

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'SGD', 'AED'] as const;

const RELATIONSHIP_LABELS: Record<TravellerRelationship, string> = {
  self: 'Personal (Self)',
  spouse: 'Spouse / Partner',
  child: 'Child / Dependent',
  other: 'Family / Other',
};

const AFFILIATE_CATEGORY_LABELS: Record<AffiliateProductCategory, string> = {
  flights: 'Flights',
  hotels: 'Hotels',
  travel_insurance: 'Travel Insurance',
  esim: 'eSIM',
  airport_transfer: 'Airport Transfers',
  activities: 'Activities & Experiences',
  evisa_service: 'Visa Assistance',
};

function formatCategoryBadge(category: string): { label: string; color: string; symbol: string } {
  const meta = CATEGORY_META_MAP[category as keyof typeof CATEGORY_META_MAP];
  if (meta) {
    return { label: meta.label, color: meta.color, symbol: meta.symbol };
  }
  return { label: category.replace(/_/g, ' '), color: '#64748B', symbol: '?' };
}

export function AccountModal({
  isOpen,
  catalog,
  currentMapProfile,
  selectedMapDestinationCode = null,
  apiClient = defaultApiClient,
  initialTab = 'account',
  sessionToken: controlledToken,
  sessionUser: controlledUser,
  sessionEntitlements: controlledEntitlements,
  onSessionChange,
  onUserUpdated,
  onApplyTravellerToMap,
  onSelectDestinationFromNotification,
  onNotificationsChanged,
  onClose,
}: AccountModalProps) {
  const [internalToken, setInternalToken] = useState<string | null>(null);
  const [internalUser, setInternalUser] = useState<CommercialUserRecord | null>(null);
  const [internalEntitlements, setInternalEntitlements] =
    useState<ResolvedUserEntitlements | null>(null);

  const token = controlledToken !== undefined ? controlledToken : internalToken;
  const user = controlledUser !== undefined ? controlledUser : internalUser;
  const entitlements =
    controlledEntitlements !== undefined ? controlledEntitlements : internalEntitlements;

  const setSession = useCallback(
    (next: AccountAuthSessionPayload | null) => {
      if (controlledToken === undefined) {
        setInternalToken(next?.token ?? null);
      }
      if (controlledUser === undefined) {
        setInternalUser(next?.user ?? null);
      }
      if (controlledEntitlements === undefined) {
        setInternalEntitlements(next?.entitlements ?? null);
      }
      onSessionChange?.(next);
    },
    [controlledEntitlements, controlledToken, controlledUser, onSessionChange]
  );

  const updateUser = useCallback(
    (nextUser: CommercialUserRecord) => {
      if (controlledUser === undefined) {
        setInternalUser(nextUser);
      }
      onUserUpdated?.(nextUser);
    },
    [controlledUser, onUserUpdated]
  );

  const [authMode, setAuthMode] = useState<AccountAuthMode>('login');
  const [activeTab, setActiveTab] = useState<AccountWorkspaceTab>(initialTab);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Auth inputs
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [currencyInput, setCurrencyInput] = useState('USD');
  const [verificationTokenInput, setVerificationTokenInput] = useState('');
  const [recoveryTokenInput, setRecoveryTokenInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');

  // Workspace data
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [travellers, setTravellers] = useState<TravellerProfileRecord[]>([]);
  const [trips, setTrips] = useState<SavedTripRecord[]>([]);

  // Account Preferences form
  const [prefDisplayName, setPrefDisplayName] = useState('');
  const [prefCurrency, setPrefCurrency] = useState('USD');
  const [prefDefaultPassport, setPrefDefaultPassport] = useState('');
  const [prefDefaultResidence, setPrefDefaultResidence] = useState('');

  // Traveller form
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [travLabel, setTravLabel] = useState('');
  const [travRelationship, setTravRelationship] = useState<TravellerRelationship>('self');
  const [travCitizenship, setTravCitizenship] = useState('');
  const [travResidence, setTravResidence] = useState('');
  const [travCurrency, setTravCurrency] = useState('USD');
  const [travIsPrimary, setTravIsPrimary] = useState(false);
  const [travDefaultStayDays, setTravDefaultStayDays] = useState('');
  const [travNotes, setTravNotes] = useState('');

  // Saved Trip form
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  const [tripTitle, setTripTitle] = useState('');
  const [tripOriginCode, setTripOriginCode] = useState('');
  const [tripPassportCode, setTripPassportCode] = useState('');
  const [tripResidenceCode, setTripResidenceCode] = useState('');
  const [tripDestinationInput, setTripDestinationInput] = useState('');
  const [tripDestinationCodes, setTripDestinationCodes] = useState<string[]>([]);
  const [tripTravellerIds, setTripTravellerIds] = useState<string[]>([]);
  const [tripDepartureDate, setTripDepartureDate] = useState('');
  const [tripReturnDate, setTripReturnDate] = useState('');
  const [tripPlannedStayDays, setTripPlannedStayDays] = useState('');
  const [tripNotes, setTripNotes] = useState('');

  // Live recheck & diff view
  const [recheckBusyId, setRecheckBusyId] = useState<string | null>(null);
  const [expandedTripId, setExpandedTripId] = useState<string | null>(null);
  const [changesByTripId, setChangesByTripId] = useState<
    Record<string, SavedTripCategoryChange[]>
  >({});
  const [tripPartnerOffersByTripId, setTripPartnerOffersByTripId] = useState<
    Record<string, Array<{ destinationCode: string; offer: AffiliateOfferView }>>
  >({});
  const [tripPartnerDisclosure, setTripPartnerDisclosure] = useState<string>(
    'Optional third-party travel partner links. Visaguide may earn a commission on qualifying external referrals. Partner offers never influence visa eligibility.'
  );
  const [tripPartnerConsentGranted, setTripPartnerConsentGranted] = useState(false);

  // Privacy / Deletion confirmation
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');

  // Phase 5 Notification Centre, Preferences & Voluntary Expiry Reminders
  const [notifications, setNotifications] = useState<UserNotificationRecord[]>([]);
  const [notificationsTotal, setNotificationsTotal] = useState(0);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [notifCategoryFilter, setNotifCategoryFilter] = useState<'all' | NotificationCategory>('all');
  const [notifUnreadOnly, setNotifUnreadOnly] = useState(false);
  const [notifOffset, setNotifOffset] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferenceRecord | null>(null);
  const [emailProviderStatus, setEmailProviderStatus] =
    useState<NotificationEmailProviderStatusView | null>(null);
  const [expiryReminders, setExpiryReminders] = useState<ExpiryReminderRecord[]>([]);

  // Notification preference inputs
  const [prefInAppEnabled, setPrefInAppEnabled] = useState(true);
  const [prefEmailEnabled, setPrefEmailEnabled] = useState(false);
  const [prefRuleChangeAlerts, setPrefRuleChangeAlerts] = useState(true);
  const [prefSavedTripAlerts, setPrefSavedTripAlerts] = useState(true);
  const [prefTripReminders, setPrefTripReminders] = useState(true);
  const [prefPassportExpiryReminders, setPrefPassportExpiryReminders] = useState(true);
  const [prefVisaExpiryReminders, setPrefVisaExpiryReminders] = useState(true);
  const [prefTripReminderDaysInput, setPrefTripReminderDaysInput] = useState('30, 14, 7, 3, 1');
  const [prefExpiryReminderDaysInput, setPrefExpiryReminderDaysInput] = useState('180, 90, 60, 30');
  const [prefTimezone, setPrefTimezone] = useState('UTC');
  const [prefQuietHoursEnabled, setPrefQuietHoursEnabled] = useState(false);
  const [prefQuietHoursStart, setPrefQuietHoursStart] = useState('22:00');
  const [prefQuietHoursEnd, setPrefQuietHoursEnd] = useState('07:00');

  // Voluntary Expiry Reminder inputs
  const [expiryKind, setExpiryKind] = useState<ExpiryDocumentKind>('passport');
  const [expiryLabel, setExpiryLabel] = useState('');
  const [expiryCountryCode, setExpiryCountryCode] = useState('');
  const [expiryDateInput, setExpiryDateInput] = useState('');
  const [expiryProfileId, setExpiryProfileId] = useState('');
  const [expiryReminderDaysInput, setExpiryReminderDaysInput] = useState('180, 90, 60, 30');
  const [expiryNotes, setExpiryNotes] = useState('');

  const selectablePassports = useMemo(
    () =>
      catalog
        .filter((c) => c.countryCode !== 'AQ' && c.isSelectablePassport)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );

  const destinationCountries = useMemo(
    () =>
      catalog
        .filter((c) => c.countryCode !== 'AQ')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );

  const countryNameByCode = useMemo(
    () => new Map(catalog.map((c) => [c.countryCode, c.name])),
    [catalog]
  );

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setAuthError(null);
      setWorkspaceError(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const syncPrefsFromUser = useCallback((u: CommercialUserRecord) => {
    setPrefDisplayName(u.displayName ?? '');
    setPrefCurrency(u.preferredCurrency ?? 'USD');
    setPrefDefaultPassport(u.defaultPassportCode ?? '');
    setPrefDefaultResidence(u.defaultResidenceCode ?? '');
  }, []);

  const loadWorkspaceData = useCallback(
    async (activeToken: string) => {
      setLoadingWorkspace(true);
      setWorkspaceError(null);
      try {
        const [meRes, travellersRes, tripsRes] = await Promise.all([
          apiClient.getAccountMe(activeToken),
          apiClient.listTravellers(activeToken),
          apiClient.listTrips(activeToken),
        ]);
        updateUser(meRes.user);
        syncPrefsFromUser(meRes.user);
        setTravellers(travellersRes.profiles);
        setTrips(tripsRes.trips);
        if (!tripPassportCode) {
          setTripPassportCode(
            currentMapProfile.citizenshipIso2 ??
              meRes.user.defaultPassportCode ??
              selectablePassports[0]?.countryCode ??
              ''
          );
        }
        if (!travCitizenship) {
          setTravCitizenship(
            currentMapProfile.citizenshipIso2 ??
              meRes.user.defaultPassportCode ??
              selectablePassports[0]?.countryCode ??
              ''
          );
        }
        if (selectedMapDestinationCode && tripDestinationCodes.length === 0) {
          setTripDestinationCodes([selectedMapDestinationCode]);
        }
        if (typeof apiClient?.getUnreadNotificationCount === 'function') {
          try {
            const countRes = await apiClient.getUnreadNotificationCount(activeToken);
            setUnreadNotificationsCount(countRes.unreadCount ?? 0);
          } catch {
            // Non-blocking unread badge check
          }
        }
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : 'Unable to load account details right now.';
        setWorkspaceError(message);
        if (err instanceof ApiError && err.status === 401) {
          setSession(null);
        }
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [
      apiClient,
      currentMapProfile.citizenshipIso2,
      selectablePassports,
      selectedMapDestinationCode,
      setSession,
      syncPrefsFromUser,
      travCitizenship,
      tripDestinationCodes.length,
      tripPassportCode,
      updateUser,
    ]
  );

  const syncNotificationPrefsInputs = useCallback((prefs: NotificationPreferenceRecord) => {
    setNotifPrefs(prefs);
    setPrefInAppEnabled(prefs.inAppEnabled);
    setPrefEmailEnabled(prefs.emailEnabled);
    setPrefRuleChangeAlerts(prefs.ruleChangeAlertsEnabled);
    setPrefSavedTripAlerts(prefs.savedTripAlertsEnabled);
    setPrefTripReminders(prefs.tripRemindersEnabled);
    setPrefPassportExpiryReminders(prefs.passportExpiryRemindersEnabled);
    setPrefVisaExpiryReminders(prefs.visaExpiryRemindersEnabled);
    setPrefTripReminderDaysInput((prefs.tripReminderDays ?? [30, 14, 7, 3, 1]).join(', '));
    setPrefExpiryReminderDaysInput((prefs.expiryReminderDays ?? [180, 90, 60, 30]).join(', '));
    setPrefTimezone(prefs.timezone || 'UTC');
    setPrefQuietHoursEnabled(Boolean(prefs.quietHoursEnabled));
    setPrefQuietHoursStart(prefs.quietHoursStart ?? '22:00');
    setPrefQuietHoursEnd(prefs.quietHoursEnd ?? '07:00');
  }, []);

  const loadNotificationWorkspace = useCallback(
    async (activeToken: string, offsetOverride?: number) => {
      if (typeof apiClient?.listNotifications !== 'function') return;
      setLoadingNotifications(true);
      try {
        const targetOffset = offsetOverride ?? notifOffset;
        const [listRes, prefsRes, expiryRes] = await Promise.all([
          apiClient.listNotifications(activeToken, {
            category: notifCategoryFilter === 'all' ? null : notifCategoryFilter,
            unreadOnly: notifUnreadOnly,
            limit: 10,
            offset: targetOffset,
          }),
          apiClient.getNotificationPreferences(activeToken),
          apiClient.listExpiryReminders(activeToken),
        ]);
        setNotifications(listRes.notifications);
        setNotificationsTotal(listRes.total);
        setUnreadNotificationsCount(listRes.unreadCount);
        setEmailProviderStatus(prefsRes.emailProviderStatus);
        syncNotificationPrefsInputs(prefsRes.preferences);
        setExpiryReminders(expiryRes.reminders);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : 'Unable to load notifications.'
        );
      } finally {
        setLoadingNotifications(false);
      }
    },
    [
      apiClient,
      notifCategoryFilter,
      notifOffset,
      notifUnreadOnly,
      syncNotificationPrefsInputs,
    ]
  );

  useEffect(() => {
    if (isOpen && token) {
      void loadWorkspaceData(token);
    }
  }, [isOpen, token, loadWorkspaceData]);

  useEffect(() => {
    if (isOpen && token && activeTab === 'notifications') {
      void loadNotificationWorkspace(token);
    }
  }, [isOpen, token, activeTab, loadNotificationWorkspace]);

  useEffect(() => {
    let cancelled = false;
    if (
      !isOpen ||
      activeTab !== 'trips' ||
      !expandedTripId ||
      typeof apiClient?.getAffiliateRecommendations !== 'function'
    ) {
      return;
    }
    const targetTrip = trips.find((t) => t.tripId === expandedTripId);
    if (!targetTrip || targetTrip.destinationCodes.length === 0) return;

    const uniqueDests = Array.from(new Set(targetTrip.destinationCodes)).slice(0, 6);
    void Promise.all(
      uniqueDests.map(async (destCode) => {
        try {
          const res = await apiClient.getAffiliateRecommendations({ destinationCode: destCode });
          if (res.disclosureNotice && !cancelled) {
            setTripPartnerDisclosure(res.disclosureNotice);
          }
          return (res.recommendations ?? res.offers ?? []).map((offer) => ({
            destinationCode: destCode,
            offer,
          }));
        } catch {
          return [];
        }
      })
    ).then((nested) => {
      if (cancelled) return;
      const flat = nested.flat();
      setTripPartnerOffersByTripId((prev) => ({
        ...prev,
        [expandedTripId]: flat,
      }));
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, expandedTripId, trips, apiClient]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const session = await apiClient.registerAccount({
        email: emailInput.trim(),
        password: passwordInput,
        displayName: displayNameInput.trim() || null,
        preferredCurrency: currencyInput,
      });
      setSession(session);
      syncPrefsFromUser(session.user);
      setPasswordInput('');
      setAuthNotice('Account created. A verification link has been issued if email delivery is enabled.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const session = await apiClient.loginAccount({
        email: emailInput.trim(),
        password: passwordInput,
      });
      setSession(session);
      syncPrefsFromUser(session.user);
      setPasswordInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid email or password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const fb = await signInWithGooglePopup();
      const me = await apiClient.getAccountMe(fb.idToken);
      setSession({
        token: fb.idToken,
        user: me.user,
        entitlements: me.entitlements,
      });
      syncPrefsFromUser(me.user);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In did not complete.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRequestVerification = async () => {
    const targetEmail = (user?.email ?? emailInput).trim();
    if (!targetEmail) {
      setAuthError('Enter your account email address first.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await apiClient.requestEmailVerification(targetEmail);
      setAuthNotice(res.message);
      setWorkspaceNotice(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification request failed.';
      setAuthError(msg);
      setWorkspaceError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await apiClient.confirmEmailVerification(verificationTokenInput.trim());
      setVerificationTokenInput('');
      setAuthNotice(`Email ${res.user.email} verified. You can now sign in.`);
      if (user && res.user.userId === user.userId) {
        updateUser(res.user);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Verification token invalid or expired.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRequestPasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await apiClient.requestPasswordRecovery(emailInput.trim());
      setAuthNotice(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to submit recovery request.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await apiClient.confirmPasswordReset(recoveryTokenInput.trim(), newPasswordInput);
      setRecoveryTokenInput('');
      setNewPasswordInput('');
      setAuthNotice('Password updated and previous sessions revoked. Sign in with your new password.');
      setAuthMode('login');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      await apiClient.logoutAccount(token).catch(() => {});
      await signOutFirebaseSession();
    } finally {
      setSession(null);
      setTravellers([]);
      setTrips([]);
      setActionBusy(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const res = await apiClient.updateAccountMe(token, {
        displayName: prefDisplayName.trim() || null,
        preferredCurrency: prefCurrency,
        defaultPassportCode: prefDefaultPassport || null,
        defaultResidenceCode: prefDefaultResidence || null,
      });
      updateUser(res.user);
      syncPrefsFromUser(res.user);
      setWorkspaceNotice('Account preferences saved.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to save preferences.');
    } finally {
      setActionBusy(false);
    }
  };

  const resetTravellerForm = () => {
    setEditingProfileId(null);
    setTravLabel('');
    setTravRelationship('self');
    setTravCitizenship(currentMapProfile.citizenshipIso2 ?? user?.defaultPassportCode ?? '');
    setTravResidence(currentMapProfile.residenceIso2 ?? user?.defaultResidenceCode ?? '');
    setTravCurrency(user?.preferredCurrency ?? 'USD');
    setTravIsPrimary(false);
    setTravDefaultStayDays('');
    setTravNotes('');
  };

  const populateTravellerFromMap = () => {
    setEditingProfileId(null);
    setTravLabel(
      currentMapProfile.citizenshipIso2
        ? `${countryNameByCode.get(currentMapProfile.citizenshipIso2) ?? currentMapProfile.citizenshipIso2} Traveller`
        : 'Map Traveller'
    );
    setTravRelationship('self');
    setTravCitizenship(currentMapProfile.citizenshipIso2 ?? '');
    setTravResidence(currentMapProfile.residenceIso2 ?? '');
    setTravCurrency(user?.preferredCurrency ?? 'USD');
    setTravDefaultStayDays(
      currentMapProfile.plannedStayDays ? String(currentMapProfile.plannedStayDays) : ''
    );
  };

  const startEditTraveller = (profile: TravellerProfileRecord) => {
    setEditingProfileId(profile.profileId);
    setTravLabel(profile.label);
    setTravRelationship(profile.relationship);
    setTravCitizenship(profile.citizenshipCode);
    setTravResidence(profile.residenceCode ?? '');
    setTravCurrency(profile.preferredCurrency);
    setTravIsPrimary(profile.isPrimary);
    setTravDefaultStayDays(
      profile.defaultPreferences?.defaultStayDays
        ? String(profile.defaultPreferences.defaultStayDays)
        : ''
    );
    setTravNotes(profile.defaultPreferences?.notes ?? '');
  };

  const handleSaveTraveller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const stayParsed = travDefaultStayDays.trim()
        ? Number.parseInt(travDefaultStayDays.trim(), 10)
        : null;
      const res = await apiClient.saveTraveller(token, {
        profileId: editingProfileId ?? undefined,
        label: travLabel.trim(),
        relationship: travRelationship,
        citizenshipCode: travCitizenship,
        residenceCode: travResidence || null,
        passportValidity:
          !editingProfileId && currentMapProfile.citizenshipIso2 === travCitizenship
            ? (currentMapProfile.passportValidity ?? null)
            : undefined,
        residencePermit:
          !editingProfileId && currentMapProfile.residenceIso2 === travResidence
            ? (currentMapProfile.residencePermit ?? null)
            : undefined,
        additionalDocuments: !editingProfileId ? (currentMapProfile.additionalDocuments ?? []) : undefined,
        purposeOfTravel: currentMapProfile.purposeOfTravel ?? 'short_term_tourism_visitor',
        preferredCurrency: travCurrency,
        isPrimary: travIsPrimary,
        defaultPreferences: {
          defaultStayDays: Number.isFinite(stayParsed) ? stayParsed : null,
          notes: travNotes.trim() || null,
        },
      });
      await loadWorkspaceData(token);
      resetTravellerForm();
      setWorkspaceNotice(`Traveller profile "${res.profile.label}" saved.`);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to save traveller profile.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteTraveller = async (profileId: string) => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      await apiClient.deleteTraveller(token, profileId);
      await loadWorkspaceData(token);
      if (editingProfileId === profileId) {
        resetTravellerForm();
      }
      setWorkspaceNotice('Traveller profile removed.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to delete traveller profile.');
    } finally {
      setActionBusy(false);
    }
  };

  const resetTripForm = () => {
    setEditingTripId(null);
    setTripTitle('');
    setTripOriginCode('');
    setTripPassportCode(
      currentMapProfile.citizenshipIso2 ??
        user?.defaultPassportCode ??
        travellers.find((t) => t.isPrimary)?.citizenshipCode ??
        ''
    );
    setTripResidenceCode(currentMapProfile.residenceIso2 ?? user?.defaultResidenceCode ?? '');
    setTripDestinationInput('');
    setTripDestinationCodes(selectedMapDestinationCode ? [selectedMapDestinationCode] : []);
    setTripTravellerIds([]);
    setTripDepartureDate('');
    setTripReturnDate('');
    setTripPlannedStayDays('');
    setTripNotes('');
  };

  const startEditTrip = (trip: SavedTripRecord) => {
    setEditingTripId(trip.tripId);
    setTripTitle(trip.title);
    setTripOriginCode(trip.originCode ?? '');
    setTripPassportCode(trip.passportCode);
    setTripResidenceCode(trip.residenceCode ?? '');
    setTripDestinationCodes(trip.destinationCodes);
    setTripTravellerIds(trip.travellerProfileIds ?? []);
    setTripDepartureDate(trip.departureDate ?? '');
    setTripReturnDate(trip.returnDate ?? '');
    setTripPlannedStayDays(trip.plannedStayDays ? String(trip.plannedStayDays) : '');
    setTripNotes(trip.notes ?? '');
  };

  const handleAddTripDestination = (code: string) => {
    if (!code) return;
    const normalized = code.trim().toUpperCase();
    setTripDestinationCodes((prev) =>
      prev.includes(normalized) ? prev : [...prev, normalized]
    );
    setTripDestinationInput('');
  };

  const handleSaveTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (tripDestinationCodes.length === 0) {
      setWorkspaceError('Select at least one destination country for the trip.');
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const stayParsed = tripPlannedStayDays.trim()
        ? Number.parseInt(tripPlannedStayDays.trim(), 10)
        : null;
      if (editingTripId) {
        const res = await apiClient.updateTrip(token, editingTripId, {
          title: tripTitle.trim(),
          originCode: tripOriginCode || null,
          passportCode: tripPassportCode,
          residenceCode: tripResidenceCode || null,
          destinationCodes: tripDestinationCodes,
          travellerProfileIds: tripTravellerIds,
          departureDate: tripDepartureDate || null,
          returnDate: tripReturnDate || null,
          plannedStayDays: Number.isFinite(stayParsed) ? stayParsed : null,
          notes: tripNotes.trim() || null,
        });
        setExpandedTripId(res.trip.tripId);
        setWorkspaceNotice(`Trip "${res.trip.title}" updated.`);
      } else {
        const res = await apiClient.createTrip(token, {
          title: tripTitle.trim(),
          originCode: tripOriginCode || null,
          passportCode: tripPassportCode,
          residenceCode: tripResidenceCode || null,
          destinationCodes: tripDestinationCodes,
          travellerProfileIds: tripTravellerIds,
          departureDate: tripDepartureDate || null,
          returnDate: tripReturnDate || null,
          plannedStayDays: Number.isFinite(stayParsed) ? stayParsed : null,
          notes: tripNotes.trim() || null,
          evaluateInitial: true,
        });
        setExpandedTripId(res.trip.tripId);
        setWorkspaceNotice(`Trip "${res.trip.title}" saved with live eligibility snapshot.`);
      }
      await loadWorkspaceData(token);
      resetTripForm();
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to save trip.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecheckTrip = async (tripId: string) => {
    if (!token) return;
    setRecheckBusyId(tripId);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const recheck = await apiClient.recheckTrip(token, tripId);
      setTrips((prev) => prev.map((t) => (t.tripId === tripId ? recheck.trip : t)));
      setChangesByTripId((prev) => ({ ...prev, [tripId]: recheck.changesDetected }));
      setExpandedTripId(tripId);
      setWorkspaceNotice(
        recheck.changesDetected.length > 0
          ? `Eligibility rechecked: ${recheck.changesDetected.length} change(s) detected against saved baseline.`
          : 'Eligibility rechecked: all traveller results match your previous snapshot.'
      );
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Eligibility recheck failed.');
    } finally {
      setRecheckBusyId(null);
    }
  };

  const handleDeleteTrip = async (tripId: string) => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      await apiClient.deleteTrip(token, tripId);
      setTrips((prev) => prev.filter((t) => t.tripId !== tripId));
      if (editingTripId === tripId) {
        resetTripForm();
      }
      setWorkspaceNotice('Saved trip deleted.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to delete trip.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleTripStatus = async (trip: SavedTripRecord) => {
    if (!token) return;
    const nextStatus = trip.tripStatus === 'cancelled' ? 'active' : 'cancelled';
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const res = await apiClient.updateTrip(token, trip.tripId, {
        tripStatus: nextStatus,
      });
      setTrips((prev) => prev.map((t) => (t.tripId === trip.tripId ? res.trip : t)));
      setWorkspaceNotice(
        nextStatus === 'cancelled'
          ? `Trip "${trip.title}" marked cancelled (upcoming reminders paused).`
          : `Trip "${trip.title}" reactivated.`
      );
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to update trip status.');
    } finally {
      setActionBusy(false);
    }
  };

  const parseDaysInput = (raw: string, fallback: number[]): number[] => {
    const parsed = raw
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 730);
    return parsed.length > 0 ? Array.from(new Set(parsed)).sort((a, b) => b - a) : fallback;
  };

  const handleMarkNotificationRead = async (notificationId: string, isRead: boolean) => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      await apiClient.markNotificationRead(token, notificationId, isRead);
      await loadNotificationWorkspace(token);
      onNotificationsChanged?.();
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to update notification.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const res = await apiClient.markAllNotificationsRead(token);
      setWorkspaceNotice(
        res.updatedCount > 0
          ? `Marked ${res.updatedCount} notification(s) as read.`
          : 'All notifications are already read.'
      );
      await loadNotificationWorkspace(token);
      onNotificationsChanged?.();
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to mark notifications read.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteNotification = async (notificationId: string) => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      await apiClient.deleteNotification(token, notificationId);
      await loadNotificationWorkspace(token);
      onNotificationsChanged?.();
      setWorkspaceNotice('Notification removed.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to delete notification.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveNotificationPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const res = await apiClient.updateNotificationPreferences(token, {
        inAppEnabled: prefInAppEnabled,
        emailEnabled: prefEmailEnabled,
        ruleChangeAlertsEnabled: prefRuleChangeAlerts,
        savedTripAlertsEnabled: prefSavedTripAlerts,
        tripRemindersEnabled: prefTripReminders,
        passportExpiryRemindersEnabled: prefPassportExpiryReminders,
        visaExpiryRemindersEnabled: prefVisaExpiryReminders,
        tripReminderDays: parseDaysInput(prefTripReminderDaysInput, [30, 14, 7, 3, 1]),
        expiryReminderDays: parseDaysInput(prefExpiryReminderDaysInput, [180, 90, 60, 30]),
        timezone: prefTimezone.trim() || 'UTC',
        quietHoursEnabled: prefQuietHoursEnabled,
        quietHoursStart: prefQuietHoursEnabled ? prefQuietHoursStart : null,
        quietHoursEnd: prefQuietHoursEnabled ? prefQuietHoursEnd : null,
      });
      syncNotificationPrefsInputs(res.preferences);
      setWorkspaceNotice('Notification preferences saved.');
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to save notification preferences.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleUnsubscribeEmail = async () => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const res = await apiClient.unsubscribeEmailNotifications({ token });
      syncNotificationPrefsInputs(res.preferences);
      setWorkspaceNotice('Email notifications unsubscribed. In-app alerts remain active if enabled.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to unsubscribe.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveExpiryReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const res = await apiClient.saveExpiryReminder(token, {
        documentKind: expiryKind,
        label: expiryLabel.trim(),
        countryCode: expiryCountryCode || null,
        expiryDate: expiryDateInput,
        profileId: expiryProfileId || null,
        reminderDays: parseDaysInput(expiryReminderDaysInput, [180, 90, 60, 30]),
        notes: expiryNotes.trim() || null,
      });
      setExpiryReminders((prev) => [...prev, res.reminder]);
      setExpiryLabel('');
      setExpiryCountryCode('');
      setExpiryDateInput('');
      setExpiryProfileId('');
      setExpiryNotes('');
      setWorkspaceNotice(`Voluntary ${res.reminder.documentKind} expiry reminder saved.`);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to save expiry reminder.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteExpiryReminder = async (expiryId: string) => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      await apiClient.deleteExpiryReminder(token, expiryId);
      setExpiryReminders((prev) => prev.filter((r) => r.expiryId !== expiryId));
      setWorkspaceNotice('Expiry reminder deleted.');
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to delete expiry reminder.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleExportUserData = async () => {
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      const exported = await apiClient.exportAccountData(token);
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blob = new Blob([JSON.stringify(exported, null, 2)], {
          type: 'application/json',
        });
        const downloadUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = downloadUrl;
        anchor.download = `visaguide-account-export-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(downloadUrl);
      }
      setWorkspaceNotice('Personal data export generated.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to export account data.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setWorkspaceNotice(null);
    try {
      await apiClient.deleteAccount(token, deleteConfirmEmail.trim());
      await signOutFirebaseSession();
      setSession(null);
      setTravellers([]);
      setTrips([]);
      setDeleteConfirmEmail('');
      setAuthNotice('Your account, traveller profiles, and saved trips have been deleted.');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Account deletion failed.');
    } finally {
      setActionBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Visaguide user account, traveller profiles, and saved trips"
    >
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Bar */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800">
              <Plane className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                {user ? 'Visaguide Account & Trip Workspace' : 'Sign in to Visaguide'}
              </h2>
              <p className="text-xs text-slate-500">
                {user
                  ? `${user.email} · ${entitlements?.effectivePlanCode?.replace('_', ' ') ?? 'free'} plan`
                  : 'Save personal or family traveller profiles and recheck trip visa eligibility.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={actionBusy}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account workspace"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Unauthenticated Sign-In / Registration / Recovery Flow */}
        {!token || !user ? (
          <div className="overflow-y-auto p-6">
            <div className="mx-auto max-w-md space-y-5">
              <div
                role="tablist"
                aria-label="Account authentication mode"
                className="grid grid-cols-3 rounded-lg border border-slate-200 bg-slate-50 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'login'}
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    authMode === 'login'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'register'}
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    authMode === 'register'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'recovery'}
                  onClick={() => {
                    setAuthMode('recovery');
                    setAuthError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    authMode === 'recovery'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Verify / Reset
                </button>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              {authNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{authNotice}</span>
                </div>
              )}

              {authMode === 'login' && (
                <form onSubmit={(e) => void handleLogin(e)} className="space-y-3.5">
                  <div>
                    <label htmlFor="vg-login-email" className="block text-xs font-medium text-slate-700">
                      Email address
                    </label>
                    <input
                      id="vg-login-email"
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="traveller@example.com"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="vg-login-password" className="block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <input
                      id="vg-login-password"
                      type="password"
                      required
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Enter your password"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {authBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Sign in
                  </button>

                  {isFirebaseAuthConfigured() && (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                    >
                      Continue with Google
                    </button>
                  )}
                </form>
              )}

              {authMode === 'register' && (
                <form onSubmit={(e) => void handleRegister(e)} className="space-y-3.5">
                  <div>
                    <label htmlFor="vg-reg-name" className="block text-xs font-medium text-slate-700">
                      Display name (optional)
                    </label>
                    <input
                      id="vg-reg-name"
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      placeholder="Alex Mercer"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="vg-reg-email" className="block text-xs font-medium text-slate-700">
                      Email address
                    </label>
                    <input
                      id="vg-reg-email"
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="traveller@example.com"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="vg-reg-password" className="block text-xs font-medium text-slate-700">
                      Password (minimum 10 characters)
                    </label>
                    <input
                      id="vg-reg-password"
                      type="password"
                      required
                      minLength={10}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="At least 10 characters"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="vg-reg-currency" className="block text-xs font-medium text-slate-700">
                      Preferred currency
                    </label>
                    <select
                      id="vg-reg-currency"
                      value={currencyInput}
                      onChange={(e) => setCurrencyInput(e.target.value)}
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      {SUPPORTED_CURRENCIES.map((cur) => (
                        <option key={cur} value={cur}>
                          {cur}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Visaguide stores only country preferences and travel planning metadata — never passport numbers, document scans, national IDs, or birthdates.
                  </p>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {authBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Create account
                  </button>
                </form>
              )}

              {authMode === 'recovery' && (
                <div className="space-y-5">
                  <form onSubmit={(e) => void handleRequestPasswordRecovery(e)} className="space-y-2.5 border-b border-slate-200 pb-4">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Request password reset or verification
                    </h3>
                    <input
                      type="email"
                      required
                      aria-label="Recovery email address"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="traveller@example.com"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        Send reset link
                      </button>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleRequestVerification()}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        Resend verification
                      </button>
                    </div>
                  </form>

                  <form onSubmit={(e) => void handleConfirmPasswordReset(e)} className="space-y-2.5 border-b border-slate-200 pb-4">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Confirm password reset token
                    </h3>
                    <input
                      type="text"
                      required
                      aria-label="Password reset token"
                      value={recoveryTokenInput}
                      onChange={(e) => setRecoveryTokenInput(e.target.value)}
                      placeholder="Paste reset token"
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={10}
                      aria-label="New password"
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="New password (10+ characters)"
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Update password
                    </button>
                  </form>

                  <form onSubmit={(e) => void handleConfirmVerification(e)} className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Confirm email verification token
                    </h3>
                    <input
                      type="text"
                      required
                      aria-label="Email verification token"
                      value={verificationTokenInput}
                      onChange={(e) => setVerificationTokenInput(e.target.value)}
                      placeholder="Paste verification token"
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Verify email
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Authenticated Workspace */
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Left Navigation Rail */}
            <nav
              aria-label="Account workspace sections"
              className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 p-2 md:w-56 md:flex-col md:border-r md:border-b-0 md:p-3"
            >
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                  activeTab === 'account'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <UserCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                Account & Preferences
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('travellers')}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                  activeTab === 'travellers'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Travellers & Family
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {travellers.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('trips')}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                  activeTab === 'trips'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Saved Trips
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {trips.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                  activeTab === 'notifications'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Notifications & Alerts
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {unreadNotificationsCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('privacy')}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                  activeTab === 'privacy'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-200/60'
                }`}
              >
                <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                Privacy & Deletion
              </button>
            </nav>

            {/* Workspace Content */}
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {workspaceError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <span>{workspaceError}</span>
                </div>
              )}

              {workspaceNotice && (
                <div
                  role="status"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{workspaceNotice}</span>
                </div>
              )}

              {loadingWorkspace && (
                <div className="mb-4 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Syncing account records...
                </div>
              )}

              {/* TAB 1: Account & Preferences */}
              {activeTab === 'account' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-950">
                        Account Status & Defaults
                      </h3>
                      <p className="text-xs text-slate-500">
                        {user.email} · {user.emailVerified ? 'Email verified' : 'Email verification pending'}
                      </p>
                    </div>
                    {!user.emailVerified && (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleRequestVerification()}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                      >
                        Send verification email
                      </button>
                    )}
                  </div>

                  <form onSubmit={(e) => void handleSavePreferences(e)} className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="vg-pref-name" className="block text-xs font-medium text-slate-700">
                        Display name
                      </label>
                      <input
                        id="vg-pref-name"
                        type="text"
                        value={prefDisplayName}
                        onChange={(e) => setPrefDisplayName(e.target.value)}
                        placeholder="Your name"
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="vg-pref-currency" className="block text-xs font-medium text-slate-700">
                        Preferred currency
                      </label>
                      <select
                        id="vg-pref-currency"
                        value={prefCurrency}
                        onChange={(e) => setPrefCurrency(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      >
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur} value={cur}>
                            {cur}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="vg-pref-passport" className="block text-xs font-medium text-slate-700">
                        Default passport nationality
                      </label>
                      <select
                        id="vg-pref-passport"
                        value={prefDefaultPassport}
                        onChange={(e) => setPrefDefaultPassport(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      >
                        <option value="">None selected</option>
                        {selectablePassports.map((c) => (
                          <option key={c.countryCode} value={c.countryCode}>
                            {c.name} ({c.countryCode})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="vg-pref-residence" className="block text-xs font-medium text-slate-700">
                        Default country of residence
                      </label>
                      <select
                        id="vg-pref-residence"
                        value={prefDefaultResidence}
                        onChange={(e) => setPrefDefaultResidence(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      >
                        <option value="">None selected</option>
                        {destinationCountries.map((c) => (
                          <option key={c.countryCode} value={c.countryCode}>
                            {c.name} ({c.countryCode})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-3 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        Save Preferences
                      </button>
                      {entitlements && (
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          Limits: {travellers.length}/{entitlements.entitlements.maxSavedProfiles} profiles ·{' '}
                          {trips.length}/{entitlements.entitlements.maxSavedTrips} trips
                        </span>
                      )}
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 2: Personal & Family Traveller Profiles */}
              {activeTab === 'travellers' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-950">
                        Personal & Family Traveller Profiles
                      </h3>
                      <p className="text-xs text-slate-500">
                        Save passports and residences for yourself or family members to evaluate each traveller independently.
                      </p>
                    </div>
                    {currentMapProfile.citizenshipIso2 && (
                      <button
                        type="button"
                        onClick={populateTravellerFromMap}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        Use Current Map Profile
                      </button>
                    )}
                  </div>

                  {/* Existing Traveller Profiles List */}
                  {travellers.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
                      No saved traveller profiles yet. Add your primary or family traveller profile below.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {travellers.map((profile) => (
                        <li
                          key={profile.profileId}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-slate-950">
                                {profile.label}
                              </span>
                              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600">
                                {RELATIONSHIP_LABELS[profile.relationship]}
                              </span>
                              {profile.isPrimary && (
                                <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">
                                  Primary
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-600">
                              Passport:{' '}
                              <span className="font-medium text-slate-900">
                                {countryNameByCode.get(profile.citizenshipCode) ?? profile.citizenshipCode}
                              </span>{' '}
                              <span className="font-mono text-[11px] text-slate-500">
                                ({profile.citizenshipCode})
                              </span>
                              {profile.residenceCode && (
                                <>
                                  {' · '}Residence:{' '}
                                  <span className="font-medium text-slate-900">
                                    {countryNameByCode.get(profile.residenceCode) ?? profile.residenceCode}
                                  </span>
                                </>
                              )}
                              {' · '}Currency: <span className="font-mono">{profile.preferredCurrency}</span>
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {onApplyTravellerToMap && (
                              <button
                                type="button"
                                onClick={() => {
                                  onApplyTravellerToMap(profile);
                                  onClose();
                                }}
                                className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                              >
                                Load on Map
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Edit ${profile.label}`}
                              onClick={() => startEditTraveller(profile)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${profile.label}`}
                              disabled={actionBusy}
                              onClick={() => void handleDeleteTraveller(profile.profileId)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Add / Edit Traveller Form */}
                  <form
                    onSubmit={(e) => void handleSaveTraveller(e)}
                    className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-slate-900">
                        {editingProfileId ? 'Edit Traveller Profile' : 'Add Traveller Profile'}
                      </h4>
                      {editingProfileId && (
                        <button
                          type="button"
                          onClick={resetTravellerForm}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          Cancel edit
                        </button>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="vg-trav-label" className="block text-xs font-medium text-slate-700">
                          Traveller label
                        </label>
                        <input
                          id="vg-trav-label"
                          type="text"
                          required
                          value={travLabel}
                          onChange={(e) => setTravLabel(e.target.value)}
                          placeholder="e.g. Me (UK Passport) or Spouse"
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="vg-trav-rel" className="block text-xs font-medium text-slate-700">
                          Relationship
                        </label>
                        <select
                          id="vg-trav-rel"
                          value={travRelationship}
                          onChange={(e) => setTravRelationship(e.target.value as TravellerRelationship)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="self">Personal (Self)</option>
                          <option value="spouse">Spouse / Partner</option>
                          <option value="child">Child / Dependent</option>
                          <option value="other">Family / Other</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trav-passport" className="block text-xs font-medium text-slate-700">
                          Passport nationality
                        </label>
                        <select
                          id="vg-trav-passport"
                          required
                          value={travCitizenship}
                          onChange={(e) => setTravCitizenship(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">Select passport country</option>
                          {selectablePassports.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.name} ({c.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trav-residence" className="block text-xs font-medium text-slate-700">
                          Country of residence (optional)
                        </label>
                        <select
                          id="vg-trav-residence"
                          value={travResidence}
                          onChange={(e) => setTravResidence(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">Same / None</option>
                          {destinationCountries.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.name} ({c.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trav-currency" className="block text-xs font-medium text-slate-700">
                          Preferred currency
                        </label>
                        <select
                          id="vg-trav-currency"
                          value={travCurrency}
                          onChange={(e) => setTravCurrency(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {SUPPORTED_CURRENCIES.map((cur) => (
                            <option key={cur} value={cur}>
                              {cur}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trav-stay" className="block text-xs font-medium text-slate-700">
                          Typical trip stay days (optional)
                        </label>
                        <input
                          id="vg-trav-stay"
                          type="number"
                          min={1}
                          max={365}
                          value={travDefaultStayDays}
                          onChange={(e) => setTravDefaultStayDays(e.target.value)}
                          placeholder="e.g. 14"
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="vg-trav-notes" className="block text-xs font-medium text-slate-700">
                        Non-sensitive notes (optional)
                      </label>
                      <input
                        id="vg-trav-notes"
                        type="text"
                        maxLength={500}
                        value={travNotes}
                        onChange={(e) => setTravNotes(e.target.value)}
                        placeholder="Do not enter passport numbers, IDs, or birthdates"
                        className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={travIsPrimary}
                          onChange={(e) => setTravIsPrimary(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        Set as primary traveller profile
                      </label>
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {editingProfileId ? 'Update Traveller' : 'Save Traveller'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 3: Saved Trips & Live Eligibility Recheck */}
              {activeTab === 'trips' && (
                <div className="space-y-6">
                  <div className="border-b border-slate-200 pb-3">
                    <h3 className="text-sm font-semibold text-slate-950">
                      Saved Trips & Live Eligibility Monitoring
                    </h3>
                    <p className="text-xs text-slate-500">
                      Trips sort chronologically by departure date and re-evaluate every attached traveller independently against Visaguide’s live rules.
                    </p>
                  </div>

                  {/* Saved Trips List */}
                  {trips.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
                      No saved trips yet. Create a trip plan below to track destinations and recheck eligibility anytime.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {trips.map((trip) => {
                        const isExpanded = expandedTripId === trip.tripId;
                        const changes = changesByTripId[trip.tripId] ?? [];
                        const snapshot = trip.savedEligibilitySnapshot ?? null;
                        return (
                          <div
                            key={trip.tripId}
                            className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                              <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-sm font-semibold text-slate-950">
                                      {trip.title}
                                    </h4>
                                    {trip.tripStatus === 'cancelled' && (
                                      <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                        Cancelled
                                      </span>
                                    )}
                                    <span className="font-mono text-xs text-slate-500">
                                      {trip.originCode ? `${trip.originCode} → ` : ''}
                                      {trip.destinationCodes.join(', ')}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                                    {trip.departureDate
                                      ? `${trip.departureDate}${trip.returnDate ? ` to ${trip.returnDate}` : ''}`
                                      : 'Flexible dates'}
                                    {trip.plannedStayDays ? ` · ${trip.plannedStayDays}d stay` : ''}
                                    {trip.lastDatasetVersion
                                      ? ` · Dataset ${trip.lastDatasetVersion}`
                                      : ''}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={recheckBusyId === trip.tripId}
                                    onClick={() => void handleRecheckTrip(trip.tripId)}
                                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                                  >
                                    <RefreshCw
                                      className={`h-3.5 w-3.5 ${recheckBusyId === trip.tripId ? 'animate-spin' : ''}`}
                                      aria-hidden="true"
                                    />
                                    Recheck Eligibility
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedTripId(isExpanded ? null : trip.tripId)
                                    }
                                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    {isExpanded ? 'Hide Matrix' : 'View Results'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusy}
                                    onClick={() => void handleToggleTripStatus(trip)}
                                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {trip.tripStatus === 'cancelled' ? 'Reactivate' : 'Cancel Trip'}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Edit ${trip.title}`}
                                    onClick={() => startEditTrip(trip)}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Delete ${trip.title}`}
                                    disabled={actionBusy}
                                    onClick={() => void handleDeleteTrip(trip.tripId)}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>

                            {isExpanded && (
                              <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3 space-y-3">
                                {changes.length > 0 && (
                                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                                    <strong>Changes detected since prior snapshot:</strong>
                                    <ul className="mt-1 space-y-1">
                                      {changes.map((chg, idx) => (
                                        <li key={`${chg.profileId}-${chg.destinationCode}-${idx}`}>
                                          {chg.travellerLabel} → {chg.destinationCode}:{' '}
                                          <span className="font-mono">
                                            {chg.previousCategory ?? 'none'} → {chg.currentCategory}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}

                                {!snapshot ? (
                                  <p className="text-xs text-slate-500">
                                    No saved eligibility snapshot yet. Click &ldquo;Recheck Eligibility&rdquo; to evaluate.
                                  </p>
                                ) : (
                                  <div className="space-y-3">
                                    {snapshot.byTraveller.map((trav) => (
                                      <div
                                        key={trav.profileId}
                                        className="rounded-lg border border-slate-200 bg-white p-3"
                                      >
                                        <div className="mb-2 flex items-center justify-between text-xs">
                                          <span className="font-semibold text-slate-900">
                                            {trav.label}{' '}
                                            <span className="font-mono font-normal text-slate-500">
                                              ({trav.citizenshipCode}
                                              {trav.residenceCode ? ` · res ${trav.residenceCode}` : ''})
                                            </span>
                                          </span>
                                          <span className="font-mono text-[11px] text-slate-400">
                                            Checked {snapshot.evaluatedAt.slice(0, 10)}
                                          </span>
                                        </div>
                                        <div className="divide-y divide-slate-100">
                                          {trav.results.map((dest) => {
                                            const badge = formatCategoryBadge(dest.category);
                                            return (
                                              <div
                                                key={`${trav.profileId}-${dest.destinationCode}`}
                                                className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs"
                                              >
                                                <div>
                                                  <div className="flex items-center gap-2">
                                                    <span className="font-medium text-slate-900">
                                                      {countryNameByCode.get(dest.destinationCode) ??
                                                        dest.destinationCode}{' '}
                                                      ({dest.destinationCode})
                                                    </span>
                                                    <span
                                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-white"
                                                      style={{ backgroundColor: badge.color }}
                                                    >
                                                      {badge.symbol} {badge.label}
                                                    </span>
                                                    {dest.maxStayDays !== null && (
                                                      <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                                        Max {dest.maxStayDays}d
                                                      </span>
                                                    )}
                                                  </div>
                                                  {dest.category === 'unknown' && dest.unknownExplanation && (
                                                    <p className="mt-1 text-[11px] text-slate-600">
                                                      {dest.unknownExplanation}
                                                    </p>
                                                  )}
                                                  {dest.qualifyingDocumentLabel && (
                                                    <p className="mt-1 text-[11px] text-slate-600">
                                                      Qualifying benefit: {dest.qualifyingDocumentLabel}
                                                    </p>
                                                  )}
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                  {dest.sources
                                                    .filter((s) => s.url.startsWith('https://'))
                                                    .slice(0, 2)
                                                    .map((src) => (
                                                      <a
                                                        key={src.sourceId}
                                                        href={src.url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline"
                                                      >
                                                        {src.sourceName}
                                                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                                      </a>
                                                    ))}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    ))}
                                    </div>
                                  )}

                                  {/* Optional Travel Partner Services for this Saved Trip */}
                                  <section
                                    aria-label={`Optional travel partner services for ${trip.title}`}
                                    className="space-y-2 border-t border-slate-200 pt-3"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h5 className="text-xs font-semibold text-slate-800">
                                        Optional Travel Preparation &amp; Partner Services
                                      </h5>
                                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                                        <input
                                          type="checkbox"
                                          checked={tripPartnerConsentGranted}
                                          onChange={(e) =>
                                            setTripPartnerConsentGranted(e.target.checked)
                                          }
                                          className="h-3.5 w-3.5 rounded border-slate-300"
                                        />
                                        Allow anonymous referral attribution
                                      </label>
                                    </div>
                                    <p className="text-[11px] leading-relaxed text-slate-500">
                                      {tripPartnerDisclosure}
                                    </p>

                                    {(() => {
                                      const tripOffers =
                                        tripPartnerOffersByTripId[trip.tripId] ?? [];
                                      if (tripOffers.length === 0) {
                                        return (
                                          <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                                            No active travel partner offers are configured for these trip destinations yet.
                                          </p>
                                        );
                                      }
                                      return (
                                        <div className="grid gap-2 sm:grid-cols-2">
                                          {tripOffers.map(({ destinationCode, offer }, idx) => {
                                            const targetId = offer.linkId || offer.partnerId;
                                            const basePath =
                                              offer.redirectPath ??
                                              `/api/affiliate/redirect/${encodeURIComponent(targetId)}`;
                                            const firstTravCategory =
                                              snapshot?.byTraveller[0]?.results.find(
                                                (r) => r.destinationCode === destinationCode
                                              )?.category ?? 'unknown';
                                            const query = new URLSearchParams({
                                              destinationCode,
                                              eligibilityCategorySnapshot: firstTravCategory,
                                              referrerSurface: 'saved_trips',
                                              consentGranted: tripPartnerConsentGranted
                                                ? 'true'
                                                : 'false',
                                            });
                                            const redirectHref =
                                              typeof apiClient?.buildUrl === 'function'
                                                ? apiClient.buildUrl(
                                                    `${basePath}?${query.toString()}`
                                                  )
                                                : `${basePath}?${query.toString()}`;
                                            return (
                                              <div
                                                key={`${destinationCode}-${offer.partnerId}-${offer.linkId ?? idx}`}
                                                className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                                              >
                                                <div>
                                                  <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                      <div className="font-semibold text-slate-900">
                                                        {offer.partnerName}
                                                      </div>
                                                      <div className="text-[11px] text-slate-500">
                                                        {countryNameByCode.get(destinationCode) ??
                                                          destinationCode}{' '}
                                                        ·{' '}
                                                        {AFFILIATE_CATEGORY_LABELS[
                                                          offer.productCategory
                                                        ] ?? offer.productCategory}
                                                        {offer.isTestPartner
                                                          ? ' · Test Partner'
                                                          : ''}
                                                      </div>
                                                    </div>
                                                    <a
                                                      href={redirectHref}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                                                    >
                                                      Open
                                                      <ExternalLink
                                                        className="h-3 w-3"
                                                        aria-hidden="true"
                                                      />
                                                    </a>
                                                  </div>
                                                  <p className="mt-1 text-[11px] text-slate-500">
                                                    {offer.disclosureText}
                                                  </p>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      );
                                    })()}
                                  </section>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                  {/* Create / Edit Saved Trip Form */}
                  <form
                    onSubmit={(e) => void handleSaveTrip(e)}
                    className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-slate-900">
                        {editingTripId ? 'Edit Saved Trip' : 'Create Saved Trip'}
                      </h4>
                      {editingTripId && (
                        <button
                          type="button"
                          onClick={resetTripForm}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          Cancel edit
                        </button>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="vg-trip-title" className="block text-xs font-medium text-slate-700">
                          Trip title
                        </label>
                        <input
                          id="vg-trip-title"
                          type="text"
                          required
                          value={tripTitle}
                          onChange={(e) => setTripTitle(e.target.value)}
                          placeholder="e.g. Autumn Japan & Singapore"
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="vg-trip-origin" className="block text-xs font-medium text-slate-700">
                          Origin country (optional)
                        </label>
                        <select
                          id="vg-trip-origin"
                          value={tripOriginCode}
                          onChange={(e) => setTripOriginCode(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">Not specified</option>
                          {destinationCountries.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.name} ({c.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trip-passport" className="block text-xs font-medium text-slate-700">
                          Default passport (if no family profiles attached)
                        </label>
                        <select
                          id="vg-trip-passport"
                          required
                          value={tripPassportCode}
                          onChange={(e) => setTripPassportCode(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">Select passport country</option>
                          {selectablePassports.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.name} ({c.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trip-dest-select" className="block text-xs font-medium text-slate-700">
                          Add destination country
                        </label>
                        <select
                          id="vg-trip-dest-select"
                          value={tripDestinationInput}
                          onChange={(e) => handleAddTripDestination(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">Select destination to add...</option>
                          {destinationCountries.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.name} ({c.countryCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="vg-trip-dep" className="block text-xs font-medium text-slate-700">
                          Departure date (optional)
                        </label>
                        <input
                          id="vg-trip-dep"
                          type="date"
                          value={tripDepartureDate}
                          onChange={(e) => setTripDepartureDate(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="vg-trip-ret" className="block text-xs font-medium text-slate-700">
                          Return date (optional)
                        </label>
                        <input
                          id="vg-trip-ret"
                          type="date"
                          value={tripReturnDate}
                          onChange={(e) => setTripReturnDate(e.target.value)}
                          className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Selected Destinations */}
                    <div>
                      <span className="block text-xs font-medium text-slate-700">
                        Selected destinations ({tripDestinationCodes.length})
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {tripDestinationCodes.map((code) => (
                          <span
                            key={code}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800"
                          >
                            {countryNameByCode.get(code) ?? code} ({code})
                            <button
                              type="button"
                              aria-label={`Remove ${code}`}
                              onClick={() =>
                                setTripDestinationCodes((prev) => prev.filter((c) => c !== code))
                              }
                              className="text-slate-400 hover:text-slate-800"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Attach Travellers */}
                    {travellers.length > 0 && (
                      <div>
                        <span className="block text-xs font-medium text-slate-700">
                          Travellers included on this trip
                        </span>
                        <div className="mt-1.5 flex flex-wrap gap-3">
                          {travellers.map((t) => (
                            <label key={t.profileId} className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={tripTravellerIds.includes(t.profileId)}
                                onChange={(e) => {
                                  setTripTravellerIds((prev) =>
                                    e.target.checked
                                      ? [...prev, t.profileId]
                                      : prev.filter((id) => id !== t.profileId)
                                  );
                                }}
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              {t.label} ({t.citizenshipCode})
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-3">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          aria-label="Planned stay days"
                          value={tripPlannedStayDays}
                          onChange={(e) => setTripPlannedStayDays(e.target.value)}
                          placeholder="Stay days"
                          className="min-h-[36px] w-28 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <input
                          type="text"
                          maxLength={500}
                          aria-label="Trip notes"
                          value={tripNotes}
                          onChange={(e) => setTripNotes(e.target.value)}
                          placeholder="Notes (no passport numbers)"
                          className="min-h-[36px] w-56 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {editingTripId ? 'Update Trip' : 'Save & Evaluate Trip'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 4: Notification Centre, Preferences & Voluntary Expiry Reminders */}
              {activeTab === 'notifications' && (
                <div className="space-y-8">
                  {/* Section A: In-App Notification Centre */}
                  <section aria-label="Notification Centre" className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-950">
                          Notification Centre
                        </h3>
                        <p className="text-xs text-slate-500">
                          Verified visa-rule updates, upcoming trip reminders, and voluntary document expiry alerts.{' '}
                          <span className="font-mono tabular-nums text-slate-700">
                            {unreadNotificationsCount} unread
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Filter notifications by category"
                          value={notifCategoryFilter}
                          onChange={(e) => {
                            setNotifCategoryFilter(
                              e.target.value as 'all' | NotificationCategory
                            );
                            setNotifOffset(0);
                          }}
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="all">All categories</option>
                          <option value="visa_rule_change">Visa rule changes</option>
                          <option value="saved_destination_update">Saved destination updates</option>
                          <option value="trip_reminder">Trip reminders</option>
                          <option value="passport_expiry">Passport expiry</option>
                          <option value="visa_expiry">Visa expiry</option>
                        </select>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={notifUnreadOnly}
                            onChange={(e) => {
                              setNotifUnreadOnly(e.target.checked);
                              setNotifOffset(0);
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300"
                          />
                          Unread only
                        </label>
                        <button
                          type="button"
                          disabled={actionBusy || unreadNotificationsCount === 0}
                          onClick={() => void handleMarkAllNotificationsRead()}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Mark all read
                        </button>
                      </div>
                    </div>

                    {loadingNotifications ? (
                      <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Loading notifications...
                      </div>
                    ) : notifications.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
                        No notifications match your current filter. Verified governance updates affecting your saved destinations and upcoming reminders appear here automatically.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {notifications.map((notif) => (
                          <article
                            key={notif.notificationId}
                            className={`rounded-lg border p-3.5 text-xs ${
                              notif.isRead
                                ? 'border-slate-200 bg-white text-slate-700'
                                : 'border-blue-300 border-l-4 border-l-blue-600 bg-blue-50/30 text-slate-900'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                  <span className="font-semibold uppercase tracking-wide text-slate-700">
                                    {notif.category.replace(/_/g, ' ')}
                                  </span>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums">
                                    {notif.createdAt.slice(0, 16).replace('T', ' ')}
                                  </span>
                                  {!notif.isRead && (
                                    <>
                                      <span>·</span>
                                      <span className="font-semibold text-blue-700">Unread</span>
                                    </>
                                  )}
                                </div>
                                <h4 className="text-sm font-semibold text-slate-950">
                                  {notif.title}
                                </h4>
                                <p className="leading-relaxed text-slate-700">
                                  {notif.message}
                                </p>
                                {notif.metadata?.disclaimer && (
                                  <p className="text-[11px] text-slate-500">
                                    {notif.metadata.disclaimer}
                                  </p>
                                )}
                              </div>
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                {notif.sourceUrl?.startsWith('https://') && (
                                  <a
                                    href={notif.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-slate-50"
                                  >
                                    {notif.sourceAuthority || 'Official Source'}
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                )}
                                {notif.destinationCode && onSelectDestinationFromNotification && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectDestinationFromNotification(notif.destinationCode!)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                                  >
                                    <MapPin className="h-3 w-3" aria-hidden="true" />
                                    View on Map ({notif.destinationCode})
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() =>
                                    void handleMarkNotificationRead(
                                      notif.notificationId,
                                      !notif.isRead
                                    )
                                  }
                                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                >
                                  {notif.isRead ? 'Mark unread' : 'Mark read'}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete notification ${notif.title}`}
                                  disabled={actionBusy}
                                  onClick={() =>
                                    void handleDeleteNotification(notif.notificationId)
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}

                    {notificationsTotal > 10 && (
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="font-mono tabular-nums">
                          Showing {notifOffset + 1}–{Math.min(notifOffset + 10, notificationsTotal)} of{' '}
                          {notificationsTotal}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={notifOffset === 0}
                            onClick={() => setNotifOffset((o) => Math.max(0, o - 10))}
                            className="rounded-md border border-slate-300 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            disabled={notifOffset + 10 >= notificationsTotal}
                            onClick={() => setNotifOffset((o) => o + 10)}
                            className="rounded-md border border-slate-300 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Section B: Optional Voluntary Passport & Visa Expiry Reminders */}
                  <section
                    aria-label="Voluntary Passport and Visa Expiry Reminders"
                    className="space-y-4 border-t border-slate-200 pt-6"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-slate-950">
                        Optional Passport &amp; Visa Expiry Reminders
                      </h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Voluntary reminder dates only. Never enter passport numbers, visa numbers, document scans, or dates of birth. Expiry reminders are personal calendar alerts and are distinct from destination entry passport validity rules.
                      </p>
                    </div>

                    {expiryReminders.length > 0 && (
                      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                        {expiryReminders.map((rem) => {
                          const linkedTraveller = travellers.find(
                            (t) => t.profileId === rem.profileId
                          );
                          return (
                            <li
                              key={rem.expiryId}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-950">
                                    {rem.label}
                                  </span>
                                  <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] uppercase text-slate-600">
                                    {rem.documentKind}
                                  </span>
                                  {rem.countryCode && (
                                    <span className="font-mono text-[11px] text-slate-500">
                                      {rem.countryCode}
                                    </span>
                                  )}
                                  {linkedTraveller && (
                                    <span className="text-[11px] text-slate-500">
                                      · {linkedTraveller.label}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
                                  Expires {rem.expiryDate} · Alerts at{' '}
                                  {rem.reminderDays.join(', ')} days before
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label={`Delete expiry reminder ${rem.label}`}
                                disabled={actionBusy}
                                onClick={() => void handleDeleteExpiryReminder(rem.expiryId)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    <form
                      onSubmit={(e) => void handleSaveExpiryReminder(e)}
                      className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <h4 className="text-xs font-semibold text-slate-900">
                        Add Optional Expiry Reminder
                      </h4>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor="vg-exp-kind"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Document type
                          </label>
                          <select
                            id="vg-exp-kind"
                            value={expiryKind}
                            onChange={(e) =>
                              setExpiryKind(e.target.value as ExpiryDocumentKind)
                            }
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          >
                            <option value="passport">Passport expiry</option>
                            <option value="visa">Visa / permit expiry</option>
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="vg-exp-label"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Non-sensitive label
                          </label>
                          <input
                            id="vg-exp-label"
                            type="text"
                            required
                            value={expiryLabel}
                            onChange={(e) => setExpiryLabel(e.target.value)}
                            placeholder="e.g. UK Passport or Japan Visa"
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="vg-exp-date"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Expiry date
                          </label>
                          <input
                            id="vg-exp-date"
                            type="date"
                            required
                            value={expiryDateInput}
                            onChange={(e) => setExpiryDateInput(e.target.value)}
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="vg-exp-country"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Issuing / destination country (optional)
                          </label>
                          <select
                            id="vg-exp-country"
                            value={expiryCountryCode}
                            onChange={(e) => setExpiryCountryCode(e.target.value)}
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          >
                            <option value="">Not specified</option>
                            {destinationCountries.map((c) => (
                              <option key={c.countryCode} value={c.countryCode}>
                                {c.name} ({c.countryCode})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="vg-exp-profile"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Traveller profile (optional)
                          </label>
                          <select
                            id="vg-exp-profile"
                            value={expiryProfileId}
                            onChange={(e) => setExpiryProfileId(e.target.value)}
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          >
                            <option value="">Account holder</option>
                            {travellers.map((t) => (
                              <option key={t.profileId} value={t.profileId}>
                                {t.label} ({t.citizenshipCode})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="vg-exp-days"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Reminder days before expiry
                          </label>
                          <input
                            id="vg-exp-days"
                            type="text"
                            value={expiryReminderDaysInput}
                            onChange={(e) => setExpiryReminderDaysInput(e.target.value)}
                            placeholder="180, 90, 60, 30"
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <input
                          type="text"
                          maxLength={300}
                          aria-label="Optional reminder note"
                          value={expiryNotes}
                          onChange={(e) => setExpiryNotes(e.target.value)}
                          placeholder="Optional note (never enter passport or visa numbers)"
                          className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Save Expiry Reminder
                        </button>
                      </div>
                    </form>
                  </section>

                  {/* Section C: Notification Preferences & Email Consent */}
                  <section
                    aria-label="Notification Preferences and Schedule"
                    className="space-y-4 border-t border-slate-200 pt-6"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-950">
                          Notification Preferences &amp; Quiet Hours
                        </h3>
                        <p className="text-xs text-slate-500">
                          Choose which verified alerts and reminders you receive and configure your timezone and quiet hours.
                        </p>
                      </div>
                      {notifPrefs?.emailEnabled && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleUnsubscribeEmail()}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Unsubscribe from emails
                        </button>
                      )}
                    </div>

                    {emailProviderStatus && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <strong>Email gateway ({emailProviderStatus.providerName}):</strong>{' '}
                        {emailProviderStatus.detail}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => void handleSaveNotificationPrefs(e)}
                      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="flex items-start gap-2 text-xs text-slate-800">
                          <input
                            type="checkbox"
                            checked={prefInAppEnabled}
                            onChange={(e) => setPrefInAppEnabled(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300"
                          />
                          <span>
                            <strong>In-app Notification Centre</strong>
                            <span className="block text-[11px] text-slate-500">
                              Deliver alerts directly inside your Visaguide workspace.
                            </span>
                          </span>
                        </label>
                        <label className="flex items-start gap-2 text-xs text-slate-800">
                          <input
                            type="checkbox"
                            checked={prefEmailEnabled}
                            onChange={(e) => setPrefEmailEnabled(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300"
                          />
                          <span>
                            <strong>Optional Email Alerts (explicit consent)</strong>
                            <span className="block text-[11px] text-slate-500">
                              Opt in to receive verified visa-rule changes and reminders by email. Every email includes a signed one-click unsubscribe link.
                            </span>
                          </span>
                        </label>
                      </div>

                      <div className="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={prefRuleChangeAlerts}
                            onChange={(e) => setPrefRuleChangeAlerts(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Verified visa-rule changes
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={prefSavedTripAlerts}
                            onChange={(e) => setPrefSavedTripAlerts(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Saved destination monitoring
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={prefTripReminders}
                            onChange={(e) => setPrefTripReminders(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Upcoming trip reminders
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={prefPassportExpiryReminders}
                            onChange={(e) =>
                              setPrefPassportExpiryReminders(e.target.checked)
                            }
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Passport expiry alerts
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={prefVisaExpiryReminders}
                            onChange={(e) => setPrefVisaExpiryReminders(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Visa expiry alerts
                        </label>
                      </div>

                      <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor="vg-pref-trip-days"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Trip reminder days
                          </label>
                          <input
                            id="vg-pref-trip-days"
                            type="text"
                            value={prefTripReminderDaysInput}
                            onChange={(e) => setPrefTripReminderDaysInput(e.target.value)}
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="vg-pref-exp-days"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Default expiry reminder days
                          </label>
                          <input
                            id="vg-pref-exp-days"
                            type="text"
                            value={prefExpiryReminderDaysInput}
                            onChange={(e) => setPrefExpiryReminderDaysInput(e.target.value)}
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="vg-pref-tz"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Timezone (IANA)
                          </label>
                          <input
                            id="vg-pref-tz"
                            type="text"
                            value={prefTimezone}
                            onChange={(e) => setPrefTimezone(e.target.value)}
                            placeholder="UTC"
                            className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={prefQuietHoursEnabled}
                              onChange={(e) => setPrefQuietHoursEnabled(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-300"
                            />
                            Quiet hours (defer non-urgent email)
                          </label>
                          {prefQuietHoursEnabled && (
                            <div className="flex items-center gap-2 text-xs">
                              <input
                                type="time"
                                aria-label="Quiet hours start"
                                value={prefQuietHoursStart}
                                onChange={(e) => setPrefQuietHoursStart(e.target.value)}
                                className="rounded-md border border-slate-300 px-2 py-1 font-mono text-xs"
                              />
                              <span>to</span>
                              <input
                                type="time"
                                aria-label="Quiet hours end"
                                value={prefQuietHoursEnd}
                                onChange={(e) => setPrefQuietHoursEnd(e.target.value)}
                                className="rounded-md border border-slate-300 px-2 py-1 font-mono text-xs"
                              />
                            </div>
                          )}
                        </div>
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          Save Notification Preferences
                        </button>
                      </div>
                    </form>
                  </section>
                </div>
              )}

              {/* TAB 5: Privacy, Data Export & Account Deletion */}
              {activeTab === 'privacy' && (
                <div className="space-y-6">
                  <div className="border-b border-slate-200 pb-4">
                    <h3 className="text-sm font-semibold text-slate-950">
                      Data Minimization & Account Privacy
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Visaguide enforces strict data minimization: passport numbers, scans, document uploads, national IDs, birthdates, and card numbers are rejected at both API and PostgreSQL constraint levels.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 p-4">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900">
                        Export Personal Account Data (GDPR JSON)
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Download your account profile, saved traveller preferences, saved trips, and notification preferences.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleExportUserData()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Export JSON
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => void handleDeleteAccount(e)}
                    className="space-y-3 rounded-lg border border-red-200 bg-red-50/40 p-4"
                  >
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                      <div>
                        <h4 className="text-xs font-semibold text-red-950">
                          Delete Account Permanently
                        </h4>
                        <p className="mt-0.5 text-xs text-red-800">
                          Deleting your account permanently removes your personal account, family traveller profiles, verification tokens, and saved trips. Required billing/refund audit records remain anonymized for statutory compliance.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        required
                        aria-label="Confirm account email for deletion"
                        value={deleteConfirmEmail}
                        onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                        placeholder={`Type ${user.email} to confirm`}
                        className="min-h-[36px] min-w-[240px] flex-1 rounded-lg border border-red-300 bg-white px-3 text-xs text-slate-900 focus:border-red-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete Account
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
