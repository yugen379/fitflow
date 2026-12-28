/**
 * DrawnAsset: the celebration art drawn by the app itself (SVG layers moved with
 * transform and opacity only), from the same scenes as the Rive files:
 *
 *   <DrawnAsset name="reward_chest" ref={chest} bools={{ isLegendary }} />
 *   chest.current?.fire('open');
 *
 * - The shapes, paints, layer order and keyframes come from rive/<name>/scene.rml
 *   (scripts/rive-to-drawn.mjs writes drawn/scenes/*.ts), and DrawnPlayer runs the same
 *   state machine, so it looks and moves like the .riv and answers the same handle
 *   (fire / setNumber / setBool / hold). It needs no runtime, no wasm and shows no splash:
 *   the first frame is the artwork.
 * - Every animated object is its own layer; only `transform` (layers) and `opacity`
 *   (their leaves) are written per frame, so the browser composites them without
 *   repainting the art.
 * - `calm` (reduced motion): no clock. The art shows its settled pose, and a trigger
 *   jumps straight to the pose it ends on.
 * - The scene data is a lazy chunk per scene; `warmDrawn()` loads all three ahead of the
 *   first celebration, and then a mount is synchronous.
 */
import { forwardRef, memo, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useAnimationFrame } from 'motion/react';
import { BADGE_SM, CHEST_SM, MASCOT_SM } from './machines';
import { DrawnPlayer, PROPS } from './player';
import type { DrawnItem, DrawnLayer, DrawnMachine, DrawnScene } from './types';
import { grandSkin } from './scenes/grandSkin';
import { traceImpact } from '../impactTrace';

export type DrawnName = 'mascot_celebrate' | 'badge_crest' | 'reward_chest';

/** The same calls as the Rive handle, plus `advance` for a manual clock (QA pages and proofs). */
export interface DrawnHandle {
  fire(trigger: string): boolean;
  setNumber(path: string, value: number): boolean;
  setBool(path: string, value: boolean): boolean;
  /** Stops the clock on the current frame. A later trigger starts it again. */
  hold(): void;
  /** Steps the art by `seconds` and draws it (only useful with `manual`). */
  advance?(seconds: number): void;
}

export interface DrawnAssetProps {
  name: DrawnName;
  numbers?: Record<string, number>;
  bools?: Record<string, boolean>;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  /** Reduced motion: the settled pose, no clock. */
  calm?: boolean;
  /** No clock of its own: the owner of the handle calls `advance`. */
  manual?: boolean;
  /** The artwork is on screen (the first frame it is drawn). */
  onPlaying?: () => void;
  /** reward_chest only: 'grand' dresses it as the Grand Prize chest (scenes/grandSkin): same layers and timing. */
  skin?: 'grand';
}

type Numbers = Record<string, number>;
type Flags = Record<string, boolean>;
type Inputs = [Numbers, Flags];

interface Loaded { scene: DrawnScene; machine: DrawnMachine; images: Record<string, string> }

const LOADERS: Record<DrawnName, () => Promise<Loaded>> = {
  reward_chest: () => import('./scenes/chest').then((m) => ({ scene: m.chest, machine: CHEST_SM, images: {} })),
  badge_crest: () => import('./scenes/badge').then((m) => ({ scene: m.badge, machine: BADGE_SM, images: {} })),
  mascot_celebrate: () => Promise.all([import('./scenes/mascot'), import('./mascotImages')])
    .then(([m, i]) => ({ scene: m.mascot, machine: MASCOT_SM, images: i.MASCOT_IMAGES })),
};
const loaded: Partial<Record<DrawnName, Loaded>> = {};
const loading: Partial<Record<DrawnName, Promise<Loaded>>> = {};
const load = (name: DrawnName): Promise<Loaded> => {
  loading[name] ??= LOADERS[name]().then((l) => {
    loaded[name] = l;
    // decode Fitty's layers now, so his first frame is whole
    Object.values(l.images).forEach((src) => { const im = new Image(); im.src = src; void im.decode?.().catch(() => {}); });
    return l;
  });
  return loading[name];
};

/** Loads the three scenes ahead of the first celebration. Safe to call often. */
export const warmDrawn = (): void => {
  (Object.keys(LOADERS) as DrawnName[]).forEach((n) => { void load(n).catch(() => { delete loading[n]; }); });
};

