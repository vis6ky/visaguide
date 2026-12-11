import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Globe,
  Info,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  AdditionalTravelDocument,
  EligibilityPhaseMode,
  PassportValidityProfile,
  ResidencePermitProfile,
  TravelPurposeScope,
} from '@visaguide/shared-types';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import { searchCountries } from '../lib/geo/countrySearch';
import {
  SELECTABLE_VISA_OPTIONS,
  filterSelectableVisas,
  formatSelectedVisasSummary,
  type SelectableVisaOption,
} from '../lib/visas/selectableVisas';
import type { TravelProfileSelection, VisualOverlayMode } from '../types/map';
import { PortalDropdown } from './PortalDropdown';

interface TravelProfilePanelProps {
  catalog: NormalizedCountryProperties[];
  profile: TravelProfileSelection;
  activePhase?: EligibilityPhaseMode;
  overlayMode: VisualOverlayMode;
  isEvaluating?: boolean;
  allowVisualTestMode?: boolean;
  isMobileOpen: boolean;
  onSetMobileOpen: (open: boolean) => void;
  onChangeCitizenship: (iso2: string | null) => void;
  onChangeResidence: (iso2: string | null) => void;
  onChangeResidencePermit?: (permit: ResidencePermitProfile | null) => void;
  onChangePassportValidity?: (validity: PassportValidityProfile | null) => void;
  onAddAdditionalDocument: (doc: AdditionalTravelDocument) => void;
  onUpdateAdditionalDocument?: (doc: AdditionalTravelDocument) => void;
  onRemoveAdditionalDocument: (documentId: string) => void;
  onClearAdditionalDocuments?: () => void;
  onChangePurposeOfTravel?: (purpose: TravelPurposeScope) => void;
  onChangePlannedStayDays?: (days: number | null) => void;
  onChangeOverlayMode: (mode: VisualOverlayMode) => void;
  onResetProfile: () => void;
}

