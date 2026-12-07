import type { HoverInfo } from '../types/map';
import { CATEGORY_META_MAP } from '../lib/map/colorScale';

interface CountryTooltipProps {
  hoverInfo: HoverInfo | null;
  isTestSample: boolean;
}

export function CountryTooltip({ hoverInfo, isTestSample }: CountryTooltipProps) {
  if (!hoverInfo) return null;

  const { country, x, y, category, eligibilityResult } = hoverInfo;
  const meta = category !== 'neutral' ? CATEGORY_META_MAP[category] : null;

  const offsetX = x + 16;
  const offsetY = y + 16;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed z-50 max-w-[280px] rounded-lg border border-slate-200/90 bg-white/95 px-3 py-2 text-slate-900 shadow-lg shadow-slate-950/20 backdrop-blur-md transition-opacity duration-75"
      style={{
        left: `${Math.min(offsetX, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 290)}px`,
        top: `${Math.min(offsetY, (typeof window !== 'undefined' ? window.innerHeight : 800) - 104)}px`,
      }}
    >
      <div className="flex items-center gap-2">
        <span className="text-base leading-none" aria-hidden="true">
          {country.flag}
        </span>
        <span className="truncate text-sm font-semibold text-slate-900">
          {country.name}
        </span>
        <span className="ml-auto font-mono text-[11px] font-medium text-slate-500 tabular-nums">
          {country.countryCode}
        </span>
      </div>

      <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
        {meta ? (
          <>
            <span
              className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: meta.color }}
              aria-hidden="true"
            />
            <span className="font-medium text-slate-800">
              {meta.symbol} {meta.label}
            </span>
            {eligibilityResult?.confidenceStatus === 'verified_official' &&
              eligibilityResult.maxStayDays !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {eligibilityResult.maxStayDays}d
                  </span>
                </>
              )}
            {isTestSample && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700">Test sample</span>
              </>
            )}
          </>
        ) : (
          <span>Select citizenship to evaluate</span>
        )}
      </div>

      {eligibilityResult?.eligibilityState === 'more_information_required' &&
        eligibilityResult.pendingQuestions &&
        eligibilityResult.pendingQuestions.length > 0 && (
          <div className="mt-0.5 text-[11px] font-medium text-amber-700">
            More info required — click to check {eligibilityResult.pendingQuestions.length === 1 ? 'condition' : `${eligibilityResult.pendingQuestions.length} conditions`}
          </div>
        )}

      {(eligibilityResult?.confidenceStatus === 'partially_verified' ||
        eligibilityResult?.confidenceStatus === 'secondary_source_only') && (
        <div className="mt-0.5 text-[11px] text-slate-500">
          {eligibilityResult.confidenceStatus === 'secondary_source_only'
            ? 'Secondary reference only (pending official verification)'
            : 'Pending official verification'}
        </div>
      )}

      {(country.entityType !== 'sovereign' || country.isMicrostate) && (
        <div className="mt-0.5 text-[11px] text-slate-500">
          {country.entityType === 'sar' && 'Special Administrative Region'}
          {country.entityType === 'territory' && 'Overseas / Dependent Territory'}
          {country.entityType === 'disputed' && 'Disputed / Partially Recognized'}
          {country.entityType === 'indeterminate' && 'Special / Indeterminate Zone'}
          {country.entityType === 'sovereign' && country.isMicrostate && 'Microstate'}
        </div>
      )}
    </div>
  );
}
