// npm run proof:daychange
// The day's streak can land while the win screen is up (Day 6 -> 7, 13 -> 14, 29 -> 30): his colour changes under the celebration, and the
// celebration must not start over. Counts how often it starts (data-celebrate-at). The control puts the tier back into the effect's
// dependencies (the bug of 2026-12-22): it must start twice.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PROOF_PORT) || 5497;
const FROM = '[art.mode, art.kind, kind, skipped, calm, tell, onQuiet]';
let old = false, hits = 0, pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name} (${detail})`); };
const plugin = { name: 'day-change', enforce: 'pre', transform(code, id) {
  if (!old || !/fitty[\\/]WinScreens\.tsx$/.test(id.split('?')[0])) return null;
  if (!code.includes(FROM)) throw new Error('day-change-proof: the effect was not found, so the control cannot run');
  hits += 1;
  return code.replace(FROM, '[art.mode, art.kind, kind, skipped, calm, tell, tier, onQuiet]');
} };
const vite = await createServer({ configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'), root: ROOT, cacheDir: path.join(ROOT, `node_modules/.vite-daychange-${PORT}`),
  optimizeDeps: { entries: ['zz-preview/qa/celebrate.html'] }, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'error', plugins: [plugin] });
await vite.listen();
const browser = await chromium.launch();
const run = async (from, to) => {
  vite.moduleGraph.invalidateAll();
  const page = await browser.newPage({ viewport: { width: 360, height: 790 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  await page.addInitScript(() => { window.__starts = []; document.addEventListener('DOMContentLoaded', () => new MutationObserver((l) => l.forEach((m) => window.__starts.push(m.target.dataset.celebrateAt)))
    .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-celebrate-at'] })); });
  await page.goto(`http://127.0.0.1:${PORT}/zz-preview/qa/celebrate.html?screen=summary&kind=workout&streak=${from}&hold=1`, { waitUntil: 'load', timeout: 240000 });
  // (read on his own thread, whose downloads this page does not list: the mark says it is in)
  // like the app: his file is in before the screen opens (else a stand-in plays, which has no celebration to count)
  await page.waitForFunction(() => typeof window.__go === 'function' && performance.getEntriesByName('fitty-rive-warm').length > 0, null, { timeout: 120000 });
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.__go());
  await page.waitForFunction(() => window.__starts.length > 0, null, { timeout: 60000 }).catch(async (e) => { throw new Error(`he never started: ${await page.evaluate(() => document.querySelector('[data-testid="win-summary-fitty"]')?.outerHTML.slice(0, 200) ?? document.body.innerText.slice(0, 200))} ${errors.join(' | ')}`, { cause: e }); });
  await page.waitForTimeout(900); // he is in the air
  const slab = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="win-summary"]')).getPropertyValue('--slab').trim());
  const before = await slab();
  await page.evaluate((n) => window.__streak(n), to);
  await page.waitForTimeout(5000);
  const r = { starts: await page.evaluate(() => window.__starts.length), before, after: await slab(), near: await page.evaluate(() => document.querySelector('[data-testid="win-summary-face"]')?.dataset.near), errors };
  await page.close();
  return r;
};
try {
  for (const [a, b] of [[6, 7], [13, 14], [29, 30]]) {
    const r = await run(a, b);
    check(`Day ${a} to ${b} under the celebration: it plays once, his colour changes, the close-up still comes`, r.starts === 1 && r.before !== r.after && r.near === 'true' && !r.errors.length, JSON.stringify(r));
  }
  old = true;
  const r = await run(6, 7);
  check('CONTROL: with the tier in the effect (before the fix) it starts over', hits > 0 && r.starts > 1, JSON.stringify(r));
} catch (e) { check('proof ran', false, String(e?.stack || e).slice(0, 500)); } finally { await browser.close(); await vite.close(); }
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
