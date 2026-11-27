import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe2,
  Info,
  MapPin,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  ConfidenceStatus,
  DocumentEligibilityResult,
  EligibilityBasis,
  EligibilityResult,
  ResidenceEligibilityResult,
} from '../engine/types';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import type { CountryVisualState } from '../types/map';
import { CATEGORY_META_MAP } from '../lib/map/colorScale';

interface CountryDetailPanelProps {
  country: NormalizedCountryProperties | null;
  visualState: CountryVisualState | null;
  eligibilityResult: EligibilityResult | null;
  citizenshipName: string | null;
  residenceName?: string | null;
  onClose: () => void;
}

function formatEntityLabel(entityType: NormalizedCountryProperties['entityType']): string {
  switch (entityType) {
    case 'sovereign':
      return 'Sovereign jurisdiction';
    case 'sar':
      return 'Special Administrative Region';
    case 'territory':
      return 'Overseas / Dependent Territory';
    case 'disputed':
      return 'Disputed / Partially Recognized';
    case 'indeterminate':
      return 'Special / Indeterminate Region';
  }
}

function formatConfidenceLabel(status: ConfidenceStatus): string {
  switch (status) {
    case 'verified_official':
      return 'Verified official source';
    case 'partially_verified':
      return 'Partially verified (shown as Unknown)';
    case 'unverified':
      return 'Unverified';
    case 'expired':
      return 'Expired (requires re-verification)';
    case 'conflicting':
      return 'Conflicting sources (shown as Unknown)';
  }
}

function formatBasisLabel(basis: EligibilityBasis): string {
  switch (basis) {
    case 'passport_only':
      return 'Passport-only';
    case 'residence_only':
      return 'Residence exemption';
    case 'both':
      return 'Citizenship + Residence';
    case 'document_only':
      return 'Additional travel document';
    case 'passport_and_document':
      return 'Citizenship + Additional document';
    case 'residence_and_document':
      return 'Residence + Additional document';
    case 'combined':
      return 'Combined (Passport + Residence + Document)';
    case 'unknown':
      return 'Unconfirmed / Unknown';
  }
}

function formatResidenceOutcomeLabel(res: ResidenceEligibilityResult): string {
  if (res.status === 'qualified' && res.category) {
    const meta = CATEGORY_META_MAP[res.category];
    return `${meta.symbol} ${meta.label}`;
  }
  switch (res.status) {
    case 'expired':
      return 'Expired (does not qualify)';
    case 'not_qualified':
      return 'Does not qualify';
    case 'conflicting':
      return 'Conflicting official rules';
    case 'partially_verified':
    case 'unverified':
      return 'Unverified (not applied)';
    case 'missing':
      return 'No residence exemption';
    default:
      return 'Not applicable';
  }
}

function formatDocumentOutcomeLabel(docRes: DocumentEligibilityResult): string {
  if (docRes.status === 'qualified' && docRes.category) {
    const meta = CATEGORY_META_MAP[docRes.category];
    return `${meta.symbol} ${meta.label}`;
  }
  switch (docRes.status) {
    case 'expired':
      return 'Expired (does not qualify)';
    case 'not_qualified':
      return 'Conditions not met';
    case 'conflicting':
      return 'Conflicting official rules';
    case 'partially_verified':
    case 'unverified':
      return 'Unverified (not applied)';
    case 'missing':
      return 'No document exemption';
    default:
      return 'Not applicable';
  }
}

