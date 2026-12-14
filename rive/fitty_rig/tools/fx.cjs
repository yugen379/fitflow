// Writes the rig's light textures (images only; every line of scene.rml stays hand-written):
//   art/glow_<part>.webp  the part's emissive seams (its lime pixels), pre-blurred into a halo, padded by PAD texture px on each side
//                         so the halo has room. Laid over the part with the additive blend: the seams bloom like the video's,
//                         and the bloom costs nothing at run time (no Feather, no live blur). Prints each glow's origin
//                         (the part's origin moved into the padded image) for the markup.
//   art/fx_burst.webp     the apex light burst, lifted from the owner's victory video (src/assets/fitty/video/fitty-victory-v3.mp4):
//                         frame 58 minus frame 54 (same pose, no burst), so the video's own Fitty drops out and only the light is left.
//   art/fx_wave.webp      the landing shockwave splash: frame 117 minus frame 111, the floor strip only, the watermark masked.
//   art/fx_lift.webp      the lift-off floor sparks: frame 33 minus frame 28, the floor strip only.
// All of them are tinted to Fitty's Day 1-6 lime (#9DFF00) with the light as alpha, so the app's tier filter recolours them with the body,
// and the video's dim green floor is crushed to zero alpha (no ground plane, CLAUDE.md s5).
//   node rive/fitty_rig/tools/fx.cjs <dir of the video's frames as 001.png ...>   (ffmpeg -i fitty-victory-v3.mp4 <dir>/%03d.png)
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const ART = path.join(ROOT, 'art');
const FRAMES = process.argv[2];
const LIME = [157, 255, 0];
const PAD = 14;
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

const writeLight = async (alpha, w, h, file) => {
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    out[i * 4] = LIME[0]; out[i * 4 + 1] = LIME[1]; out[i * 4 + 2] = LIME[2];
    out[i * 4 + 3] = Math.round(clamp(alpha[i]) * 255);
  }
  await sharp(out, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join(ART, file));
};

const blur = async (alpha, w, h, sigma) => {
  const buf = Buffer.from(alpha.map((v) => Math.round(clamp(v) * 255)));
  const { data } = await sharp(buf, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  return Float32Array.from(data, (v) => v / 255);
};

const glows = async () => {
  const parts = JSON.parse(fs.readFileSync(path.join(ROOT, 'parts.json'), 'utf8'));
  // the parts with lime seams (the forearms and thighs have none; the head's would light the visor round the lenses)
  for (const name of ['torso', 'pelvis', 'upper_l', 'upper_r', 'hand_l', 'hand_r', 'shin_l', 'shin_r']) {
    const { data, info } = await sharp(path.join(ART, `${name}.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = info.width + PAD * 2, h = info.height + PAD * 2;
    const e = new Float32Array(w * h);
    let lit = 0;
    for (let y = 0; y < info.height; y += 1) for (let x = 0; x < info.width; x += 1) {
      const i = (y * info.width + x) * 4;
      const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3] / 255];
      // lime: far greener than blue, and bright; the chrome (r ~ g ~ b) gives nothing
      const v = clamp((g - b - 55) / 110) * clamp((g - 70) / 120) * clamp((g - r * 0.9) / 40) * a;
      e[(y + PAD) * w + x + PAD] = v;
      if (v > 0.3) lit += 1;
    }
    const halo = await blur(e, w, h, 3.5);
    const core = await blur(e, w, h, 1.2);
    const alpha = halo.map((v, i) => v * 1.2 + core[i] * 0.5);
    await writeLight(alpha, w, h, `glow_${name}.webp`);
    const p = parts[name];
    const ox = (p.originX * info.width + PAD) / w, oy = (p.originY * info.height + PAD) / h;
    console.log(`glow_${name}.webp ${w}x${h} lit ${lit} originX="${ox.toFixed(4)}" originY="${oy.toFixed(4)}"`);
  }
};

const frame = async (n) => {
  const { data, info } = await sharp(path.join(FRAMES, `${String(n).padStart(3, '0')}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { d: data, w: info.width, h: info.height };
};
const lum = (d, i) => (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;

/** The light frame `a` has and frame `b` does not, cropped to (x, y, w, h), scaled by `k`, faded to nothing at its edges. */
const lift = async (a, b, [cx, cy, cw, ch], k, file, { floor = 0.07, gain = 1.6, radial = false, white = false, mask = [], below = null } = {}) => {
  const A = await frame(a), B = await frame(b);
  const alpha = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) {
    const sx = cx + x, sy = cy + y;
    if (sx < 0 || sy < 0 || sx >= A.w || sy >= A.h) continue;
    const i = (sy * A.w + sx) * 3;
    // white: the burst's light is white-hot where the armour's seams are saturated green, so its own whiteness (not a difference) keys it
    let v = white ? clamp(((A.d[i] + A.d[i + 2]) / 510 - floor) * gain) : clamp(((lum(A.d, i) - lum(B.d, i)) - floor) * gain);
    // the edges fade out, so no crop line is ever seen
    const ex = Math.min(x, cw - 1 - x) / (cw * 0.18), ey = Math.min(y, ch - 1 - y) / (ch * 0.18);
    v *= radial ? clamp(1.1 - Math.hypot(x / cw - 0.5, y / ch - 0.5) * 2.6) ** 1.6 : clamp(ex) * clamp(ey);
    // below: the video's floor row; its light under the floor (the floor plane) fades out within 6 px, so nothing lit spills down to the title
    if (below !== null && sy > below) v *= clamp(1 - (sy - below) / 6);
    // below: the video's floor row; its light under the floor (the floor plane) fades out within 6 px, so nothing lit spills down to the title
    if (below !== null && sy > below) v *= clamp(1 - (sy - below) / 6);
    for (const [mx, my, mr] of mask) if (Math.hypot(sx - mx, sy - my) < mr) v = 0;
    alpha[y * cw + x] = v;
  }
  const w = Math.round(cw * k), h = Math.round(ch * k);
  const buf = Buffer.from(alpha.map((v) => Math.round(v * 255)));
  const small = await sharp(buf, { raw: { width: cw, height: ch, channels: 1 } }).resize(w, h).extractChannel(0).raw().toBuffer();
  await writeLight(Float32Array.from(small, (v) => v / 255), w, h, file);
  console.log(`${file} ${w}x${h}`);
};

(async () => {
  await glows();
  if (!FRAMES) return;
  // the Gemini watermark star, bottom right of every frame
  const MARK = [[593, 1160, 34]];
  await lift(58, 54, [355 - 330, 437 - 330, 660, 660], 0.5, 'fx_burst.webp', { floor: 0.2, gain: 1.9, radial: true, white: true });
  await lift(117, 111, [0, 850, 720, 340], 0.5, 'fx_wave.webp', { floor: 0.08, gain: 1.5, mask: MARK, below: 1090 });
  await lift(33, 28, [60, 960, 600, 260], 0.5, 'fx_lift.webp', { floor: 0.08, gain: 1.6, mask: MARK, below: 1100 });
})();
