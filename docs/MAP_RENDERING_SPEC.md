# Map Rendering & Geospatial Specification

## 1. Engine & Projection Architecture

- **Engine:** MapLibre GL JS (v5.x)
- **Projections Supported:**
  - **Default:** Mercator (flat world map with clear simultaneous global visibility across all longitudes, optimal for comparing global eligibility at a glance).
  - **Optional Toggle:** 3D Globe (`map.setProjection({ type: 'globe' })`) for distortion-free polar/high-latitude inspection.
- **Basemap Philosophy:** Minimal, distraction-free cartography. Since country polygons *are* the primary information surface, avoid cluttered POI icons, road networks, or noisy terrain textures. Ocean background uses a clean neutral slate/navy palette so the 6 semantic eligibility colors stand out with high contrast.

---

## 2. Geographic Boundary Data & ISO Canonicalization

### Source Selection
- **Primary Geometry:** Natural Earth `ne_50m_admin_0_countries` (Public Domain), simplified via `mapshaper` (`visvalingam` ~15–20% retention, topology-preserving) to keep gzipped GeoJSON size ~400–650 KB while maintaining sharp borders at world and regional zoom levels (zoom 1–7).
- **Microstate & Island Visibility:** Small sovereign nations (e.g., Singapore `SG`, Monaco `MC`, Vatican `VA`, Malta `MT`, Maldives `MV`, Barbados `BB`, Mauritius `MU`) are often invisible at zoom 1.2. Solution:
  - Render polygon fill + subtle border for all states.
  - Supplement microstates below a bounding-box area threshold (`< 2,500 km²`) with crisp **clickable point markers / halos** at low zoom (`zoom < 4`) synchronized to the exact same `EligibilityCategory` color!

### Handling Natural Earth ISO-2 Quirks (`-99`) & Special Territories
Build-time normalization script (`normalize-geojson.ts`) enforces a canonical `countryCode` property on every polygon feature and sets `promoteId: 'countryCode'` on the MapLibre source:

| Natural Earth Feature | Raw `ISO_A2` | Canonical Fix | Territory Handling Rule |
|---|---|---|---|
| **France (Metropolitan)** | `-99` | Read `ISO_A2_EH` -> `FR` | Separate French Guiana (`GF`) / overseas collectivities (`PF`, `NC`, `RE`, `GP`, `MQ`) if separate visa regimes apply, or explicitly map overseas departments vs. collectivities in `countries.json`. |
| **Norway (Mainland)** | `-99` | Read `ISO_A2_EH` -> `NO` | Distinguish Svalbard (`SJ`) if visa/treaty nuances differ from Schengen mainland Norway. |
| **Kosovo** | `-99` | Assign `XK` (`ISO_A2_EH`) | Explicit `disputed` / `partially_recognized` metadata with clear UI note. |
| **Taiwan** | `TW` | `TW` | Modeled as distinct passport & destination jurisdiction. |
| **Hong Kong / Macau** | `HK` / `MO` | `HK` / `MO` | Distinct SARs (`entityType: 'sar'`), separate immigration policies from `CN`. |
| **Northern Cyprus / Somaliland / Western Sahara** | `-99` | Explicit non-ISO internal codes (`XC-NCY`, `XS-SOL`, `EH`) | Rendered in Grey (`unknown`) or explicitly documented status; never accidentally merged or miscolored. |
| **Antarctica (`AQ`)** | `AQ` | Excluded or non-visa informational grey | Filtered from visa category counters or labeled `Special treaty regime`. |

---

## 3. GPU-Accelerated Dynamic Coloring (`feature-state`)

To achieve **< 20ms recoloring** when the user changes Citizenship, Residence, or Additional Visas without re-uploading GeoJSON:

1. **Static Geometry Load (Once):**
   ```ts
   map.addSource('countries', {
     type: 'geojson',
     data: normalizedCountriesGeoJson,
     promoteId: 'countryCode',
   });
   ```
2. **Data-Driven Fill Expression:**
   ```ts
   'fill-color': [
     'match',
     ['feature-state', 'category'],
     'visa_free', '#16A34A',        // Green
     'visa_on_arrival', '#EAB308',  // Yellow
     'evisa', '#2563EB',            // Blue
     'eta', '#9333EA',              // Purple
     'visa_required', '#DC2626',    // Red
     'unknown', '#64748B',          // Grey
     '#475569'                      // Default uninitialized Grey
   ]
   ```
3. **Interactive Highlight States:**
   - `['feature-state', 'hover']`: Increases fill brightness/opacity and thickens country border highlight (`line-width: 2`).
   - `['feature-state', 'selected']`: High-contrast crisp white/slate outline around the selected destination.
   - `['feature-state', 'dimmed']`: Optional legend-filter state (`fill-opacity: 0.2`) when user clicks a legend category (e.g., "Show only Visa-free") to isolate matching countries!
4. **Batch State Sync:** When `EligibilityEngine` returns the updated `Map<string, EligibilityResult>` (~210 entries), a tight loop calls `map.setFeatureState({ source: 'countries', id: iso2 }, { category: result.category })` inside a single animation frame. Zero geometry parsing occurs.

---

## 4. Interaction, Performance & Responsive Layout

- **Hover Tooltip:** Lightweight floating DOM overlay positioned near cursor (using `requestAnimationFrame` throttle), displaying Flag + Name + Category pill + max stay days (no heavy React tree re-renders per mousemove—update a lightweight ref/state only when `hoveredIso2` changes).
- **Search Fly-To:** Selecting a country from search calls `map.fitBounds(country.bbox, { padding: 80, maxZoom: 6, duration: 750 })` and triggers country selection.
- **Responsive Viewport Layout:**
  - **Desktop (`≥ 1024px`):**
    - Top-left: Compact Travel Profile card (Citizenship, Residence, expandable Additional Documents, collapsible to a slim header bar).
    - Top-right / Top-center: Destination Search bar.
    - Bottom-left: Compact 6-color Legend with live Category Counters.
    - Right slide-over panel (`380px–420px` wide): Opens only when a country is selected; map remains interactive on the left.
  - **Mobile (`< 768px`):**
    - Top bar: Search + compact active profile summary chip (tap to open full profile modal/sheet).
    - Bottom compact legend strip (horizontally scrollable or 2×3 grid).
    - Country Details opens as a draggable/scrollable bottom sheet (`65dvh` max height) with swipe/close button.
