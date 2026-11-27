import type { FeatureCollection, Geometry } from 'geojson';
import type { NormalizedCountryProperties } from './normalizeCountry';

export type CountryFeatureCollection = FeatureCollection<Geometry, NormalizedCountryProperties>;

export interface LoadedGeospatialData {
  countriesGeoJson: CountryFeatureCollection;
  microstatesGeoJson: CountryFeatureCollection;
  catalog: NormalizedCountryProperties[];
  catalogByCode: Map<string, NormalizedCountryProperties>;
}

function validateFeatureCollection(
  data: unknown,
  label: string
): asserts data is CountryFeatureCollection {
  if (
    !data ||
    typeof data !== 'object' ||
    (data as { type?: string }).type !== 'FeatureCollection' ||
    !Array.isArray((data as { features?: unknown }).features)
  ) {
    throw new Error(`Invalid GeoJSON FeatureCollection for ${label}`);
  }
}

export function parseGeospatialData(
  countriesJson: unknown,
  microstatesJson: unknown,
  catalogJson: unknown
): LoadedGeospatialData {
  validateFeatureCollection(countriesJson, 'countries');
  validateFeatureCollection(microstatesJson, 'microstates');

  if (!Array.isArray(catalogJson)) {
    throw new Error('Invalid country catalog format: expected array');
  }

  const catalogByCode = new Map<string, NormalizedCountryProperties>();
  for (const entry of catalogJson as NormalizedCountryProperties[]) {
    if (!entry || typeof entry.countryCode !== 'string' || !entry.countryCode) {
      throw new Error('Country catalog entry missing canonical countryCode');
    }
    if (entry.countryCode === '-99') {
      throw new Error(`Unnormalized -99 country code encountered for ${entry.name}`);
    }
    catalogByCode.set(entry.countryCode, entry);
  }

  for (const feature of countriesJson.features) {
    const code = feature.properties?.countryCode;
    if (!code || code === '-99') {
      throw new Error(`GeoJSON feature missing canonical countryCode`);
    }
  }

  return {
    countriesGeoJson: countriesJson,
    microstatesGeoJson: microstatesJson,
    catalog: catalogJson as NormalizedCountryProperties[],
    catalogByCode,
  };
}

export async function loadGeospatialData(basePath = '/data'): Promise<LoadedGeospatialData> {
  const [countriesRes, microstatesRes, catalogRes] = await Promise.all([
    fetch(`${basePath}/countries.geo.json`),
    fetch(`${basePath}/microstates.geo.json`),
    fetch(`${basePath}/countries.catalog.json`),
  ]);

  if (!countriesRes.ok) {
    throw new Error(`Failed to load country boundaries (HTTP ${countriesRes.status})`);
  }
  if (!microstatesRes.ok) {
    throw new Error(`Failed to load microstate markers (HTTP ${microstatesRes.status})`);
  }
  if (!catalogRes.ok) {
    throw new Error(`Failed to load country catalog (HTTP ${catalogRes.status})`);
  }

  const [countriesJson, microstatesJson, catalogJson] = await Promise.all([
    countriesRes.json(),
    microstatesRes.json(),
    catalogRes.json(),
  ]);

  return parseGeospatialData(countriesJson, microstatesJson, catalogJson);
}
