// The number counter every celebration stat uses (owner benchmark 4).
// Codex r9 (2026-12-14): the old slot-machine roll showed two half-digits in every column while it
// moved ("48¦" in the Energy meter), so a total was never one readable value mid-count. Now it counts
// up as ONE whole value per frame: the text is rewritten on each animation frame (no re-render), in a
// box sized once for its widest value (tabular numerals), so nothing beside it moves while it counts.
// An ordinary count takes COUNT_MS (600-900 ms), then the number pops 1.2 -> 1.0 and holds.
import React, { useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { physOut, sfxOr, SPRING } from './motionKit';
import { GleamCtx, gleamProps } from './IdleFx';

/** One count, start to final value (Codex r9: 600-900 ms). Screens that chain a beat after a count wait COUNT_MS + COUNT_HOLD_MS. */
export const COUNT_MS = 700;
/** The final value is held this long before the next beat (Codex r9: 300-500 ms). */
export const COUNT_HOLD_MS = 350;

// One formatter per decimals (Codex r10 evidence: toLocaleString built a new Intl formatter on every
// frame of every count, ~0.7 s of main thread over the flow at 4x throttle). Same output.
const FORMATS = new Map<number, Intl.NumberFormat>();
const fmt = (v: number, decimals: number): string => {
  let f = FORMATS.get(decimals);
  if (!f) { f = new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); FORMATS.set(decimals, f); }
  return f.format(v);
};
/** Makes the whole-number formatter before the first count. */
export const warmNumbers = (): void => { fmt(0, 0); };

/** Ballistic ease-out: fast at first, slows onto the final value. */
const ease = (u: number): number => 1 - (1 - u) ** 3;

/** A pause this long with no change ends a run of counting (its digit places may tick again in the next run). */
const ROLL_IDLE_MS = 400;
/** Bit k set: the digit in place k (units = 0) differs between a and b. */
const placesChanged = (a: number, b: number): number => {
  let m = 0;
  for (let k = 0, x = Math.abs(a), y = Math.abs(b); (x || y) && k < 30; k += 1, x = Math.floor(x / 10), y = Math.floor(y / 10)) if (x % 10 !== y % 10) m |= 1 << k;
  return m;
};

