import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  FileCheck2,
  Globe,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDocumentCategoryLabel,
  formatPermitTypeLabel,
  formatStatusCategoryLabel,
  getDefaultDocumentTypeLabel,
  getSupportedPermitTypesForJurisdiction,
  getTodayIsoDate,
  inferDefaultJurisdictionForDocCategory,
  inferDefaultPermitType,
  type AdditionalDocumentCategory,
  type AdditionalTravelDocument,
  type DocumentEntryAllowance,
  type DocumentRestrictionScope,
  type DocumentValidityStatus,
  type ResidencePermitProfile,
  type ResidencePermitType,
  type ResidenceStatusCategory,
} from '../engine';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import { searchCountries } from '../lib/geo/countrySearch';
import type { TravelProfileSelection, VisualOverlayMode } from '../types/map';

interface TravelProfilePanelProps {
  catalog: NormalizedCountryProperties[];
  profile: TravelProfileSelection;
  overlayMode: VisualOverlayMode;
  isEvaluating?: boolean;
  allowVisualTestMode?: boolean;
  isMobileOpen: boolean;
  onSetMobileOpen: (open: boolean) => void;
  onChangeCitizenship: (iso2: string | null) => void;
  onChangeResidence: (iso2: string | null) => void;
  onChangeResidencePermit: (permit: ResidencePermitProfile | null) => void;
  onAddAdditionalDocument: (doc: AdditionalTravelDocument) => void;
  onUpdateAdditionalDocument: (doc: AdditionalTravelDocument) => void;
  onRemoveAdditionalDocument: (documentId: string) => void;
  onChangeOverlayMode: (mode: VisualOverlayMode) => void;
  onResetProfile: () => void;
}

const STATUS_CATEGORIES: ResidenceStatusCategory[] = [
  'standard',
  'skilled_professional',
  'golden_long_term',
  'investor_executive',
];

const DOC_CATEGORIES: AdditionalDocumentCategory[] = [
  'us_visa',
  'uk_visa',
  'schengen_visa',
  'canadian_visa',
  'australian_visa',
  'national_visa',
  'additional_residence_permit',
];

const DOC_ISSUING_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'US', label: 'United States (US)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'EU', label: 'Schengen Area (EU)' },
  { code: 'DE', label: 'Germany / Schengen (DE)' },
  { code: 'FR', label: 'France / Schengen (FR)' },
  { code: 'ES', label: 'Spain / Schengen (ES)' },
  { code: 'IT', label: 'Italy / Schengen (IT)' },
  { code: 'NL', label: 'Netherlands / Schengen (NL)' },
  { code: 'CA', label: 'Canada (CA)' },
  { code: 'AU', label: 'Australia (AU)' },
  { code: 'JP', label: 'Japan (JP)' },
  { code: 'SG', label: 'Singapore (SG)' },
  { code: 'KR', label: 'South Korea (KR)' },
  { code: 'NZ', label: 'New Zealand (NZ)' },
  { code: 'IE', label: 'Ireland (IE)' },
  { code: 'AE', label: 'United Arab Emirates (AE)' },
  { code: 'SA', label: 'Saudi Arabia (SA)' },
];

