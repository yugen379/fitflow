/**
 * The win as a picture (Duolingo shares its milestones as an image, not a sentence): a 1080 x 1920 PNG drawn on the
 * device from the win, then handed to the share sheet. The text share stays as the fallback.
 *
 *   hero      the ONE Fitty (the rig's hero still, scripts/fitty-rig-stills.mjs) in the streak tier's look, or, for a
 *             streak share, the tier's streak emblem (tierArt)
 *   headline  the summary screen's own title
 *   totals    Energy, the activity's number, the streak days: flat columns split by hairlines, no boxes
 *   wordmark  the FitFlow mark and name, small, at the foot of the card, never on Fitty
 *
 * The tier look of the rig on screen is an SVG filter over its canvas (FittyRigLook, FittyLensFilter), so it is not in
 * the still's pixels. It is repeated here per pixel, step for step (fittyTier tierRigFilterSteps, clamped after each
 * step as each filter primitive clamps), and the lens key (#0000FF) is swapped for the lens light the same way.
 * No ctx.filter: Safari's canvas has none.
 */
import { Capacitor } from '@capacitor/core';
import heroStill from '../../assets/fitty/rig/hero.webp';
import heroStillKey from '../../assets/fitty/rig/hero-key.webp';
import { t } from '../../i18n/i18n';
import { energyValue } from '../../lib/units';
import { rigLook } from './FittyRigLook';
import { RIG_LENS_LIGHT, tierForStreak, tierRigFilterSteps, type FittyTier } from './fittyTier';
import { TIER_EMBLEM, TIER_INK } from './tierArt';

export const CARD_W = 1080;
export const CARD_H = 1920;

const BLACK = '#000000';
const WHITE = '#FFFFFF';
const LIME = '#CCFF00';
const GOLD = '#FFB800';
const DIM = 'rgba(255,255,255,0.6)';
const HAIRLINE = 'rgba(255,255,255,0.16)';
const DISPLAY = '"Bricolage Grotesque", "Inter", sans-serif';
const BODY = '"Inter", sans-serif';

export type WinCardKind = 'workout' | 'meal' | 'steps' | 'streak' | 'evolve';

export interface WinCardSpec {
  kind: WinCardKind;
  /** The streak the screen shows (the one number for it). */
  streak: number;
  /** Energy this win awarded; 0 or less leaves the column out. */
  energy?: number;
  kcal?: number;
  /** The energy unit chosen in Settings; kcal above stays kcal. */
  energyUnit?: 'kcal' | 'kJ';
  steps?: number;
  protein?: number;
  /** A workout: share of the plan logged, 0-100 (100 is a Perfect Workout). */
  completion?: number;
}

// ── assets ──
const images = new Map<string, Promise<HTMLImageElement>>();
const loadImage = (src: string): Promise<HTMLImageElement> => {
  let p = images.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { (img.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => resolve(img)); };
      img.onerror = () => reject(new Error(`share card: ${src} did not load`));
      img.src = src;
    });
    p.catch(() => images.delete(src));
    images.set(src, p);
  }
  return p;
};

/** Canvas text only uses a face the document has loaded; `ready` alone does not fetch a weight nothing has drawn yet. */
let fontsOnce: Promise<void> | null = null;
const loadFonts = (): Promise<void> => {
  if (!fontsOnce) {
    const set = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!set) return Promise.resolve();
    const faces = ['800 96px "Bricolage Grotesque"', '700 72px "Bricolage Grotesque"', '600 36px "Inter"', '500 40px "Inter"'];
    const all = Promise.all(faces.map((f) => set.load(f, 'FitFlow 0123456789+%').catch(() => []))).then(() => set.ready).then(() => {});
    // offline, or a font CDN that never answers: the card is drawn in the fallback face rather than not at all
    fontsOnce = Promise.race([all, new Promise<void>((r) => setTimeout(r, 700))]);
  }
  return fontsOnce;
};

/** Fetch and decode what the card draws (no pixel work), so the tap itself only draws. */
export const warmWinCard = (streak: number, kind: WinCardKind): void => {
  const tier = tierForStreak(streak);
  void loadFonts();
  const src = kind === 'streak' ? TIER_EMBLEM[tier] : rigLook(tier).keyed ? heroStillKey : heroStill;
  void loadImage(src).catch(() => {});
};

