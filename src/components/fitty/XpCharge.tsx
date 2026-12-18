import React, { useEffect, useRef, useState } from 'react';
import { AnimatedNumber } from '../AnimatedNumber';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { STICKERS } from './stickerMeta';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import { XP_ANCHOR, xpAnchorRect } from './xpAnchor';
import { sfx } from './winSfx';
import { EnergyIcon } from './EnergyOrb';
import {
  backOut, BEAT, drawScene, hit, inCubic, LIME, MAX_STEPS, ORB_FLIGHT, ORB_GAP, outCubic, span,
  type Point,
} from './XpChargeFx';
import { BurstClip } from './BurstClip';

// avoid-ai-design-ignore: M1 M4 (the bounce and glow are the owner's brief:
// Duolingo-grade reward motion)
// The XP recharge: Fitty slides in, zaps the energy orb full of the XP just
// earned, and the orb and its small energy fly into the counter. One clock drives
// the picture, the sound and the buzz, so they cannot drift apart.

const STICKER = STICKERS.point;
/** His pointing fingertip, as a share of the sticker's width and height. */
const TIP = { x: 0.985, y: 0.315 };
/** How far his flat bottom sits below the ledge that hides it. */
const SINK = 12;
const STILL_MS = 1400;

interface Layout {
  width: number;
  height: number;
  fw: number;
  fh: number;
  ledge: number;
  /** The orb's full radius, where it rests, and the +N's type size. */
  r: number;
  orb: Point;
  type: number;
}

