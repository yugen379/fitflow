/**
 * Street map or SVG route, decided at runtime.
 *
 * With the street-map flag off (the default, lib/streetMapFlag.ts) this renders
 * exactly the `fallback` it is given — the SVG polyline each screen already
 * had — so nothing changes until the owner approves the map. With it on, the
 * SVG shows while maplibre loads and stays if the map cannot run.
 */
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';

import type { GpsPoint } from '../../lib/gpsMath';
import { hasWebGL, streetMapEnabled } from '../../lib/streetMapFlag';
import type { StreetRouteMapProps } from './StreetRouteMap';

/** A failed chunk download (offline, old cache) must fall back, not hit the error boundary. */
const ChunkFailed: React.FC<{ onUnavailable: () => void }> = ({ onUnavailable }) => {
  useEffect(() => { onUnavailable(); }, [onUnavailable]);
  return null;
};
const StreetRouteMap = lazy(() => import('./StreetRouteMap').catch(() => ({ default: ChunkFailed as React.FC<StreetRouteMapProps> })));

export interface RouteMapProps {
  points: GpsPoint[];
  mode: 'live' | 'summary';
  accuracyM?: number;
  heightPx: number;
  fallback: React.ReactNode;
}

/** True when this device will try the street map (flag on and WebGL present). */
export function useStreetMap(): boolean {
  return useMemo(() => streetMapEnabled() && hasWebGL(), []);
}

export const RouteMap: React.FC<RouteMapProps> = ({ points, mode, accuracyM, heightPx, fallback }) => {
  const want = useStreetMap();
  const [broken, setBroken] = useState(false);
  // No fix yet: the caller's empty state ("Waiting for GPS"), not a world map.
  if (!want || broken || !points.length) return <>{fallback}</>;
  return (
    <Suspense fallback={<>{fallback}</>}>
      <StreetRouteMap points={points} mode={mode} accuracyM={accuracyM} heightPx={heightPx} onUnavailable={() => setBroken(true)} />
    </Suspense>
  );
};
