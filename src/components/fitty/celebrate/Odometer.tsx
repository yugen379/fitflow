// The slot-machine number roller every celebration stat uses (owner benchmark 4):
// each digit column rolls vertically (transform only) through the digits it passes,
// left to right a beat apart, then the whole number finishes with a 1.2 -> 1.0 pop.
import React, { useEffect, useRef } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { physOut, sfxOr, SPRING } from './motionKit';

const H = 1.1; // one digit cell, in em
const STRIP = Array.from({ length: 20 }, (_, i) => i % 10);

const fmt = (v: number, decimals: number): string =>
  v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** One column: starts on `start` (an index on the 0-9 0-9 strip), rolls to `end`. */
const Column: React.FC<{ start: number; end: number; delay: number; calm: boolean }> = ({ start, end, delay, calm }) => (
  <span className="relative inline-block overflow-hidden" style={{ height: `${H}em` }}>
    <span className="invisible block" style={{ lineHeight: `${H}em` }}>{STRIP[end]}</span>
    <motion.span className="absolute left-0 top-0 flex flex-col"
      // a `transform` string (not y): motion runs it on the compositor (WAAPI), off the main thread
      initial={calm ? false : { transform: `translateY(${-start * 5}%)` }} animate={{ transform: `translateY(${-end * 5}%)` }}
      transition={calm ? { duration: 0 } : { ...SPRING, stiffness: 260, damping: 24, delay }}>
      {STRIP.map((d, i) => <span key={i} className="block text-center" style={{ height: `${H}em`, lineHeight: `${H}em` }}>{d}</span>)}
    </motion.span>
  </span>
);

export const Odometer: React.FC<{
  value: number | null;
  /** Where it rolls from the first time (default 0). Later changes roll from the last value. */
  from?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Seconds before the roll starts. */
  delay?: number;
  /** The final 1.2 -> 1.0 pop (off for meters that pop their own pill). */
  pop?: boolean;
  /** Final pose at once: reduced motion or a skipped screen. */
  calm?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ value, from = 0, decimals = 0, prefix = '', suffix = '', delay = 0, pop = true, calm = false, className, style }) => {
  const p = 10 ** decimals;
  const to = value === null ? null : Math.round(value * p);
  // what was on screen before this value: the roll starts there (kept per value, so a
  // parent re-render never rolls a column backwards)
  const shown = useRef<number>(Math.round((calm ? (value ?? from) : from) * p));
  const base = useRef<{ to: number | null; was: number }>({ to: null, was: shown.current });
  if (to !== null && base.current.to !== to) base.current = { to, was: shown.current };
  const was = base.current.was;
  const scale = useAnimationControls();

  useEffect(() => {
    if (to === null) return;
    shown.current = to;
    if (calm || !pop || to === was) return;
    const at = window.setTimeout(() => {
      void scale.start({ scale: 1.2, transition: { duration: 0.08, ease: physOut } }).then(() => scale.start({ scale: 1, transition: SPRING }));
    }, (delay + 0.55) * 1000);
    return () => window.clearTimeout(at);
  }, [to, was, calm, pop, delay, scale]);

  // one tick per column that rolls, as that column starts (the sound pack limits them to one per 40 ms)
  useEffect(() => {
    if (to === null || calm || to === was) return;
    const digits = Math.max(String(Math.abs(to)).length, 1);
    const ids: number[] = [];
    let c = 0;
    for (let k = digits - 1; k >= 0; k -= 1) {
      if (Math.floor(Math.abs(to) / 10 ** k) === Math.floor(Math.abs(was) / 10 ** k)) { c += 1; continue; }
      const n = c;
      ids.push(window.setTimeout(() => sfxOr('tick', () => {}, n), (delay + n * 0.045) * 1000));
      c += 1;
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [to, was, calm, delay]);

  if (to === null) return <span className={className} style={style}>–</span>;
  const text = fmt(to / p, decimals);
  // digit k (from the right) of an integer
  const digit = (n: number, k: number) => Math.floor(Math.abs(n) / 10 ** k) % 10;
  const digitsTotal = text.replace(/\D/g, '').length;
  let k = digitsTotal; // counts down as we walk left to right
  let col = 0;
  return (
    <motion.span className={`inline-flex items-start tabular-nums ${className ?? ''}`} style={{ ...style, lineHeight: `${H}em`, originX: 0.5, originY: 0.6 }} animate={scale}>
      <span className="sr-only">{prefix}{text}{suffix}</span>
      <span aria-hidden="true" className="inline-flex items-start">
        {prefix && <span>{prefix}</span>}
        {text.split('').map((ch, i) => {
          if (!/\d/.test(ch)) return <span key={`c${i}`}>{ch}</span>;
          k -= 1;
          const d = digit(to, k);
          const moved = Math.floor(Math.abs(to) / 10 ** k) !== Math.floor(Math.abs(was) / 10 ** k);
          const start = digit(was, k);
          const end = moved ? 10 + d : d;
          const c = col++;
          return <Column key={`${i}-${to}`} start={moved ? start : d} end={end} delay={delay + c * 0.045} calm={calm || !moved} />;
        })}
        {suffix && <span>{suffix}</span>}
      </span>
    </motion.span>
  );
};
