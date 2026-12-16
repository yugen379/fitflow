// leg_tint.cjs: make the D leg pictures the body's colour (owner 2026-12-16: "make the body's color match the leg's").
// The Gemini legs glow emerald (hue ~130-150); Fitty's body glows lime (hue ~85, avg rgb 147,198,50).
// Every green pixel (hue 95-175) is turned to HUE, keeping its brightness; its saturation is raised a little
// so the glow lines read as the same lime. Dark armour (low saturation) is untouched.
//   node tools/leg_tint.cjs <dir with leg_sNN.webp> [hue]
const sharp = require(process.env.SHARP || 'sharp'); const fs = require('fs');
const dir = process.argv[2], HUE = +(process.argv[3] || 85);
const hsv = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4); if (h < 0) h += 360;
  return [h, mx ? d / mx : 0, mx]; };
const rgb = (h, s, v) => { const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m].map(v => Math.round(Math.max(0, Math.min(255, v)))); };
(async () => {
  const files = fs.readdirSync(dir).filter(f => /^leg_s\d\d\.webp$/.test(f)); let changed = 0;
  for (const f of files) {
    const { data, info } = await sharp(fs.readFileSync(`${dir}/${f}`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const [h, s, v] = hsv(data[i], data[i + 1], data[i + 2]);
      if (h < 95 || h > 175 || s < 0.18) continue;
      const w = Math.min(1, (s - 0.18) / 0.2);           // fade in the shift for weakly coloured pixels
      // dark green (carbon feet, shadowed plates) becomes the body's near-black armour; bright green (glow
      // lines) becomes the body's lime, a little brighter so it reads like the chest and shoulder glow
      const dark = Math.max(0, Math.min(1, (160 - v) / 70)), bright = Math.max(0, Math.min(1, (v - 140) / 80));
      const nh = h + (HUE - h) * w;
      const ns = Math.min(1, s * (1 + 0.15 * w) * (1 - 0.75 * dark * w));
      const nv = Math.min(255, v * (1 - 0.25 * dark * w) * (1 + 0.18 * bright * w));
      [data[i], data[i + 1], data[i + 2]] = rgb(nh, ns, nv); changed++;
    }
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 90, alphaQuality: 100 }).toBuffer().then(b => fs.writeFileSync(`${dir}/${f}`, b));
  }
  console.log('tinted', files.length, 'pictures,', changed, 'pixels');
})();
