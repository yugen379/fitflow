/**
 * proof:routes — same-route detection and route records for GPS activities.
 *
 * Run: npm run proof:routes
 */
import { sameRoute, routeRecord, runsFromWorkouts, halfwayPoint } from '../src/lib/routeMatch.ts';
import { haversineM } from '../src/lib/gpsMath.ts';
import { isStaleSession, STALE_AFTER_MS } from '../src/lib/gpsStale.ts';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };

// A ~2 km loop around a park in KL: north, east, south, back west.
const HOME = { lat: 3.1500, lng: 101.7000 };
const step = (p, dLat, dLng) => ({ lat: p.lat + dLat, lng: p.lng + dLng });
const loop = (jitter = 0) => {
  const j = () => (Math.random() - 0.5) * jitter;
  const pts = [HOME];
  for (let i = 1; i <= 10; i++) pts.push(step(HOME, 0.0045 * i / 10 + j(), j()));
  for (let i = 1; i <= 10; i++) pts.push(step(HOME, 0.0045 + j(), 0.0045 * i / 10 + j()));
  for (let i = 9; i >= 0; i--) pts.push(step(HOME, 0.0045 * i / 10 + j(), 0.0045 + j()));
  for (let i = 9; i >= 0; i--) pts.push(step(HOME, j(), 0.0045 * i / 10 + j()));
  return pts;
};
const len = (r) => r.slice(1).reduce((t, p, i) => t + haversineM(r[i], p), 0) / 1000;
const run = (route, movingSeconds, type = 'Running') => ({ type, route, movingSeconds, distanceKm: len(route) });

const base = run(loop(), 600);
const again = run(loop(0.0002), 570);   // same loop, GPS jitter ~10 m
ok('the test loop is about 2 km', base.distanceKm > 1.9 && base.distanceKm < 2.1, base.distanceKm.toFixed(2));
ok('the same loop with GPS jitter is the same route', sameRoute(again, base));
let hits = 0; for (let i = 0; i < 50; i++) if (sameRoute(run(loop(0.0003), 600), base)) hits++;
ok('50 noisy recordings of the loop (~15 m jitter) all match', hits === 50, `${hits}/50`);
ok('the same loop the other way round is NOT the same route', !sameRoute(run([...loop()].reverse(), 600), base));
const outBack = run([...loop().slice(0, 11), ...loop().slice(0, 10).reverse()], 600);
ok('an out-and-back from the same door is NOT the loop', !sameRoute(outBack, base));
const longer = run([...loop(), ...loop().slice(1, 12)], 900);
ok('a longer route from the same door is NOT the loop', !sameRoute(longer, base));
ok('a ride on the same loop is not compared with a run', !sameRoute(run(loop(), 300, 'Cycling'), base));
ok('a route with fewer than 2 points never matches', !sameRoute(run([HOME], 600), base));

// Records.
const past = [run(loop(0.0002), 640), run(loop(0.0002), 610), run(loop(), 700, 'Walking'), outBack];
const rec = routeRecord(run(loop(0.0002), 590), past);
ok('counts only earlier runs on this route (2, not the walk or the out-and-back)', rec?.count === 2, String(rec?.count));
ok('best earlier time is the fastest (610 s)', rec?.bestSeconds === 610);
ok('590 s beats 610 s: a route record, 20 s faster', rec?.isRecord === true && rec.diffSeconds === -20, JSON.stringify(rec));
const slow = routeRecord(run(loop(0.0002), 650), past);
ok('650 s is not a record and says 40 s slower', slow?.isRecord === false && slow.diffSeconds === 40);
ok('equal to the best is not a record', routeRecord(run(loop(0.0002), 610), past)?.isRecord === false);
ok('no moving time gives no card (never "0:00 slower")', routeRecord(run(loop(0.0002), 0), past) === null);
ok('a new route gives no record card (null)', routeRecord(longer, past) === null);

// From saved documents.
const docs = [
  { type: 'Running', distanceKm: 2, movingSeconds: 600, route: loop() },
  { type: 'Strength', duration: 40, exerciseLogs: [] },
  { type: 'Running', distanceKm: 0, movingSeconds: 0, route: [] },
];
ok('only GPS workouts with a route become runs', runsFromWorkouts(docs).length === 1);
const h = halfwayPoint(loop());
ok('halfway of the loop is the far corner (~0.0045, 0.0045)', h && Math.abs(h.lat - 3.1545) < 0.0006 && Math.abs(h.lng - 101.7045) < 0.0006, JSON.stringify(h));
ok('CONTROL: without the halfway check the out-and-back WOULD pass the endpoint test',
  haversineM(outBack.route[0], base.route[0]) < 150 && haversineM(outBack.route.at(-1), base.route.at(-1)) < 150);

// A recording forgotten for days (seen on a real phone: 126:58:19, 6,090 kcal).
const H = 3600 * 1000;
ok('a 126-hour recording is stale', isStaleSession('recording', 126 * H));
ok('a paused 30-hour session is stale', isStaleSession('paused', 30 * H));
ok('a normal 2-hour run is not stale', !isStaleSession('recording', 2 * H));
ok('a 23-hour ultra is not stale', !isStaleSession('recording', 23 * H));
ok('exactly 24 hours is not yet stale', !isStaleSession('recording', STALE_AFTER_MS));
ok('a finished or idle session is never flagged', !isStaleSession('stopped', 200 * H) && !isStaleSession('idle', 200 * H));
ok('CONTROL: with no threshold the 126-hour session would NOT be caught', !(126 * H > Infinity));
const page = readFileSync(new URL('../src/pages/TrackActivity.tsx', import.meta.url), 'utf8');
ok('the recorder page shows the stale banner and discards through reset()',
  /isStaleSession\(state, elapsedMs\)/.test(page) && /data-testid="stale-recording"[\s\S]{0,700}void reset\(\)/.test(page));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
