import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import type { FittyTier } from './fittyTier';
import { coverOpen, textFocused } from './fittyLook';

// Live touches AROUND the video Fitty on Home (owner, 2026-12-17: "Video Fitty + live touches";
// earlier: "motion or animation around him, not to him, around him, like some particles ... Don't
// overdo it, just make him like nice"). Fitty's video is never touched: every layer here sits BEHIND
// him (z-index 0 under the video's 1), so his face can never be covered or tinted, and the touches show
// in the soft edge of his frame and just outside it.
//  - tap: a ring and a soft glow open where the finger lands, about 0.6 s
//  - back to him (scrolled back on screen, or the app back in front): a brief brighten
//  - left alone 28 s (when the live Fitty falls asleep), or back after more than 10 min away: the aura dims and his glow breathes slowly
//    (sleepy); any touch, key, wheel or scroll wakes it with a small brighten
//  - a log or a win: a small burst of sparks from behind him, about 0.9 s
//  - Low Flow: dimmer and slower, never dead (CLAUDE.md s5)
// Only transform and opacity move. No per-frame React state: the tap, spark and brighten run on the
// Web Animations API on pooled spans, the sleepy state is a data attribute read by CSS.
// Tier colours strictly from the four palettes (CLAUDE.md s5).

/** On screen with nothing touched for this long: sleepy (the live Fitty falls asleep then too: FittyLive reads this). */
export const AWAY_AFTER_MS = 28_000;
/** The app in the background for longer than this: he comes back sleepy. */
export const LONG_HIDDEN_MS = 10 * 60_000;
const RIPPLE_MS = 600;
const BURST_MS = 900;
const BRIGHTEN_MS = 700;
const RING = 44;          // ring radius at full size, px
const BLEED = 14;         // how far the layer reaches past his 150 px box, px
const EDGE = 'radial-gradient(closest-side, #000 72%, transparent 100%)';

/** [main, second] per tier, from the palettes only. */
export const TOUCH_COLOURS: Record<FittyTier, [string, string]> = {
  spark: ['#9DFF00', '#9DFF00'],
  blaze: ['#C4122F', '#8F001A'],
  frost: ['#0FA3A8', '#2ED4C7'],
  legend: ['#FFD700', '#A855F7'],
};

// The aura's motes (FittyLive's idea, re-placed for the video's framing): low and on the outer sides, so they
// rise beside him and never across his head. left/bottom in % of the box, x/y drift px, d duration s, w delay s,
// s size px, o peak opacity.
const MOTES = [
  { l: 8, b: 14, x: -5, y: -46, d: 6.5, w: 0, s: 3, o: 0.7 },
  { l: 92, b: 20, x: 6, y: -42, d: 7.2, w: 1.4, s: 2.5, o: 0.6 },
  { l: 4, b: 38, x: -6, y: -34, d: 5.8, w: 2.6, s: 2, o: 0.55 },
  { l: 96, b: 42, x: 4, y: -36, d: 6.8, w: 3.5, s: 3, o: 0.65 },
  { l: 14, b: 4, x: -3, y: -40, d: 7.6, w: 4.4, s: 2, o: 0.5 },
  { l: 86, b: 6, x: 3, y: -44, d: 6.1, w: 5.2, s: 2.5, o: 0.6 },
];
// The burst: angles in degrees (0 = right, clockwise), weighted to the sides and below, none straight up over his head.
const SPARKS = [-25, 10, 35, 60, 90, 120, 145, 170, 205, -155];

export interface FittyHomeTouchesProps {
  tier: FittyTier;
  /** Low Flow (charge low or exhausted): dimmer and slower, never dead. */
  lowFlow?: boolean;
  /** A new value plays the spark burst (a log or win landed on Home). 0 = none. */
  burstKey?: number;
  /** Box size in px (a square; the old Home card: 150). */
  size?: number;
  /** A tall box instead (Home's hero Fitty, owner-approved variant A 2026-12-18): its width and height, CSS px, and his body
   *  column's width (the glow and the flash stay inside it, so at hero size they never read as a circle or fog behind him). */
  w?: number;
  h?: number;
  bodyW?: number;
  /** The box's top `hitTop` px are his headroom, under the rows above (the header, the level bar): taps go through it to
   *  them. Only the Fitty inside takes taps there (FittyLive's own hit area), so his jumps can still be drawn over them. */
  hitTop?: number;
  /** The CSS motes and the log sparks. Off when the Fitty inside draws its own (the live Fitty's FittyAura, owner
   *  2026-12-17: one particle layer, never two); the tap ripple, the brighten, the glow and sleepy stay either way. */
  particles?: boolean;
  children: React.ReactNode;
}