const isLayer = (n: DrawnItem): n is DrawnLayer => !('s' in n);
const css = (t: ArrayLike<number>, at = 0): string =>
  `translate(${t[at]}px,${t[at + 1]}px) rotate(${t[at + 2]}rad) scale(${t[at + 3]},${t[at + 4]})`;
const LAYER: CSSProperties = { position: 'absolute', left: 0, top: 0, width: 0, height: 0, transformOrigin: '0 0' };

/**
 * The chest only: a hidden leaf is drawn at 0.001, never 0: on black that is still nothing (a quarter of one
 * colour step), but the browser paints no layer at opacity 0, so every hidden part of the open
 * chest was painted for the first time on the frame its lid went up (perf, phone trace
 * 2026-12-27: 99-144 ms lost there, 50 ms or less with this). Not the badge: it plays as soon as
 * it mounts, so this only moves its painting onto its first frames (measured: worse there).
 */
const HIDDEN = 0.001;
const seen = (rig: Rig, f: Fade, v: number): number => (v === 0 && !f.steady && (f.late || rig.early) ? HIDDEN : v);

// Three switches for the badge and the quest chest's first frames (perf), each on its own so each can be measured alone.
// The Grand Chest and the mascot are never touched by them.
/**
 * A: a leaf whose opacity no animation ever moves (the medal's colour, its metal, its icon; the quest chest's gold dress)
 * is not a layer of its own: it is painted into the moving layer above it, and at opacity 0 it is not painted at all.
 */
const STEADY_LEAVES = true;
/**
 * B: a leaf that starts unseen and is only shown by a trigger (the medal's burst, the open chest's light) is not built
 * with the first frame: it is brought in a few at a time once the entrance is over, at HIDDEN, so it is painted
 * before its trigger. A trigger that comes sooner brings in all that is left.
 */
const LATE_LEAVES = true;
/** ms after the art is on screen: the medal is in its turn (its evolve fires at 650), the chest has touched down (267). */
const LATE_FROM_MS = { badge_crest: 300, reward_chest: 420, mascot_celebrate: 0 } as const;
/** This many leaves, every second frame. */
const LATE_BATCH = 3;
/**
 * C: the medal is laid out at the size it is shown (CSS zoom), not at 400 px and scaled down: a layer with the
 * transform hint is never rastered below its own layout size, so at a fit of 0.56 it was painted over three times too big.
 * SHARP_ROOM is how much bigger than shown it is painted, for the swell of its burst.
 */
const SHARP_FIT = true;
const SHARP_ROOM = 1.15;
const canZoom = (): boolean => typeof CSS !== 'undefined' && !!CSS.supports?.('zoom', '1');

/**
 * The Grand Chest only: it drops in on its first frame, and the phone painted its ~100 layers on that same
 * frame, and the parts above the screen as they fell into it (2026-12-28, phone: 44-100 ms frames, two or
 * three in every drop). So it is painted first, unseen, standing where it lands; its clock and `onPlaying`
 * wait for this many quick frames in a row, or for the cap.
 */
const QUICK_FRAMES = 6;
const QUICK_MS = 25;
const PAINT_CAP_MS = 400;

/** A leaf (SVG or image) whose opacity follows the animated layers above it. */
interface Fade { el: HTMLElement | SVGElement | null; chain: number[]; base: number; shown: number; steady: boolean; late: boolean; out: boolean }
interface Rig {
  player: DrawnPlayer; els: (HTMLDivElement | null)[]; fades: Fade[]; fading: Set<number>; shown: Float64Array; early: boolean;
  /** Objects whose opacity no animation moves, and those of them that no animation moves at all (switch A). */
  steady: Set<number>; fixed: Set<number>;
  /** Switch B is on for this art. */
  stagger: boolean;
}

/** Brings a late leaf in (switch B): still unseen, but painted from now on. */
const bringIn = (f: Fade): void => { if (f.out && f.el) { f.out = false; f.el.style.display = ''; } };

/**
 * The layer tree. Rendered once; after that only the player touches styles.
 * Opacity is Rive's: a layer's opacity multiplies down to each drawable under it (it is
 * not a group fade), so it is written on the leaves, never on the layer itself.
 */