export const Odometer: React.FC<{
  value: number | null;
  /** Where it counts from the first time (default 0). Later changes count on from the value on screen. */
  from?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Seconds before the count starts. */
  delay?: number;
  /** The final 1.2 -> 1.0 pop (off for meters that pop their own pill). */
  pop?: boolean;
  /** Final value at once: reduced motion or a skipped screen. */
  calm?: boolean;
  /** The final value now, in the middle of a count or before it (CONTINUE pressed on the summary): no count, but its digits still tick as they change. */
  settle?: boolean;
  /** Milliseconds one count takes (default COUNT_MS). */
  duration?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Names this number for the evidence harness (data-total): it is a changing total. */
  total?: string;
  /** Called on the frame the final value is on screen (at once when there is nothing to count). */
  onDone?: () => void;
}> = ({ value, from = 0, decimals = 0, prefix = '', suffix = '', delay = 0, pop = true, calm = false, settle = false, duration = COUNT_MS, className, style, total, onDone }) => {
  const p = 10 ** decimals;
  const to = value === null ? null : Math.round(value * p);
  // the value on screen right now (in 1/p units): a new target counts on from here, never jumps back
  const shown = useRef<number>(Math.round((calm ? (value ?? from) : from) * p));
  const text = useRef<HTMLSpanElement | null>(null);
  const scale = useAnimationControls();
  const gleam = useContext(GleamCtx);
  // it wears the gleam on its own text, so the wrapper must not clip it as well (ghost digits on the phone)
  useLayoutEffect(() => { gleam?.claim?.(); }, [gleam]);
  const write = (n: number) => { if (text.current) text.current.textContent = `${prefix}${fmt(n / p, decimals)}${suffix}`; };
  // the first paint already shows where it counts from
  useLayoutEffect(() => { write(shown.current); });
  const done = useRef(onDone);
  done.current = onDone;
  // The digit places that have started to roll in this run of counting (a run ends after ROLL_IDLE_MS with no
  // change; a new target mid-count does not start a new run, so the meter filling ball by ball is one run).
  const roll = useRef({ base: 0, mask: 0, last: -Infinity, ticks: 0 });

  useEffect(() => {
    if (to === null) return;
    const was = shown.current;
    // settled in the middle of its own final pop: the pop still comes back to 1
    if (settle && pop) void scale.start({ scale: 1, transition: SPRING });
    if (calm || to === was) { shown.current = to; write(to); done.current?.(); return; }
    let raf = 0;
    let t0 = 0;
    // the pause that ends a run is looked for once, as this count begins: a page frozen mid-count (400 ms or more between two
    // of its frames) is not a pause in it, and used to tick its digit places a second time (proof:sfxsync, an extra odometer_tick)
    let begun = false;
    // One tick for each digit place that changes, on the frame that place first changes on screen (the
    // units flip on the first frame, the tens a little later, the hundreds as the count crosses them):
    // the sound follows the digits, never a timer beside them (proof:sfxsync).
    const tickTo = (n: number, now: number) => {
      const r = roll.current;
      if (!begun && now - r.last > ROLL_IDLE_MS) { r.base = shown.current; r.mask = 0; r.ticks = 0; }
      begun = true;
      r.last = now;
      const fresh = placesChanged(r.base, n) & ~r.mask;
      if (fresh) { r.mask |= fresh; sfxOr('tick', () => {}, r.ticks); r.ticks += 1; }
    };
    if (settle) { tickTo(to, performance.now()); shown.current = to; write(to); done.current?.(); return; }
    // the pop's second half is chained on the first: it must not start after this count unmounts (a page error in motion)
    let live = true;
    const popNow = () => {
      void scale.start({ scale: 1.2, transition: { duration: 0.08, ease: physOut } }).then(() => { if (live) void scale.start({ scale: 1, transition: SPRING }); });
    };
    const startAt = performance.now() + delay * 1000;
    const step = (now: number) => {
      if (now < startAt) { raf = requestAnimationFrame(step); return; }
      // dev only: the evidence harness times each count from its first frame to its final value
      // the count runs on the wall clock from its start time, not from whichever frame came first: a busy page
      // skips values but still lands the final one on time, where the next beat (its hold, the flight) expects it
      if (!t0) { t0 = Math.min(now, startAt); if (import.meta.env.DEV && text.current) text.current.dataset.counting = '1'; }
      const u = Math.min(1, (now - t0) / duration);
      const n = u >= 1 ? to : Math.round(was + (to - was) * ease(u));
      if (n !== shown.current) tickTo(n, now);
      if (n !== shown.current || u >= 1) { shown.current = n; write(n); }
      if (import.meta.env.DEV && u >= 1 && text.current) text.current.dataset.counting = '0';
      // the pop lands on the frame the final value is written (a timer drifts from it when the page is busy)
      if (u >= 1 && pop) popNow();
      if (u >= 1) done.current?.();
      if (u < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { live = false; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, calm, settle, delay, pop, duration, scale]);

  if (to === null) return <span className={className} style={style}>–</span>;
  // the box: as wide as the widest value it shows (tabular digits all share one width), so it never resizes
  const widest = [to, Math.round(from * p)].map((n) => `${prefix}${fmt(n / p, decimals)}${suffix}`).reduce((a, b) => (b.length > a.length ? b : a));
  return (
    <motion.span data-testid="odometer" data-total={total} className={`relative inline-grid tabular-nums ${className ?? ''}`} style={{ ...style, originX: 0.5, originY: 0.6 }} animate={scale}>
      <span className="sr-only">{prefix}{fmt(to / p, decimals)}{suffix}</span>
      {/* the sizer: the widest value, invisible, holding the box's width */}
      <span aria-hidden="true" className="invisible whitespace-nowrap" style={{ gridArea: '1 / 1' }}>{widest.replace(/\d/g, '0')}</span>
      {/* what shows: one whole value per frame, right-aligned in the box */}
      {gleam ? (
        // a gleam over this number (IdleFx): worn by its own text
        <motion.span aria-hidden="true" ref={text} className="whitespace-nowrap text-right" {...gleamProps(gleam)} style={{ gridArea: '1 / 1', ...gleamProps(gleam).style }} />
      ) : <span aria-hidden="true" ref={text} className="whitespace-nowrap text-right" style={{ gridArea: '1 / 1' }} />}
    </motion.span>
  );
};
