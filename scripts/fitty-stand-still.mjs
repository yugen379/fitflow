#!/usr/bin/env node
// The picture Home shows while Fitty loads (FittyStandStill): the live file's own first standing frame, on the rig's own canvas
// (480 x 780, bottom aligned, not trimmed), so the live Fitty starts exactly where the picture stood.
//   node scripts/fitty-stand-still.mjs [outDir]     writes stand.webp (lens 0) and stand-key.webp (lens 1, for the tinted tiers)
// Run it again whenever public/animations/fitty_live.riv changes.
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const OUT = resolve(process.argv[2] || 'src/assets/fitty/rig');
const W = 720, H = 1170;
const files = {
  '/rive.js': [readFileSync(resolve('node_modules/@rive-app/canvas/rive.js')), 'text/javascript'],
  '/rive.wasm': [readFileSync(resolve('public/rive/rive.wasm')), 'application/wasm'],
  '/fitty.riv': [readFileSync(resolve('public/animations/fitty_live.riv')), 'application/octet-stream'],
  '/': [Buffer.from(`<!DOCTYPE html><html><body style="margin:0"><canvas id="c" width="${W}" height="${H}"></canvas><script src="/rive.js"></script><script>
  rive.RuntimeLoader.setWasmUrl('/rive.wasm');
  const c = document.getElementById('c'), lens = Number(new URLSearchParams(location.search).get('lens'));
  const r = new rive.Rive({ src: '/fitty.riv', canvas: c, stateMachines: 'MascotSM', autoplay: true, autoBind: true,
    layout: new rive.Layout({ fit: rive.Fit.Contain, alignment: rive.Alignment.BottomCenter }),
    onLoad: () => { r.viewModelInstance.number('lens').value = lens; let n = 0;
      const look = () => { if (++n < 3) return requestAnimationFrame(look); window.__png = c.toDataURL('image/png'); }; requestAnimationFrame(look); } });
</script></body></html>`), 'text/html'],
};
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
for (const lens of [0, 1]) {
  const page = await browser.newPage();
  await page.route('http://rig.local/**', (r) => { const f = files[new URL(r.request().url()).pathname]; return f ? r.fulfill({ body: f[0], contentType: f[1] }) : r.fulfill({ status: 404 }); });
  await page.goto(`http://rig.local/?lens=${lens}`);
  await page.waitForFunction(() => !!window.__png, null, { timeout: 60000 });
  const png = Buffer.from((await page.evaluate(() => window.__png)).split(',')[1], 'base64');
  const file = resolve(OUT, `stand${lens ? '-key' : ''}.webp`);
  const info = await sharp(png).webp({ quality: 88, alphaQuality: 100 }).toFile(file);
  const { channels } = await sharp(png).stats();
  if (channels[3].mean < 5) throw new Error('the frame is empty');
  console.log(file, info.width, 'x', info.height, info.size, 'bytes');
  await page.close();
}
await browser.close();