// ── the tier look, per pixel ──
type M3 = readonly [number, number, number, number, number, number, number, number, number];
const hueMatrix = (deg: number): M3 => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
};
const saturateMatrix = (v: number): M3 => [
  0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v,
  0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v,
  0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v,
];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** FittyLensFilter, on an ImageData: the tier's filter steps on the body, then the lens key lit with the lens light. */
export const applyRigLook = (img: ImageData, tier: FittyTier): void => {
  const steps = tierRigFilterSteps(tier).map((s) => (s.fn === 'brightness' ? { k: s.value, m: null as M3 | null }
    : { k: 1, m: s.fn === 'saturate' ? saturateMatrix(s.value) : hueMatrix(s.value) }));
  if (!steps.length) return;
  const light = RIG_LENS_LIGHT[tier];
  const [lr, lg, lb] = [1, 3, 5].map((i) => parseInt(light.slice(i, i + 2), 16) / 255);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (a === 0) continue;
    const sr = d[i] / 255;
    const sg = d[i + 1] / 255;
    const sb = d[i + 2] / 255;
    let r = sr;
    let g = sg;
    let b = sb;
    for (const st of steps) {
      if (st.m) {
        const m = st.m;
        const nr = m[0] * r + m[1] * g + m[2] * b;
        const ng = m[3] * r + m[4] * g + m[5] * b;
        const nb = m[6] * r + m[7] * g + m[8] * b;
        r = clamp01(nr); g = clamp01(ng); b = clamp01(nb);
      } else {
        r = clamp01(r * st.k); g = clamp01(g * st.k); b = clamp01(b * st.k);
      }
    }
    // the matte: alpha = 1.667 x (B - G) - 0.667 of the source, as in FittyRigLook, cut to the source's own alpha (feComposite in)
    const la = clamp01(1.667 * (sb - sg) - 0.667) * a;
    if (la > 0) {
      const out = la + a * (1 - la);
      r = (lr * la + r * a * (1 - la)) / out;
      g = (lg * la + g * a * (1 - la)) / out;
      b = (lb * la + b * a * (1 - la)) / out;
      d[i + 3] = Math.round(out * 255);
    }
    d[i] = Math.round(r * 255);
    d[i + 1] = Math.round(g * 255);
    d[i + 2] = Math.round(b * 255);
  }
};

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('share card: no 2d canvas');
  return [c, ctx];
};

/** Fitty at the size the card draws him, in the tier's look; kept per tier and height. */
const heroes = new Map<string, Promise<HTMLCanvasElement>>();
const heroFor = (tier: FittyTier, height: number): Promise<HTMLCanvasElement> => {
  const key = `${tier}:${height}`;
  let p = heroes.get(key);
  if (!p) {
    p = (async () => {
      const look = rigLook(tier);
      const img = await loadImage(look.keyed ? heroStillKey : heroStill);
      const w = Math.round((img.naturalWidth / img.naturalHeight) * height);
      const [c, ctx] = canvasOf(w, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, height);
      if (look.keyed) {
        const px = ctx.getImageData(0, 0, w, height);
        applyRigLook(px, tier);
        ctx.putImageData(px, 0, 0);
      }
      return c;
    })();
    p.catch(() => heroes.delete(key));
    heroes.set(key, p);
  }
  return p;
};