export function TravelProfilePanel({
  catalog,
  profile,
  overlayMode,
  isEvaluating = false,
  allowVisualTestMode = false,
  isMobileOpen,
  onSetMobileOpen,
  onChangeCitizenship,
  onChangeResidence,
  onChangeResidencePermit,
  onAddAdditionalDocument,
  onUpdateAdditionalDocument,
  onRemoveAdditionalDocument,
  onChangeOverlayMode,
  onResetProfile,
}: TravelProfilePanelProps) {
  const [isCollapsedDesktop, setIsCollapsedDesktop] = useState(false);
  const [passportQuery, setPassportQuery] = useState('');
  const [passportMenuOpen, setPassportMenuOpen] = useState(false);
  const [residenceQuery, setResidenceQuery] = useState('');
  const [residenceMenuOpen, setResidenceMenuOpen] = useState(false);
  const [docsExpanded, setDocsExpanded] = useState(false);

  // Additional document builder draft state (zero PII)
  const [draftCategory, setDraftCategory] = useState<AdditionalDocumentCategory>('us_visa');
  const [draftJurisdiction, setDraftJurisdiction] = useState<string>('US');
  const [draftType, setDraftType] = useState<string>('US B1/B2 Visitor Visa');
  const [draftValidity, setDraftValidity] = useState<DocumentValidityStatus>('valid');
  const [draftExpiry, setDraftExpiry] = useState<string>('');
  const [draftEntry, setDraftEntry] = useState<DocumentEntryAllowance>('multiple');
  const [draftUsed, setDraftUsed] = useState<boolean>(false);
  const [draftRestriction, setDraftRestriction] =
    useState<DocumentRestrictionScope>('unrestricted');

  const selectedCitizenship = useMemo(
    () => catalog.find((c) => c.countryCode === profile.citizenshipIso2) ?? null,
    [catalog, profile.citizenshipIso2]
  );

  const selectedResidence = useMemo(
    () => catalog.find((c) => c.countryCode === profile.residenceIso2) ?? null,
    [catalog, profile.residenceIso2]
  );

  const passportOptions = useMemo(
    () => searchCountries(catalog, passportQuery, { selectablePassportsOnly: true, limit: 15 }),
    [catalog, passportQuery]
  );

  const residenceOptions = useMemo(
    () => searchCountries(catalog, residenceQuery, { selectablePassportsOnly: false, limit: 15 }),
    [catalog, residenceQuery]
  );

  const activePermit: ResidencePermitProfile | null = useMemo(() => {
    if (!profile.residenceIso2) return null;
    if (profile.residencePermit?.issuingJurisdiction === profile.residenceIso2) {
      return profile.residencePermit;
    }
    return {
      issuingJurisdiction: profile.residenceIso2,
      permitType: inferDefaultPermitType(profile.residenceIso2),
      statusCategory: 'standard',
      expiryDate: null,
    };
  }, [profile.residenceIso2, profile.residencePermit]);

  const supportedPermitTypes = useMemo(
    () =>
      profile.residenceIso2
        ? getSupportedPermitTypesForJurisdiction(profile.residenceIso2)
        : [],
    [profile.residenceIso2]
  );

  const todayIso = getTodayIsoDate();
  const isPermitExpired = Boolean(
    activePermit?.expiryDate && activePermit.expiryDate < todayIso
  );

  const attachedDocs = profile.additionalDocuments ?? [];

  const handleCategoryDraftChange = (nextCategory: AdditionalDocumentCategory) => {
    setDraftCategory(nextCategory);
    setDraftJurisdiction(inferDefaultJurisdictionForDocCategory(nextCategory));
    setDraftType(getDefaultDocumentTypeLabel(nextCategory));
  };

  const handleAddDraftDocument = () => {
    const id = `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    onAddAdditionalDocument({
      documentId: id,
      category: draftCategory,
      issuingJurisdiction: draftJurisdiction,
      documentType: draftType.trim() || getDefaultDocumentTypeLabel(draftCategory),
      validityStatus: draftValidity,
      expiryDate: draftExpiry.trim() || null,
      entryAllowance: draftEntry,
      previouslyUsed: draftUsed,
      restrictions: [draftRestriction],
    });
  };

  const panelBody = (
    <div className="max-h-[calc(100dvh-5rem)] space-y-3.5 overflow-y-auto p-3.5">
      {/* Citizenship / Passport */}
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

        <div className="relative">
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

        {passportMenuOpen && (
          <ul
            id="citizenship-listbox"
            role="listbox"
            className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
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
          </ul>
        )}
      </div>

      {/* Country of Legal Residence (Phase 3) */}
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
          ) : (
            <span className="text-[11px] font-normal text-slate-400">Optional</span>
          )}
        </div>

        <div className="relative">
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
            }}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-700"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!selectedResidence && !residenceMenuOpen && (
          <p className="mt-1 text-[11px] leading-snug text-slate-500">
            Add legal residence (e.g. UAE, EU, US, UK) to apply verified residence-based exemptions.
          </p>
        )}

        {residenceMenuOpen && (
          <ul
            id="residence-listbox"
            role="listbox"
            className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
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
          </ul>
        )}

        {/* Residence Permit Attributes (Zero PII) */}
        {selectedResidence && activePermit && (
          <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50/90 p-2.5">
            <div>
              <label
                htmlFor="residence-permit-type"
                className="mb-1 block text-[11px] font-semibold text-slate-700"
              >
                Permit Type
              </label>
              <select
                id="residence-permit-type"
                aria-label="Residence permit type"
                value={activePermit.permitType}
                onChange={(e) =>
                  onChangeResidencePermit({
                    ...activePermit,
                    permitType: e.target.value as ResidencePermitType,
                  })
                }
                className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {supportedPermitTypes.map((t) => (
                  <option key={t} value={t}>
                    {formatPermitTypeLabel(t)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="residence-status-category"
                  className="mb-1 block text-[11px] font-semibold text-slate-700"
                >
                  Status Category
                </label>
                <select
                  id="residence-status-category"
                  aria-label="Residence status category"
                  value={activePermit.statusCategory ?? 'standard'}
                  onChange={(e) =>
                    onChangeResidencePermit({
                      ...activePermit,
                      statusCategory: e.target.value as ResidenceStatusCategory,
                    })
                  }
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {STATUS_CATEGORIES.map((s) => (
                    <option key={s} value={s}>
                      {formatStatusCategoryLabel(s)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="residence-expiry-date"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Expiry (opt.)
                  </label>
                  {activePermit.expiryDate && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeResidencePermit({
                          ...activePermit,
                          expiryDate: null,
                        })
                      }
                      className="text-[10px] font-medium text-slate-500 hover:text-slate-900"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  id="residence-expiry-date"
                  type="date"
                  aria-label="Residence permit expiry date"
                  value={activePermit.expiryDate ?? ''}
                  onChange={(e) =>
                    onChangeResidencePermit({
                      ...activePermit,
                      expiryDate: e.target.value ? e.target.value : null,
                    })
                  }
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {isPermitExpired ? (
              <p className="text-[11px] font-medium text-amber-800">
                Permit expired on {activePermit.expiryDate} — residence exemptions do not qualify.
              </p>
            ) : !selectedCitizenship ? (
              <p className="text-[11px] text-slate-500">
                Select a citizenship passport above to calculate combined eligibility.
              </p>
            ) : null}
          </div>
        )}
      </div>

      {/* Expandable Additional Visas & Permits (Phase 4 Active Builder) */}
      <div className="border-t border-slate-200/80 pt-3">
        <button
          type="button"
          onClick={() => setDocsExpanded((prev) => !prev)}
          aria-expanded={docsExpanded}
          className="flex min-h-[38px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-slate-800 hover:text-slate-950"
        >
          <span className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>Additional Visas & Permits</span>
            {attachedDocs.length > 0 && (
              <span className="font-mono text-[11px] font-normal text-blue-700 tabular-nums">
                ({attachedDocs.length})
              </span>
            )}
          </span>
          {docsExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </button>

        {docsExpanded && (
          <div className="mt-2.5 space-y-3">
            {/* Attached Documents List */}
            {attachedDocs.length > 0 && (
              <ul aria-label="Attached travel documents" className="space-y-2">
                {attachedDocs.map((doc) => {
                  const isDocExpired =
                    doc.validityStatus === 'expired' ||
                    Boolean(doc.expiryDate && doc.expiryDate < todayIso);
                  return (
                    <li
                      key={doc.documentId}
                      className="rounded-lg border border-slate-200 bg-slate-50/90 p-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900">
                            {doc.documentType}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                            <span className="font-mono">{doc.issuingJurisdiction}</span>
                            <span aria-hidden="true">·</span>
                            <span>{doc.entryAllowance} entry</span>
                            <span aria-hidden="true">·</span>
                            <span>{doc.previouslyUsed ? 'Previously used' : 'Unused'}</span>
                            {doc.expiryDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  exp {doc.expiryDate}
                                </span>
                              </>
                            )}
                          </div>
                          {isDocExpired && (
                            <p className="mt-1 text-[11px] font-medium text-amber-800">
                              Expired — excluded from eligibility upgrades
                            </p>
                          )}
                          {doc.validityStatus === 'revoked_or_invalid' && (
                            <p className="mt-1 text-[11px] font-medium text-amber-800">
                              Invalid / revoked — excluded
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${doc.documentType}`}
                          onClick={() => onRemoveAdditionalDocument(doc.documentId)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-900"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-2 flex items-center gap-3 border-t border-slate-200/70 pt-1.5 text-[11px]">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={doc.previouslyUsed}
                            onChange={(e) =>
                              onUpdateAdditionalDocument({
                                ...doc,
                                previouslyUsed: e.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300"
                          />
                          <span>Used</span>
                        </label>
                        <select
                          aria-label={`Entries for ${doc.documentType}`}
                          value={doc.entryAllowance}
                          onChange={(e) =>
                            onUpdateAdditionalDocument({
                              ...doc,
                              entryAllowance: e.target.value as DocumentEntryAllowance,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                        >
                          <option value="multiple">Multiple</option>
                          <option value="double">Double</option>
                          <option value="single">Single</option>
                        </select>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Add Document Form (Zero PII) */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="doc-category"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Category
                  </label>
                  <select
                    id="doc-category"
                    aria-label="Document category"
                    value={draftCategory}
                    onChange={(e) =>
                      handleCategoryDraftChange(e.target.value as AdditionalDocumentCategory)
                    }
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {DOC_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {formatDocumentCategoryLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="doc-jurisdiction"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Issuing Country
                  </label>
                  <select
                    id="doc-jurisdiction"
                    aria-label="Document issuing jurisdiction"
                    value={draftJurisdiction}
                    onChange={(e) => setDraftJurisdiction(e.target.value)}
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {DOC_ISSUING_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="doc-type"
                  className="mb-1 block text-[11px] font-semibold text-slate-700"
                >
                  Document Type
                </label>
                <input
                  id="doc-type"
                  type="text"
                  aria-label="Document type label"
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value)}
                  placeholder="e.g. US B1/B2 Visitor Visa"
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="doc-entry-allowance"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Entries
                  </label>
                  <select
                    id="doc-entry-allowance"
                    aria-label="Number of entries"
                    value={draftEntry}
                    onChange={(e) =>
                      setDraftEntry(e.target.value as DocumentEntryAllowance)
                    }
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="multiple">Multiple entry</option>
                    <option value="double">Double entry</option>
                    <option value="single">Single entry</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="doc-validity-status"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Validity
                  </label>
                  <select
                    id="doc-validity-status"
                    aria-label="Document validity status"
                    value={draftValidity}
                    onChange={(e) =>
                      setDraftValidity(e.target.value as DocumentValidityStatus)
                    }
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="valid">Valid</option>
                    <option value="expired">Expired</option>
                    <option value="revoked_or_invalid">Revoked / invalid</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="doc-expiry-date"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Expiry (opt.)
                  </label>
                  <input
                    id="doc-expiry-date"
                    type="date"
                    aria-label="Document expiry date"
                    value={draftExpiry}
                    onChange={(e) => setDraftExpiry(e.target.value)}
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="doc-restriction"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Restrictions
                  </label>
                  <select
                    id="doc-restriction"
                    aria-label="Document restrictions"
                    value={draftRestriction}
                    onChange={(e) =>
                      setDraftRestriction(e.target.value as DocumentRestrictionScope)
                    }
                    className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="unrestricted">Standard / None</option>
                    <option value="tourism_business_only">Tourism / Business</option>
                    <option value="transit_only">Transit only</option>
                    <option value="electronic_evisa_only">Electronic e-Visa only</option>
                    <option value="physical_sticker_or_card_required">
                      Physical sticker / card
                    </option>
                  </select>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-slate-700">
                <input
                  id="doc-previously-used"
                  type="checkbox"
                  checked={draftUsed}
                  onChange={(e) => setDraftUsed(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                <span>Previously used in issuing jurisdiction</span>
              </label>

              <button
                type="button"
                onClick={handleAddDraftDocument}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add document
              </button>

              <p className="text-[10px] leading-snug text-slate-400">
                Zero-PII: passport numbers, visa numbers, and photos are never collected.
              </p>
            </div>
          </div>
        )}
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

        {!isCollapsedDesktop && panelBody}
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
