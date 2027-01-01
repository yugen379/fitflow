// proof:movebag - Home shows all 15 of Fitty's big moves before any repeats (src/components/fitty/liveBeats.ts MoveBag).
import { MoveBag, SHOW_MOVES, LIVE_PEAKS, x3Key } from '../src/components/fitty/liveBeats';
let bad = 0; const check = (n: string, ok: boolean, d = '') => { if (!ok) bad += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const run = (next: () => { what: string; v: string }) => { let repeats = 0, kindTwice = 0, last = ''; for (let r = 0; r < 400; r++) { const seen = new Set<string>(); for (let i = 0; i < 15; i++) { const m = next(); seen.add(m.what + m.v); if (m.what === last) kindTwice += 1; last = m.what; } repeats += 15 - seen.size; } return { repeats, kindTwice }; };
const bag = new MoveBag(); const r = run(() => bag.next());
check('15 moves', SHOW_MOVES.length === 15);
check('every round of 15 shows all 15', r.repeats === 0, `${r.repeats} repeats in 6,000`);
check('never the same kind twice in a row', r.kindTwice === 0, String(r.kindTwice));
check('each has its camera row', SHOW_MOVES.every((m) => LIVE_PEAKS[m.v === '3' ? x3Key(m.what, 0) : `react-${m.what}${m.v}`] != null));
const c = run(() => SHOW_MOVES[Math.floor(Math.random() * 15)]);
check('CONTROL: plain random picking fails both', c.repeats > 0 && c.kindTwice > 0, JSON.stringify(c));
process.exit(bad ? 1 : 0);
