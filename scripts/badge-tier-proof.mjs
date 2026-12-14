// Owner rule 2026-12-15: the badge wears the STREAK TIER colour (the same tier as the streak flame
// and Fitty). Shoots the badge screen of the QA demo (zz-preview/qa/celebrate.html) for streak days
// 3, 8, 15, 31 and every category, samples the medal's pixels, and checks that the medal's dominant
// colour is nearest to a colour of the day's tier palette (CLAUDE.md s5) and not to any other tier's
// or to the old medal ladder's (bronze, silver, gold, emerald, diamond).
//   node scripts/badge-tier-proof.mjs [baseUrl] [sheet.png]
// Needs the QA server: npx vite --config zz-preview/vite.qa.mjs --port 5415 --strictPort
// Control: run it with the old ladder back in BadgeCrest.tsx + drawn/scenes/badge.ts; it must FAIL.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5415';
const sheet = process.argv[3] ?? 'tmp/badge-tiers.png';
const DAYS = [3, 8, 15, 31];
const KINDS = ['workout', 'meal', 'steps'];
const TIERS = {
  spark: ['#9DFF00', '#3F7F00'],
  blaze: ['#2B010B', '#540012', '#8F001A', '#C4122F'],
  frost: ['#062C30', '#0B6B6E', '#0FA3A8', '#2ED4C7'],
  legend: ['#FFD700', '#A855F7'],
};
// the old medal ladder's colours: a medal nearest to one of these is the bug
const OLD = {
  bronze: ['#B86A32', '#713713', '#48230E', '#FFD1A6'], silver: ['#E8EEF5', '#9AA6B8', '#465163', '#5A6578'],
  gold: ['#FFE047', '#D99A00', '#744800', '#995C00'], emerald: ['#087B70', '#03463F', '#022C29', '#A7E9D8'],
  diamond: ['#F8FCFF', '#C7D8E5', '#778B9A', '#AFC7D8', '#9EADAA'],
};
const tierFor = (d) => (d >= 30 ? 'legend' : d >= 14 ? 'frost' : d >= 7 ? 'blaze' : 'spark');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hue = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return null;
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round(h * 60);
};
const SET = [...Object.entries(TIERS).flatMap(([k, v]) => v.map((h) => ({ k, h, c: rgb(h) }))),
  ...Object.entries(OLD).flatMap(([k, v]) => v.map((h) => ({ k: `old-${k}`, h, c: rgb(h) })))];
// compared by chroma direction (rgb / max channel), so a gradient's darker shade of a colour still
// reads as that colour and not as whichever dark swatch happens to be closest in plain RGB
const dir = (c) => { const m = Math.max(1, ...c); return c.map((v) => v / m); };
const nearest = (c) => { const u = dir(c); return SET.reduce((a, s) => { const v = dir(s.c); const d = Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]); return d < a.d ? { ...s, d } : a; }, { d: 1e9 }); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 790 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const shots = [];
let pass = 0, fail = 0;
for (const day of DAYS) {
  for (const kind of KINDS) {
    await page.goto(`${base}/zz-preview/qa/celebrate.html?screen=badge&unlocked=1&kind=${kind}&streak=${day}`);
    await page.waitForSelector('[data-testid="badge-medal"]', { timeout: 60000 });
    await page.waitForTimeout(2500);
    const full = await page.screenshot();
    shots.push({ day, kind, b64: full.toString('base64') });
    const box = await (await page.$('[data-testid="badge-medal"]')).boundingBox();
    // the medal's pixels: its disc, read in the page from the screenshot
    const res = await page.evaluate(async ({ b64, box }) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      const { data } = g.getImageData(Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height));
      const counts = new Map();
      const W = Math.round(box.width), H = Math.round(box.height), cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.45;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (Math.hypot(x - cx, y - cy) > R) continue;
        const i = (y * W + x) * 4, r = data[i], gg = data[i + 1], b = data[i + 2];
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        if (mx < 30 || mx - mn < 40) continue; // skip black, white and grey (the icon, highlights)
        const key = `${r >> 3},${gg >> 3},${b >> 3}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? { c: top[0].split(',').map((v) => (Number(v) << 3) + 4), n: top[1] } : null;
    }, { b64: full.toString('base64'), box });
    const want = tierFor(day);
    const near = res ? nearest(res.c) : null;
    const ok = !!near && near.k === want;
    ok ? pass++ : fail++;
    const hex = res ? '#' + res.c.map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('').toUpperCase() : 'none';
    console.log(`${ok ? 'PASS' : 'FAIL'}  day ${day} ${kind}: dominant ${hex} hue ${res ? hue(res.c) : '-'} -> nearest ${near?.h ?? '-'} (${near?.k ?? '-'}, chroma dist ${near ? near.d.toFixed(2) : '-'}), want ${want} [${TIERS[want].join(' ')}]`);
  }
}
// the sheet: rows = days, columns = kinds
const cell = (s) => `<div style="text-align:center;color:#fff;font:12px sans-serif"><img src="data:image/png;base64,${s.b64}" width="270"><div>day ${s.day} · ${s.kind} · ${tierFor(s.day)}</div></div>`;
await page.setViewportSize({ width: 3 * 280 + 20, height: 800 });
await page.setContent(`<body style="margin:0;background:#222"><div style="display:grid;grid-template-columns:repeat(3,280px);gap:4px;padding:8px">${shots.map(cell).join('')}</div></body>`);
await page.waitForTimeout(300);
mkdirSync(dirname(sheet), { recursive: true });
await page.screenshot({ path: sheet, fullPage: true });
await browser.close();
console.log(`\n${pass}/${pass + fail} passed  (sheet: ${sheet})`);
process.exit(fail ? 1 : 0);
