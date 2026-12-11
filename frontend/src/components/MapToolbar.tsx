import { useMemo, useRef, useState } from 'react';
import {
  Globe,
  Map as MapIcon,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type {
  EligibilityResult,
  GlobalSearchMatch,
  SourceRegistryRecord,
} from '@visaguide/shared-types';
import { searchGlobalVisaRecords } from '../utils/eligibilityDisplay';
import type { NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import type { ProjectionMode } from '../types/map';

interface MapToolbarProps {
  catalog: NormalizedCountryProperties[];
  projection: ProjectionMode;
  eligibilityResults?: ReadonlyMap<string, EligibilityResult> | null;
  sources?: readonly SourceRegistryRecord[];
  accountUserLabel?: string | null;
  unreadNotificationCount?: number;
  onChangeProjection: (projection: ProjectionMode) => void;
  onSelectSearchCountry: (country: NormalizedCountryProperties) => void;
  onSelectPassportFromSearch?: (iso2: string) => void;
  onOpenAccount?: (tab?: 'account' | 'travellers' | 'trips' | 'notifications' | 'privacy') => void;
  onOpenGovernance?: () => void;
}

export function MapToolbar({
  catalog,
  projection,
  eligibilityResults = null,
  sources = [],
  accountUserLabel = null,
  unreadNotificationCount = 0,
  onChangeProjection,
  onSelectSearchCountry,
  onSelectPassportFromSearch,
  onOpenAccount,
  onOpenGovernance,
}: MapToolbarProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const catalogByCode = useMemo(
    () => new Map(catalog.map((c) => [c.countryCode, c])),
    [catalog]
  );

  const matches: GlobalSearchMatch[] = useMemo(() => {
    if (!query.trim()) return [];
    return searchGlobalVisaRecords({
      query,
      catalog,
      resultsByDestination: eligibilityResults,
      sources,
      limitPerGroup: 6,
    });
  }, [catalog, query, eligibilityResults, sources]);

  const handlePick = (match: GlobalSearchMatch) => {
    if (match.kind === 'passport' && match.passportCode && onSelectPassportFromSearch) {
      onSelectPassportFromSearch(match.passportCode);
    } else if (match.countryCode) {
      const country = catalogByCode.get(match.countryCode);
      if (country) onSelectSearchCountry(country);
    }
    setQuery('');
    setIsOpen(false);
    setHighlightedIndex(0);
    inputRef.current?.blur();
  };

  return (
    <div className="pointer-events-auto flex flex-row-reverse flex-wrap items-center justify-end gap-2">
      {/* 1. User Profile Icon (First on the right) */}
      {onOpenAccount && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={() =>
              onOpenAccount(unreadNotificationCount > 0 ? 'notifications' : 'account')
            }
            aria-label={
              accountUserLabel
                ? unreadNotificationCount > 0
                  ? `Account & Notifications (${unreadNotificationCount} unread): ${accountUserLabel}`
                  : `Account & Trips: ${accountUserLabel}`
                : 'Sign in, saved trips and account'
            }
            title={
              accountUserLabel
                ? unreadNotificationCount > 0
                  ? `Signed in as ${accountUserLabel} (${unreadNotificationCount} unread notifications)`
                  : `Signed in as ${accountUserLabel}`
                : 'Sign in / Saved Trips'
            }
            className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/90 bg-white/95 text-slate-700 shadow-md shadow-slate-950/15 backdrop-blur-md transition-transform hover:scale-105 hover:bg-slate-50 hover:text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {accountUserLabel ? (
              <span className="text-xs font-semibold uppercase text-blue-700">
                {accountUserLabel.trim().charAt(0)}
              </span>
            ) : (
              <User className="h-4 w-4 text-slate-600" aria-hidden="true" />
            )}
            {accountUserLabel && unreadNotificationCount > 0 ? (
              <span
                aria-label={`${unreadNotificationCount} unread notifications`}
                className="absolute -top-1 -right-1 flex min-w-[18px] h-[18px] items-center justify-center rounded-full border-2 border-white bg-blue-600 px-1 font-mono text-[10px] font-semibold leading-none tabular-nums text-white"
              >
                {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
              </span>
            ) : accountUserLabel ? (
              <span
                className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500"
                aria-hidden="true"
              />
            ) : null}
          </button>
        </div>
      )}

      {/* 2. Data Governance / Admin Review Entry */}
      {onOpenGovernance && (
        <button
          type="button"
          onClick={onOpenGovernance}
          aria-label="Open data governance and admin review"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md shadow-slate-950/15 backdrop-blur-md hover:bg-slate-50 hover:text-slate-950"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
          <span className="hidden lg:inline">Governance</span>
        </button>
      )}

      {/* 3. Projection Switcher (Mercator default vs 3D Globe) */}
      <div
        role="group"
        aria-label="Map projection mode"
        className="flex items-center rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-md shadow-slate-950/15 backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => onChangeProjection('mercator')}
          aria-pressed={projection === 'mercator'}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
            projection === 'mercator'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Mercator
        </button>
        <button
          type="button"
          onClick={() => onChangeProjection('globe')}
          aria-pressed={projection === 'globe'}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
            projection === 'globe'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          Globe
        </button>
      </div>

      {/* 4. Global Search Box (Destinations, Passports, Eligibility & Sources) */}
      <div className="relative w-full min-w-[200px] sm:w-[290px]">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            aria-label="Search destination country"
            placeholder="Search country, passport, visa or source..."
            value={query}
            onFocus={() => setIsOpen(true)}
            onBlur={() => {
              setTimeout(() => setIsOpen(false), 160);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
              setHighlightedIndex(0);
            }}
            onKeyDown={(e) => {
              if (!matches.length) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex((i) => Math.min(i + 1, matches.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = matches[highlightedIndex];
                if (picked && picked.kind !== 'source') {
                  handlePick(picked);
                }
              } else if (e.key === 'Escape') {
                setIsOpen(false);
              }
            }}
            className="min-h-[44px] w-full rounded-xl border border-slate-200/90 bg-white/95 pr-9 pl-9 text-sm text-slate-900 shadow-md shadow-slate-950/15 backdrop-blur-md placeholder:text-slate-400 focus:border-blue-600 focus:outline-none md:min-h-[40px]"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                setIsOpen(false);
              }}
              className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {isOpen && query.trim().length > 0 && (
          <ul
            role="listbox"
            aria-label="Destination search results"
            className="absolute z-50 mt-1.5 max-h-80 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-2.5 text-xs text-slate-500">
                No matching country, passport, visa category, or source found.
              </li>
            ) : (
              matches.map((match, idx) => (
                <li key={match.id}>
                  {match.kind === 'source' && match.sourceUrl?.startsWith('https://') ? (
                    <a
                      href={match.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        setQuery('');
                        setIsOpen(false);
                      }}
                      className={`flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${
                        idx === highlightedIndex
                          ? 'bg-blue-50 text-blue-900'
                          : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{match.title}</div>
                        <div className="truncate text-[11px] text-slate-500">
                          {match.subtitle}
                        </div>
                      </div>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                        {match.kind}
                      </span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePick(match);
                      }}
                      className={`flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${
                        idx === highlightedIndex
                          ? 'bg-blue-50 text-blue-900'
                          : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{match.title}</div>
                        <div className="truncate text-[11px] text-slate-500">
                          {match.subtitle}
                        </div>
                      </div>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                        {match.kind}
                      </span>
                    </button>
                  )}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
