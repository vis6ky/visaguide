import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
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

interface TravelProfileBottomBarProps {
  catalog: NormalizedCountryProperties[];
  profile: TravelProfileSelection;
  activePhase?: EligibilityPhaseMode;
  overlayMode: VisualOverlayMode;
  isEvaluating?: boolean;
  allowVisualTestMode?: boolean;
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

export function TravelProfileBottomBar({
  catalog,
  profile,
  activePhase = 'combined',
  overlayMode,
  isEvaluating = false,
  allowVisualTestMode = false,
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
}: TravelProfileBottomBarProps) {
  const [isExpanded, setIsExpanded] = useState(true);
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

  const expandedContent = (
    <div className="grid grid-cols-1 gap-4 border-t border-slate-200 bg-slate-50/50 p-4 md:grid-cols-2 lg:grid-cols-3">
      {(activePhase === 'phase1_passport_only' || activePhase === 'phase2_passport_and_residence') && (
        <span className="sr-only">Phase 3 (inactive)</span>
      )}
      <p className="col-span-full text-[11px] text-slate-500">
        This map initially assumes your passport and selected visas have at least 6 months of validity remaining. Actual document expiry has not been verified.
      </p>
      {/* 1. Trip Scope & Stay Duration */}
      <div className="relative">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800">
          <span>Trip Scope & Stay</span>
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

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label htmlFor="travel-purpose-select" className="sr-only">Travel purpose</label>
            <select
              id="travel-purpose-select"
              aria-label="Travel purpose"
              value={profile.purposeOfTravel ?? 'short_term_tourism_visitor'}
              onChange={(e) =>
                onChangePurposeOfTravel?.(e.target.value as TravelPurposeScope)
              }
              className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="short_term_tourism_visitor">Tourism</option>
            </select>
          </div>
          <div>
            <label htmlFor="planned-stay-days-input" className="sr-only">Planned Stay (days)</label>
            <input
              id="planned-stay-days-input"
              aria-label="Planned Stay (days)"
              type="number"
              min={1}
              max={365}
              placeholder="Stay days"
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
              className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 2. Document Validity & Test Mode */}
      <div className="relative flex flex-col justify-between">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800">
          <span>Validity & Mode</span>
          <span className="text-[11px] font-normal text-slate-500">
            {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') === 'assume_6_months'
              ? '6m assumed'
              : 'Custom'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const nextMode =
                (profile.passportValidity?.documentValidityMode ?? 'assume_6_months') ===
                'assume_6_months'
                  ? 'custom_expiry'
                  : 'assume_6_months';
              onChangePassportValidity?.({
                ...(profile.passportValidity ?? {}),
                documentValidityMode: nextMode,
              });
              if (nextMode === 'custom_expiry') setShowCustomExpiryFields(true);
            }}
            className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {(profile.passportValidity?.documentValidityMode ?? 'assume_6_months') ===
            'assume_6_months'
              ? 'Switch Custom Expiry'
              : 'Assume 6 Months'}
          </button>

