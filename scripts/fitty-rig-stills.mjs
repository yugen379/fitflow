#!/usr/bin/env node
// Stills of the ONE Fitty (public/animations/fitty_live.riv, the file the app plays; run this again when it changes), for the places
// that show a picture instead of the live rig (the first-win screen under reduced motion and on a later win of the day).
//
// The rig plays in headless Chrome on Rive's own web runtime, on a stepped clock, and the canvas is read back with its
// alpha (rive --screenshot paints a grey ground). Two files per pose:
//   <pose>.webp      lens = 0: white lens cores (Day 1-6, shown as it is)
//   <pose>-key.webp  lens = 1: lens cores in the key colour, for FittyLensFilter (FittyRigLook.tsx) on a tinted tier
//
//   node scripts/fitty-rig-stills.mjs            writes src/assets/fitty/rig/
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const OUT = resolve('src/assets/fitty/rig');
/** The poses: the window after `celebrate` fires to look for it in (ms), and the eye mood held (fitty_rig `mood`). */
const POSES = [
  { name: 'hero', after: 2050, until: 2500, mood: 0 },
];
const W = 480, H = 780, SCALE = 2;

const files = {
  '/rive.js': [readFileSync(resolve('node_modules/@rive-app/canvas/rive.js')), 'text/javascript'],
  '/rive.wasm': [readFileSync(resolve('public/rive/rive.wasm')), 'application/wasm'],
  '/fitty.riv': [readFileSync(resolve('public/animations/fitty_live.riv')), 'application/octet-stream'],
  '/': [Buffer.from(`<!DOCTYPE html><html><body style="margin:0;background:transparent">
<canvas id="c" width="${W * SCALE}" height="${H * SCALE}" style="width:${W}px;height:${H}px"></canvas>
<script src="/rive.js"></script>
<script>
  rive.RuntimeLoader.setWasmUrl('/rive.wasm');
  const p = new URLSearchParams(location.search);
  window.r = new rive.Rive({ src: '/fitty.riv', canvas: document.getElementById('c'), stateMachines: 'MascotSM', autoplay: true, autoBind: true,
    layout: new rive.Layout({ fit: rive.Fit.Contain, alignment: rive.Alignment.BottomCenter }),
    onLoad: () => { const vm = window.r.viewModelInstance; vm.number('lens').value = Number(p.get('lens')); vm.number('mood').value = Number(p.get('mood')); window.__ready = true; } });
</script></body></html>`), 'text/html'],
};

const browser = await chromium.launch({ headless: true });
const route = (page) => page.route('http://rig.local/**', (r) => {
  const f = files[new URL(r.request().url()).pathname];
  return f ? r.fulfill({ body: f[0], contentType: f[1] }) : r.fulfill({ status: 404 });
});
mkdirSync(OUT, { recursive: true });
for (const pose of POSES) {
  for (const lens of [1, 0]) {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await route(page);
    await page.goto(`http://rig.local/?lens=${lens}&mood=${pose.mood}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    // Rive keeps its own clock, so the pose is found, not timed: frames every ~40 ms after `celebrate`, and the one
    // with his soles on the floor and the highest top (the raised arm) after the hop (pose.after) is kept.
    await page.evaluate(() => { window.__t0 = performance.now(); window.r.viewModelInstance.trigger('celebrate').trigger(); });
    const shots = [];
    for (;;) {
      const { t, url } = await page.evaluate(() => ({ t: performance.now() - window.__t0, url: document.getElementById('c').toDataURL('image/png') }));
      if (t > pose.until) break;
      if (t >= pose.after) shots.push({ t, png: Buffer.from(url.split(',')[1], 'base64') });
      await page.waitForTimeout(25);
    }
    const box = async (png) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); let top = -1, bottom = -1;
      // armour only (alpha 200+ over a 12 px wide run), so a faint shard or the glow does not count
      for (let y = 0; y < info.height; y += 1) { let run = 0, best = 0; for (let x = 0; x < info.width; x += 1) { run = data[(y * info.width + x) * 4 + 3] >= 200 ? run + 1 : 0; best = Math.max(best, run); } if (best >= 12) { if (top < 0) top = y; bottom = y; } }
      return { top, bottom }; };
    for (const sh of shots) Object.assign(sh, await box(sh.png));
    const floor = Math.max(...shots.map((sh) => sh.bottom));
    const pick = shots.filter((sh) => sh.bottom >= floor - 4).sort((u, v) => u.top - v.top)[0];
    console.log(`lens ${lens}: ${shots.length} frames, picked t=${Math.round(pick.t)} ms (top ${pick.top}, soles ${pick.bottom}, floor ${floor})`);
    const png = pick.png;
    // trimmed to his pixels plus a margin, so the screens can size him by his body, not by empty canvas
    const trimmed = await sharp(png).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
    const pad = 12;
    const file = resolve(OUT, `${pose.name}${lens ? '-key' : ''}.webp`);
    await sharp(trimmed.data).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 90, alphaQuality: 100 }).toFile(file);
    const meta = await sharp(file).metadata();
    // for FittyRigStill's layout, as shares of the canvas height
    const top = -trimmed.info.trimOffsetTop, full = H * SCALE;
    console.log(`layout: height ${((trimmed.info.height + 2 * pad) / full * 100).toFixed(1)}%  bottom ${((full - top - trimmed.info.height - pad) / full * 100).toFixed(1)}%  centre x ${((-trimmed.info.trimOffsetLeft + trimmed.info.width / 2) / (W * SCALE) * 100).toFixed(1)}%`);
    await page.close();
    console.log(`${file}  ${meta.width} x ${meta.height}`);
  }
}
await browser.close();