export function CountryDetailPanel({
  country,
  visualState,
  eligibilityResult,
  citizenshipName,
  residenceName = null,
  onClose,
}: CountryDetailPanelProps) {
  if (!country) return null;

  const category = eligibilityResult?.category ?? visualState?.category ?? 'neutral';
  const categoryMeta = category !== 'neutral' ? CATEGORY_META_MAP[category] : null;
  const isTestSample = Boolean(visualState?.isTestSample);
  const isVerifiedOfficial =
    eligibilityResult?.confidenceStatus === 'verified_official';
  const citizenshipSnap = eligibilityResult?.citizenshipResult ?? null;
  const residenceSnap = eligibilityResult?.residenceResult ?? null;
  const documentSnap = eligibilityResult?.documentResult ?? null;
  const citizenshipMeta = citizenshipSnap
    ? CATEGORY_META_MAP[citizenshipSnap.category]
    : null;

  return (
    <aside
      aria-label={`Details for ${country.name}`}
      className="pointer-events-auto fixed inset-x-0 bottom-0 z-40 flex max-h-[72dvh] flex-col rounded-t-2xl border border-slate-200/90 bg-white/98 text-slate-900 shadow-2xl shadow-slate-950/30 backdrop-blur-md md:inset-x-auto md:top-4 md:right-4 md:bottom-4 md:max-h-none md:w-[400px] md:rounded-xl"
    >
      <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl leading-none" aria-hidden="true">
              {country.flag}
            </span>
            <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {country.name}
            </h2>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {country.officialName}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <span className="font-mono font-medium text-slate-800 tabular-nums">
              {country.countryCode}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-500 tabular-nums">{country.iso3}</span>
            <span aria-hidden="true">·</span>
            <span>{country.region}</span>
            <span aria-hidden="true">·</span>
            <span>{formatEntityLabel(country.entityType)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close country details"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 md:min-h-[36px] md:min-w-[36px]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Final Eligibility Status Card */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Final Eligibility
            </span>
            {categoryMeta ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: categoryMeta.color }}
                  aria-hidden="true"
                />
                {categoryMeta.symbol} {categoryMeta.label}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-500"
                  aria-hidden="true"
                />
                Neutral / Unselected
              </span>
            )}
          </div>

          {isTestSample ? (
            <div className="mt-2.5 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <p>
                <strong>Visual Test Mode active:</strong> Synthetic test color for rendering check only — not real visa eligibility.
              </p>
            </div>
          ) : eligibilityResult && citizenshipName ? (
            <div className="mt-2.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Eligibility basis</span>
                <span className="text-right font-semibold text-slate-900">
                  {formatBasisLabel(eligibilityResult.eligibilityBasis)}
                </span>
              </div>
              {eligibilityResult.qualifyingDocumentLabel && (
                <div className="flex items-start justify-between gap-2 text-slate-600">
                  <span className="shrink-0">Benefit document</span>
                  <span className="text-right font-medium text-blue-800">
                    {eligibilityResult.qualifyingDocumentLabel}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Verification status</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    isVerifiedOfficial ? 'text-emerald-700' : 'text-slate-700'
                  }`}
                >
                  {isVerifiedOfficial && (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {formatConfidenceLabel(eligibilityResult.confidenceStatus)}
                </span>
              </div>
              {isVerifiedOfficial && (
                <>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Maximum stay</span>
                    <span className="font-mono font-medium text-slate-900 tabular-nums">
                      {eligibilityResult.maxStayDays !== null
                        ? `${eligibilityResult.maxStayDays} days`
                        : 'Unrestricted / per status'}
                    </span>
                  </div>
                  {eligibilityResult.stayPeriodNotes && (
                    <p className="pt-1 leading-relaxed text-slate-600">
                      {eligibilityResult.stayPeriodNotes}
                    </p>
                  )}
                </>
              )}
            </div>
          ) : citizenshipName && country.countryCode === 'AQ' ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Antarctica is governed by the Antarctic Treaty System rather than a national visa regime and is excluded from passport eligibility counters.
            </p>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              No citizenship selected yet. Select a passport in the Travel Profile panel to evaluate verified passport entry eligibility.
            </p>
          )}
        </div>

        {/* Citizenship vs. Residence vs. Additional Documents Breakdown (Phases 3 & 4) */}
        {!isTestSample && eligibilityResult && citizenshipName && (
          <div
            aria-label="Citizenship and residence evaluation breakdown"
            className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs"
          >
            <h3 className="text-xs font-semibold text-slate-800">
              Evaluation Breakdown
            </h3>

            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Citizenship ({citizenshipName})</span>
              {citizenshipMeta ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                  <span
                    className="inline-block h-2 w-2 rounded-sm"
                    style={{ backgroundColor: citizenshipMeta.color }}
                    aria-hidden="true"
                  />
                  {citizenshipMeta.label}
                </span>
              ) : (
                <span className="font-medium text-slate-700">Unknown</span>
              )}
            </div>

            {residenceSnap && (
              <>
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>
                    Residence ({residenceName ?? residenceSnap.issuingJurisdiction})
                  </span>
                  <span
                    className={`font-medium ${
                      residenceSnap.status === 'qualified'
                        ? 'text-emerald-700'
                        : residenceSnap.status === 'expired' ||
                            residenceSnap.status === 'conflicting'
                          ? 'text-amber-800'
                          : 'text-slate-700'
                    }`}
                  >
                    {formatResidenceOutcomeLabel(residenceSnap)}
                  </span>
                </div>

                {residenceSnap.recognizedResidenceCategory && (
                  <div className="flex items-start justify-between gap-3 text-slate-600">
                    <span className="shrink-0">Recognized category</span>
                    <span className="text-right font-medium text-slate-900">
                      {residenceSnap.recognizedResidenceCategory}
                    </span>
                  </div>
                )}
              </>
            )}

            {documentSnap && (
              <div className="space-y-1.5 border-t border-slate-100 pt-2">
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Additional Documents</span>
                  <span
                    className={`font-medium ${
                      documentSnap.status === 'qualified'
                        ? 'text-blue-700'
                        : documentSnap.status === 'expired' ||
                            documentSnap.status === 'conflicting'
                          ? 'text-amber-800'
                          : 'text-slate-700'
                    }`}
                  >
                    {formatDocumentOutcomeLabel(documentSnap)}
                  </span>
                </div>

                {documentSnap.evaluatedDocuments.map((ev) => (
                  <div
                    key={ev.documentId}
                    className="flex items-start justify-between gap-2 text-[11px] text-slate-500"
                  >
                    <span className="truncate">{ev.documentLabel}</span>
                    <span className="shrink-0 font-medium text-slate-700">
                      {ev.status === 'qualified' && ev.visaCategory
                        ? CATEGORY_META_MAP[ev.visaCategory].shortLabel
                        : ev.status === 'expired'
                          ? 'Expired'
                          : ev.status === 'not_qualified'
                            ? 'Not qualified'
                            : ev.status === 'conflicting'
                              ? 'Conflicting'
                              : ev.status === 'partially_verified' || ev.status === 'unverified'
                                ? 'Unverified'
                                : 'No rule'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {eligibilityResult.requiredCombination && (
              <div className="flex items-start justify-between gap-3 border-t border-slate-100 pt-2 text-slate-600">
                <span className="shrink-0">Required combination</span>
                <span className="text-right font-medium text-slate-900">
                  {eligibilityResult.requiredCombination}
                </span>
              </div>
            )}

            {(eligibilityResult.basisExplanation ||
              residenceSnap?.reason ||
              documentSnap?.reason) && (
              <p className="rounded-md bg-slate-50 px-2.5 py-2 leading-relaxed text-slate-700">
                {eligibilityResult.basisExplanation ??
                  documentSnap?.reason ??
                  residenceSnap?.reason}
              </p>
            )}
          </div>
        )}

        {/* Warnings for partially verified / unverified / expired / conflicting */}
        {eligibilityResult && eligibilityResult.warnings.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">Verification Notice</p>
                {eligibilityResult.warnings.map((warning, i) => (
                  <p key={i} className="leading-relaxed text-slate-600">
                    {warning}
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Conditions (Verified Official only) */}
        {isVerifiedOfficial && eligibilityResult.conditions.length > 0 && (
          <div className="space-y-2 border-t border-slate-200/80 pt-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Entry Conditions & Restrictions
            </h3>
            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
              {eligibilityResult.conditions.map((cond, idx) => (
                <li key={idx}>{cond}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Official Sources & Provenance */}
        {eligibilityResult && eligibilityResult.sources.length > 0 && (
          <div className="space-y-2 border-t border-slate-200/80 pt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                Sources & Verification
              </h3>
              {eligibilityResult.lastVerifiedAt && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Verified {eligibilityResult.lastVerifiedAt}
                </span>
              )}
            </div>
            <ul className="space-y-1.5">
              {eligibilityResult.sources.map((src) => {
                const isSafeHttps = src.url.startsWith('https://');
                return (
                  <li
                    key={src.sourceId}
                    className="rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-xs"
                  >
                    <div className="font-medium text-slate-800">{src.authorityName}</div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {src.sourceType === 'official_gov'
                          ? 'Official government portal'
                          : src.sourceType === 'official_embassy'
                            ? 'Official diplomatic mission'
                            : 'Research baseline (MIT)'}
                      </span>
                      {isSafeHttps && (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                        >
                          Open source
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Jurisdiction & Coordinates Metadata */}
        <div className="space-y-2.5 border-t border-slate-200/80 pt-3">
          <h3 className="text-xs font-semibold text-slate-800">
            Jurisdiction Details
          </h3>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-slate-500">Subregion</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{country.subregion}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Coordinates</dt>
              <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                {country.centroid[1].toFixed(2)}, {country.centroid[0].toFixed(2)}
              </dd>
            </div>
            {country.parentIso2 && (
              <div>
                <dt className="text-slate-500">Parent Authority</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {country.parentIso2}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-slate-500">Passport Profile Support</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {country.isSelectablePassport
                  ? 'Selectable passport'
                  : 'Destination / Territory only'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Special Territory / Microstate / Disputed Notice */}
        {(country.entityType !== 'sovereign' || country.isMicrostate || country.isDisputed) && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              {country.isDisputed ? (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              ) : country.isMicrostate ? (
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
              ) : (
                <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">
                  {country.isDisputed
                    ? 'Disputed or Partially Recognized Territory'
                    : country.entityType === 'sar'
                      ? 'Separate Immigration Jurisdiction (SAR)'
                      : country.entityType === 'territory'
                        ? 'Separate Territory / Dependency'
                        : 'Microstate Jurisdiction'}
                </p>
                <p className="leading-relaxed text-slate-600">
                  {country.isDisputed
                    ? 'This boundary represents a disputed or partially recognized jurisdiction and is kept distinct from neighboring states.'
                    : country.entityType !== 'sovereign'
                      ? 'This jurisdiction can maintain entry rules that differ from its parent state and is evaluated independently.'
                      : 'Displayed with an enhanced map marker at world zoom levels so small territories remain easy to inspect and click.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Legal Disclaimer */}
      <div className="border-t border-slate-200/80 bg-slate-50/90 px-4 py-3 text-[11px] leading-relaxed text-slate-500 md:rounded-b-xl">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            Informational guidance only. Final entry permission is determined exclusively by destination immigration and border authorities.
          </p>
        </div>
      </div>
    </aside>
  );
}
