import React, { useCallback, useEffect, useRef, useState } from 'react';
import idleSrc from '../../assets/fitty/video/fitty-idle.mp4';
import pointSrc from '../../assets/fitty/video/fitty-point.mp4';
import punchSrc from '../../assets/fitty/video/fitty-punch.mp4';
import posterSrc from '../../assets/fitty/video/fitty-idle-poster.webp';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';
import { tierSuitFilter, type FittyTier } from './fittyTier';
import { buzz, haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';

// Fitty as the real 3D character from the hero footage: matte black armour, green X-straps,
// real hands. Idle loops (boomerang), tap = point / punch, then back to idle.
// Tier colour is a hue shift of the GREEN only (black stays black). Pauses when off-screen
// or the tab is hidden, and shows a still frame under reduced motion.
//
// Alive (owner-approved demo, 2026-12-12):
//  - No hard cuts. The idle keeps looping underneath; point and punch are preloaded in
//    their own <video> and cross-fade in and out over 250 ms (CLAUDE.md section 5). The
//    old single <video> called load() on every swap and showed 1-2 poster/blank frames.
//  - A move is never restarted or cut short: a tap during a move gets a tick, and a new
//    move waits and blends in as the current one fades (a water log used to swallow the
//    punch's impact).
//  - He notices you: turns toward wherever the screen is touched, then eases back. A log
//    ('point' from the Home card) makes him lean in and nod before he points.
//  - Vibration on the clips' real beats, measured frame by frame: the punch winds up at
//    1.07 s and lands at 1.27 s, the point arrives at 0.5 s. Only where he is interactive
//    (Home); the stats screen has its own buzzes.

export type FittyClip = 'idle' | 'point' | 'punch';
type Move = Exclude<FittyClip, 'idle'>;
const MOVE_SRC: Record<Move, string> = { point: pointSrc, punch: punchSrc };
const FADE_MS = 250;
const BEATS: Record<Move, ReadonlyArray<readonly [number, 'light' | 'heavy']>> = {
  punch: [[1070, 'light'], [1270, 'heavy']],
  point: [[500, 'light']],
};
const MAX_YAW = 9;      // degrees, toward the finger
const MAX_PITCH = 5;
const RELAX_MS = 1400;  // after the last touch he eases back to centre
const LEAD_MS = 380;    // lean + nod before a logged point
const MASK = 'radial-gradient(closest-side, #000 52%, rgba(0,0,0,0.55) 74%, transparent 100%)';

export interface FittyVideoProps {
  charge: FittyChargeLevel;
  tier: FittyTier;
  theme: 'dark' | 'light';
  /** Play a one-off reaction (e.g. 'punch' on tier-up). Change `reactKey` to retrigger. */
  react?: Move | null;
  reactKey?: number;
  interactive?: boolean;
  onTap?: () => void;
  className?: string;
}

export const FittyVideo: React.FC<FittyVideoProps> = ({
  charge, tier, theme, react = null, reactKey = 0, interactive = true, onTap: onTapped, className = '',
}) => {
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const frame = useRef<HTMLButtonElement | null>(null);
  const rig = useRef<HTMLDivElement | null>(null);
  const idle = useRef<HTMLVideoElement | null>(null);
  const point = useRef<HTMLVideoElement | null>(null);
  const punch = useRef<HTMLVideoElement | null>(null);
  const videoOf = (m: Move) => (m === 'point' ? point : punch).current;
  const [showing, setShowing] = useState<Move | null>(null);
  const showingRef = useRef<Move | null>(null);
  showingRef.current = showing;
  const queued = useRef<Move | null>(null);
  const stopBeats = useRef<() => void>(() => {});
  const [tapCount, setTapCount] = useState(0);
  // on screen and the app in front: the only time anything runs
  const awake = useRef(true);

  // ── Moves ────────────────────────────────────────────────────────────────
  const start = (m: Move) => {
    const v = videoOf(m);
    if (!v) return;
    stopBeats.current();
    v.currentTime = 0;
    void v.play().catch(() => { /* autoplay blocked: the idle stays */ });
    setShowing(m);
    if (interactive) stopBeats.current = buzz(BEATS[m]);
  };
  const startRef = useRef(start);
  startRef.current = start;
  const play = useCallback((m: Move) => {
    const now = showingRef.current;
    if (now === m) { if (interactive) void haptic('selection'); return; }
    if (now) { queued.current = m; return; }
    startRef.current(m);
  }, [interactive]);

  // A move ends: blend into the queued one, or back to the idle that kept looping.
  useEffect(() => {
    const offs = (['point', 'punch'] as Move[]).map((m) => {
      const v = videoOf(m);
      if (!v) return () => {};
      const onTime = () => {
        if (!v.duration || v.currentTime <= v.duration - FADE_MS / 1000 || showingRef.current !== m) return;
        const next = queued.current;
        queued.current = null;
        if (next && next !== m) { startRef.current(next); return; }
        setShowing((s) => (s === m ? null : s));
      };
      const onEnded = () => { if (showingRef.current === m) setShowing(null); };
      v.addEventListener('timeupdate', onTime);
      v.addEventListener('ended', onEnded);
      return () => { v.removeEventListener('timeupdate', onTime); v.removeEventListener('ended', onEnded); };
    });
    return () => { offs.forEach((f) => f()); stopBeats.current(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Attention: look toward the touch, lean and nod. Transform only, and the
  // frame loop runs only while something is moving (Home stays mounted while
  // hidden behind other tabs). ────────────────────────────────────────────
  const aim = useRef({ x: 0, y: 0, at: -1e9 });
  const pose = useRef({ yaw: 0, pitch: 0, lean: 0, nod: 0 });
  const channels = useRef<{ key: 'lean' | 'nod'; keys: [number, number][]; t0: number }[]>([]);
  const raf = useRef(0);
  const paint = () => {
    const p = pose.current;
    if (rig.current) {
      rig.current.style.transform =
        `perspective(700px) rotateY(${p.yaw.toFixed(2)}deg) rotateX(${(p.pitch + p.nod).toFixed(2)}deg) translateY(${(-p.lean * 6).toFixed(2)}px) scale(${(1 + p.lean * 0.05).toFixed(4)})`;
    }
  };
  const tick = (now: number) => {
    raf.current = 0;
    const a = aim.current;
    const fresh = now - a.at < RELAX_MS;
    const p = pose.current;
    const k = fresh ? 0.16 : 0.06;
    p.yaw += ((fresh ? a.x * MAX_YAW : 0) - p.yaw) * k;
    p.pitch += ((fresh ? -a.y * MAX_PITCH : 0) - p.pitch) * k;
    channels.current = channels.current.filter((c) => {
      const t = now - c.t0;
      let i = 0;
      while (i < c.keys.length - 1 && t > c.keys[i + 1][0]) i++;
      const [ta, va] = c.keys[i];
      const [tb, vb] = c.keys[Math.min(i + 1, c.keys.length - 1)];
      const f = tb === ta ? 1 : Math.min(1, Math.max(0, (t - ta) / (tb - ta)));
      const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      p[c.key] = va + (vb - va) * e;
      return t < c.keys[c.keys.length - 1][0];
    });
    paint();
    const settled = !fresh && !channels.current.length && Math.abs(p.yaw) < 0.05 && Math.abs(p.pitch) < 0.05;
    if (settled) { p.yaw = 0; p.pitch = 0; paint(); return; }
    if (awake.current) raf.current = requestAnimationFrame(tick);
  };
  const wake = () => { if (!raf.current && awake.current && !reduced) raf.current = requestAnimationFrame(tick); };

  useEffect(() => {
    if (reduced || !interactive) return;
    const onDown = (e: PointerEvent) => {
      const r = frame.current?.getBoundingClientRect();
      if (!r || !awake.current || r.width === 0) return;
      aim.current = {
        x: Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth * 0.5))),
        y: Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight * 0.5))),
        at: performance.now(),
      };
      wake();
    };
    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => { window.removeEventListener('pointerdown', onDown); if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, interactive]);

  // ── Reactions from the parent (a log on Home, the stats screen's punch) ──
  useEffect(() => {
    if (!react || reduced) return;
    // A log ('point' on an interactive Fitty) leans in and nods first.
    if (react === 'point' && interactive) {
      const t0 = performance.now();
      channels.current.push({ key: 'lean', keys: [[0, 0], [180, 1], [520, 0.4], [900, 0]], t0 });
      channels.current.push({ key: 'nod', keys: [[0, 0], [180, 0], [330, 9], [520, 0]], t0 });
      wake();
      const id = window.setTimeout(() => play('point'), LEAD_MS);
      return () => window.clearTimeout(id);
    }
    play(react);
    return undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [react, reactKey, reduced]);

  // ── Battery: pause everything off-screen or with the app in the background ──
  useEffect(() => {
    if (reduced) return;
    const vids = () => [idle.current, point.current, punch.current].filter(Boolean) as HTMLVideoElement[];
    let onScreen = true;
    const apply = () => {
      awake.current = onScreen && document.visibilityState === 'visible';
      if (!awake.current) {
        vids().forEach((v) => v.pause());
        // a half-played move is dropped, not frozen: coming back shows the idle,
        // never a stale last frame of a punch
        queued.current = null;
        stopBeats.current();
        setShowing(null);
        if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; }
      } else {
        idle.current?.play().catch(() => {});
        const m = showingRef.current;
        if (m) videoOf(m)?.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', apply);
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; apply(); })
      : null;
    if (frame.current) io?.observe(frame.current);
    return () => {
      document.removeEventListener('visibilitychange', apply);
      io?.disconnect();
      // The dock hides Home with <Activity>, which runs this cleanup instead of
      // firing the observer: stop here too (videos in a hidden tab keep playing
      // otherwise), and return to the idle when Home shows again.
      onScreen = false;
      apply();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const onTap = useCallback(() => {
    if (!interactive) return;
    onTapped?.();
    // mid-move: a tick, not a new move (tap spam used to restart the clip)
    if (showingRef.current) { void haptic('selection'); return; }
    setTapCount((n) => n + 1);
    play(tapCount % 2 === 0 ? 'point' : 'punch');
  }, [interactive, tapCount, onTapped, play]);

  const spec = CHARGE_VISUALS[charge];
  const chargeFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;
  const evolve = tierSuitFilter(tier, charge, theme);
  const filter = [evolve === 'none' ? '' : evolve, chargeFilter].join(' ').trim() || 'none';
  // dim a drained Fitty further so it reads as low power
  const dim = charge === 'exhausted' ? 0.55 : charge === 'low' ? 0.8 : 1;
  const layer: React.CSSProperties = {
    position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block',
    filter, pointerEvents: 'none',
  };

  return (
    <button
      ref={frame}
      type="button"
      onClick={onTap}
      data-testid="fitty-video"
      aria-label={t('Tap Fitty')}
      data-clip={showing ?? 'idle'}
      data-tier={tier}
      data-charge={charge}
      className={`relative block overflow-hidden rounded-2xl p-0 border-0 ${className}`}
      style={{
        background: theme === 'dark' ? 'transparent' : '#05080A',
        cursor: interactive ? 'pointer' : 'default',
        // The soft edge sits on this frame, which never moves: the tilt happens inside it,
        // so no edge or crop can ever show.
        WebkitMaskImage: theme === 'dark' ? MASK : undefined,
        maskImage: theme === 'dark' ? MASK : undefined,
      }}
    >
      <div ref={rig} style={{ position: 'absolute', inset: 0, transformOrigin: '50% 85%', willChange: reduced ? undefined : 'transform', opacity: dim, transition: 'opacity 400ms ease-out' }}>
        {/* idle life: a slow breath (scale 1 -> 1.012, 3.4 s), so he is never a still picture */}
        <div className={reduced ? undefined : 'ff-breathe'} style={{ position: 'absolute', inset: 0, transformOrigin: '50% 90%' }}>
        <video
          ref={idle}
          src={idleSrc}
          poster={posterSrc}
          muted
          playsInline
          autoPlay={!reduced}
          loop
          preload="auto"
          disablePictureInPicture
          style={{ ...layer, transition: 'filter 400ms ease-out' }}
        />
        {!reduced && (['point', 'punch'] as Move[]).map((m) => (
          <video
            key={m}
            ref={m === 'point' ? point : punch}
            src={MOVE_SRC[m]}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            data-move={m}
            style={{ ...layer, opacity: showing === m ? 1 : 0, transition: `opacity ${FADE_MS}ms ease-out, filter 400ms ease-out` }}
          />
        ))}
        </div>
      </div>
    </button>
  );
};
