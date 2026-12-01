/**
 * Route records: is this walk / run / ride the same route as earlier ones, and
 * is it the fastest? Pure functions (proof:routes).
 *
 * Two routes are the same when they start and finish in the same places, are
 * about the same length, and pass the same points a quarter, half and three
 * quarters of the way along: an out-and-back, or the same loop run the other
 * way round, is a different route.
 */
import { haversineM } from './gpsMath';

type LatLng = { lat: number; lng: number };

export interface RouteRun {
  /** Workout type: 'Running', 'Walking', 'Cycling'. Only the same type is compared. */
  type: string;
  distanceKm: number;
  movingSeconds: number;
  route: LatLng[];
  at?: number;
}

export const ENDPOINT_M = 150;
export const HALFWAY_M = 200;
export const LENGTH_TOLERANCE = 0.07;

const valid = (p: unknown): p is LatLng =>
  !!p && Number.isFinite((p as LatLng).lat) && Number.isFinite((p as LatLng).lng);

/** The point a fraction of the way along the route by distance (0.5 = halfway). */
export const pointAlong = (route: LatLng[], frac: number): LatLng | null => {
  const pts = route.filter(valid);
  if (pts.length < 2) return pts[0] ?? null;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += haversineM(pts[i - 1], pts[i]);
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const leg = haversineM(pts[i - 1], pts[i]);
    if (walked + leg >= total * frac) {
      const f = leg ? (total * frac - walked) / leg : 0;
      return { lat: pts[i - 1].lat + f * (pts[i].lat - pts[i - 1].lat), lng: pts[i - 1].lng + f * (pts[i].lng - pts[i - 1].lng) };
    }
    walked += leg;
  }
  return pts[pts.length - 1];
};
export const halfwayPoint = (route: LatLng[]): LatLng | null => pointAlong(route, 0.5);

export const sameRoute = (a: RouteRun, b: RouteRun): boolean => {
  const ra = a.route.filter(valid), rb = b.route.filter(valid);
  if (ra.length < 2 || rb.length < 2 || !(a.distanceKm > 0) || !(b.distanceKm > 0)) return false;
  if (a.type !== b.type) return false;
  const lenOk = Math.abs(a.distanceKm - b.distanceKm) * 1000 <= Math.max(ENDPOINT_M, LENGTH_TOLERANCE * 1000 * Math.max(a.distanceKm, b.distanceKm));
  if (!lenOk) return false;
  if (haversineM(ra[0], rb[0]) > ENDPOINT_M) return false;
  if (haversineM(ra[ra.length - 1], rb[rb.length - 1]) > ENDPOINT_M) return false;
  // A quarter, half and three quarters of the way: same path, same direction.
  return [0.25, 0.5, 0.75].every((f) => {
    const pa = pointAlong(ra, f), pb = pointAlong(rb, f);
    return !!pa && !!pb && haversineM(pa, pb) <= HALFWAY_M;
  });
};

export interface RouteRecord {
  /** Earlier runs on this route. */
  count: number;
  /** Fastest earlier moving time (s). */
  bestSeconds: number;
  /** This run beat every earlier one. */
  isRecord: boolean;
  /** this - best, seconds (negative = faster). */
  diffSeconds: number;
}

/** Compare a run with earlier ones; null when the route is new. */
export const routeRecord = (current: RouteRun, past: RouteRun[]): RouteRecord | null => {
  // No moving time = nothing to compare (it would read "0:00 slower").
  if (!(current.movingSeconds > 0)) return null;
  const same = past.filter((p) => p.movingSeconds > 0 && sameRoute(current, p));
  if (!same.length) return null;
  const bestSeconds = Math.min(...same.map((p) => p.movingSeconds));
  const diffSeconds = Math.round(current.movingSeconds - bestSeconds);
  return { count: same.length, bestSeconds, isRecord: current.movingSeconds < bestSeconds, diffSeconds };
};

/** Saved workout documents -> runs that can be compared (skips non-GPS sessions). */
export const runsFromWorkouts = (docs: Record<string, unknown>[]): RouteRun[] =>
  docs.flatMap((d) => {
    const route = Array.isArray(d.route) ? (d.route as LatLng[]) : [];
    const distanceKm = Number(d.distanceKm), movingSeconds = Number(d.movingSeconds);
    if (route.length < 2 || !(distanceKm > 0) || !(movingSeconds > 0)) return [];
    return [{ type: String(d.type ?? ''), distanceKm, movingSeconds, route }];
  });