// ── text ──
const fitFont = (ctx: CanvasRenderingContext2D, weight: number, size: number, family: string, text: string, maxW: number, minSize = size * 0.5): number => {
  let s = size;
  for (; s > minSize; s -= 2) {
    ctx.font = `${weight} ${s}px ${family}`;
    if (ctx.measureText(text).width <= maxW) return s;
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  return minSize;
};
const tracked = (ctx: CanvasRenderingContext2D, em: number, size: number): void => {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${(em * size).toFixed(1)}px`;
};

const fmt = (n: number): string => {
  try { return new Intl.NumberFormat().format(Math.round(n)); } catch { return String(Math.round(n)); }
};

/** The FitFlow mark (Logo.tsx LogoMark, mono-less, no tile) and name, centred on (cx, baseline). */
const drawWordmark = (ctx: CanvasRenderingContext2D, cx: number, baseline: number): void => {
  const size = 40;
  const mark = 52;
  ctx.font = `800 ${size}px ${DISPLAY}`;
  tracked(ctx, -0.035, size);
  const fitW = ctx.measureText('Fit').width;
  const flowW = ctx.measureText('Flow').width;
  const gap = 12;
  const total = mark + gap + fitW + flowW;
  const x0 = cx - total / 2;
  // the mark, from its 64-unit box, sitting on the text's optical middle
  const top = baseline - size * 0.36 - mark / 2;
  ctx.save();
  ctx.translate(x0, top);
  ctx.scale(mark / 64, mark / 64);
  const volt = ctx.createLinearGradient(8, 56, 56, 8);
  volt.addColorStop(0, '#9CFF1F');
  volt.addColorStop(0.55, '#C6FF3D');
  volt.addColorStop(1, '#E7FF8C');
  ctx.strokeStyle = volt;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D('M18 46 C 18 30, 26 22, 42 22 L 46 22'));
  ctx.stroke(new Path2D('M22 34 L 36 34'));
  ctx.fillStyle = '#C6FF3D';
  ctx.beginPath();
  ctx.arc(46, 22, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = WHITE;
  // the brand name: never translated
  ctx.fillText('Fit', x0 + mark + gap, baseline);
  ctx.fillStyle = LIME;
  ctx.fillText('Flow', x0 + mark + gap + fitW, baseline);
  tracked(ctx, 0, size);
};

interface Column { value: string; label: string; color: string }

const headlineFor = (spec: WinCardSpec): string => {
  switch (spec.kind) {
    case 'workout': return (spec.completion ?? 100) >= 100 ? t('Perfect Workout!') : t('Workout Complete!');
    case 'meal': return t('Meal Logged!');
    case 'steps': return t('Step Goal Smashed!');
    case 'evolve': return t('Fitty evolved!');
    case 'streak':
    default: return t('{n} day streak!', { n: spec.streak });
  }
};

/** Up to three totals, in this order, each only when the win has it. */
const columnsFor = (spec: WinCardSpec, tier: FittyTier): Column[] => {
  const has = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const out: Column[] = [];
  const kj = spec.energyUnit === 'kJ';
  const burned = kj ? t('kJ burned') : t('kcal burned');
  const energy = (kcal: number) => fmt(Math.round(energyValue(kcal, { energy: kj ? 'kJ' : 'kcal' })));
  if (has(spec.energy)) out.push({ value: `+${fmt(spec.energy)}`, label: t('Energy'), color: GOLD });
  if (spec.kind === 'workout' && has(spec.kcal)) out.push({ value: energy(spec.kcal), label: burned, color: LIME });
  if (spec.kind === 'meal' && has(spec.kcal)) out.push({ value: energy(spec.kcal), label: kj ? t('Meal kJ') : t('Meal kcal'), color: LIME });
  if (spec.kind === 'steps' && has(spec.steps)) out.push({ value: fmt(spec.steps), label: t('Steps'), color: LIME });
  if (has(spec.streak)) out.push({ value: fmt(spec.streak), label: t('day streak'), color: TIER_INK[tier] });
  // room left (no Energy yet, say): the activity's second number
  if (out.length < 3 && spec.kind === 'meal' && has(spec.protein)) out.splice(out.length - (has(spec.streak) ? 1 : 0), 0, { value: `${fmt(spec.protein)}g`, label: t('Protein'), color: LIME });
  if (out.length < 3 && spec.kind === 'steps' && has(spec.kcal)) out.splice(out.length - (has(spec.streak) ? 1 : 0), 0, { value: energy(spec.kcal), label: burned, color: LIME });
  return out.slice(0, 3);
};

const drawColumns = (ctx: CanvasRenderingContext2D, cols: Column[], top: number): void => {
  const left = 60;
  const width = CARD_W - left * 2;
  const height = 220;
  ctx.fillStyle = HAIRLINE;
  ctx.fillRect(left, top, width, 2);
  ctx.fillRect(left, top + height, width, 2);
  if (!cols.length) return;
  const colW = width / cols.length;
  cols.forEach((c, i) => {
    const cx = left + colW * i + colW / 2;
    if (i > 0) ctx.fillRect(left + colW * i - 1, top + 40, 2, height - 80);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    fitFont(ctx, 800, 92, DISPLAY, c.value, colW - 40);
    ctx.fillStyle = c.color;
    ctx.fillText(c.value, cx, top + 124);
    fitFont(ctx, 600, 34, BODY, c.label, colW - 32, 22);
    ctx.fillStyle = DIM;
    ctx.fillText(c.label, cx, top + 178);
  });
};

/** Draws the card. Resolves with the canvas (renderWinCard makes the PNG). */
export const drawWinCard = async (spec: WinCardSpec): Promise<HTMLCanvasElement> => {
  const tier = tierForStreak(spec.streak);
  const streakCard = spec.kind === 'streak';
  const FITTY_H = 940;
  const [, hero] = await Promise.all([loadFonts(), streakCard ? loadImage(TIER_EMBLEM[tier]) : heroFor(tier, FITTY_H)]);
  const [canvas, ctx] = canvasOf(CARD_W, CARD_H);
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.imageSmoothingQuality = 'high';

  if (streakCard) {
    // the emblem, then the one streak number, as the streak screen shows it
    const img = hero as HTMLImageElement;
    const side = 780;
    const ew = img.naturalWidth >= img.naturalHeight ? side : (img.naturalWidth / img.naturalHeight) * side;
    const eh = img.naturalWidth >= img.naturalHeight ? (img.naturalHeight / img.naturalWidth) * side : side;
    ctx.drawImage(img, (CARD_W - ew) / 2, 240 + (side - eh) / 2, ew, eh);
    const ink = TIER_INK[tier];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const num = fmt(spec.streak);
    const numSize = fitFont(ctx, 800, 300, DISPLAY, num, 900);
    tracked(ctx, -0.02, numSize);
    ctx.fillStyle = ink;
    ctx.fillText(num, CARD_W / 2, 1320);
    tracked(ctx, 0, numSize);
    const label = t('day streak');
    fitFont(ctx, 700, 80, DISPLAY, label, 900);
    ctx.fillText(label, CARD_W / 2, 1430);
    const line = t('You showed up again. Keep it burning.');
    fitFont(ctx, 500, 40, BODY, line, 900, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText(line, CARD_W / 2, 1530);
    if (typeof spec.energy === 'number' && spec.energy > 0) drawColumns(ctx, columnsFor({ ...spec, streak: 0 }, tier), 1580);
  } else {
    // Fitty, his soles at the line the headline hangs from
    const fig = hero as HTMLCanvasElement;
    const soles = 1200;
    ctx.drawImage(fig, Math.round((CARD_W - fig.width) / 2), soles - fig.height);
    const headline = headlineFor(spec);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const hs = fitFont(ctx, 800, 104, DISPLAY, headline, 960, 56);
    tracked(ctx, -0.02, hs);
    ctx.fillStyle = WHITE;
    ctx.fillText(headline, CARD_W / 2, 1332);
    tracked(ctx, 0, hs);
    drawColumns(ctx, columnsFor(spec, tier), 1400);
  }

  drawWordmark(ctx, CARD_W / 2, 1812);
  return canvas;
};

export const renderWinCard = async (spec: WinCardSpec): Promise<Blob> => {
  const canvas = await drawWinCard(spec);
  // Encoded here and now, not with toBlob: Chrome encodes toBlob in idle time, and behind a moving Fitty there is none,
  // so the share sheet waited 1.6-2.6 s for it on a real phone. This blocks for about 50 ms there, once, on the tap.
  const [head, body] = canvas.toDataURL('image/png').split(',');
  if (head !== 'data:image/png;base64' || !body) throw new Error('share card: the canvas gave no PNG');
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
};

// ── sharing ──
export type WinShareResult = 'image' | 'downloaded' | 'text' | 'cancelled';

const cancelled = (e: unknown): boolean => {
  const name = (e as { name?: string })?.name;
  return name === 'AbortError' || /cancel/i.test(String((e as Error)?.message ?? e));
};

const shareText = async (text: string): Promise<WinShareResult> => {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ text });
      return 'text';
    }
    if (typeof navigator.share === 'function') { await navigator.share({ text }); return 'text'; }
  } catch (e) { if (cancelled(e)) return 'cancelled'; }
  return 'cancelled';
};

const base64Of = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => reject(r.error ?? new Error('share card: read failed'));
  r.readAsDataURL(blob);
});

const download = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
};

/**
 * Share the win as its card. The path is chosen before anything is called (a second share() after a refused one has no
 * user activation left): the app writes the PNG to its cache and opens the system sheet with it (Android's WebView drops
 * a blob download, see lib/saveFile.ts); a browser that can share files shares it; any other browser downloads it.
 * Only a card that cannot be drawn falls back to the old text share.
 */
export const shareWinCard = async (spec: WinCardSpec, text: string): Promise<WinShareResult> => {
  let blob: Blob;
  try { blob = await renderWinCard(spec); } catch { return shareText(text); }
  const filename = `fitflow-${spec.kind}-${Math.max(0, Math.floor(spec.streak || 0))}.png`;
  if (Capacitor.isNativePlatform()) {
    let uri: string;
    try {
      const [{ Filesystem, Directory }, data] = await Promise.all([import('@capacitor/filesystem'), base64Of(blob)]);
      // Cache is private to the app and needs no storage permission (res/xml/file_paths.xml shares it)
      uri = (await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache })).uri;
    } catch { return shareText(text); }
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ text, files: [uri], dialogTitle: 'FitFlow' });
      return 'image';
    } catch (e) { return cancelled(e) ? 'cancelled' : shareText(text); }
  }
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;
  if (file && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return 'image';
    } catch (e) {
      if (cancelled(e)) return 'cancelled';
      // refused (no activation left, a policy): the picture is still saved
    }
  }
  download(blob, filename);
  return 'downloaded';
};