const Layers = memo(({ items, uid, images, rig, chain, base }: {
  items: DrawnItem[]; uid: string; images: Record<string, string>; rig: Rig; chain: number[]; base: number;
}): ReactNode => items.map((n, i) => {
  const fade = (c: number[], b: number) => {
    const start = c.reduce((a, o) => a * rig.player.store[o * PROPS + 5], b);
    if (!c.length) return { ref: undefined, opacity: start === 1 ? undefined : start, willChange: undefined, display: undefined };
    const steady = c.every((o) => rig.steady.has(o));
    const late = rig.stagger && !steady && start === 0;
    const f: Fade = { el: null, chain: c, base: b, shown: start, steady, late, out: late };
    rig.fades.push(f);
    // 'transform' too (perf, phone trace): a fading leaf is a layer of its own, and with the hint for
    // opacity alone the browser re-rasters it at every new scale of the layers moving it (the medal's
    // drop and squash re-rastered ~20 crest leaves every frame on the OPPO's GPU)
    return { ref: (el: HTMLElement | SVGElement | null) => { f.el = el; }, opacity: seen(rig, f, start), willChange: steady ? undefined : 'transform, opacity', display: late ? 'none' : undefined };
  };
  if (!isLayer(n)) {
    const f = fade(chain, base);
    return (
      <svg key={i} ref={f.ref} width={n.b[2]} height={n.b[3]} viewBox={n.b.join(' ')} aria-hidden="true" focusable="false"
        style={{ position: 'absolute', left: n.b[0], top: n.b[1], overflow: 'visible', maxWidth: 'none', opacity: f.opacity, willChange: f.willChange, display: f.display }}
        dangerouslySetInnerHTML={{ __html: n.s.replaceAll('ID_', uid) }} />
    );
  }
  const moved = n.o !== undefined;
  const at = moved ? n.o! * PROPS : 0;
  const pose = moved ? rig.player.store : n.t;
  const still = !moved && n.t[0] === 0 && n.t[1] === 0 && n.t[2] === 0 && n.t[3] === 1 && n.t[4] === 1;
  const fades = moved && rig.fading.has(n.o!);
  const below = fades ? [...chain, n.o!] : chain;
  const baseBelow = fades ? base : base * n.t[5];
  const f = n.img ? fade(below, baseBelow) : null;
  return (
    <div key={i} data-n={n.n} ref={moved ? (el) => { rig.els[n.o!] = el; } : undefined}
      style={{
        ...LAYER,
        transform: still ? undefined : css(pose, at),
        willChange: moved && !rig.fixed.has(n.o!) ? 'transform' : undefined,
        clipPath: n.clip ? `path('${n.clip}')` : undefined,
        mixBlendMode: n.blend as CSSProperties['mixBlendMode'],
      }}>
      {n.img && f
        ? <img ref={f.ref} src={images[n.img]} alt="" draggable={false} decoding="sync" style={{ position: 'absolute', left: 0, top: 0, maxWidth: 'none', height: 'auto', opacity: f.opacity, willChange: f.willChange }} />
        : n.c && <Layers items={n.c} uid={uid} images={images} rig={rig} chain={below} base={baseBelow} />}
    </div>
  );
}));
Layers.displayName = 'DrawnLayers';

const NO_CHAIN: number[] = [];

