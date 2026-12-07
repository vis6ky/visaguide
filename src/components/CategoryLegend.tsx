import { X } from 'lucide-react';
import type { CategoryCounts, EligibilityCategory, VisualOverlayMode } from '../types/map';
import { ELIGIBILITY_CATEGORIES } from '../lib/map/colorScale';

interface CategoryLegendProps {
  counts: CategoryCounts;
  overlayMode: VisualOverlayMode;
  citizenshipIso2: string | null;
  residenceIso2?: string | null;
  residenceModifiedCount?: number;
  documentModifiedCount?: number;
  visaHeldCount?: number;
  moreInfoRequiredCount?: number;
  verifiedCount?: number;
  datasetVersion?: string | null;
  lastUpdatedAt?: string | null;
  activeFilterCategory: EligibilityCategory | null;
  onToggleFilterCategory: (category: EligibilityCategory) => void;
}

export function CategoryLegend({
  counts,
  overlayMode,
  citizenshipIso2,
  residenceIso2 = null,
  residenceModifiedCount = 0,
  documentModifiedCount = 0,
  visaHeldCount = 0,
  moreInfoRequiredCount = 0,
  verifiedCount = 0,
  datasetVersion = null,
  lastUpdatedAt = null,
  activeFilterCategory,
  onToggleFilterCategory,
}: CategoryLegendProps) {
  return (
    <section
      aria-label="Visa eligibility color legend"
      className="pointer-events-auto w-full max-w-6xl rounded-2xl border border-slate-200/90 bg-white/95 p-2.5 sm:p-3 text-slate-900 shadow-xl shadow-slate-950/15 backdrop-blur-md transition-all duration-200"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-bold tracking-tight text-slate-900">
              Eligibility Legend
            </h2>
            {overlayMode !== 'visual_test_sample' && citizenshipIso2 && (lastUpdatedAt || datasetVersion) && (
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {datasetVersion ? `${datasetVersion} · ` : ''}
                {lastUpdatedAt ? `Updated ${lastUpdatedAt.slice(0, 10)}` : ''}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
            <span>
              {overlayMode === 'visual_test_sample'
                ? 'Test preview'
                : citizenshipIso2
                  ? `${verifiedCount} official`
                  : 'Neutral baseline'}
            </span>
            {overlayMode !== 'visual_test_sample' &&
              citizenshipIso2 &&
              residenceIso2 &&
              residenceModifiedCount > 0 && (
                <span className="font-semibold text-emerald-700">
                  +{residenceModifiedCount} via {residenceIso2}
                </span>
              )}
            {overlayMode !== 'visual_test_sample' &&
              citizenshipIso2 &&
              documentModifiedCount > 0 && (
                <span className="font-semibold text-blue-700">
                  +{documentModifiedCount} via visas
                </span>
              )}
            {overlayMode !== 'visual_test_sample' &&
              citizenshipIso2 &&
              visaHeldCount > 0 && (
                <span className="font-semibold text-teal-700">
                  {visaHeldCount} held
                </span>
              )}
            {overlayMode !== 'visual_test_sample' &&
              citizenshipIso2 &&
              moreInfoRequiredCount > 0 && (
                <span className="font-semibold text-amber-700">
                  {moreInfoRequiredCount} need info
                </span>
              )}
            {overlayMode !== 'visual_test_sample' &&
              citizenshipIso2 &&
              counts.unknown > 0 && (
                <span className="text-slate-600">
                  {counts.unknown} unknown
                </span>
              )}
          </div>
        </div>
        {activeFilterCategory && (
          <button
            type="button"
            onClick={() => onToggleFilterCategory(activeFilterCategory)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            Clear filter
          </button>
        )}
      </div>

      <div className="flex w-full items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar flex-nowrap py-0.5">
        {ELIGIBILITY_CATEGORIES.map((item) => {
          const isActive = activeFilterCategory === item.id;
          const count = counts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggleFilterCategory(item.id)}
              aria-pressed={isActive}
              title={item.description}
              className={`flex min-h-[34px] flex-1 shrink-0 items-center justify-between gap-1 sm:gap-1.5 rounded-lg border px-2 py-1 text-left transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-slate-200/80 bg-slate-50/70 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-black/10"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium whitespace-nowrap">
                  <span className="mr-0.5 sm:mr-1" aria-hidden="true">
                    {item.symbol}
                  </span>
                  {item.shortLabel}
                </span>
              </span>
              <span
                className={`ml-1 sm:ml-1.5 font-mono text-xs tabular-nums ${
                  isActive ? 'text-slate-200' : 'text-slate-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {overlayMode !== 'visual_test_sample' && citizenshipIso2 && counts.unknown > 0 && (
        <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
          {verifiedCount + moreInfoRequiredCount < 100
            ? `Partial Tier 1/2 official verification (${verifiedCount + moreInfoRequiredCount} rules covered): ${counts.unknown} destinations remain Grey until verified — never treated as visa refusals.`
            : `${counts.unknown} Grey destinations reflect unverified, conflicting, or unavailable official rules — not visa refusals.`}
        </p>
      )}
    </section>
  );
}