          {allowVisualTestMode && (
            <button
              type="button"
              onClick={() =>
                onChangeOverlayMode(
                  overlayMode === 'visual_test_sample'
                    ? profile.citizenshipIso2
                      ? 'engine'
                      : 'neutral'
                    : 'visual_test_sample'
                )
              }
              className={`min-h-[38px] rounded-lg border px-2.5 text-xs font-medium ${
                overlayMode === 'visual_test_sample'
                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {overlayMode === 'visual_test_sample' ? 'Test On' : 'Test Off'}
            </button>
          )}
        </div>
      </div>

      {/* Custom Expiry Sub-panel if enabled */}
      {showCustomExpiryFields && (
        <div className="col-span-full rounded-lg border border-slate-200 bg-white p-3 text-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-slate-800">Provide Document Expiry Dates (Optional)</span>
            <button
              type="button"
              onClick={() => setShowCustomExpiryFields(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bottom-passport-expiry" className="block text-[11px] font-medium text-slate-700 mb-1">
                Passport Expiry Date
              </label>
              <input
                id="bottom-passport-expiry"
                type="date"
                value={profile.passportValidity?.expiryDate ?? ''}
                onChange={(e) =>
                  onChangePassportValidity?.({
                    ...(profile.passportValidity ?? {}),
                    expiryDate: e.target.value ? e.target.value : null,
                  })
                }
                className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            {selectedResidence && onChangeResidencePermit && (
              <div>
                <label htmlFor="bottom-residence-expiry" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Legal Residence Expiry ({selectedResidence.countryCode})
                </label>
                <input
                  id="bottom-residence-expiry"
                  type="date"
                  value={profile.residencePermit?.expiryDate ?? ''}
                  onChange={(e) =>
                    onChangeResidencePermit({
                      ...(profile.residencePermit ?? {
                        issuingJurisdiction: selectedResidence.countryCode,
                        progressiveMode: true,
                      }),
                      expiryDate: e.target.value ? e.target.value : null,
                    })
                  }
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="pointer-events-auto fixed bottom-3 inset-x-3 md:bottom-4 md:left-1/2 md:-translate-x-1/2 md:w-[1024px] max-w-full z-30">
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 text-slate-900 shadow-2xl backdrop-blur-md">
        {/* Main Bottom Bar: Citizenship + Legal Residence + Other Visas */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 p-3 md:px-4 md:py-3 items-center">
          {/* 1. Citizenship / Passport */}
          <div className="relative">
            <label htmlFor="bottom-citizenship-input" className="sr-only">
              Citizenship / Passport
            </label>
            <div ref={passportAnchorRef} className="relative">
              <input
                id="bottom-citizenship-input"
                type="text"
                role="combobox"
                aria-expanded={passportMenuOpen}
                aria-autocomplete="list"
                aria-controls="bottom-citizenship-listbox"
                value={
                  passportMenuOpen
                    ? passportQuery
                    : selectedCitizenship
                      ? `Passport: ${selectedCitizenship.flag} ${selectedCitizenship.name}`
                      : ''
                }
                placeholder="Select citizenship / passport..."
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
                className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 pr-9 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Toggle citizenship list"
                onClick={() => {
                  setPassportMenuOpen((prev) => !prev);
                  setResidenceMenuOpen(false);
                  setVisaMenuOpen(false);
                }}
                className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700"
              >
                {isEvaluating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <PortalDropdown
              id="bottom-citizenship-listbox"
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
                      className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-100 ${
                        c.countryCode === profile.citizenshipIso2
                          ? 'bg-blue-50 font-semibold text-blue-900'
                          : 'text-slate-800'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true">{c.flag}</span>
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {c.countryCode}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </PortalDropdown>
          </div>

          {/* 2. Legal Residence */}
          <div className="relative">
            <label htmlFor="bottom-residence-input" className="sr-only">
              Legal Residence
            </label>
            <div ref={residenceAnchorRef} className="relative">
              <input
                id="bottom-residence-input"
                aria-label="Legal Residence"
                type="text"
                role="combobox"
                aria-expanded={residenceMenuOpen}
                aria-autocomplete="list"
                aria-controls="bottom-residence-listbox"
                value={
                  residenceMenuOpen
                    ? residenceQuery
                    : selectedResidence
                      ? `Residence: ${selectedResidence.flag} ${selectedResidence.name}`
                      : ''
                }
                placeholder="Select legal residence (optional)..."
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
                className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 pr-9 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Toggle legal residence list"
                onClick={() => {
                  setResidenceMenuOpen((prev) => !prev);
                  setPassportMenuOpen(false);
                  setVisaMenuOpen(false);
                }}
                className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <PortalDropdown
              id="bottom-residence-listbox"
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
                      className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-100 ${
                        c.countryCode === profile.residenceIso2
                          ? 'bg-blue-50 font-semibold text-blue-900'
                          : 'text-slate-800'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true">{c.flag}</span>
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {c.countryCode}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </PortalDropdown>
          </div>

          {/* 3. Other Valid Visas or Residence Permits + Expand/Reset Controls */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <label htmlFor="bottom-other-visas-input" className="sr-only">
                Other valid visas or residence permits
              </label>
              {attachedDocs.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllVisas}
                  className="absolute -top-5 right-0 text-[11px] font-medium text-slate-600 hover:text-slate-900 z-10"
                >
                  Clear all
                </button>
              )}
              <div ref={visaAnchorRef} className="relative">
                <input
                  id="bottom-other-visas-input"
                  aria-label="Other valid visas or residence permits"
                  type="text"
                  role="combobox"
                  aria-expanded={visaMenuOpen}
                  aria-autocomplete="list"
                  aria-controls="bottom-other-visas-listbox"
                  aria-activedescendant={
                    visaMenuOpen &&
                    visaHighlightIndex >= 0 &&
                    filteredVisaOptions[visaHighlightIndex]
                      ? `bottom-visa-option-${filteredVisaOptions[visaHighlightIndex].id}`
                      : undefined
                  }
                  value={visaMenuOpen ? visaQuery : selectedVisasDisplayText}
                  placeholder="Select valid visas held (optional)..."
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
                  className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 pr-9 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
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
                  className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <PortalDropdown
                id="bottom-other-visas-listbox"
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
                        id={`bottom-visa-option-${option.id}`}
                        role="option"
                        aria-selected={isSelected}
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleToggleVisaOption(option)}
                          className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors ${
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
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {isSelected && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <span className="truncate">{option.label}</span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {option.issuingJurisdiction}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </PortalDropdown>
            </div>

            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              title="Toggle trip scope and validity settings"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            >
              <SlidersHorizontal className="h-4 w-4 text-blue-600" aria-hidden="true" />
            </button>

            {(profile.citizenshipIso2 ||
              profile.residenceIso2 ||
              attachedDocs.length > 0 ||
              profile.plannedStayDays != null ||
              overlayMode === 'visual_test_sample') && (
              <button
                type="button"
                onClick={onResetProfile}
                title="Reset profile"
                className="inline-flex h-10 items-center gap-1.5 px-3 shrink-0 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Reset to neutral map</span>
              </button>
            )}
          </div>
        </div>

        {/* Expanded Options Drawer */}
        {isExpanded && expandedContent}
      </div>
    </div>
  );
}