const Stage = forwardRef<DrawnHandle, DrawnAssetProps & { data: Loaded }>((
  { name, data, numbers, bools, className, style, ariaLabel, calm = false, manual = false, onPlaying, skin }, ref,
) => {
  const { scene, machine, images } = data;
  const uid = `d${useId().replace(/[^a-zA-Z0-9]/g, '')}_`;
  const wrap = useRef<HTMLDivElement | null>(null);
  const board = useRef<HTMLDivElement | null>(null);
  const running = useRef(!calm && !manual);
  const lastAt = useRef(0);
  const stateText = useRef('');

  // The player, posed for its first frame before anything is rendered.
  const [rig] = useState(() => {
    const player = new DrawnPlayer(scene, machine);
    Object.entries(numbers ?? {}).forEach(([k, v]) => player.setNumber(k, v));
    Object.entries(bools ?? {}).forEach(([k, v]) => player.setBool(k, v));
    if (calm) player.settle(); else player.advance(0);
    // the objects whose opacity ever changes (or rests below 1): their leaves follow them
    const fading = new Set<number>();
    scene.objs.forEach((rest, o) => { if (rest[5] !== 1) fading.add(o); });
    Object.values(scene.anims).forEach((a) => a.tracks.forEach(([o, prop]) => { if (prop === 5) fading.add(o); }));
    // the badge and the quest chest only: the Grand Chest is painted ahead as it is, and the mascot is left alone
    const ours = name === 'badge_crest' || (name === 'reward_chest' && skin !== 'grand' && !bools?.isLegendary);
    const steady = new Set<number>();
    const fixed = new Set<number>();
    if (STEADY_LEAVES && ours) {
      const tracks = Object.values(scene.anims).flatMap((a) => a.tracks);
      fading.forEach((o) => {
        const own = tracks.filter((tr) => tr[0] === o);
        if (own.some(([, prop, keys]) => prop === 5 && keys.some((key) => key[1] !== keys[0][1]))) return;
        steady.add(o);
        if (own.every(([, prop]) => prop === 5)) fixed.add(o);
      });
    }
    const stagger = LATE_LEAVES && ours && !calm && !manual;
    return { player, els: [], fades: [], fading, shown: Float64Array.from(player.store), early: name === 'reward_chest', steady, fixed, stagger } as Rig;
  });
  const { player, els, shown } = rig;

  /** Writes the objects whose pose changed: transform and opacity only. */
  const paint = (from: DrawnPlayer = player) => {
    const s = from.store;
    for (let o = 0; o < els.length; o += 1) {
      const el = els[o];
      if (!el) continue;
      const at = o * PROPS;
      if (s[at] !== shown[at] || s[at + 1] !== shown[at + 1] || s[at + 2] !== shown[at + 2] || s[at + 3] !== shown[at + 3] || s[at + 4] !== shown[at + 4]) {
        el.style.transform = css(s, at);
      }
    }
    for (const f of rig.fades) {
      let v = f.base;
      for (const o of f.chain) v *= s[o * PROPS + 5];
      if (v !== f.shown && f.el) { f.shown = v; if (v !== 0) bringIn(f); f.el.style.opacity = String(seen(rig, f, v)); }
    }
    shown.set(s);
    if (from !== player) return;
    // dev only: the pose just written, for the sound-sync proof (a no-op unless it listens)
    traceImpact('drawn', name, { id: uid, store: s, states: player.states });
    const st = player.states.join(' ');
    if (st !== stateText.current && wrap.current) { stateText.current = st; wrap.current.dataset.state = st; }
  };
  /** A change of input: with no clock, jump to where it ends. */
  const changed = () => {
    if (calm) { player.settle(); paint(); } else if (!manual) { if (!running.current) lastAt.current = 0; running.current = true; }
  };

  useImperativeHandle(ref, () => ({
    fire(trigger) { const ok = player.fire(trigger); if (ok) { rig.fades.forEach(bringIn); changed(); } return ok; },
    setNumber(path, value) { const ok = player.setNumber(path, value); if (ok) changed(); return ok; },
    setBool(path, value) { const ok = player.setBool(path, value); if (ok) changed(); return ok; },
    hold() { running.current = false; },
    advance(seconds) { player.advance(seconds); paint(); },
    // the rig is created once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  // Declarative inputs: applied on every change (the first values are already in).
  const inputs = JSON.stringify([numbers ?? {}, bools ?? {}]);
  const firstInputs = useRef(inputs);
  useEffect(() => {
    if (inputs === firstInputs.current) return;
    firstInputs.current = '';
    const [n, b] = JSON.parse(inputs) as Inputs;
    Object.entries(n).forEach(([k, v]) => player.setNumber(k, v));
    Object.entries(b).forEach(([k, v]) => player.setBool(k, v));
    changed();
    // changed reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs]);

  // Fit the artboard in the box (contain, centred), like the Rive canvas.
  useLayoutEffect(() => {
    const box = wrap.current;
    const art = board.current;
    if (!box || !art) return;
    const fit = () => {
      const k = Math.min(box.clientWidth / scene.w, box.clientHeight / scene.h);
      if (!(k > 0)) return;
      if (SHARP_FIT && name === 'badge_crest' && canZoom()) {
        art.style.setProperty('zoom', String(k * SHARP_ROOM));
        art.style.transform = `translate(-50%, -50%) scale(${1 / SHARP_ROOM})`;
      } else art.style.transform = `translate(-50%, -50%) scale(${k})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [scene, name]);

  // On screen: tell the screen once (after Fitty's layers are decoded, so he is never in pieces).
  const playingCb = useRef(onPlaying);
  playingCb.current = onPlaying;
  const [shownNow, setShownNow] = useState(() => Object.keys(images).length === 0);
  const [painted, setPainted] = useState(() => skin !== 'grand' || calm || manual);
  useLayoutEffect(() => {
    if (painted) return;
    const landed = new DrawnPlayer(scene, machine);
    Object.entries(numbers ?? {}).forEach(([k, v]) => landed.setNumber(k, v));
    Object.entries(bools ?? {}).forEach(([k, v]) => landed.setBool(k, v));
    landed.settle();
    paint(landed);
    let raf = 0;
    let last = 0;
    let quick = 0;
    const from = performance.now();
    const look = (now: number) => {
      quick = last && now - last < QUICK_MS ? quick + 1 : 0;
      last = now;
      if (quick >= QUICK_FRAMES || now - from > PAINT_CAP_MS) { paint(); setPainted(true); }
      else raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
    // once per mount: the first inputs, and paint reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painted]);
  useLayoutEffect(() => {
    if (shownNow) { if (painted) playingCb.current?.(); return; }
    let live = true;
    const imgs = Array.from(wrap.current?.querySelectorAll('img') ?? []);
    const done = () => { if (live) setShownNow(true); };
    const cap = window.setTimeout(done, 400);
    void Promise.all(imgs.map((im) => (im.complete && im.naturalWidth ? Promise.resolve() : im.decode().catch(() => {})))).then(done);
    return () => { live = false; window.clearTimeout(cap); };
  }, [shownNow, painted]);

  // Switch B: the late leaves, a few every second frame, once the entrance is over.
  useEffect(() => {
    if (!rig.stagger || !shownNow || !painted) return;
    let raf = 0;
    let n = 0;
    const step = () => {
      n += 1;
      if (n % 2) rig.fades.filter((f) => f.out && f.el).slice(0, LATE_BATCH).forEach(bringIn);
      if (rig.fades.some((f) => f.out && f.el)) raf = requestAnimationFrame(step);
    };
    const id = window.setTimeout(() => { raf = requestAnimationFrame(step); }, LATE_FROM_MS[name]);
    return () => { window.clearTimeout(id); cancelAnimationFrame(raf); };
  }, [rig, shownNow, painted, name]);

  useAnimationFrame(() => {
    if (!running.current || !shownNow || !painted) { lastAt.current = 0; return; }
    const now = performance.now();
    // a long gap (a hidden tab) is one short step, not a jump through the whole animation
    const dt = lastAt.current ? Math.min(0.25, (now - lastAt.current) / 1000) : 0;
    lastAt.current = now;
    if (dt <= 0) return;
    player.advance(dt);
    paint();
  });

  const tree = useMemo(
    () => <Layers items={scene.tree} uid={uid} images={images} rig={rig} chain={NO_CHAIN} base={1} />,
    [scene, uid, images, rig],
  );

  return (
    <div ref={wrap} className={className} role={ariaLabel ? 'img' : undefined} aria-label={ariaLabel} aria-hidden={ariaLabel ? undefined : true}
      data-drawn={shownNow ? 'playing' : 'loading'} data-drawn-name={name}
      style={{ position: 'relative', overflow: 'hidden', contain: 'layout style', visibility: shownNow ? undefined : 'hidden', opacity: painted ? undefined : HIDDEN, ...style }}>
      <div ref={board} style={{ position: 'absolute', left: '50%', top: '50%', width: scene.w, height: scene.h, transformOrigin: '50% 50%', transform: 'translate(-50%, -50%)' }}>
        {tree}
      </div>
    </div>
  );
});
Stage.displayName = 'DrawnStage';

export const DrawnAsset = forwardRef<DrawnHandle, DrawnAssetProps>((props, ref) => {
  const [data, setData] = useState<Loaded | null>(() => loaded[props.name] ?? null);
  useEffect(() => {
    if (data) return;
    let live = true;
    void load(props.name).then((l) => { if (live) setData(l); });
    return () => { live = false; };
  }, [data, props.name]);
  // the box is reserved while the scene chunk loads (a few ms; nothing when warmed)
  if (!data) return <div className={props.className} style={{ position: 'relative', ...props.style }} data-drawn="loading" data-drawn-name={props.name} />;
  return <Stage ref={ref} {...props} data={props.skin === 'grand' ? { ...data, scene: grandSkin(data.scene, !!props.calm) } : data} />;
});
DrawnAsset.displayName = 'DrawnAsset';

export default DrawnAsset;
