import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { isScrolling } from '../../lib/scrolling';

/**
 * The sparkle aura around the new Fitty (owner-approved on the phone demo, 2026-12-17: "add the particles to the app";
 * demo: zz-preview/FittyAura.tsx). Particles live AROUND him, never on him:
 *  - two canvases, one behind the rig and one in front, so the orbit ring passes behind his body and comes back in
 *    front of it (it fades almost out where it crosses his body column)
 *  - drift motes rise slowly beside him, never across his body column or his face
 *  - orbit motes: a tilted ring around his waist
 *  - burst(): a ring of sparks from his sides and below when a celebration fires (none straight up over his head)
 *  - dim: about 40% during his hero poses (judges' note): the `dim` prop, and on its own from 1.5 s to 3.0 s after a burst
 * No floor glow and no background (CLAUDE.md s5: pure black behind Fitty, no ground plane). One colour per tier, the
 * streak-tier colour (fittyTier TIER_VISUALS energyDark). Only the Day 1-6 lime gets the approved white core and additive
 * blend; on ruby, teal and gold those would mix into white-pink / white-ice, which s5 forbids, so they draw flat.
 * Geometry: the child is the rig's canvas (480 x 780, bottom-aligned, as tall as the box, centred), so his body column is
 * worked out from the box's own size; every mount (Home, the stats screen, the streak screen, the summary, the
 * Grand Finale lockup) uses that layout.
 * Cost: one pre-rendered glow sprite, drawImage only, DPR capped at 2, stops when the tab is hidden, the box is off screen
 * or has no size (Home stays mounted under the dock), or `paused`; prefers-reduced-motion draws one still frame.
 */
export type AuraHandle = {
  burst: (opts?: { small?: boolean }) => void;
  /** The camera pull-back (Home): everything drawn scale times its size about the box's centre line at nchor of its
   *  height (his soles), so the aura stays around him while the rig zooms out by the same amount. 1: normal. */
  zoom: (scale: number, anchor: number) => void;
};

type Mote = { side: number; off: number; y: number; vy: number; sway: number; phase: number; size: number; life: number; max: number };
type Orb = { a: number; speed: number; r: number; h: number; size: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; size: number };

/** The rig canvas's width over its height, and his body's half width as a share of the canvas width. */
const RIG_ASPECT = 480 / 780;
const BODY_HALF = 0.21;
/** His body column, top to soles, as a share of the box height (standing: 440 of 780 units, soles 40 up). */
const BODY_TOP = 0.4;
/** Where the orbit ring and the burst sit (his waist), as a share of the box height. */
const WAIST = 0.74;
/** His head and raised arms, as shares of the box height, and how far beside him (in body half-widths) motes stay away. */
const HEAD_TOP = 0.3;
const HEAD_BOTTOM = 0.62;
const HEAD_CLEAR = 1.9;
const DIP = 0.4;
const DIP_FROM_MS = 1500;
const DIP_TO_MS = 3000;
/** Burst directions in degrees (0 = right, 90 = down): out to his sides, a little up or down, never up across his face
 *  and never straight down across his legs (motion-watch 2026-12-17: 60-120 degrees started on his legs). */
const BURST_ANGLES = [-35, -22, -10, 2, 14, 26, 38, 50, 130, 142, 154, 166, 178, 190, 202, 215];
const LIME = '#9DFF00';
/** Where a fresh mote (the first ones, at mount) may start, as a share of the box height. */
const FRESH_TOP = 0.35;
const WHITE_CORE = true;

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

