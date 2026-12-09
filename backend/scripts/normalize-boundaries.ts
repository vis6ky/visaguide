import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeCountryProperties,
  type NormalizedCountryProperties,
  type RawNaturalEarthProperties,
} from './lib/normalizeCountry.ts';

interface GeoJsonGeometry {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][] | number[][][][];
}

interface GeoJsonFeature {
  type: 'Feature';
  properties: RawNaturalEarthProperties;
  geometry: GeoJsonGeometry;
}

interface GeoJsonCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

function roundCoords(coords: unknown, precision = 4): unknown {
  if (typeof coords === 'number') {
    return Number(coords.toFixed(precision));
  }
  if (Array.isArray(coords)) {
    return coords.map((item) => roundCoords(item, precision));
  }
  return coords;
}

function computeBboxAndCentroid(geometry: GeoJsonGeometry): {
  bbox: [number, number, number, number];
  centroid: [number, number];
} {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visitRing = (ring: number[][]) => {
    for (const point of ring) {
      const lng = point[0];
      const lat = point[1];
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };

  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates as number[][][]) {
      visitRing(ring);
    }
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates as number[][][][]) {
      for (const ring of poly) {
        visitRing(ring);
      }
    }
  }

  // Clamp antimeridian-crossing countries (e.g., RU, FJ, US, KI) nicely for bbox
  const bbox: [number, number, number, number] = [
    Number(minLng.toFixed(4)),
    Number(minLat.toFixed(4)),
    Number(maxLng.toFixed(4)),
    Number(maxLat.toFixed(4)),
  ];
  const centroid: [number, number] = [
    Number(((minLng + maxLng) / 2).toFixed(4)),
    Number(((minLat + maxLat) / 2).toFixed(4)),
  ];

  return { bbox, centroid };
}

const scriptDir = path.resolve(import.meta.dirname);
const backendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(backendRoot, '..');
const rawPath = path.join(scriptDir, 'raw', 'ne_50m_admin_0_countries.geojson');
const outDir = path.join(backendRoot, 'data');
const frontendDataDir = path.join(repoRoot, 'frontend', 'public', 'data');
fs.mkdirSync(outDir, { recursive: true });

const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8')) as GeoJsonCollection;

const seenCodes = new Set<string>();
const normalizedFeatures: Array<{
  type: 'Feature';
  properties: NormalizedCountryProperties;
  geometry: GeoJsonGeometry;
}> = [];
const catalog: NormalizedCountryProperties[] = [];
const microstateFeatures: Array<{
  type: 'Feature';
  properties: NormalizedCountryProperties;
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}> = [];

for (const feature of raw.features) {
  if (!feature.geometry) continue;
  const metrics = computeBboxAndCentroid(feature.geometry);
  const props = normalizeCountryProperties(feature.properties, metrics);
  if (!props) {
    throw new Error(`Failed to normalize feature: ${JSON.stringify(feature.properties)}`);
  }
  if (seenCodes.has(props.countryCode)) {
    throw new Error(`Duplicate canonical countryCode detected: ${props.countryCode} (${props.name})`);
  }
  seenCodes.add(props.countryCode);

  const roundedGeometry = {
    type: feature.geometry.type,
    coordinates: roundCoords(feature.geometry.coordinates, 4),
  } as GeoJsonGeometry;

  if (props.bbox[2] - props.bbox[0] > 220) {
    const [cLng, cLat] = props.centroid;
    props.bbox = [
      Number(Math.max(-180, cLng - 24).toFixed(4)),
      Number(Math.max(-85, Math.min(props.bbox[1], cLat - 12)).toFixed(4)),
      Number(Math.min(180, cLng + 24).toFixed(4)),
      Number(Math.min(85, Math.max(props.bbox[3], cLat + 12)).toFixed(4)),
    ];
  }

  normalizedFeatures.push({
    type: 'Feature',
    properties: props,
    geometry: roundedGeometry,
  });

  catalog.push(props);

  if (props.isMicrostate) {
    microstateFeatures.push({
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'Point',
        coordinates: props.centroid,
      },
    });
  }
}

catalog.sort((a, b) => a.name.localeCompare(b.name));

const countriesGeoPath = path.join(outDir, 'countries.geo.json');
const microstatesGeoPath = path.join(outDir, 'microstates.geo.json');
const catalogPath = path.join(outDir, 'countries.catalog.json');

fs.writeFileSync(
  countriesGeoPath,
  JSON.stringify({
    type: 'FeatureCollection',
    features: normalizedFeatures,
  })
);

fs.writeFileSync(
  microstatesGeoPath,
  JSON.stringify({
    type: 'FeatureCollection',
    features: microstateFeatures,
  })
);

fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));

if (fs.existsSync(path.dirname(frontendDataDir))) {
  fs.mkdirSync(frontendDataDir, { recursive: true });
  fs.copyFileSync(countriesGeoPath, path.join(frontendDataDir, 'countries.geo.json'));
  fs.copyFileSync(microstatesGeoPath, path.join(frontendDataDir, 'microstates.geo.json'));
  fs.copyFileSync(catalogPath, path.join(frontendDataDir, 'countries.catalog.json'));
}

console.log(`Normalized ${normalizedFeatures.length} country/territory polygons.`);
console.log(`Generated ${microstateFeatures.length} microstate markers.`);
console.log(`GeoJSON size: ${(fs.statSync(countriesGeoPath).size / 1024 / 1024).toFixed(2)} MB`);
