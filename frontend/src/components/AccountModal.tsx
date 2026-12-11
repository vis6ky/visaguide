import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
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
  CommercialUserRecord,
  ResolvedUserEntitlements,
  SavedTripCategoryChange,
  SavedTripRecord,
  TravellerProfileRecord,
  TravellerRelationship,
} from '@visaguide/shared-types';
import { isFirebaseAuthConfigured, signInWithGooglePopup, signOutFirebaseSession } from '../lib/firebaseAuth';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import { CATEGORY_META_MAP } from '../lib/map/colorScale';
import {
  ApiError,
  VisaguideApiClient,
  apiClient as defaultApiClient,
  type AccountAuthSessionPayload,
} from '../services/apiClient';
import type { TravelProfileSelection } from '../types/map';

export type AccountAuthMode = 'login' | 'register' | 'recovery';
export type AccountWorkspaceTab = 'account' | 'travellers' | 'trips' | 'privacy';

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
  onClose: () => void;
}

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'SGD', 'AED'] as const;

const RELATIONSHIP_LABELS: Record<TravellerRelationship, string> = {
  self: 'Personal (Self)',
  spouse: 'Spouse / Partner',
  child: 'Child / Dependent',
  other: 'Family / Other',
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

  // Privacy / Deletion confirmation
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');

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

  useEffect(() => {
    if (isOpen && token) {
      void loadWorkspaceData(token);
    }
  }, [isOpen, token, loadWorkspaceData]);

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

              {/* TAB 4: Privacy, Data Export & Account Deletion */}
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