// `onLanded`: the orb has reached the counter and Fitty is leaving (a screen that closes after the charge starts its fade here,
// so the empty black after the show is never on screen by itself).
// `hold`: mounted and laid out but not started (a screen mounts it early, under its own reward, so the slow first
// mount is paid while that reward plays); the numbers follow the props until it starts, then they are fixed.
export const XpCharge: React.FC<{ gained: number; total: number; streak: number; onDone?: () => void; onLanded?: () => void; hold?: boolean }> = ({ gained, total, streak, onDone, onLanded, hold = false }) => {
  // Fixed when it starts: a profile refresh mid-animation must not restart or re-count.
  const fix = () => {
    const g = Math.max(0, Math.round(gained || 0));
    const s = Math.max(0, Math.round(total || 0));
    return { gain: g, sum: s, still: g === 0 || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches };
  };
  const [{ gain, sum, still }, setFixed] = useState(fix);
  const [shown, setShown] = useState(() => (still ? sum : Math.max(0, sum - gain)));
  useEffect(() => {
    if (!hold) return;
    const next = fix();
    setFixed((f) => (f.gain === next.gain && f.sum === next.sum && f.still === next.still ? f : next));
    setShown(next.still ? next.sum : Math.max(0, next.sum - next.gain));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold, gained, total]);
  const [boom, setBoom] = useState<{ x: number; y: number } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const landed = useRef(onLanded);
  landed.current = onLanded;
  const finished = useRef(false);

  const root = useRef<HTMLDivElement | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const clip = useRef<HTMLDivElement | null>(null);
  const fitty = useRef<HTMLDivElement | null>(null);
  const ghostA = useRef<HTMLDivElement | null>(null);
  const ghostB = useRef<HTMLDivElement | null>(null);
  const ledge = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const badge = useRef<HTMLDivElement | null>(null);
  const number = useRef<HTMLSpanElement | null>(null);
  const caption = useRef<HTMLParagraphElement | null>(null);
  const counter = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const pulses = Math.min(gain, MAX_STEPS);
    const orbs = Math.min(gain, MAX_STEPS);
    const pulseGap = pulses ? (BEAT.pop - BEAT.charge) / pulses : 0;
    const pulseTime = (i: number) => BEAT.charge + i * pulseGap;
    const orbArrives = (i: number) => BEAT.orbs + i * ORB_GAP + ORB_FLIGHT;
    const part = (i: number, of: number) => Math.round((gain * (i + 1)) / of);

    let box: Layout | null = null;
    let target: Point | null = null;
    const g = canvas.current?.getContext('2d') ?? null;

    const place = (el: HTMLElement | null, left: number, top: number, width: number, height: number) => {
      if (!el) return;
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
    };

    const measure = () => {
      if (!layer.current || !root.current) return;
      const full = layer.current.getBoundingClientRect();
      const width = full.width;
      // the stage ends where the parent's button begins; the layer runs to the screen edge
      const height = root.current.getBoundingClientRect().bottom - full.top;
      const fw = Math.min(width * 0.7, height * 0.44, 360);
      const fh = (fw * STICKER.height) / STICKER.width;
      const ledgeY = Math.max(fh + 56, height * 0.47);
      // small enough that the ribbons stay on screen when the orb swells at the pop
      const r = Math.min(width * 0.135, 56);
      const type = Math.round(r * (gain > 999 ? 0.62 : 0.84));
      // under the orb: the +N, then its caption
      const y = Math.min(height - r * 1.35 - type / 2 - 40, Math.max(ledgeY + r * 1.75, height * 0.68));
      box = { width, height: full.height, fw, fh, ledge: ledgeY, r, type, orb: { x: width * 0.6, y } };
      place(clip.current, 0, 0, width, ledgeY);
      [fitty.current, ghostA.current, ghostB.current].forEach((el) => place(el, 0, ledgeY - fh + SINK, fw, fh));
      place(ledge.current, 0, ledgeY, width, 2);
      place(badge.current, box.orb.x - 120, y + r * 1.35 - type / 2, 240, type);
      place(caption.current, box.orb.x - 120, y + r * 1.35 + type / 2 + 8, 240, 24);
      if (number.current) number.current.style.fontSize = `${type}px`;
      if (g && canvas.current) {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.current.width = Math.round(width * ratio);
        canvas.current.height = Math.round(full.height * ratio);
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
    };

    /** The counter's centre, measured at the moment of flight. */
    const aim = () => {
      let rect = xpAnchorRect();
      if (!rect || !rect.width) rect = counter.current?.getBoundingClientRect() ?? null;
      const origin = layer.current?.getBoundingClientRect();
      target = rect && origin ? { x: rect.left - origin.left + rect.width / 2, y: rect.top - origin.top + rect.height / 2 } : null;
    };

    /** Poses everything for the moment `ms`. */
    const frame = (ms: number) => {
      if (!box) return;
      const { fw, fh, r } = box;

      let pulse = -1;
      while (pulse + 1 < pulses && ms >= pulseTime(pulse + 1)) pulse += 1;
      const pulseAt = pulse < 0 ? 0 : pulseTime(pulse);
      const kick = pulse < 0 ? 0 : hit(ms, pulseAt, 150);
      const charging = ms >= BEAT.charge && ms < BEAT.pop;

      // Fitty. He only ever scales from his bottom-left corner and never moves
      // right of home, so neither flat cut can come into view.
      const arrive = span(ms, 0, BEAT.inEnd);
      const leave = inCubic(span(ms, BEAT.exit, BEAT.exitEnd));
      const home = -STICKER.cutInset * fw - 2;
      const x = home - (1 - outCubic(arrive)) * fw * 1.05 - leave * fw * 1.15;
      const pop = arrive < 1 ? 0.8 + 0.2 * backOut(arrive, 2.4) : 1;
      const settle = hit(ms, BEAT.land, 260);
      const wobble = Math.sin(span(ms, BEAT.land, BEAT.land + 260) * Math.PI);
      const recoil = 0.03 * kick;
      const sx = pop * (1 + 0.16 * (1 - arrive) ** 2 + 0.05 * settle + recoil);
      const sy = pop * (1 - 0.06 * wobble + recoil);
      if (fitty.current) fitty.current.style.transform = `translate3d(${x}px,0,0) scale(${sx},${sy})`;
      // motion smear: two faint echoes trailing behind him on the way in
      [ghostA.current, ghostB.current].forEach((el, i) => {
        if (!el) return;
        const trail = 1 - arrive;
        el.style.opacity = String(arrive > 0 && arrive < 1 ? (0.34 - i * 0.16) * Math.min(1, trail * 2.5) : 0);
        el.style.transform = `translate3d(${x - (i + 1) * fw * 0.2 * trail}px,0,0) scale(${sx},${sy})`;
      });
      if (ledge.current) {
        ledge.current.style.transform = `scaleX(${outCubic(span(ms, 0, 360))})`;
        ledge.current.style.opacity = String(1 - leave);
      }

      // the energy orb: it grows and brightens with every pulse
      const born = span(ms, BEAT.battery, BEAT.batteryLand);
      const landed = Math.sin(span(ms, BEAT.batteryLand, BEAT.charge) * Math.PI);
      const burst = span(ms, BEAT.pop, BEAT.pop + 320);
      const squash = Math.sin(burst * Math.PI * 3) * (1 - burst);
      const fly = span(ms, BEAT.fly, BEAT.flyEnd);
      const shake = charging ? 2 + 5 * kick : 0;
      let dx = Math.sin(ms * 0.11) * shake;
      let dy = (1 - outCubic(born)) * r * 1.6 + Math.cos(ms * 0.14) * shake * 0.6;
      let size = born <= 0 ? 0 : Math.max(0, backOut(born, 2.1));
      let turn = -90 * (1 - outCubic(born)) + (charging ? Math.sin(ms * 0.07) * 4 * kick : 0);
      const wide = 1 + 0.14 * landed + 0.09 * kick + 0.24 * squash;
      const tall = 1 - 0.13 * landed + 0.09 * kick - 0.18 * squash;
      if (fly > 0 && target) {
        // across slowly, up quickly: the two eases bend the path into an arc
        dx = (target.x - box.orb.x) * inCubic(fly);
        dy = (target.y - box.orb.y) * outCubic(fly);
        size = 1 - 0.82 * outCubic(fly);
        turn = -28 * Math.sin(fly * Math.PI);
      }
      const level = pulse < 0 ? 0 : (pulse + outCubic(span(ms, pulseAt, pulseAt + 120))) / pulses;
      const grown = 0.68 + 0.32 * level + 0.12 * hit(ms, BEAT.pop, 260);
      if (badge.current) {
        badge.current.style.opacity = String(born <= 0 ? 0 : 1 - span(fly, 0, 0.5));
        badge.current.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${fly > 0 ? size : 1})`;
      }
      if (number.current) {
        const text = pulse < 0 ? '' : `+${part(pulse, pulses)}`;
        if (number.current.textContent !== text) number.current.textContent = text;
        number.current.style.transform = `scale(${1 + 0.34 * kick + 0.2 * hit(ms, BEAT.pop, 260)})`;
      }
      if (caption.current) {
        const seen = outCubic(span(ms, BEAT.charge, BEAT.charge + 220));
        caption.current.style.opacity = String(seen * (1 - span(ms, BEAT.fly, BEAT.fly + 180)));
        caption.current.style.transform = `translate3d(0,${(1 - seen) * 12}px,0)`;
      }

      // the counter bumps as each small energy and then the orb arrive
      let bump = hit(ms, BEAT.flyEnd, 260) * 1.4;
      for (let i = 0; i < orbs; i += 1) bump = Math.max(bump, hit(ms, orbArrives(i), 180));
      if (counter.current) counter.current.style.transform = `scale(${1 + 0.24 * bump})`;

      if (g) {
        drawScene(g, box.width, box.height, {
          ms,
          tip: { x: x + TIP.x * fw * sx, y: box.ledge + SINK - (1 - TIP.y) * fh * sy },
          orb: {
            x: box.orb.x + dx,
            y: box.orb.y + dy,
            r: r * grown * size,
            turn,
            wide,
            tall,
            alpha: born <= 0 || !gain ? 0 : 1 - span(fly, 0.86, 1),
            charge: 0.15 + 0.85 * level + 0.2 * kick,
          },
          home: box.orb,
          base: r,
          target,
          orbs,
          pulseAt,
          still,
        });
      }
    };

    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      done.current?.();
    };

    measure();

    // Held: laid out and posed before its first beat (nothing on screen yet), the clock not started.
    if (hold) { frame(0); return undefined; }

    // Reduced motion, or nothing gained: the full orb, held, with no loop.
    if (still) {
      const pose = () => {
        frame(BEAT.fly);
        if (number.current) number.current.style.transform = 'none';
        if (badge.current) {
          badge.current.style.opacity = gain ? '1' : '0';
          badge.current.style.transform = 'none';
        }
        if (caption.current) {
          caption.current.style.opacity = gain ? '1' : '0';
          caption.current.style.transform = 'none';
        }
      };
      pose();
      const onResize = () => { measure(); pose(); };
      window.addEventListener('resize', onResize);
      const timer = window.setTimeout(finish, STILL_MS);
      return () => { window.clearTimeout(timer); window.removeEventListener('resize', onResize); };
    }

    const beats: Array<readonly [number, () => void]> = [
      [0, () => sfx.stickerIn()],
      [BEAT.land, () => { void haptic('light'); }],
      [BEAT.batteryLand, () => { void haptic('medium'); }],
      [BEAT.charge, () => sfx.zap()],
      ...Array.from({ length: pulses }, (_, i) => [pulseTime(i), () => { sfx.charge(i); void haptic('light'); }] as const),
      [BEAT.pop, () => { if (box) setBoom({ x: box.orb.x, y: box.orb.y }); sfx.zap(); sfx.chime(); void haptic('heavy'); }],
      [BEAT.orbs, aim],
      ...Array.from({ length: orbs }, (_, i) => [orbArrives(i), () => {
        setShown(sum - gain + part(i, orbs));
        sfx.orb(i);
        void haptic('light');
      }] as const),
      [BEAT.fly, aim],
      [BEAT.flyEnd, () => { void haptic('medium'); landed.current?.(); }],
    ];
    beats.sort((a, b) => a[0] - b[0]);

    let next = 0;
    let ms = 0;
    let last = 0;
    let raf = 0;
    const tick = (now: number) => {
      // a stalled or hidden screen pauses the show instead of skipping beats
      if (last) ms += Math.min(64, now - last);
      last = now;
      while (next < beats.length && ms >= beats[next][0]) { beats[next][1](); next += 1; }
      frame(ms);
      if (ms < BEAT.done) raf = window.requestAnimationFrame(tick);
      else finish();
    };
    raf = window.requestAnimationFrame(tick);
    window.addEventListener('resize', measure);
    return () => { window.cancelAnimationFrame(raf); window.removeEventListener('resize', measure); };
  }, [gain, sum, still, hold]);

  const look: React.CSSProperties = { width: '100%', height: '100%', display: 'block', filter: tierSuitFilter(tierForStreak(streak), 'full', 'dark') };
  const moving: React.CSSProperties = { position: 'absolute', transformOrigin: '0% 100%', willChange: 'transform' };
  const hidden: React.CSSProperties = { ...moving, opacity: 0 };

  return (
    <div ref={root} className="flex-1 min-h-0 w-full" data-testid="win-charge">
      {/* the whole screen, so Fitty's flat side can sit on its left edge; taps pass through */}
      <div ref={layer} className="pointer-events-none fixed inset-0 overflow-hidden">
        {/* his flat bottom melts into the black instead of ending on a hard edge */}
        <div ref={clip} className="absolute overflow-hidden" style={{ maskImage: 'linear-gradient(#000 68%, transparent 98%)', WebkitMaskImage: 'linear-gradient(#000 68%, transparent 98%)' }}>
          {!still && (
            <>
              <div ref={ghostB} aria-hidden="true" style={hidden}><img src={STICKER.src} alt="" style={look} /></div>
              <div ref={ghostA} aria-hidden="true" style={hidden}><img src={STICKER.src} alt="" style={look} /></div>
            </>
          )}
          <div ref={fitty} style={{ ...moving, transform: 'translate3d(-100%,0,0)' }}>
            <img src={STICKER.src} alt="" style={look} />
          </div>
        </div>
        <div ref={ledge} className="absolute origin-left" style={{ background: 'transparent', transform: 'scaleX(0)' }} />
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
        {!still && <BurstClip play={!!boom} left={boom?.x ?? 0} top={boom?.y ?? 0} size="min(120vw, 460px)" filter={look.filter} />}
        <div ref={badge} className="absolute flex items-center justify-center" style={{ opacity: 0, willChange: 'transform' }}>
          <span ref={number} className="block font-display font-bold leading-none tabular-nums"
            style={{ color: '#FFFFFF', textShadow: '-2px -2px 0 #0B1200, 2px -2px 0 #0B1200, -2px 2px 0 #0B1200, 2px 2px 0 #0B1200, 0 4px 0 #0B1200' }} />
        </div>
        <p ref={caption} className="absolute text-center text-sm font-semibold" style={{ opacity: 0, color: 'rgba(255,255,255,0.72)' }}>
          {t('XP earned')}
        </p>
        {/* top left: the sound switch owns the top right */}
        <div className="absolute flex h-11 items-center" style={{ left: 20, top: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <div ref={counter} {...XP_ANCHOR} className="flex origin-left items-center gap-2">
            <EnergyIcon size={26} />
            <span className="font-display text-3xl font-bold leading-none tabular-nums" style={{ color: '#FFFFFF' }}>
              <AnimatedNumber value={shown} fromZero={false} duration={220} />
            </span>
            <span className="text-sm font-bold" style={{ color: LIME }}>XP</span>
          </div>
        </div>
      </div>
    </div>
  );
};
