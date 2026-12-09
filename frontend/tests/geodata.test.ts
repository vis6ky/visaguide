import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADM0_A3_OVERRIDES,
  iso2ToFlagEmoji,
  normalizeCountryProperties,
  resolveCountryCode,
} from '../src/lib/geo/normalizeCountry';
import { parseGeospatialData } from '../src/lib/geo/loadBoundaries';
import { searchCountries } from '../src/lib/geo/countrySearch';

const PUBLIC_DATA_DIR = path.resolve(import.meta.dirname, '..', 'public', 'data');

describe('Country ISO Normalization & Territory Handling', () => {
  it('fixes Natural Earth -99 ISO codes for France, Norway, and Kosovo', () => {
    const metrics = {
      centroid: [2, 46] as [number, number],
      bbox: [0, 42, 8, 51] as [number, number, number, number],
    };

    const fr = normalizeCountryProperties(
      { NAME: 'France', ADMIN: 'France', TYPE: 'Country', ISO_A2: '-99', ISO_A2_EH: 'FR', ADM0_A3: 'FRA' },
      metrics
    );
    expect(fr?.countryCode).toBe('FR');
    expect(fr?.iso3).toBe('FRA');

    const no = normalizeCountryProperties(
      { NAME: 'Norway', ADMIN: 'Norway', TYPE: 'Sovereign country', ISO_A2: '-99', ISO_A2_EH: 'NO', ADM0_A3: 'NOR' },
      metrics
    );
    expect(no?.countryCode).toBe('NO');

    const xk = normalizeCountryProperties(
      { NAME: 'Kosovo', ADMIN: 'Kosovo', TYPE: 'Disputed', ISO_A2: '-99', ISO_A2_EH: 'XK', ADM0_A3: 'KOS' },
      metrics
    );
    expect(xk?.countryCode).toBe('XK');
    expect(xk?.isDisputed).toBe(true);
    expect(xk?.entityType).toBe('disputed');
  });

  it('prevents AU collision on Australian external territories and maps disputed -99 regions uniquely', () => {
    const metrics = {
      centroid: [105, -10] as [number, number],
      bbox: [105, -11, 106, -10] as [number, number, number, number],
    };

    const ioa = normalizeCountryProperties(
      { NAME: 'Indian Ocean Ter.', TYPE: 'Dependency', ISO_A2: '-99', ISO_A2_EH: 'AU', ADM0_A3: 'IOA', SOV_A3: 'AU1' },
      metrics
    );
    const atc = normalizeCountryProperties(
      { NAME: 'Ashmore and Cartier Is.', TYPE: 'Dependency', ISO_A2: '-99', ISO_A2_EH: 'AU', ADM0_A3: 'ATC', SOV_A3: 'AU1' },
      metrics
    );
    const sol = normalizeCountryProperties(
      { NAME: 'Somaliland', TYPE: 'Sovereign country', ISO_A2: '-99', ISO_A2_EH: '-99', ADM0_A3: 'SOL' },
      metrics
    );
    const cyn = normalizeCountryProperties(
      { NAME: 'N. Cyprus', TYPE: 'Sovereign country', ISO_A2: '-99', ISO_A2_EH: '-99', ADM0_A3: 'CYN' },
      metrics
    );

    expect(ioa?.countryCode).toBe('AU-IOA');
    expect(ioa?.parentIso2).toBe('AU');
    expect(atc?.countryCode).toBe('AU-ATC');
    expect(sol?.countryCode).toBe('XS-SOL');
    expect(cyn?.countryCode).toBe('XC-NCY');
    expect(Object.keys(ADM0_A3_OVERRIDES).length).toBeGreaterThanOrEqual(10);
  });

  it('handles missing and unsupported country identifiers safely without throwing', () => {
    const map = new Map();
    const jp = normalizeCountryProperties(
      { NAME: 'Japan', ISO_A2: 'JP', ISO_A3: 'JPN', TYPE: 'Sovereign country' },
      { centroid: [138, 36], bbox: [122, 24, 153, 45] }
    )!;
    map.set('JP', jp);

    expect(resolveCountryCode(null, map)).toBeNull();
    expect(resolveCountryCode(undefined, map)).toBeNull();
    expect(resolveCountryCode('', map)).toBeNull();
    expect(resolveCountryCode('-99', map)).toBeNull();
    expect(resolveCountryCode('UNKNOWN_ISO', map)).toBeNull();
    expect(resolveCountryCode('jp', map)?.countryCode).toBe('JP');
    expect(iso2ToFlagEmoji('XS-SOL')).toBe('🏳️');
  });
});

describe('Normalized Production GeoJSON & Catalog Datasets', () => {
  const countriesGeo = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.geo.json'), 'utf8')
  );
  const microstatesGeo = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'microstates.geo.json'), 'utf8')
  );
  const catalogJson = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DATA_DIR, 'countries.catalog.json'), 'utf8')
  );

  it('loads and parses normalized GeoJSON and catalog cleanly with zero -99 or duplicate IDs', () => {
    const parsed = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);

    expect(parsed.countriesGeoJson.features.length).toBeGreaterThan(230);
    expect(parsed.catalog.length).toBe(parsed.countriesGeoJson.features.length);

    const seen = new Set<string>();
    for (const feature of parsed.countriesGeoJson.features) {
      const code = feature.properties.countryCode;
      expect(code).toBeTruthy();
      expect(code).not.toBe('-99');
      expect(seen.has(code)).toBe(false);
      seen.add(code);
    }
  });

  it('throws descriptive errors on malformed GeoJSON or unnormalized -99 data', () => {
    expect(() => parseGeospatialData({}, microstatesGeo, catalogJson)).toThrow(
      /Invalid GeoJSON FeatureCollection/
    );
    expect(() =>
      parseGeospatialData(countriesGeo, microstatesGeo, [{ countryCode: '-99', name: 'Bad' }])
    ).toThrow(/-99/);
  });

  it('represents Hong Kong, Macau, Taiwan, Kosovo, and microstates independently', () => {
    const parsed = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);

    expect(parsed.catalogByCode.get('HK')?.entityType).toBe('sar');
    expect(parsed.catalogByCode.get('MO')?.entityType).toBe('sar');
    expect(parsed.catalogByCode.get('TW')?.countryCode).toBe('TW');
    expect(parsed.catalogByCode.get('XK')?.countryCode).toBe('XK');

    const microCodes = new Set(
      parsed.microstatesGeoJson.features.map((f) => f.properties.countryCode)
    );
    for (const code of ['SG', 'MC', 'VA', 'MT', 'MV', 'BH', 'AD', 'LI', 'SM']) {
      expect(microCodes.has(code)).toBe(true);
    }
  });

  it('searches countries by name, ISO-2, and ISO-3 deterministically', () => {
    const parsed = parseGeospatialData(countriesGeo, microstatesGeo, catalogJson);

    const byIso2 = searchCountries(parsed.catalog, 'JP');
    expect(byIso2[0]?.countryCode).toBe('JP');

    const byIso3 = searchCountries(parsed.catalog, 'FRA');
    expect(byIso3[0]?.countryCode).toBe('FR');

    const byName = searchCountries(parsed.catalog, 'Singap');
    expect(byName[0]?.countryCode).toBe('SG');

    const empty = searchCountries(parsed.catalog, 'NonExistentCountryXYZ');
    expect(empty).toHaveLength(0);
  });
});
