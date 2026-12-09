import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type MapGeoJSONFeature,
  type MapMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(maplibreWorkerUrl);
import type { LoadedGeospatialData } from '../lib/geo/loadBoundaries';
import { resolveCountryCode, type NormalizedCountryProperties } from '../lib/geo/normalizeCountry';
import {
  buildMapStyle,
  COUNTRIES_FILL_LAYER_ID,
  MICROSTATES_CIRCLE_LAYER_ID,
} from '../lib/map/mapStyle';
import { syncMapVisualStates } from '../lib/map/featureStateSync';
import type { EligibilityResult } from '@visaguide/shared-types';
import type {
  CountryVisualState,
  EligibilityCategory,
  HoverInfo,
  MapPerformanceSample,
  ProjectionMode,
} from '../types/map';

export interface WorldMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  flyToCountry: (country: NormalizedCountryProperties) => void;
}

interface WorldMapProps {
  geoData: LoadedGeospatialData;
  projection: ProjectionMode;
  visualStates: Map<string, CountryVisualState>;
  eligibilityResults?: Map<string, EligibilityResult> | null;
  selectedCode: string | null;
  activeFilterCategory: EligibilityCategory | null;
  onSelectCountry: (country: NormalizedCountryProperties | null) => void;
  onHoverChange: (hover: HoverInfo | null) => void;
  onBenchmarkSample?: (sample: MapPerformanceSample) => void;
  onMapError?: (message: string) => void;
}