const sprite = (rgb: string, whiteCore: boolean) => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, whiteCore ? 'rgba(255,255,255,1)' : `rgba(${rgb},1)`);
  grad.addColorStop(0.1, `rgba(${rgb},1)`);
  grad.addColorStop(0.28, `rgba(${rgb},0.35)`);
  grad.addColorStop(0.6, `rgba(${rgb},0.08)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
};

export interface FittyAuraProps {
  /** His streak-tier colour (#9DFF00, #C4122F, #0FA3A8 or #FFD700). */
  color: string;
  /** His hero pose is held: the particles dim to about 40%. */
  dim?: boolean;
  /** Overall strength 0..1 (Home: lower while he is tired). */
  strength?: number;
  /** Stop drawing (e.g. a full-screen win covers Home). */
  paused?: boolean;
  /** Drawn about 12 times a second instead of every frame (he is asleep). */
  slow?: boolean;
  /** false: no sparkles at all (canvases hidden). Turn the aura off with this, never by unwrapping: changing the element
   *  tree around the rig remounts RiveAsset, which reloads it and shows a blank gap (motion-watch, 2026-12-17). */
  on?: boolean;
  /** The canvases start this far down the box (a share of its height; default 0, the whole box). Home's hero: 0.5, his
   *  lower half, where the motes, the orbit ring and the bursts live: every composited layer over the animating rig costs the
   *  OPPO WebView frame time by its area (gfxinfo 2026-12-18). The drawing keeps the box's own coordinates. */
  top?: number;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

function FittyAuraImpl(
  { color, dim = false, strength = 1, paused = false, slow = false, on = true, top: topShare = 0, className, style, children }: FittyAuraProps, ref: React.ForwardedRef<AuraHandle>,
) {
  const root = useRef<HTMLDivElement | null>(null);
  const back = useRef<HTMLCanvasElement | null>(null);
  const front = useRef<HTMLCanvasElement | null>(null);
  const sparks = useRef<Spark[]>([]);
  const size = useRef({ w: 0, h: 0 });
  const lastBurst = useRef(-1e9);
  const live = useRef({ dim, strength, paused: paused || !on, slow, top: topShare });
  live.current = { dim, strength, paused: paused || !on, slow, top: topShare };
  const kick = useRef<() => void>(() => {});
  const cam = useRef({ scale: 1, anchor: 1 });

  useImperativeHandle(ref, () => ({
    burst: (opts) => {
      const { w, h } = size.current;
      if (!w || !h) return;
      const small = !!opts?.small;
      if (!small) lastBurst.current = performance.now();
      const half = Math.min(w * 0.45, BODY_HALF * RIG_ASPECT * h);
      const angles = small ? BURST_ANGLES.filter((_, i) => i % 2 === 0) : BURST_ANGLES;
      for (const deg of angles) {
        const a = (deg * Math.PI) / 180 + (Math.random() - 0.5) * 0.12;
        const cs = Math.cos(a), sn = Math.sin(a);
        const s = (0.9 + Math.random() * 0.9) * Math.min(w, h) * 0.0045;
        sparks.current.push({ x: w / 2 + cs * half * 1.15, y: h * WAIST + sn * h * 0.06, vx: cs * s, vy: sn * s * 0.6, life: 1, size: 2.2 + Math.random() * 2.3 });
      }
      kick.current();
    },
    zoom: (scale, anchor) => { cam.current = { scale, anchor }; kick.current(); },
  }), []);

  useEffect(() => {
    const bc = back.current, fc = front.current, box = root.current;
    const bg = bc?.getContext('2d'), fg = fc?.getContext('2d');
    if (!bc || !fc || !box || !bg || !fg) return undefined;
    const lime = color.toUpperCase() === LIME;
    const glow = sprite(hexToRgb(color), WHITE_CORE && lime);
    const blend: GlobalCompositeOperation = lime ? 'lighter' : 'source-over';
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const top = Math.max(0, Math.min(0.9, live.current.top));
    // a mote never starts above the canvases (with top 0: the approved FRESH_TOP)
    const freshTop = Math.max(FRESH_TOP, top + 0.05);

    // positions are kept as shares of the box, so a box that had no size at mount (Home under the dock) is fine later
    const newMote = (fresh: boolean): Mote => {
      const max = 4200 + Math.random() * 3800;
      return { side: Math.random() < 0.5 ? -1 : 1, off: Math.random(), y: fresh ? freshTop + Math.random() * (0.95 - freshTop) : 0.88 + Math.random() * 0.08,
        vy: -(0.012 + Math.random() * 0.02) / 1000 * 16, sway: 3 + Math.random() * 7, phase: Math.random() * 6.28,
        size: 1.5 + Math.random() * 2.3, life: fresh ? Math.random() * max : 0, max };
    };
    const motes: Mote[] = Array.from({ length: 30 }, () => newMote(true));
    const orbs: Orb[] = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2, speed: 0.00055 + Math.random() * 0.00035,
      r: 1.3 + Math.random() * 0.25, h: WAIST - 0.04 + Math.random() * 0.08, size: 1.8 + Math.random() * 2 }));

    const dot = (g: CanvasRenderingContext2D, x: number, y: number, s: number, a: number) => {
      if (a <= 0.01) return;
      g.globalAlpha = Math.min(1, a);
      g.drawImage(glow, x - s * 2, y - s * 2, s * 4, s * 4);
    };

    const MIN_FRAME_MS = 12.5;
    /** How long the glow has stood still for a scroll: each draw sends two full-width pictures to the chip, which the scroll needs. Left
     *  out of its time, so the embers go on from where they stopped. */
    let rested = 0;
    let raf = 0, last = performance.now(), level = 1;
    const t0 = last;
    let onScreen = true;
    const draw = (now: number, dt: number) => {
      const { w, h } = size.current;
      bg.setTransform(1, 0, 0, 1, 0, 0); fg.setTransform(1, 0, 0, 1, 0, 0);
      bg.clearRect(0, 0, bc.width, bc.height); fg.clearRect(0, 0, fc.width, fc.height);
      if (!w || !h) return;
      // box coordinates (the canvases start top * h down the box), pulled back about his soles by the camera's scale
      const { scale: s, anchor: ay } = cam.current;
      for (const g of [bg, fg]) g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (1 - s) * (w / 2), dpr * ((1 - s) * ay * h - top * h));
      bg.globalCompositeOperation = fg.globalCompositeOperation = blend;
      const t = now - t0 - rested;
      const since = now - lastBurst.current;
      const target = (live.current.dim || (since >= DIP_FROM_MS && since <= DIP_TO_MS) ? DIP : 1) * Math.max(0, Math.min(1, live.current.strength));
      level += (target - level) * Math.min(1, dt / 140);
      const strengthNow = Math.max(0, Math.min(1, live.current.strength));
      const cx = w / 2;
      const half = Math.min(w * 0.45, BODY_HALF * RIG_ASPECT * h);
      const room = Math.max(4, w / 2 - half * 1.15);

      // drift motes, always outside his body column
      for (let i = 0; i < motes.length; i += 1) {
        const m = motes[i];
        m.life += dt; m.y += m.vy * dt / 16;
        if (m.life > m.max || m.y < 0.04) { motes[i] = newMote(false); continue; }
        const x = cx + m.side * (half * 1.15 + m.off * room * 0.9) + Math.sin(t / 1300 + m.phase) * Math.min(m.sway, room * 0.1);
        const k = m.life / m.max;
        const fade = Math.min(1, k * 5) * Math.min(1, (1 - k) * 3);
        const twinkle = 0.7 + 0.3 * Math.sin(t / 260 + m.phase * 3);
        // his head keeps a wider clear zone than his body (proof:eyes reads his moods from the lens pixels and their outline)
        if (m.y > HEAD_TOP && m.y < HEAD_BOTTOM && Math.abs(x - cx) < half * HEAD_CLEAR) continue;
        dot(i % 3 === 0 ? fg : bg, x, m.y * h, m.size, fade * twinkle * 0.85 * level);
      }

      // the orbit ring at his waist: the back half behind him, the front half in front, faded where it crosses him
      const rx = Math.min(w * 0.48, half);
      for (const o of orbs) {
        o.a += o.speed * dt;
        const sn = Math.sin(o.a), cs = Math.cos(o.a);
        const x = cx + cs * rx * o.r, y = h * o.h + sn * h * 0.03;
        const depth = (sn + 1) / 2;
        const g = sn > 0 ? fg : bg;
        const clear = sn > 0 ? Math.min(1, Math.max(0.12, (Math.abs(x - cx) - half * 0.5) / (half * 0.6))) : 1;
        dot(g, x, y, o.size * (0.65 + depth * 0.6), (0.35 + depth * 0.55) * clear * level);
        for (let k = 1; k <= 3; k += 1) {
          const a2 = o.a - k * 0.05;
          dot(g, cx + Math.cos(a2) * rx * o.r, h * o.h + Math.sin(a2) * h * 0.03, o.size * 0.5, ((0.25 + depth * 0.3) / (k + 0.5)) * clear * level);
        }
      }

      // celebration bursts (front)
      const list = sparks.current;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const s = list[i];
        s.x += s.vx * dt / 16; s.y += s.vy * dt / 16; s.vy += 0.03 * dt / 16; s.vx *= 0.985; s.life -= dt / 1100;
        if (s.life <= 0) { list.splice(i, 1); continue; }
        // the hero dip leaves a burst at 60% or more; a tired Fitty's lower strength applies to it too
        dot(fg, s.x, s.y, s.size * (0.5 + s.life * 0.5), s.life * Math.max(level, 0.6 * strengthNow));
      }
      bg.globalAlpha = fg.globalAlpha = 1;
    };

    let wait = 0;
    const frame = (now: number) => {
      raf = 0;
      // a 90 or 120 Hz screen draws it every second frame (45 or 60 a second): slow drifting sparks look the same, and two canvases a
      // frame took the time his own moves need (owner's phone, 2026-12-22)
      if (isScrolling() && !sparks.current.length && running()) { rested += Math.max(0, now - last); last = now; raf = requestAnimationFrame(frame); return; }
      if (now - last < MIN_FRAME_MS && running()) { raf = requestAnimationFrame(frame); return; }
      const dt = Math.min(live.current.slow ? 100 : 50, now - last); last = now;
      draw(now, dt);
      if (!running()) return;
      if (live.current.slow) wait = window.setTimeout(() => { wait = 0; raf = requestAnimationFrame(frame); }, 66);
      else raf = requestAnimationFrame(frame);
    };
    const running = () => !reduced && onScreen && !document.hidden && !live.current.paused && size.current.w > 0;
    const start = () => { if (!raf && !wait && running()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; window.clearTimeout(wait); wait = 0; };
    const still = () => { level = Math.max(0, Math.min(1, live.current.strength)); draw(performance.now(), 16); };
    kick.current = () => (reduced ? undefined : start());

    const resize = () => {
      const r = box.getBoundingClientRect();
      // a CSS transform (the summary's camera) scales the canvas with the box: size it by the layout size
      const w = box.clientWidth || r.width, h = box.clientHeight || r.height;
      size.current = { w, h };
      for (const c of [bc, fc]) { c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * (1 - top) * dpr)); }
      // box coordinates: the canvases' first row is the box's row top * h
      bg.setTransform(dpr, 0, 0, dpr, 0, -top * h * dpr); fg.setTransform(dpr, 0, 0, dpr, 0, -top * h * dpr);
      if (reduced) still(); else start();
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(box);
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([en]) => {
      onScreen = !!en?.isIntersecting;
      if (onScreen) start(); else stop();
    }) : null;
    io?.observe(box);
    const vis = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', vis);
    return () => { stop(); ro?.disconnect(); io?.disconnect(); document.removeEventListener('visibilitychange', vis); kick.current = () => {}; };
  }, [color, topShare]);

  // paused toggled: resume the loop
  useEffect(() => { if (!paused && on) kick.current(); }, [paused, on]);

  const layer: React.CSSProperties = { position: 'absolute', left: 0, right: 0, bottom: 0, top: `${topShare * 100}%`, width: '100%', height: `${(1 - topShare) * 100}%`, pointerEvents: 'none', display: on ? 'block' : 'none' };
  return (
    <div ref={root} data-testid="fitty-aura" data-dim={dim ? '1' : '0'} className={className} style={{ position: 'relative', ...style }}>
      <canvas ref={back} style={layer} aria-hidden="true" data-aura="back" />
      {children}
      <canvas ref={front} style={layer} aria-hidden="true" data-aura="front" />
    </div>
  );
}

export const FittyAura = React.forwardRef(FittyAuraImpl);
