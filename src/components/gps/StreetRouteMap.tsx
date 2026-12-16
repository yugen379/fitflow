/**
 * A real street map under a GPS route (MapLibre GL + OpenFreeMap vector tiles).
 *
 * Lazy: only ever loaded through React.lazy from RouteMap.tsx, and only when
 * the street-map flag is on, so maplibre-gl (its own `maplibre` chunk) never
 * rides the boot path.
 *
 *   live     follows the current position; any drag / pinch by the user stops
 *            following and shows a Recenter button
 *   summary  fits the whole route, start + finish markers
 *
 * The route comes in already filtered and RTS-smoothed (gpsMath.summarize →
 * `cleaned`); segments (pause / resume) are drawn as separate lines, never
 * bridged. Anything going wrong (no WebGL, no tile within 12 s) calls
 * `onUnavailable` and the caller shows its SVG route instead.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
// ?url, NOT ?worker&url: the worker must ship byte-for-byte. Re-bundled by Vite it throws
// 'e is not defined' and no tile ever draws (caught by zz-preview/gpsmap-shots.mjs on a production build).
// .mjs is fine: Capacitor's WebViewLocalServer and Firebase Hosting both serve it as JavaScript.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './streetMap.css';
import { LocateFixed } from 'lucide-react';

import type { GpsPoint } from '../../lib/gpsMath';
import { ROUTE, streetMapStyle } from '../../lib/streetMapStyle';
import { t } from '../../i18n/i18n';

// The bundled build cannot find the worker next to itself (it is renamed and
// moved into assets/), so point MapLibre at the copy Vite emitted.
setWorkerUrl(workerUrl);

export interface StreetRouteMapProps {
  points: GpsPoint[];
  mode: 'live' | 'summary';
  /** Accuracy of the newest raw fix, metres: the halo round the position dot. */
  accuracyM?: number;
  heightPx: number;
  onUnavailable: () => void;
}

type Feature = GeoJSON.Feature<GeoJSON.Geometry>;
const fc = (features: Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

/** One LineString per recording segment, so a pause never draws a straight jump. */
function routeLines(points: GpsPoint[]): GeoJSON.FeatureCollection {
  const segs: number[][][] = [];
  let cur: number[][] = [];
  let seg: number | undefined;
  for (const p of points) {
    if (cur.length && p.seg !== seg) { if (cur.length >= 2) segs.push(cur); cur = []; }
    seg = p.seg;
    cur.push([p.lng, p.lat]);
  }
  if (cur.length >= 2) segs.push(cur);
  return fc(segs.map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })));
}

const pointFeature = (p: GpsPoint, props: Record<string, unknown> = {}): Feature =>
  ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });

function bounds(points: GpsPoint[]): [[number, number], [number, number]] {
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of points) { w = Math.min(w, p.lng); e = Math.max(e, p.lng); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  return [[w, s], [e, n]];
}

/** Metres → pixels at a latitude and zoom (web mercator, 512 px tiles). */
const metresToPx = (m: number, lat: number, zoom: number) =>
  m / ((40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom));