export const FittyHomeTouches: React.FC<FittyHomeTouchesProps> = ({ tier, lowFlow = false, burstKey = 0, size = 150, w, h, bodyW, hitTop, particles = true, children }) => {
  const W = w ?? size, H = h ?? size;
  const tall = H > W * 1.05 && !!bodyW;
  const reduced = !!useReducedMotion();
  const root = useRef<HTMLDivElement | null>(null);
  const flashEl = useRef<HTMLSpanElement | null>(null);
  const rings = useRef<(HTMLSpanElement | null)[]>([]);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  const sparks = useRef<(HTMLSpanElement | null)[]>([]);
  const nextRing = useRef(0);
  const away = useRef(false);
  const lastTouch = useRef(Date.now());
  const [a, b] = TOUCH_COLOURS[tier];

  const setAway = (on: boolean) => {
    if (away.current === on) return;
    away.current = on;
    root.current?.setAttribute('data-away', on ? '1' : '0');
  };
  const flash = (full: number, ms = BRIGHTEN_MS) => {
    if (reduced) return;
    // at hero size a full flash is a big haze behind him (CLAUDE.md s5: pure black): a third of it
    const peak = tall ? full * 0.3 : full;
    flashEl.current?.animate(
      [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: peak, transform: 'scale(1.04)', offset: 0.3 }, { opacity: 0, transform: 'scale(1)' }],
      { duration: ms, easing: 'ease-out' },
    );
  };
  const wake = () => {
    lastTouch.current = Date.now();
    if (away.current) { setAway(false); flash(0.9, 900); }
  };

  // ── tap: a ring and a glow open at the finger ──
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    const x = e.clientX - r.left + BLEED, y = e.clientY - r.top + BLEED;
    const i = nextRing.current++ % rings.current.length;
    const at = `translate(${(x - RING).toFixed(1)}px, ${(y - RING).toFixed(1)}px)`;
    // bright while it opens (the first ~0.25 s), then it fades as it reaches its full size
    rings.current[i]?.animate(
      [{ opacity: 0.9, transform: `${at} scale(0.15)`, easing: 'ease-out' }, { opacity: 0.75, transform: `${at} scale(0.6)`, offset: 0.4, easing: 'ease-in' }, { opacity: 0, transform: `${at} scale(1)` }],
      { duration: RIPPLE_MS },
    );
    dots.current[i]?.animate(
      [{ opacity: 0.75, transform: `${at} scale(0.3)` }, { opacity: 0, transform: `${at} scale(0.8)` }],
      { duration: RIPPLE_MS * 0.75, easing: 'ease-out' },
    );
  };

  // ── sleepy after time alone or a long time away; wakes on any interaction; brightens when you come back ──
  useEffect(() => {
    if (reduced) return undefined;
    const el = root.current;
    if (!el) return undefined;
    lastTouch.current = Date.now();
    let onScreen = true, out = false, hiddenAt = 0;
    const run = () => el.setAttribute('data-run', onScreen && document.visibilityState === 'visible' ? '1' : '0');
    const id = window.setInterval(() => {
      // under a sheet or while typing nobody is ignoring him: his time alone starts after it
      if (coverOpen() || textFocused()) lastTouch.current = Date.now();
      // Home stays mounted under the dock: only a Fitty you can see gets sleepy
      if (!away.current && onScreen && el.getClientRects().length > 0 && document.visibilityState === 'visible'
        && Date.now() - lastTouch.current >= AWAY_AFTER_MS) setAway(true);
    }, 2000);
    const onAny = () => wake();
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    evs.forEach((n) => window.addEventListener(n, onAny, { passive: true, capture: true }));
    window.addEventListener('scroll', onAny, { passive: true, capture: true });
    const onVis = () => {
      run();
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      lastTouch.current = Date.now(); // the time away is not time alone
      if (!hiddenAt) return;
      const gone = Date.now() - hiddenAt;
      hiddenAt = 0;
      // coming back is not an interaction: after a long time away he waits sleepy for the first touch
      if (gone > LONG_HIDDEN_MS) setAway(true);
      else if (!away.current) flash(0.7);
    };
    document.addEventListener('visibilitychange', onVis);
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([en]) => {
      if (!en) return;
      if (!en.isIntersecting) { onScreen = false; out = true; run(); return; }
      onScreen = true; run();
      if (out && en.intersectionRatio >= 0.6) { out = false; if (!away.current) flash(0.8); }
    }, { threshold: [0, 0.6] }) : null;
    io?.observe(el);
    run();
    return () => {
      window.clearInterval(id);
      evs.forEach((n) => window.removeEventListener(n, onAny, { capture: true }));
      window.removeEventListener('scroll', onAny, { capture: true });
      document.removeEventListener('visibilitychange', onVis);
      io?.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // ── a log or a win: sparks from behind him ──
  const seenBurst = useRef(burstKey);
  useEffect(() => {
    if (burstKey === seenBurst.current) return;
    seenBurst.current = burstKey;
    if (!burstKey || reduced) return;
    wake();
    // a tall box: from his middle, sized to his body (never the whole tall box)
    const cx = W / 2 + BLEED, cy = (tall ? H * 0.74 : H * 0.6) + BLEED;
    const s0 = tall ? Math.min((bodyW ?? W) * 1.6, H) : W;
    sparks.current.forEach((s, i) => {
      if (!s) return;
      const ang = (SPARKS[i] * Math.PI) / 180;
      const r0 = s0 * 0.26, r1 = s0 * 0.5 + (i % 3) * 5;
      const p = (r: number) => `translate(${(cx + Math.cos(ang) * r - 2).toFixed(1)}px, ${(cy + Math.sin(ang) * r - 2).toFixed(1)}px)`;
      s.animate(
        [{ opacity: 0, transform: `${p(r0)} scale(1)` }, { opacity: 1, transform: `${p(r0 + (r1 - r0) * 0.35)} scale(1.15)`, offset: 0.25 }, { opacity: 0, transform: `${p(r1)} scale(0.4)` }],
        { duration: BURST_MS - (i % 3) * 80, delay: (i % 4) * 25, easing: 'cubic-bezier(0.15, 0.6, 0.35, 1)' },
      );
    });
    flash(0.85, BURST_MS);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstKey, reduced]);

  const glowBg = `radial-gradient(closest-side, ${a}38, ${a}14 55%, ${a}00 100%)`;
  const abs: React.CSSProperties = { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' };
  // the glow and the flash: the square box's own shapes, or (tall) his body column only, from his chest down
  const gw = tall ? Math.min(W, (bodyW ?? W) * 1.5) : 0;
  const gl = (W - gw) / 2 + BLEED;
  const glowBox: React.CSSProperties = tall ? { left: gl, width: gw, top: '52%', bottom: '2%' } : { left: '8%', right: '8%', top: '30%', bottom: '-2%' };
  const flashBox: React.CSSProperties = tall ? { left: gl - gw * 0.1, width: gw * 1.2, top: '40%', bottom: '0%' } : { left: '2%', right: '2%', top: '14%', bottom: '-4%' };
  return (
    <div
      ref={root}
      data-testid="fitty-touches"
      data-away="0"
      data-run="1"
      data-low={lowFlow ? '1' : '0'}
      data-tier={tier}
      onPointerDown={onPointerDown}
      style={{ position: 'relative', width: W, height: H, flex: '0 0 auto', isolation: 'isolate', pointerEvents: hitTop ? 'none' : undefined }}
    >
      {/* everything here is BEHIND him (z 0); he is z 1 */}
      {/* the layer fades out softly toward its own edge, so a ring from a tap at his side never runs past the card
          or ends on a hard line */}
      <div aria-hidden="true" data-touch-layer="back" style={{ position: 'absolute', inset: -BLEED, zIndex: 0, pointerEvents: 'none', WebkitMaskImage: EDGE, maskImage: EDGE }}>
        {/* his own soft light, low on his body so it never haloes his head as a ring */}
        <span className="ff-touch-glow" style={{ position: 'absolute', ...glowBox, borderRadius: '50%', background: glowBg }} />
        {!reduced && (
          <>
            <span ref={flashEl} className="ff-touch-flash" style={{ position: 'absolute', ...flashBox, borderRadius: '50%', opacity: 0, background: `radial-gradient(closest-side, ${a}66, ${a}22 60%, ${a}00 100%)` }} />
            {particles && <div className="ff-touch-motes" style={{ position: 'absolute', inset: BLEED }}>
              {MOTES.map((m, i) => (
                <span key={i} className="ff-mote" style={{
                  left: `${m.l}%`, bottom: `${m.b}%`, width: m.s, height: m.s,
                  background: i % 2 ? b : a, boxShadow: `0 0 ${m.s * 3}px ${i % 2 ? b : a}`,
                  ['--x' as string]: `${m.x}px`, ['--y' as string]: `${m.y}px`, ['--d' as string]: `${m.d}s`, ['--w' as string]: `${m.w}s`, ['--o' as string]: m.o,
                } as React.CSSProperties} />
              ))}
            </div>}
            {[0, 1, 2].map((i) => (
              <React.Fragment key={i}>
                <span ref={(el) => { dots.current[i] = el; }} data-touch="dot" className="ff-touch-fx" style={{ ...abs, width: RING * 2, height: RING * 2, borderRadius: '50%', opacity: 0, background: `radial-gradient(closest-side, ${a}55, ${a}00)` }} />
                <span ref={(el) => { rings.current[i] = el; }} data-touch="ring" className="ff-touch-fx" style={{ ...abs, width: RING * 2, height: RING * 2, borderRadius: '50%', opacity: 0, border: `2px solid ${a}`, boxShadow: `0 0 10px ${a}88` }} />
              </React.Fragment>
            ))}
            {particles && SPARKS.map((_, i) => (
              <span key={i} ref={(el) => { sparks.current[i] = el; }} data-touch="spark" className="ff-touch-fx" style={{ ...abs, width: 4, height: 4, borderRadius: '50%', opacity: 0, background: i % 2 ? b : a, boxShadow: `0 0 6px ${i % 2 ? b : a}` }} />
            ))}
          </>
        )}
      </div>
      <div data-touch-layer="fitty" style={{ position: 'relative', zIndex: 1, width: '100%', height: '100%' }}>
        {children}
      </div>
    </div>
  );
};