export const WorldMap = forwardRef<WorldMapHandle, WorldMapProps>(function WorldMap(
  {
    geoData,
    projection,
    visualStates,
    eligibilityResults = null,
    selectedCode,
    activeFilterCategory,
    onSelectCountry,
    onHoverChange,
    onBenchmarkSample,
    onMapError,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const hoveredCodeRef = useRef<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Latest refs so MapLibre event listeners always read fresh state without re-binding
  const latestPropsRef = useRef({
    geoData,
    visualStates,
    eligibilityResults,
    selectedCode,
    activeFilterCategory,
    onSelectCountry,
    onHoverChange,
    onBenchmarkSample,
  });
  latestPropsRef.current = {
    geoData,
    visualStates,
    eligibilityResults,
    selectedCode,
    activeFilterCategory,
    onSelectCountry,
    onHoverChange,
    onBenchmarkSample,
  };

  useImperativeHandle(ref, () => ({
    zoomIn() {
      mapRef.current?.zoomIn({ duration: 250 });
    },
    zoomOut() {
      mapRef.current?.zoomOut({ duration: 250 });
    },
    resetView() {
      mapRef.current?.easeTo({
        center: [12, 18],
        zoom: 1.45,
        pitch: 0,
        bearing: 0,
        duration: 500,
      });
    },
    flyToCountry(country: NormalizedCountryProperties) {
      const map = mapRef.current;
      if (!map) return;
      if (country.isMicrostate) {
        map.flyTo({
          center: country.centroid,
          zoom: 5.5,
          duration: 650,
        });
      } else {
        map.fitBounds(
          [
            [country.bbox[0], country.bbox[1]],
            [country.bbox[2], country.bbox[3]],
          ],
          {
            padding: { top: 80, bottom: 80, left: 80, right: 420 },
            maxZoom: 5.5,
            duration: 650,
          }
        );
      }
    },
  }));

  // Initialize MapLibre GL JS instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: MapLibreMap;
    try {
      const style = buildMapStyle(
        geoData.countriesGeoJson,
        geoData.microstatesGeoJson
      );

      map = new MapLibreMap({
        container,
        style,
        center: [12, 18],
        zoom: 1.45,
        minZoom: 0.8,
        maxZoom: 8,
        attributionControl: {
          compact: true,
          customAttribution: 'Boundaries: Natural Earth',
        },
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'WebGL map initialization failed in this browser.';
      setRenderError(message);
      onMapError?.(message);
      return;
    }

    mapRef.current = map;

    const handleLoad = () => {
      isLoadedRef.current = true;
      map.setProjection({ type: projection });
      const {
        geoData: g,
        visualStates: vs,
        selectedCode: sc,
        activeFilterCategory: afc,
        onBenchmarkSample: obs,
      } = latestPropsRef.current;
      const sample = syncMapVisualStates(map, g.catalog, vs, {
        selectedCode: sc,
        hoveredCode: hoveredCodeRef.current,
        activeFilterCategory: afc,
      });
      obs?.(sample);
    };

    const handleError = (e: unknown) => {
      const errObj =
        e && typeof e === 'object' && 'error' in e
          ? (e as { error?: unknown }).error
          : undefined;
      const msg =
        errObj instanceof Error
          ? errObj.message
          : 'Map rendering error occurred.';
      setRenderError(msg);
      onMapError?.(msg);
    };

    const resolveEventCountry = (
      e: MapMouseEvent & { features?: MapGeoJSONFeature[] }
    ): NormalizedCountryProperties | null => {
      const feature = e.features?.[0];
      if (!feature) return null;
      const rawCode =
        (feature.properties?.countryCode as string | undefined) ??
        (typeof feature.id === 'string' ? feature.id : undefined);
      return resolveCountryCode(rawCode, latestPropsRef.current.geoData.catalogByCode);
    };

    const handlePointerMove = (
      e: MapMouseEvent & { features?: MapGeoJSONFeature[] }
    ) => {
      const country = resolveEventCountry(e);
      if (!country) return;

      map.getCanvas().style.cursor = 'pointer';
      const prevHovered = hoveredCodeRef.current;
      hoveredCodeRef.current = country.countryCode;

      if (prevHovered !== country.countryCode) {
        const {
          geoData: g,
          visualStates: vs,
          selectedCode: sc,
          activeFilterCategory: afc,
        } = latestPropsRef.current;
        syncMapVisualStates(map, g.catalog, vs, {
          selectedCode: sc,
          hoveredCode: country.countryCode,
          activeFilterCategory: afc,
        });
      }

      const state = latestPropsRef.current.visualStates.get(country.countryCode);
      const eligibilityResult =
        latestPropsRef.current.eligibilityResults?.get(country.countryCode) ?? null;
      latestPropsRef.current.onHoverChange({
        country,
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        category: state?.category ?? 'neutral',
        eligibilityResult,
      });
    };

    const handlePointerLeave = () => {
      map.getCanvas().style.cursor = '';
      if (hoveredCodeRef.current !== null) {
        hoveredCodeRef.current = null;
        const {
          geoData: g,
          visualStates: vs,
          selectedCode: sc,
          activeFilterCategory: afc,
        } = latestPropsRef.current;
        syncMapVisualStates(map, g.catalog, vs, {
          selectedCode: sc,
          hoveredCode: null,
          activeFilterCategory: afc,
        });
      }
      latestPropsRef.current.onHoverChange(null);
    };

    const handleClick = (
      e: MapMouseEvent & { features?: MapGeoJSONFeature[] }
    ) => {
      // Prioritize microstate circle layer at click coordinates so small islands/states win over background
      const microHits = map.queryRenderedFeatures(e.point, {
        layers: [MICROSTATES_CIRCLE_LAYER_ID],
      });
      const hitFeature = microHits[0] ?? e.features?.[0];
      if (!hitFeature) return;

      const rawCode =
        (hitFeature.properties?.countryCode as string | undefined) ??
        (typeof hitFeature.id === 'string' ? hitFeature.id : undefined);
      const country = resolveCountryCode(
        rawCode,
        latestPropsRef.current.geoData.catalogByCode
      );
      if (country) {
        latestPropsRef.current.onSelectCountry(country);
      }
    };

    map.on('load', handleLoad);
    map.on('error', handleError);
    map.on('mousemove', MICROSTATES_CIRCLE_LAYER_ID, handlePointerMove);
    map.on('mousemove', COUNTRIES_FILL_LAYER_ID, handlePointerMove);
    map.on('mouseleave', COUNTRIES_FILL_LAYER_ID, handlePointerLeave);
    map.on('mouseleave', MICROSTATES_CIRCLE_LAYER_ID, handlePointerLeave);
    map.on('click', MICROSTATES_CIRCLE_LAYER_ID, handleClick);
    map.on('click', COUNTRIES_FILL_LAYER_ID, handleClick);

    return () => {
      isLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // geoData is static once loaded; projection & visualStates handled in dedicated effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoData]);

  // Sync visual states, selection, and legend filters without recreating map or altering projection
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;

    const sample = syncMapVisualStates(map, geoData.catalog, visualStates, {
      selectedCode,
      hoveredCode: hoveredCodeRef.current,
      activeFilterCategory,
    });
    onBenchmarkSample?.(sample);
  }, [geoData, visualStates, selectedCode, activeFilterCategory, onBenchmarkSample]);

  // Switch Mercator <-> Globe projection cleanly while preserving all feature-states
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    map.setProjection({ type: projection });
  }, [projection]);

  if (renderError) {
    return (
      <div
        role="alert"
        className="flex h-full w-full items-center justify-center bg-slate-950 p-6 text-slate-100"
      >
        <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 text-center shadow-xl">
          <h2 className="text-base font-bold text-white">Unable to render world map</h2>
          <p className="mt-2 text-sm text-slate-400">{renderError}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="world-map-canvas"
      className="h-full w-full"
      aria-label="Interactive global visa eligibility world map"
    />
  );
});
