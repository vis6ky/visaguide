import type { NormalizedCountryProperties } from './normalizeCountry';

export function searchCountries(
  catalog: NormalizedCountryProperties[],
  query: string,
  options: { selectablePassportsOnly?: boolean; limit?: number } = {}
): NormalizedCountryProperties[] {
  const { selectablePassportsOnly = false, limit = 12 } = options;
  const trimmed = query.trim().toLowerCase();

  const pool = selectablePassportsOnly
    ? catalog.filter((c) => c.isSelectablePassport)
    : catalog.filter((c) => c.countryCode !== 'AQ');

  if (!trimmed) {
    return pool.slice(0, limit);
  }

  const scored: Array<{ country: NormalizedCountryProperties; score: number }> = [];

  for (const country of pool) {
    const code = country.countryCode.toLowerCase();
    const iso3 = country.iso3.toLowerCase();
    const name = country.name.toLowerCase();
    const official = country.officialName.toLowerCase();

    let score = 0;
    if (code === trimmed || iso3 === trimmed) {
      score = 100;
    } else if (name.startsWith(trimmed)) {
      score = 80;
    } else if (official.startsWith(trimmed)) {
      score = 65;
    } else if (name.includes(trimmed)) {
      score = 50;
    } else if (official.includes(trimmed) || code.includes(trimmed)) {
      score = 30;
    }

    if (score > 0) {
      scored.push({ country, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.country.name.localeCompare(b.country.name);
  });

  return scored.slice(0, limit).map((item) => item.country);
}