const StreetRouteMap: React.FC<StreetRouteMapProps> = ({ points, mode, accuracyM, heightPx, onUnavailable }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  // Bumped when the page becomes visible again, to redraw with the points that
  // arrived while it was hidden (the draw below skips hidden frames).
  const [shown, bump] = useState(0);
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(true);
  const failRef = useRef(onUnavailable);
  failRef.current = onUnavailable;
  const latest = useRef({ points, accuracyM, mode });
  latest.current = { points, accuracyM, mode };

  // Create once.
  useEffect(() => {
    if (!box.current) return;
    let tileArrived = false;
    let failed = false;
    const fail = () => { if (failed) return; failed = true; failRef.current(); };
    const first = latest.current.points.at(-1);
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: box.current,
        style: streetMapStyle(),
        center: first ? [first.lng, first.lat] : [0, 20],
        zoom: first ? 16 : 1.5,
        maxZoom: 18, // tiles stop at z14; vector overzoom stays sharp to ~18
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: 150,
        // Small cache: a walk covers a few dozen tiles; keeps memory flat on phones.
        maxTileCacheSize: 120,
        attributionControl: { compact: false }, // always visible (licence), styled dark in streetMap.css
      });
    } catch {
      fail();
      return;
    }
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    const noTiles = setTimeout(() => { if (!tileArrived) fail(); }, 12000);
    map.on('sourcedata', (e) => {
      if (e.sourceId === 'openmaptiles' && (e as { tile?: unknown }).tile) tileArrived = true;
    });
    map.on('error', () => { /* single tile errors are normal at the edge of coverage; the timer decides */ });
    // A WebView can drop the GL context while the app is in the background (screen off on a
    // run). MapLibre restores it and its style itself; we only redraw the route. If it never
    // comes back, fall back to the SVG rather than show a dead canvas.
    let lostTimer: ReturnType<typeof setTimeout> | undefined;
    map.on('webglcontextlost', () => { clearTimeout(lostTimer); lostTimer = setTimeout(fail, 8000); });
    map.on('webglcontextrestored', () => { clearTimeout(lostTimer); bump((n) => n + 1); });

    // A gesture by the user (not our own easeTo) stops following.
    const userMoved = (e: { originalEvent?: unknown }) => {
      if (!e.originalEvent || !followingRef.current) return;
      followingRef.current = false;
      setFollowing(false);
    };
    map.on('dragstart', userMoved);
    map.on('zoomstart', userMoved);

    map.on('load', () => {
      const empty = fc([]);
      map.addSource('route', { type: 'geojson', data: empty, lineMetrics: false });
      map.addSource('ends', { type: 'geojson', data: empty });
      map.addSource('me', { type: 'geojson', data: empty });
      const width = (a: number, b: number, c: number) =>
        ['interpolate', ['linear'], ['zoom'], 10, a, 15, b, 18, c] as never;
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ROUTE.casing, 'line-width': width(5, 9, 14), 'line-opacity': 0.85 } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ROUTE.line, 'line-width': width(2.5, 5, 8) } });
      map.addLayer({ id: 'ends', type: 'circle', source: 'ends',
        paint: {
          'circle-radius': 7,
          'circle-color': ['match', ['get', 'kind'], 'start', ROUTE.start, ROUTE.ring],
          'circle-stroke-color': ['match', ['get', 'kind'], 'start', ROUTE.ring, ROUTE.line],
          'circle-stroke-width': 3,
        } });
      map.addLayer({ id: 'me-accuracy', type: 'circle', source: 'me',
        paint: { 'circle-radius': ['get', 'r'], 'circle-color': ROUTE.line, 'circle-opacity': 0.12,
          'circle-stroke-color': ROUTE.line, 'circle-stroke-opacity': 0.35, 'circle-stroke-width': 1 } });
      map.addLayer({ id: 'me-dot', type: 'circle', source: 'me',
        paint: { 'circle-radius': 8, 'circle-color': ROUTE.line, 'circle-stroke-color': '#000000', 'circle-stroke-width': 3 } });
      setReady(true);
    });

    // For proofs / screenshots: data-map-idle once the first full frame with tiles is drawn,
    // data-idle-count on every settle (so a proof can wait for the redraw after Finish).
    let idles = 0;
    map.on('idle', () => { if (box.current) { box.current.dataset.mapIdle = '1'; box.current.dataset.idleCount = String(++idles); } });

    return () => {
      clearTimeout(noTiles);
      clearTimeout(lostTimer);
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Push the route whenever it grows (the page polls at 1 Hz).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (typeof document !== 'undefined' && document.hidden) return; // nothing to see; catch up on return
    const pts = points;
    (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeLines(pts));
    const last = pts.at(-1);
    const ends: Feature[] = [];
    if (pts.length) ends.push(pointFeature(pts[0], { kind: 'start' }));
    if (mode === 'summary' && pts.length >= 2) ends.push(pointFeature(pts[pts.length - 1], { kind: 'end' }));
    (map.getSource('ends') as GeoJSONSource | undefined)?.setData(fc(ends));
    const me: Feature[] = mode === 'live' && last
      ? [pointFeature(last, { r: Math.min(60, Math.max(8, metresToPx(accuracyM ?? 0, last.lat, map.getZoom()))) })]
      : [];
    (map.getSource('me') as GeoJSONSource | undefined)?.setData(fc(me));

    if (!pts.length) return;
    if (mode === 'summary') {
      map.resize(); // the box shrinks when a live recording becomes a summary
      if (pts.length >= 2) map.fitBounds(bounds(pts), { padding: 40, maxZoom: 17, animate: false });
      else map.jumpTo({ center: [pts[0].lng, pts[0].lat], zoom: 16 });
    } else if (followingRef.current && last) {
      map.easeTo({ center: [last.lng, last.lat], zoom: Math.max(map.getZoom(), 15), duration: 700 });
    }
  }, [ready, points, mode, accuracyM, shown]);

  useEffect(() => {
    const onVis = () => { if (!document.hidden) bump((n) => n + 1); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const recenter = () => {
    const map = mapRef.current;
    const last = points.at(-1);
    followingRef.current = true;
    setFollowing(true);
    if (map && last) map.easeTo({ center: [last.lng, last.lat], zoom: Math.max(map.getZoom(), 16), duration: 500 });
  };

  return (
    <div className="ff-street-map relative w-full overflow-hidden rounded-[10px] bg-[#0A0D0C]" style={{ height: heightPx }}>
      <div ref={box} data-testid="street-map" data-mode={mode} className="h-full w-full" role="img" aria-label={t('Your route')} />
      {mode === 'live' && !following ? (
        <button
          type="button"
          onClick={recenter}
          data-testid="map-recenter"
          className="absolute right-3 bottom-8 h-12 px-4 rounded-full bg-[#0A0D0C] border border-white/15 text-white text-sm font-semibold inline-flex items-center gap-2 active:scale-95 transition-transform"
        >
          <LocateFixed size={16} aria-hidden="true" className="text-accent" /> {t('Recenter')}
        </button>
      ) : null}
    </div>
  );
};

export default StreetRouteMap;
