/**
 * The street map behind GPS routes: FitFlow-themed MapLibre styles (dark and
 * light) over OpenFreeMap's OpenStreetMap vector tiles.
 *
 * Why styles of our own: OpenFreeMap's stock "dark" style draws minor roads
 * #181818 and paths rgb(27,27,29) on rgb(12,12,12) — nearly invisible on a
 * phone outdoors. These keep the app's canvas (dark #0A0D0C, light #EDF3F8,
 * DESIGN.md / index.css) but make roads, footpaths, parks, water and street
 * names readable, and leave the route as the only saturated thing on screen.
 *
 * The route's own sources and layers are part of the style, so a live theme
 * switch (`map.setStyle(streetMapStyle(theme), { diff: true })`) only changes
 * paint values: no tile reload, and the route keeps drawing on top.
 *
 * Tiles: OpenFreeMap (https://openfreemap.org) — free, no key, no
 * registration, commercial use allowed; attribution required
 * ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap"), shown by MapLibre's
 * attribution control from the TileJSON. No SLA: the host is this one
 * constant so a self-hosted or paid mirror is a one-line change.
 */
import type { StyleSpecification, ExpressionSpecification, LayerSpecification } from 'maplibre-gl';

export const TILE_HOST = 'https://tiles.openfreemap.org';

/** Must be in the CSP connect-src (scripts/csp-policy.mjs). */
export const STREET_MAP_HOSTS = [TILE_HOST];

export type MapTheme = 'dark' | 'light';

interface Palette {
  canvas: string; residential: string; park: string; parkLine: string; wood: string;
  water: string; waterLine: string; building: string; buildingLine: string;
  path: string; service: string; minor: string; minorCase: string; mid: string; major: string; motorway: string;
  roadCase: string; rail: string;
  labelRoad: string; labelPlace: string; labelPlaceDim: string; labelWater: string; labelPark: string; halo: string;
  boundary: string;
}

const DARK: Palette = {
  canvas: '#0A0D0C', residential: '#0D1110', park: '#0F1E15', parkLine: '#173323', wood: '#0E1B13',
  water: '#0C1B26', waterLine: '#123044', building: '#141A18', buildingLine: '#1D2522',
  path: '#56605B', service: '#232A27', minor: '#2A322E', minorCase: '#0A0D0C', mid: '#363F3A', major: '#434D48', motorway: '#4E5853',
  roadCase: '#0A0D0C', rail: '#2E3532',
  labelRoad: '#9AA39F', labelPlace: '#D4DAD7', labelPlaceDim: '#8B95A8', labelWater: '#5C86A0', labelPark: '#6E9A7C', halo: '#0A0D0C',
  boundary: '#3A4340',
};

/**
 * Light: the app's light canvas family (#EDF3F8 bg, #0B1220 ink, #3F4C60 dim
 * text). Roads are white ribbons with a soft ink-tinted casing, the way light
 * street maps read; parks and water are muted so the route still wins.
 */
const LIGHT: Palette = {
  canvas: '#EDF3F8', residential: '#E8EDF1', park: '#D5E6C9', parkLine: '#B9D3A8', wood: '#CFE2C2',
  water: '#B9D4E3', waterLine: '#9CC2D8', building: '#DFE4EA', buildingLine: '#CBD3DC',
  path: '#7D8A99', service: '#FFFFFF', minor: '#FFFFFF', minorCase: '#D3DAE2', mid: '#FFFFFF', major: '#FFF6DC', motorway: '#FDE7B5',
  roadCase: '#C9D1DA', rail: '#A9B3BF',
  labelRoad: '#3F4C60', labelPlace: '#0B1220', labelPlaceDim: '#626E80', labelWater: '#2F6585', labelPark: '#3B6B2A', halo: '#FFFFFF',
  boundary: '#9AA6B4',
};

/**
 * Route colours per theme. Lime stays the brand on both; on the light map the
 * lime core alone would be 1.1:1 against the canvas, so it rides on a thick
 * ink casing (#0B1220 on #EDF3F8 ≈ 16:1, far above the 3:1 non-text bar) —
 * the casing is what separates the line from the map, the lime is the brand.
 */
export const ROUTE: Record<MapTheme, { line: string; casing: string; casingOpacity: number; start: string; ring: string; dotStroke: string }> = {
  dark: { line: '#CCFF00', casing: '#000000', casingOpacity: 0.85, start: '#F8FAFC', ring: '#000000', dotStroke: '#000000' },
  light: { line: '#CCFF00', casing: '#0B1220', casingOpacity: 1, start: '#FFFFFF', ring: '#0B1220', dotStroke: '#0B1220' },
};

