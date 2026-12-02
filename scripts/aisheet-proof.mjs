/**
 * proof:aisheet — the "describe what you ate" sheet starts fresh every time.
 *
 * Found on a phone: closing the sheet while it showed "Not sure what's in this
 * one" left that stage in state, so the next open began there instead of at the
 * text box. Source guard with a control (the old line must NOT pass).
 *
 * Run: npm run proof:aisheet
 */
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };

const src = readFileSync(new URL('../src/pages/Track.tsx', import.meta.url), 'utf8');

// The effect that runs when the sheet closes.
const closeEffect = (s) => {
  const m = s.match(/useEffect\(\(\) => \{ if \(!aiOpen\) \{?([^}]*?)\}?\s*\}, \[aiOpen\]\);/);
  return m ? m[1] : '';
};
const body = closeEffect(src);

ok('closing the sheet clears the analysis', /setAiReview\(null\)/.test(body));
ok('closing the sheet clears the "not sure" stage', /setAskHint\(false\)/.test(body));
ok('closing the sheet clears the typed hint', /setHintText\(''\)/.test(body));

// CONTROL: the code as it was before the fix must fail the "not sure" check.
const before = 'useEffect(() => { if (!aiOpen) setAiReview(null); }, [aiOpen]);';
ok('CONTROL: the old line did not clear the "not sure" stage', !/setAskHint\(false\)/.test(closeEffect(before)));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
