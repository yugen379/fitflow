// cut3.cjs: cuts the rigid armour parts, ribbons and shards out of the owner's Gemini sheet, and the eye moods out of the owner's eye set
// (art_src/v3/sheet.png, 4800x3200) into art/*.webp at 0.6 texture px per sheet px (= 2.5 px per canvas unit at 0.24 unit/px).
// Images only: it writes NO markup. It prints each part's size and its pivot as originX/originY for the hand-written <Image> lines,
// and (with a 2nd arg) a debug sheet with the pivots marked.   node rive/fitty_rig/tools/cut3.cjs [debug.png]   (cwd = repo root)
const sharp = require(process.cwd() + '/node_modules/sharp'); const fs = require('fs');
const SRC = 'rive/fitty_rig/art_src/v3/sheet.png', OUT = 'rive/fitty_rig/art/', K = 0.6, PAD = 6;
// name: [x, y, w, h, pivotX, pivotY, nextX, nextY]  (sheet px; pivot = ball-joint centre, next = the far joint, for the bone axis)
const PARTS = {
  head:    [1648, 160, 212, 328, 1754, 430, 1754, 162],
  torso:   [2412, 144, 464, 708, 2643, 348, 2643, 190],
  pelvis:  [3180, 192, 300, 308, 3330, 395, 3330, 252],
  upper_l: [1668, 576, 208, 324, 1832, 652, 1708, 862],
  fore_l:  [1932, 616, 180, 316, 2058, 668, 1982, 890],
  hand_l:  [2220, 660, 128, 224, 2310, 690, 2255, 865],
  thigh_l: [1660, 948, 192, 512, 1790, 1010, 1715, 1415],
  shin_l:  [2040, 1028, 140, 408, 2110, 1075, 2110, 1415],
  foot_l:  [2388, 1236, 140, 196, 2463, 1268, 2463, 1425],
  upper_r: [2904, 572, 208, 328, 2950, 652, 3072, 864],
  fore_r:  [3212, 612, 180, 320, 3260, 668, 3338, 890],
  hand_r:  [3492, 660, 124, 224, 3518, 690, 3573, 865],
  thigh_r: [2720, 948, 196, 512, 2786, 1010, 2861, 1415],
  shin_r:  [3108, 1028, 144, 408, 3182, 1075, 3182, 1415],
  foot_r:  [3476, 1236, 140, 196, 3541, 1268, 3541, 1425],
};
const hsv = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx / 255]; };
const rgb = (h, s, v) => { const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c; const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; };
const meta = {}; const dbg = [];
async function region(x, y, w, h) { const { data } = await sharp(SRC).extract({ left: x, top: y, width: w, height: h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return data; }
async function save(name, buf, w, h, px, py, extra) { // crop to the alpha box, downscale, write, record pivot
  let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (buf[(y * w + x) * 4 + 3] > 6) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(w - 1, x1 + 2); y1 = Math.min(h - 1, y1 + 2); const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const ow = Math.round(cw * K), oh = Math.round(ch * K);
  const img = sharp(buf, { raw: { width: w, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: cw, height: ch }).resize(ow, oh, { kernel: 'lanczos3' });
  await img.clone().webp({ quality: 88, alphaQuality: 95, effort: 6 }).toFile(OUT + name + '.webp');
  meta[name] = { w: ow, h: oh, originX: +((px - x0) / cw).toFixed(4), originY: +((py - y0) / ch).toFixed(4), ...extra };
  if (process.argv[2]) dbg.push({ name, png: await img.clone().png().toBuffer(), w: ow, h: oh, px: (px - x0) * K, py: (py - y0) * K, nx: extra && extra.nx !== undefined ? (extra.nx - x0) * K : null, ny: extra && extra.ny !== undefined ? (extra.ny - y0) * K : null });
}
function hueShift(buf, deg, satMul = 1) { for (let i = 0; i < buf.length; i += 4) { const [h, s, v] = hsv(buf[i], buf[i + 1], buf[i + 2]); if (s < 0.08) continue; const c = rgb((h + deg + 360) % 360, Math.min(1, s * satMul), v); buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; } }
// Owner, 2026-12-14: "keep the colour that is on the day streak". The untinted rig is the Day 1-6 Fitty, so its
// glow, eyes, ribbons and shards are the streak's lime #9DFF00 (hue 84), not the sheet's emerald (hue ~130): every
// green on the sheet (hue 80-190) is pulled to hue 84-95. The app's tier filters are tuned for that lime base.
function toLime(buf) { for (let i = 0; i < buf.length; i += 4) { const [h, s, v] = hsv(buf[i], buf[i + 1], buf[i + 2]); if (s < 0.08 || h < 80 || h > 190) continue; const c = rgb(84 + (h - 84) * 0.1, s, v); buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; } }
function keyBlack(buf) { for (let i = 0; i < buf.length; i += 4) { const m = Math.max(buf[i], buf[i + 1], buf[i + 2]); const a = Math.min(1, m / 200); if (a < 0.03) { buf[i + 3] = 0; continue; } const k = 255 / Math.max(m, 1) * Math.min(1, m / 200) / a; buf[i] = Math.min(255, buf[i] * (255 / Math.max(m, 200))* 1); buf[i + 1] = Math.min(255, buf[i + 1] * (255 / Math.max(m, 200))); buf[i + 2] = Math.min(255, buf[i + 2] * (255 / Math.max(m, 200))); if (m < 200) { const f = 200 / m; buf[i] = Math.min(255, buf[i] * f); buf[i + 1] = Math.min(255, buf[i + 1] * f); buf[i + 2] = Math.min(255, buf[i + 2] * f); } buf[i + 3] = Math.round(a * 255); } }
function clearOutside(buf, w, h, keep) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!keep(x, y)) buf[(y * w + x) * 4 + 3] = 0; }
(async () => {
  for (const [name, [x, y, w, h, px, py, nx, ny]] of Object.entries(PARTS)) {
    const X = x - PAD, Y = y - PAD, W = w + PAD * 2, H = h + PAD * 2; const buf = await region(X, Y, W, H);
    const a = Math.atan2(ny - py, nx - px), len = Math.hypot(nx - px, ny - py); toLime(buf);
    await save(name, buf, W, H, px - X, py - Y, { axis: +a.toFixed(4), len: +(len * 0.24).toFixed(2), nx: nx - X, ny: ny - Y });
  }
  // EYES: the owner's eye set (art_src/v3/eyes, 11 moods, 1600x600 each, both eyes registered in every file). Every mood gets the
  // SAME crop (x140..1460, y130..470; look_left/right fit inside it), so all 11 images share one origin (their centre) and one
  // scale in the scene. Written at 5 texture px per canvas unit (eye centres are 700 px apart = 20.4 units, the head's eye slots).
  // They are lime on the owner's sheet (hue 89) and stay lime, like the body's glow (toLime), so the app's tier filters tint eyes and armour alike.
  const EYES = { normal: '01_normal', happy: '02_happy', wide: '03_wide_surprise', blink: '04_blink', wink: '05_wink', determined: '06_determined', half: '07_half_blink', proud: '08_proud', sad: '09_sad_tired', look_l: '10_look_left', look_r: '11_look_right' };
  for (const [name, file] of Object.entries(EYES)) { const X = 140, Y = 130, W = 1320, H = 340; const { data } = await sharp('rive/fitty_rig/art_src/v3/eyes/' + file + '.png').extract({ left: X, top: Y, width: W, height: H }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    toLime(data); const ow = Math.round(W * 0.1457), oh = Math.round(H * 0.1457); const img = sharp(data, { raw: { width: W, height: H, channels: 4 } }).resize(ow, oh, { kernel: 'lanczos3' });
    await img.clone().webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(OUT + 'eyes_' + name + '.webp'); meta['eyes_' + name] = { w: ow, h: oh, originX: 0.5, originY: 0.5, scale: 0.2 };
    if (process.argv[2]) dbg.push({ name: 'eyes_' + name, png: await img.clone().png().toBuffer(), w: ow, h: oh, px: ow / 2, py: oh / 2, nx: null, ny: null }); }
  // ribbons + shards: opaque black panels on the sheet. Key black to alpha; they stay the sheet's lime (toLime evens it to hue 84-95).
  const RIB = { rib_tail_l: [4100, 730, 180, 560, 4170, 760], rib_tail_r: [4270, 730, 180, 560, 4380, 760], rib_curl_l: [4060, 420, 150, 130, 4135, 485], rib_curl_r: [4310, 420, 150, 130, 4385, 485] };
  for (const [name, [x, y, w, h, px, py]] of Object.entries(RIB)) { const buf = await region(x, y, w, h); keyBlack(buf); toLime(buf); await save(name, buf, w, h, px - x, py - y, {}); }
  { const x = 3800, y = 1770, w = 920, h = 1240; for (const [name, keep] of [['shards_a', (X, Y) => Y < 600], ['shards_b', (X, Y) => Y >= 600]]) { const buf = await region(x, y, w, h); keyBlack(buf); toLime(buf); clearOutside(buf, w, h, keep); await save(name, buf, w, h, w / 2, h / 2, {}); } }
  fs.writeFileSync('rive/fitty_rig/parts.json', JSON.stringify(meta, null, 1)); for (const [k, v] of Object.entries(meta)) console.log(k, JSON.stringify(v));
  if (process.argv[2]) { let X = 0, Hm = 0; const comp = []; for (const d of dbg) { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${d.w}" height="${d.h}"><circle cx="${d.px}" cy="${d.py}" r="5" fill="none" stroke="#f0f" stroke-width="2"/><line x1="${d.px - 9}" y1="${d.py}" x2="${d.px + 9}" y2="${d.py}" stroke="#f0f"/><line x1="${d.px}" y1="${d.py - 9}" x2="${d.px}" y2="${d.py + 9}" stroke="#f0f"/>${d.nx !== null ? `<circle cx="${d.nx}" cy="${d.ny}" r="5" fill="none" stroke="#0ff" stroke-width="2"/><line x1="${d.px}" y1="${d.py}" x2="${d.nx}" y2="${d.ny}" stroke="#0ff" stroke-opacity="0.6"/>` : ''}</svg>`;
      comp.push({ input: d.png, left: X, top: 0 }, { input: Buffer.from(svg), left: X, top: 0 }); X += d.w + 10; Hm = Math.max(Hm, d.h); if (X > 1900) break; }
    await sharp({ create: { width: X, height: Hm, channels: 3, background: { r: 60, g: 30, b: 80 } } }).composite(comp).png().toFile(process.argv[2]);
    // eyes + fx sheet on black
    let Y2 = 0; const c2 = []; let Wm = 0; let rowX = 0, rowH = 0; for (const d of dbg.filter((d) => /eyes|rib|shards/.test(d.name))) { if (rowX + d.w > 1600) { Y2 += rowH + 10; rowX = 0; rowH = 0; } c2.push({ input: d.png, left: rowX, top: Y2 }); rowX += d.w + 20; rowH = Math.max(rowH, d.h); Wm = Math.max(Wm, rowX); }
    await sharp({ create: { width: Wm, height: Y2 + rowH, channels: 3, background: '#000' } }).composite(c2).png().toFile(process.argv[2].replace('.png', '_fx.png')); }
})();
