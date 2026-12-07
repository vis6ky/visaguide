import type { VisaCategory } from '../../src/engine/types.ts';
import { parseCsvLine } from './visaFreelyAdapter.ts';

export interface TravelRequirementsRawRow {
  destinationSlug: string;
  destinationIso2: string;
  destinationName: string;
  passportCode: string;
  passportName: string;
  requirement: string;
  maxStayDays: number | null;
  sourceUrl: string | null;
  sourceLastVerified: string | null;
  sourceLevel: 'row' | 'policy' | string;
}

export const TRAVEL_REQUIREMENTS_METADATA = {
  name: 'TravelRequirements.info Open Dataset',
  url: 'https://travelrequirements.info/en/data/',
  version: '1.3.0',
  modifiedAt: '2026-10-22',
  license: 'CC-BY-4.0 (AXG Sp. z o.o.)',
} as const;

export function mapTravelRequirementsStatus(rawRequirement: string): VisaCategory {
  const normalized = rawRequirement.trim().toLowerCase();
  switch (normalized) {
    case 'freedom-of-movement':
    case 'visa-free':
      return 'visa_free';
    case 'visa-on-arrival':
      return 'visa_on_arrival';
    case 'evisa':
      return 'evisa';
    case 'eta':
      return 'eta';
    case 'embassy-visa':
    case 'visa-required':
    case 'travel-permit':
      return 'visa_required';
    case 'banned':
      return 'no_admission';
    case 'unconfirmed':
    default:
      return 'unknown';
  }
}

export function parseTravelRequirementsCsv(csvContent: string): TravelRequirementsRawRow[] {
  const lines = csvContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('TravelRequirements CSV appears empty.');
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const rows: TravelRequirementsRawRow[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length !== headers.length) continue;
    const rawStay = cols[6].trim();
    const parsedStay = rawStay ? Number(rawStay) : NaN;
    rows.push({
      destinationSlug: cols[0].trim(),
      destinationIso2: cols[1].trim().toUpperCase(),
      destinationName: cols[2].trim(),
      passportCode: cols[3].trim().toUpperCase(),
      passportName: cols[4].trim(),
      requirement: cols[5].trim(),
      maxStayDays: Number.isInteger(parsedStay) && parsedStay > 0 ? parsedStay : null,
      sourceUrl: cols[11].trim() || null,
      sourceLastVerified: cols[12].trim() || null,
      sourceLevel: cols[13].trim(),
    });
  }
  return rows;
}