/** Canvas colour per theme, for the box behind the map before tiles arrive. */
export const MAP_CANVAS: Record<MapTheme, string> = { dark: DARK.canvas, light: LIGHT.canvas };

const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];
const FONT_ITALIC = ['Noto Sans Italic'];

/** Line width that grows with zoom: [zoom, px] stops, exponential 1.5. */
const w = (...stops: [number, number][]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.5], ['zoom'], ...stops.flat()] as unknown as ExpressionSpecification;

const isLine: ExpressionSpecification = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const isPoly: ExpressionSpecification = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const cls = (...c: string[]): ExpressionSpecification => ['match', ['get', 'class'], c, true, false];
const name: ExpressionSpecification = ['coalesce', ['get', 'name:latin'], ['get', 'name']];

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

/** The route, its start / finish markers and the live position dot. */
function routeLayers(theme: MapTheme): LayerSpecification[] {
  const r = ROUTE[theme];
  const width = (a: number, b: number, c: number) =>
    ['interpolate', ['linear'], ['zoom'], 10, a, 15, b, 18, c] as unknown as ExpressionSpecification;
  const casingExtra = theme === 'light' ? 1.5 : 0; // a touch thicker on light, so the edge reads
  return [
    { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': r.casing, 'line-width': width(5 + casingExtra, 9 + casingExtra, 14 + casingExtra), 'line-opacity': r.casingOpacity } },
    { id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': r.line, 'line-width': width(2.5, 5, 8) } },
    { id: 'ends', type: 'circle', source: 'ends',
      paint: {
        'circle-radius': 7,
        'circle-color': ['match', ['get', 'kind'], 'start', r.start, r.ring],
        'circle-stroke-color': ['match', ['get', 'kind'], 'start', r.ring, r.line],
        'circle-stroke-width': 3,
      } },
    { id: 'me-accuracy', type: 'circle', source: 'me',
      paint: { 'circle-radius': ['get', 'r'], 'circle-color': theme === 'light' ? r.ring : r.line, 'circle-opacity': theme === 'light' ? 0.10 : 0.12,
        'circle-stroke-color': theme === 'light' ? r.ring : r.line, 'circle-stroke-opacity': 0.35, 'circle-stroke-width': 1 } },
    { id: 'me-dot', type: 'circle', source: 'me',
      paint: { 'circle-radius': 8, 'circle-color': r.line, 'circle-stroke-color': r.dotStroke, 'circle-stroke-width': 3 } },
  ];
}

export function streetMapStyle(theme: MapTheme = 'dark'): StyleSpecification {
  const C = theme === 'light' ? LIGHT : DARK;
  const light = theme === 'light';
  return {
    version: 8,
    name: `FitFlow ${theme}`,
    glyphs: `${TILE_HOST}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      // The TileJSON, never a dated tile path: OpenFreeMap rolls the planet weekly.
      openmaptiles: { type: 'vector', url: `${TILE_HOST}/planet` },
      route: { type: 'geojson', data: EMPTY },
      ends: { type: 'geojson', data: EMPTY },
      me: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': C.canvas } },

      // Land use and cover
      { id: 'landuse-residential', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
        filter: ['all', isPoly, cls('residential', 'suburb', 'neighbourhood')], paint: { 'fill-color': C.residential } },
      { id: 'landcover-wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
        filter: ['all', isPoly, cls('wood', 'forest')], paint: { 'fill-color': C.wood } },
      { id: 'landcover-grass', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
        filter: ['all', isPoly, cls('grass', 'farmland', 'wetland')], paint: { 'fill-color': C.wood, 'fill-opacity': 0.7 } },
      { id: 'landuse-green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
        filter: ['all', isPoly, cls('pitch', 'cemetery', 'stadium', 'playground')], paint: { 'fill-color': C.park, 'fill-opacity': 0.8 } },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park',
        filter: isPoly, paint: { 'fill-color': C.park } },
      { id: 'park-outline', type: 'line', source: 'openmaptiles', 'source-layer': 'park', minzoom: 12,
        filter: isPoly, paint: { 'line-color': C.parkLine, 'line-width': 1 } },

      // Water
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
        filter: ['all', isPoly, ['!=', ['get', 'brunnel'], 'tunnel']], paint: { 'fill-color': C.water } },
      { id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway',
        filter: ['all', isLine, ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'line-color': C.waterLine, 'line-width': w([10, 0.6], [14, 1.5], [18, 6]) } },

      // Buildings
      { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
        paint: { 'fill-color': C.building, 'fill-outline-color': C.buildingLine,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 1] } },

      // Roads. Casings first, then fills, so junctions read as one network.
      { id: 'road-minor-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', isLine, cls('minor', 'service')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.minorCase, 'line-width': w([13, 2], [16, 9], [18, 22]) } },
      // Light only: a soft edge under the bigger roads, or white roads vanish into the pale canvas.
      { id: 'road-major-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 9,
        filter: ['all', isLine, cls('secondary', 'tertiary', 'primary', 'trunk', 'motorway')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadCase, 'line-opacity': light ? 1 : 0, 'line-width': w([9, 1.4], [13, 4.5], [16, 13], [18, 32]) } },
      { id: 'road-service', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', isLine, cls('service', 'track')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.service, 'line-width': w([13, 0.6], [16, 4], [18, 12]) } },
      { id: 'road-minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 11,
        filter: ['all', isLine, cls('minor')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.minor, 'line-width': w([11, 0.5], [14, 2], [16, 7], [18, 20]) } },
      { id: 'road-mid', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 9,
        filter: ['all', isLine, cls('secondary', 'tertiary')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.mid, 'line-width': w([9, 0.6], [13, 2.5], [16, 9], [18, 24]) } },
      { id: 'road-major', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 5,
        filter: ['all', isLine, cls('primary', 'trunk')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.major, 'line-width': w([5, 0.5], [10, 1.6], [13, 3.5], [16, 11], [18, 28]) } },
      { id: 'road-motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 4,
        filter: ['all', isLine, cls('motorway')], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.motorway, 'line-width': w([4, 0.5], [10, 2], [13, 4], [16, 12], [18, 30]) } },
      // Footpaths, cycleways, steps: what a walk or run actually uses. Dashed, like Strava.
      { id: 'road-path', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', isLine, cls('path', 'pedestrian')], layout: { 'line-join': 'round' },
        paint: { 'line-color': C.path, 'line-dasharray': [2, 1.5], 'line-width': w([13, 0.6], [16, 1.6], [18, 3.5]) } },
      { id: 'rail', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 10,
        filter: ['all', isLine, cls('rail', 'transit')],
        paint: { 'line-color': C.rail, 'line-dasharray': [3, 2], 'line-width': w([10, 0.6], [16, 2], [18, 3]) } },

      { id: 'boundary-country', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.boundary, 'line-width': w([2, 0.5], [8, 1.5]) } },

      // Labels
      { id: 'label-water', type: 'symbol', source: 'openmaptiles', 'source-layer': 'water_name', minzoom: 10,
        layout: { 'text-field': name, 'text-font': FONT_ITALIC, 'text-size': 12, 'symbol-placement': 'point' },
        paint: { 'text-color': C.labelWater, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'label-park', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14,
        filter: cls('park'),
        layout: { 'text-field': name, 'text-font': FONT, 'text-size': 11.5, 'text-max-width': 8 },
        paint: { 'text-color': C.labelPark, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'label-road', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', minzoom: 13,
        filter: ['all', isLine, ['!', cls('rail', 'transit')]],
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': FONT,
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 18, 14], 'text-letter-spacing': 0.02 },
        paint: { 'text-color': C.labelRoad, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } },
      { id: 'label-place-minor', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', minzoom: 11,
        filter: cls('suburb', 'neighbourhood', 'quarter', 'hamlet', 'village'),
        layout: { 'text-field': name, 'text-font': FONT, 'text-size': 12, 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 },
        paint: { 'text-color': C.labelPlaceDim, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } },
      { id: 'label-place-town', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', minzoom: 6,
        filter: cls('town', 'city'),
        layout: { 'text-field': name, 'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 12, 16], 'text-max-width': 8 },
        paint: { 'text-color': C.labelPlace, 'text-halo-color': C.halo, 'text-halo-width': 1.6 } },
      { id: 'label-country', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', maxzoom: 7,
        filter: cls('country'),
        layout: { 'text-field': name, 'text-font': FONT_BOLD, 'text-size': 13, 'text-transform': 'uppercase', 'text-letter-spacing': 0.1 },
        paint: { 'text-color': C.labelPlaceDim, 'text-halo-color': C.halo, 'text-halo-width': 1.6 } },

      // The route on top of everything.
      ...routeLayers(theme),
    ],
  };
}

/** The app's resolved theme (`data-theme` on <html>, written by useTheme). Dark when unset. */
export function currentMapTheme(): MapTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}