export function TravelProfilePanel({
  catalog,
  profile,
  activePhase = 'combined',
  overlayMode,
  isEvaluating = false,
  allowVisualTestMode = false,
  isMobileOpen,
  onSetMobileOpen,
  onChangeCitizenship,
  onChangeResidence,
  onChangeResidencePermit,
  onChangePassportValidity,
  onAddAdditionalDocument,
  onUpdateAdditionalDocument,
  onRemoveAdditionalDocument,
  onClearAdditionalDocuments,
  onChangePurposeOfTravel,
  onChangePlannedStayDays,
  onChangeOverlayMode,
  onResetProfile,
}: TravelProfilePanelProps) {
  const [isCollapsedDesktop, setIsCollapsedDesktop] = useState(false);
  const [passportQuery, setPassportQuery] = useState('');
  const [passportMenuOpen, setPassportMenuOpen] = useState(false);
  const [residenceQuery, setResidenceQuery] = useState('');
  const [residenceMenuOpen, setResidenceMenuOpen] = useState(false);
  const [visaQuery, setVisaQuery] = useState('');
  const [visaMenuOpen, setVisaMenuOpen] = useState(false);
  const [visaHighlightIndex, setVisaHighlightIndex] = useState(-1);
  const [showCustomExpiryFields, setShowCustomExpiryFields] = useState(false);
  const passportAnchorRef = useRef<HTMLDivElement>(null);
  const residenceAnchorRef = useRef<HTMLDivElement>(null);
  const visaAnchorRef = useRef<HTMLDivElement>(null);

  const closePassportMenu = useCallback(() => {
    setPassportMenuOpen(false);
    setPassportQuery('');
  }, []);

  const closeResidenceMenu = useCallback(() => {
    setResidenceMenuOpen(false);
    setResidenceQuery('');
  }, []);

  const closeVisaMenu = useCallback(() => {
    setVisaMenuOpen(false);
    setVisaQuery('');
    setVisaHighlightIndex(-1);
  }, []);

  const selectedCitizenship = useMemo(
    () => catalog.find((c) => c.countryCode === profile.citizenshipIso2) ?? null,
    [catalog, profile.citizenshipIso2]
  );

  const selectedResidence = useMemo(
    () => catalog.find((c) => c.countryCode === profile.residenceIso2) ?? null,
    [catalog, profile.residenceIso2]
  );

  const passportOptions = useMemo(
    () =>
      searchCountries(catalog, passportQuery, {
        selectablePassportsOnly: true,
        limit: 15,
      }),
    [catalog, passportQuery]
  );

  const residenceOptions = useMemo(
    () =>
      searchCountries(catalog, residenceQuery, {
        selectablePassportsOnly: false,
        limit: 15,
      }),
    [catalog, residenceQuery]
  );

  const attachedDocs = profile.additionalDocuments ?? [];
  const attachedById = useMemo(
    () => new Map(attachedDocs.map((doc) => [doc.documentId, doc])),
    [attachedDocs]
  );

  const selectedVisaOptions = useMemo(
    () => SELECTABLE_VISA_OPTIONS.filter((opt) => attachedById.has(opt.id)),
    [attachedById]
  );

  const selectedVisasDisplayText = useMemo(
    () => formatSelectedVisasSummary(selectedVisaOptions),
    [selectedVisaOptions]
  );

  const filteredVisaOptions = useMemo(
    () => filterSelectableVisas(SELECTABLE_VISA_OPTIONS, visaQuery),
    [visaQuery]
  );

  const handleToggleVisaOption = (option: SelectableVisaOption) => {
    if (attachedById.has(option.id)) {
      onRemoveAdditionalDocument(option.id);
    } else {
      onAddAdditionalDocument({
        documentId: option.id,
        category: option.category,
        visaSubcategory: option.visaSubcategory ?? null,
        issuingJurisdiction: option.issuingJurisdiction,
        documentType: option.label,
        validityStatus: 'valid',
        expiryDate: null,
        documentValidityMode:
          profile.passportValidity?.documentValidityMode ?? 'assume_6_months',
        entryAllowance: null,
        previouslyUsed: null,
        restrictions: [],
        confirmedValidityDays: null,
        maxRemainingValidityDays: null,
        progressiveMode: true,
      });
    }
  };

  const handleClearAllVisas = () => {
    if (onClearAdditionalDocuments) {
      onClearAdditionalDocuments();
    } else {
      for (const doc of attachedDocs) {
        onRemoveAdditionalDocument(doc.documentId);
      }
    }
    setVisaQuery('');
    setVisaHighlightIndex(-1);
  };

  const handleVisaKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!visaMenuOpen) {
        setVisaMenuOpen(true);
        setVisaHighlightIndex(0);
      } else if (filteredVisaOptions.length > 0) {
        setVisaHighlightIndex((prev) =>
          prev < 0 ? 0 : (prev + 1) % filteredVisaOptions.length
        );
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!visaMenuOpen) {
        setVisaMenuOpen(true);
        setVisaHighlightIndex(Math.max(0, filteredVisaOptions.length - 1));
      } else if (filteredVisaOptions.length > 0) {
        setVisaHighlightIndex((prev) =>
          prev <= 0 ? filteredVisaOptions.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!visaMenuOpen) {
        setVisaMenuOpen(true);
        setVisaHighlightIndex(0);
      } else if (filteredVisaOptions.length > 0) {
        const targetIndex = visaHighlightIndex >= 0 ? visaHighlightIndex : 0;
        const target = filteredVisaOptions[targetIndex];
        if (target) handleToggleVisaOption(target);
      }
    } else if (e.key === 'Escape') {
      if (visaMenuOpen) {
        e.preventDefault();
        setVisaMenuOpen(false);
        setVisaQuery('');
        setVisaHighlightIndex(-1);
      }
    } else if (e.key === 'Tab') {
      setVisaMenuOpen(false);
      setVisaQuery('');
      setVisaHighlightIndex(-1);
    }
  };

  const panelBody = (
    <div className="max-h-[calc(100dvh-5rem)] space-y-3.5 overflow-y-auto p-3.5">
      {/* 1. Citizenship / Passport — Required */}
      <div className="relative">
        <label
          htmlFor="citizenship-input"
          className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800"
        >
          <span className="flex items-center gap-1.5">
            Citizenship / Passport
            {isEvaluating && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" aria-hidden="true" />
            )}
          </span>
          {selectedCitizenship && (
            <button
              type="button"
              onClick={() => {
                onChangeCitizenship(null);
                setPassportQuery('');
              }}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
            >
              Clear
            </button>
          )}
        </label>

        <div ref={passportAnchorRef} className="relative">
          <input
            id="citizenship-input"
            type="text"
            role="combobox"
            aria-expanded={passportMenuOpen}
            aria-autocomplete="list"
            aria-controls="citizenship-listbox"
            value={
              passportMenuOpen
                ? passportQuery
                : selectedCitizenship
                  ? `${selectedCitizenship.flag} ${selectedCitizenship.name}`
                  : ''
            }
            placeholder="Select citizenship country..."
            onFocus={() => {
              setPassportQuery('');
              setPassportMenuOpen(true);
              setResidenceMenuOpen(false);
              setVisaMenuOpen(false);
            }}
            onChange={(e) => {
              setPassportQuery(e.target.value);
              setPassportMenuOpen(true);
            }}
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Toggle citizenship list"
            onClick={() => {
              setPassportMenuOpen((prev) => !prev);
              setResidenceMenuOpen(false);
              setVisaMenuOpen(false);
            }}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-700"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!selectedCitizenship && !passportMenuOpen && (
          <p className="mt-1 text-[11px] text-slate-500">
            Select a passport to begin. Only officially verified destinations are colored; unverified corridors remain Grey.
          </p>
        )}

        <PortalDropdown
          id="citizenship-listbox"
          isOpen={passportMenuOpen}
          anchorRef={passportAnchorRef}
          onClose={closePassportMenu}
          ariaLabel="Citizenship passport options"
        >
          {passportOptions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">
              No matching passport jurisdictions
            </li>
          ) : (
            passportOptions.map((c) => (
              <li
                key={c.countryCode}
                role="option"
                aria-selected={c.countryCode === profile.citizenshipIso2}
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChangeCitizenship(c.countryCode);
                    setPassportMenuOpen(false);
                    setPassportQuery('');
                  }}
                  className={`flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-100 ${
                    c.countryCode === profile.citizenshipIso2
                      ? 'bg-blue-50 font-semibold text-blue-900'
                      : 'text-slate-800'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true">{c.flag}</span>
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {c.countryCode}
                  </span>
                </button>
              </li>
            ))
          )}
        </PortalDropdown>
      </div>

      {/* 2. Legal Residence — Optional */}
      <div className="relative">
        <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold">
          <label htmlFor="residence-input" className="text-slate-800">
            Legal Residence
          </label>
          {selectedResidence ? (
            <button
              type="button"
              onClick={() => {
                onChangeResidence(null);
                setResidenceQuery('');
              }}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
            >
              Clear
            </button>
          ) : activePhase === 'phase1_passport_only' ? (
            <span className="text-[11px] font-normal text-slate-400">Phase 2 (inactive)</span>
          ) : (
            <span className="text-[11px] font-normal text-slate-400">Optional</span>
          )}
        </div>

        <div ref={residenceAnchorRef} className="relative">
          <input
            id="residence-input"
            type="text"
            role="combobox"
            aria-expanded={residenceMenuOpen}
            aria-autocomplete="list"
            aria-controls="residence-listbox"
            value={
              residenceMenuOpen
                ? residenceQuery
                : selectedResidence
                  ? `${selectedResidence.flag} ${selectedResidence.name}`
                  : ''
            }
            placeholder="Select country of legal residence..."
            onFocus={() => {
              setResidenceQuery('');
              setResidenceMenuOpen(true);
              setPassportMenuOpen(false);
              setVisaMenuOpen(false);
            }}
            onChange={(e) => {
              setResidenceQuery(e.target.value);
              setResidenceMenuOpen(true);
            }}
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Toggle legal residence list"
            onClick={() => {
              setResidenceMenuOpen((prev) => !prev);
              setPassportMenuOpen(false);
              setVisaMenuOpen(false);
            }}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-700"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <PortalDropdown
          id="residence-listbox"
          isOpen={residenceMenuOpen}
          anchorRef={residenceAnchorRef}
          onClose={closeResidenceMenu}
          ariaLabel="Legal residence options"
        >
          {residenceOptions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">
              No matching residence jurisdictions
            </li>
          ) : (
            residenceOptions.map((c) => (
              <li
                key={c.countryCode}
                role="option"
                aria-selected={c.countryCode === profile.residenceIso2}
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChangeResidence(c.countryCode);
                    setResidenceMenuOpen(false);
                    setResidenceQuery('');
                  }}
                  className={`flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-100 ${
                    c.countryCode === profile.residenceIso2
                      ? 'bg-blue-50 font-semibold text-blue-900'
                      : 'text-slate-800'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true">{c.flag}</span>
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {c.countryCode}
                  </span>
                </button>
              </li>
            ))
          )}
        </PortalDropdown>
      </div>

      {/* 3. Other valid visas or residence permits — Single Searchable Multi-Select Dropdown */}
      <div className="relative border-t border-slate-200/80 pt-3">
        <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold">
          <label htmlFor="other-visas-input" className="text-slate-800">
            Other valid visas or residence permits
          </label>
          {attachedDocs.length > 0 ? (
            <button
              type="button"
              onClick={handleClearAllVisas}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
            >
              Clear all
            </button>
          ) : activePhase === 'phase1_passport_only' ||
            activePhase === 'phase2_passport_and_residence' ? (
            <span className="text-[11px] font-normal text-slate-400">Phase 3 (inactive)</span>
          ) : (
            <span className="text-[11px] font-normal text-slate-400">Optional</span>
          )}
        </div>

        <div ref={visaAnchorRef} className="relative">
          <input
            id="other-visas-input"
            type="text"
            role="combobox"
            aria-expanded={visaMenuOpen}
            aria-autocomplete="list"
            aria-controls="other-visas-listbox"
            aria-activedescendant={
              visaMenuOpen &&
              visaHighlightIndex >= 0 &&
              filteredVisaOptions[visaHighlightIndex]
                ? `visa-option-${filteredVisaOptions[visaHighlightIndex].id}`
                : undefined
            }
            value={visaMenuOpen ? visaQuery : selectedVisasDisplayText}
            placeholder="Select visas or residence permits you currently hold..."
            onFocus={() => {
              setVisaQuery('');
              setVisaMenuOpen(true);
              setVisaHighlightIndex(-1);
              setPassportMenuOpen(false);
              setResidenceMenuOpen(false);
            }}
            onChange={(e) => {
              setVisaQuery(e.target.value);
              setVisaMenuOpen(true);
              setVisaHighlightIndex(0);
            }}
            onKeyDown={handleVisaKeyDown}
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Toggle visa and permit options list"
            onClick={() => {
              setVisaMenuOpen((prev) => !prev);
              setVisaQuery('');
              setVisaHighlightIndex(-1);
              setPassportMenuOpen(false);
              setResidenceMenuOpen(false);
            }}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-700"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {activePhase === 'phase1_passport_only' &&
          (selectedResidence || attachedDocs.length > 0) && (
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
              Phase 1 active: map results reflect ordinary passport rules only. Residence & third-country visa benefits apply in Phases 2–3.
            </p>
          )}

        {activePhase === 'phase2_passport_and_residence' &&
          attachedDocs.length > 0 && (
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
              Phase 2 active: map results reflect passport and legal residence rules. Third-country visa benefits activate in Phase 3.
            </p>
          )}

        <PortalDropdown
          id="other-visas-listbox"
          isOpen={visaMenuOpen}
          anchorRef={visaAnchorRef}
          onClose={closeVisaMenu}
          ariaLabel="Available valid visas"
          ariaMultiselectable={true}
        >
          {filteredVisaOptions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">
              No matching visas found
            </li>
          ) : (
            filteredVisaOptions.map((option, index) => {
              const isSelected = attachedById.has(option.id);
              const isHighlighted = index === visaHighlightIndex;
              return (
                <li
                  key={option.id}
                  id={`visa-option-${option.id}`}
                  role="option"
                  aria-selected={isSelected}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleToggleVisaOption(option)}
                    className={`flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm transition-colors ${
                      isSelected
                        ? 'bg-blue-50 font-semibold text-blue-900'
                        : isHighlighted
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate">{option.label}</span>
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {option.issuingJurisdiction}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </PortalDropdown>
      </div>

      {/* 4. Trip Scope & Planned Stay Duration */}
      <div className="relative border-t border-slate-200/80 pt-3">
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-800">
          <span>Trip Scope & Planned Stay</span>
          {profile.plannedStayDays != null && profile.plannedStayDays > 0 ? (
            <button
              type="button"
              onClick={() => onChangePlannedStayDays?.(null)}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
            >
              Clear
            </button>
          ) : (
            <span className="text-[11px] font-normal text-slate-400">Optional</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="travel-purpose-select"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              Travel Purpose
            </label>
            <select
              id="travel-purpose-select"
              value={profile.purposeOfTravel ?? 'short_term_tourism_visitor'}
              onChange={(e) =>
                onChangePurposeOfTravel?.(e.target.value as TravelPurposeScope)
              }
              className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="short_term_tourism_visitor">Tourism / Visitor</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="planned-stay-days-input"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              Planned Stay (days)
            </label>
            <input
              id="planned-stay-days-input"
              type="number"
              min={1}
              max={365}
              placeholder="Any duration"
              value={profile.plannedStayDays ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  onChangePlannedStayDays?.(null);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed > 0) {
                  onChangePlannedStayDays?.(Math.min(365, Math.floor(parsed)));
                }
              }}
              className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 5. Travel Profile → Document Validity */}
      <div className="relative border-t border-slate-200/80 pt-3">
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-800">
          <span className="flex items-center gap-1.5">
            Document Validity
          </span>
          <span className="text-[11px] font-normal text-slate-500">
            {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months'
              ? 'Assumed 6m'
              : 'Custom Expiry'}
          </span>
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              onChangePassportValidity?.({
                ...(profile.passportValidity ?? {}),
                documentValidityMode: 'assume_6_months',
              });
              setShowCustomExpiryFields(false);
            }}
            className={`rounded-md py-1.5 px-2 text-center font-medium transition-colors ${
              (profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months'
                ? 'bg-white text-blue-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Assume 6 Months
          </button>
          <button
            type="button"
            onClick={() => {
              onChangePassportValidity?.({
                ...(profile.passportValidity ?? {}),
                documentValidityMode: 'custom_expiry',
              });
              setShowCustomExpiryFields(true);
            }}
            className={`rounded-md py-1.5 px-2 text-center font-medium transition-colors ${
              profile.passportValidity?.documentValidityMode === 'custom_expiry'
                ? 'bg-white text-blue-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Custom Expiry
          </button>
        </div>

        {/* Transparency Disclosure */}
        <div
          role="note"
          aria-label="Document validity assumption disclosure"
          className="mt-2 rounded-lg border border-slate-200/90 bg-slate-50/80 p-2.5 text-[11px] leading-relaxed text-slate-600"
        >
          <div className="flex items-start gap-1.5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <p>
              {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months' ? (
                <>
                  <strong className="text-slate-800">Travel document reminder:</strong> Document validity assumed to be at least six months beyond your planned return date. This map initially assumes your passport and selected visas have at least 6 months of validity remaining. Actual document expiry has not been verified.
                </>
              ) : (
                <>
                  <strong className="text-slate-800">Custom mode:</strong> Destinations will evaluate validity against your specific document expiry dates below. Unspecified dates will require destination confirmation.
                </>
              )}
            </p>
          </div>
        </div>

        {/* Optional Expiry Date Inputs (available in both modes, non-blocking) */}
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowCustomExpiryFields((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
          >
            <span>{showCustomExpiryFields ? 'Hide document expiry dates' : 'Provide actual expiry dates (Optional)'}</span>
            {showCustomExpiryFields ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>

          {showCustomExpiryFields && (
            <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-xs">
              <div>
                <label
                  htmlFor="passport-expiry-date-input"
                  className="mb-1 block text-[11px] font-medium text-slate-700"
                >
                  Passport Expiry Date {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months' && '(Optional)'}
                </label>
                <input
                  id="passport-expiry-date-input"
                  type="date"
                  value={profile.passportValidity?.expiryDate ?? ''}
                  onChange={(e) => {
                    onChangePassportValidity?.({
                      ...(profile.passportValidity ?? {}),
                      expiryDate: e.target.value ? e.target.value : null,
                    });
                  }}
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {selectedResidence && onChangeResidencePermit && (
                <div className="border-t border-slate-200 pt-2">
                  <label
                    htmlFor="residence-expiry-date-input"
                    className="mb-1 block text-[11px] font-medium text-slate-700"
                  >
                    Legal Residence Expiry Date ({selectedResidence.countryCode}){' '}
                    {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months' && '(Optional)'}
                  </label>
                  <input
                    id="residence-expiry-date-input"
                    type="date"
                    value={profile.residencePermit?.expiryDate ?? ''}
                    onChange={(e) => {
                      onChangeResidencePermit({
                        ...(profile.residencePermit ?? {
                          issuingJurisdiction: selectedResidence.countryCode,
                          progressiveMode: true,
                        }),
                        expiryDate: e.target.value ? e.target.value : null,
                        confirmedValidityDays: null,
                        maxRemainingValidityDays: null,
                      });
                    }}
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {attachedDocs.length > 0 && (
                <div className="space-y-2 border-t border-slate-200 pt-2">
                  <span className="block text-[11px] font-medium text-slate-700">
                    Additional Visa / Permit Expiry Dates (Optional)
                  </span>
                  {attachedDocs.map((doc) => (
                    <div key={doc.documentId} className="space-y-1">
                      <label
                        htmlFor={`visa-expiry-${doc.documentId}`}
                        className="block text-[10px] text-slate-500"
                      >
                        {doc.documentType} ({doc.issuingJurisdiction})
                      </label>
                      <input
                        id={`visa-expiry-${doc.documentId}`}
                        type="date"
                        value={doc.expiryDate ?? ''}
                        onChange={(e) => {
                          onUpdateAdditionalDocument?.({
                            ...doc,
                            expiryDate: e.target.value ? e.target.value : null,
                          });
                        }}
                        className="min-h-[32px] w-full rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Isolated Visual Test Overlay (only rendered when explicitly enabled in dev/test) */}
      {allowVisualTestMode && (
        <div className="border-t border-slate-200/80 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Visual Test Overlay</span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Dev/test only — synthetic colors
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={overlayMode === 'visual_test_sample'}
              onClick={() =>
                onChangeOverlayMode(
                  overlayMode === 'visual_test_sample'
                    ? profile.citizenshipIso2
                      ? 'engine'
                      : 'neutral'
                    : 'visual_test_sample'
                )
              }
              className={`min-h-[34px] shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                overlayMode === 'visual_test_sample'
                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {overlayMode === 'visual_test_sample' ? 'Test On' : 'Test Off'}
            </button>
          </div>
        </div>
      )}

      {(profile.citizenshipIso2 ||
        profile.residenceIso2 ||
        attachedDocs.length > 0 ||
        profile.plannedStayDays != null ||
        overlayMode === 'visual_test_sample') && (
        <div className="border-t border-slate-200/80 pt-2.5">
          <button
            type="button"
            onClick={onResetProfile}
            className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset to neutral map
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Floating Panel */}
      <section
        aria-label="Travel profile selector"
        className="pointer-events-auto hidden w-[340px] rounded-xl border border-slate-200/90 bg-white/95 text-slate-900 shadow-lg shadow-slate-950/15 backdrop-blur-md md:block"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
            <h1 className="truncate text-sm font-bold tracking-tight text-slate-900">
              Global Visa Eligibility Map
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setIsCollapsedDesktop((prev) => !prev)}
            aria-label={isCollapsedDesktop ? 'Expand profile panel' : 'Collapse profile panel'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            {isCollapsedDesktop ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {!isCollapsedDesktop && !isMobileOpen && panelBody}
      </section>

      {/* Mobile Compact Profile Trigger + Slide-Down Sheet */}
      <div className="pointer-events-auto md:hidden">
        <button
          type="button"
          onClick={() => onSetMobileOpen(true)}
          className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-900 shadow-md backdrop-blur-md"
        >
          <SlidersHorizontal className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <span className="max-w-[180px] truncate">
            {selectedCitizenship
              ? selectedResidence
                ? `${selectedCitizenship.flag} ${selectedCitizenship.countryCode} + ${selectedResidence.flag} ${selectedResidence.countryCode}${attachedDocs.length > 0 ? ` +${attachedDocs.length}` : ''}`
                : `${selectedCitizenship.flag} ${selectedCitizenship.name}${attachedDocs.length > 0 ? ` +${attachedDocs.length}` : ''}`
              : 'Select passport'}
          </span>
        </button>

        {isMobileOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Travel profile configuration"
          >
            <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white text-slate-900 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <span className="text-sm font-bold text-slate-900">Travel Profile</span>
                <button
                  type="button"
                  onClick={() => onSetMobileOpen(false)}
                  aria-label="Close travel profile"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              {panelBody}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
