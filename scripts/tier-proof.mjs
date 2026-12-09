import { tierForStreak, nextEvolution, tierSuitFilter, TIER_VISUALS, streakInk } from '../src/components/fitty/fittyTier.ts';
let ok = 0, bad = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { ok++; console.log('PASS', n); } else { bad++; console.log('FAIL', n, a, b); } };
for (const [d, t] of [[0,'spark'],[1,'spark'],[6,'spark'],[7,'blaze'],[13,'blaze'],[14,'frost'],[29,'frost'],[30,'legend'],[400,'legend'],[-3,'spark'],[NaN,'spark'],[7.9,'blaze']]) eq(`streak ${d} -> ${t}`, tierForStreak(d), t);
eq('next from 3', nextEvolution(3), { tier: 'blaze', daysLeft: 4 });
eq('next from 7', nextEvolution(7), { tier: 'frost', daysLeft: 7 });
eq('no next at 30', nextEvolution(30), null);
// Owner 2026-12-10: the tier colour is kept at every charge level.
eq('drained keeps tier colour', tierSuitFilter('legend', 'low', 'dark') !== 'none', true);
eq('exhausted keeps tier colour', tierSuitFilter('blaze', 'exhausted', 'dark') !== 'none', true);
eq('spark stays unfiltered', tierSuitFilter('spark', 'full', 'dark'), 'none');
eq('owner palette', [0, 7, 15, 30].map((d) => streakInk(d)), ['#9DFF00', '#C4122F', '#0FA3A8', '#FFD700']);
eq('full evolves', tierSuitFilter('blaze', 'full', 'dark') !== 'none', true);
eq('4 distinct colours', new Set(Object.values(TIER_VISUALS).map(v => v.energyDark)).size, 4);
console.log(`${ok}/${ok + bad}`); process.exit(bad ? 1 : 0);
