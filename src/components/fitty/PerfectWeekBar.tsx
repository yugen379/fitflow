import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import { t } from '../../i18n/i18n';
import type { FittyTier } from './fittyTier';
import { TIER_CHECK, TIER_INK } from './tierArt';

// avoid-ai-design-ignore: I3 M1 M4 (the app's own Check icon, as on the day discs; the owner's brief: Duolingo's Perfect Week, where the
// seven day discs spring together into one bar, staggered)
// Owner (2026-12-12): "when it's fully complete ... the days, one circle each, fully
// become one line like Duo's." A 7/7 week: the seven discs slide down, widen until the
// gaps close, and become ONE pill bar; the day labels move above it.

export type WeekPhase = 'circles' | 'merging' | 'bar';

/** The week is perfect when all seven days were really done (a freeze is not a done day). */
export const isPerfectWeek = (week: ReadonlyArray<{ state: string }>): boolean =>
  week.length === 7 && week.every((d) => d.state === 'done');

/**
 * The bar's fill (top to bottom) and its darker rim, only from each tier's own palette
 * (CLAUDE.md section 5). Day 1-6 has one colour, so its bar is flat lime; a 7/7 week
 * cannot happen before Day 7 anyway.
 */
export const TIER_BAR: Record<FittyTier, { top: string; bottom: string; rim: string }> = {
  spark: { top: '#9DFF00', bottom: '#9DFF00', rim: '#9DFF00' },
  blaze: { top: '#C4122F', bottom: '#8F001A', rim: '#540012' },
  frost: { top: '#2ED4C7', bottom: '#0FA3A8', rim: '#0B6B6E' },
  // gold body, violet rim: a gold-to-violet blend passes through muddy peach (banned)
  legend: { top: '#FFD700', bottom: '#FFD700', rim: '#A855F7' },
};

/**
 * Merge timing: each disc's slide, and the stagger between neighbours. The whole sweep (the last disc's
 * start plus its slide) is 400 + 6 x 15 = 490 ms: Duolingo's dots become one bar in under half a second
 * (audit item 56; it was 620 + 6 x 45 = 890 ms on a spring).
 */
export const MERGE_MS = 400;
export const MERGE_STAGGER_MS = 15;
const MERGE_EASE = [0.22, 1, 0.36, 1] as const;

// ── The Perfect Week halo (audit item 56) ──
// Earned on the day the row shows 7 of 7: the flame keeps a halo for the rest of that week, which on the
// rolling 7-day row means the next 6 days (the day it was earned plus 6). A missed day since then ends it
// early: the row then shows the miss, and a halo next to it would say something untrue.
const HALO_KEY = 'ff_perfect_halo';
const HALO_DAYS = 7;
const dayStart = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const key = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Remembers today's Perfect Week (the day it was earned). */
export const earnPerfectHalo = (now = new Date()): void => {
  try { localStorage.setItem(HALO_KEY, key(now)); } catch { /* private mode */ }
};

/** Is a Perfect Week's halo still up today? `week` is the row being shown (the rolling 7 days ending today). */
export const perfectHaloActive = (week: ReadonlyArray<{ date: Date; state: string }>, now = new Date()): boolean => {
  if (isPerfectWeek(week)) return true;
  let earned: string | null = null;
  try { earned = localStorage.getItem(HALO_KEY); } catch { return false; }
  if (!earned) return false;
  const [y, m, d] = earned.split('-').map(Number);
  const from = new Date(y, (m || 1) - 1, d || 1).getTime();
  const age = Math.round((dayStart(now) - from) / 86400000);
  if (!(age >= 0 && age < HALO_DAYS)) return false;
  // a day missed since it was earned ends it
  return !week.some((day) => day.state === 'missed' && dayStart(day.date) >= from);
};
/** The ticks pop one after another once the bar is whole. */
export const POP_GAP_MS = 70;

const DISC = 40; // the day disc and the bar are the same height, so nothing below moves
const GAP = 4; // the circle row's gap-1
const PAD = 4; // the circle row's px-1
const LABEL_H = 16;
const LABEL_GAP = 8;
const DIM = 'rgba(255,255,255,0.62)';

interface Props {
  labels: string[];
  today: number;
  tier: FittyTier;
  /** Today's label colour (white on Cherry Cola: ruby is large-text only). */
  labelColor: string;
  phase: Exclude<WeekPhase, 'circles'>;
  calm: boolean;
}

export const PerfectWeekBar: React.FC<Props> = ({ labels, today, tier, labelColor, phase, calm }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bar = TIER_BAR[tier];
  const fill = `linear-gradient(180deg, ${bar.top} 0%, ${bar.bottom} 100%)`;
  const inner = Math.max(0, width - PAD * 2);
  const slot = inner / 7;
  const discSlot = (inner - GAP * 6) / 7;
  const last = labels.length - 1;
  // Where the discs were: one row below the labels' new place, so they slide down as they widen.
  const rise = LABEL_H + LABEL_GAP;

  return (
    <div ref={box} className="relative mt-7 w-full max-w-sm" data-testid="perfect-week" data-phase={phase}
      style={{ height: LABEL_H + LABEL_GAP + DISC }}>
      {/* the day labels: from under the discs to above the bar */}
      <div className="absolute inset-x-0 top-0 flex px-1" style={{ height: LABEL_H }}>
        {labels.map((label, i) => (
          <motion.span key={i}
            className="flex-1 whitespace-nowrap text-center text-[11px] tabular-nums leading-4"
            style={{ color: i === today ? labelColor : DIM, fontWeight: i === today ? 800 : 600 }}
            initial={calm ? false : { y: DISC + LABEL_GAP, opacity: 0.4 }} animate={{ y: 0, opacity: 1 }}
            transition={calm ? { duration: 0 } : { duration: MERGE_MS / 1000, ease: MERGE_EASE, delay: (i * MERGE_STAGGER_MS) / 1000 }}>
            {label}
          </motion.span>
        ))}
      </div>
      <div className="absolute inset-x-1" style={{ top: rise, height: DISC }}>
        {phase === 'merging' && width > 0 && labels.map((_, i) => (
          <motion.div key={i} data-testid="perfect-week-segment" aria-hidden="true"
            className="absolute top-0 flex items-center justify-center overflow-hidden"
            style={{ height: DISC, background: TIER_INK[tier] }}
            initial={{ left: i * (discSlot + GAP) + (discSlot - DISC) / 2, width: DISC, y: -rise, borderRadius: DISC / 2 }}
            animate={{
              left: i * slot - (i ? 0.5 : 0),
              width: slot + (i && i < last ? 1 : 0.5),
              y: 0,
              borderTopLeftRadius: i === 0 ? DISC / 2 : 0,
              borderBottomLeftRadius: i === 0 ? DISC / 2 : 0,
              borderTopRightRadius: i === last ? DISC / 2 : 0,
              borderBottomRightRadius: i === last ? DISC / 2 : 0,
            }}
            transition={{ duration: MERGE_MS / 1000, ease: MERGE_EASE, delay: (i * MERGE_STAGGER_MS) / 1000 }}>
            <motion.span className="absolute inset-0" style={{ background: fill }}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: MERGE_MS / 1000, delay: (i * MERGE_STAGGER_MS) / 1000 }} />
            <Check size={18} strokeWidth={3.5} color={TIER_CHECK[tier]} className="relative" />
          </motion.div>
        ))}
        {phase === 'bar' && (
          <div data-testid="perfect-week-bar" role="img" aria-label={t('Perfect week: 7 of 7 days done')}
            className="relative flex h-full w-full items-center rounded-full" style={{ background: fill }}>
            {/* the darker rim, faded in once the seams are gone */}
            <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full"
              style={{ border: `3px solid ${bar.rim}` }}
              initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} />
            {labels.map((_, i) => (
              <span key={i} className="relative flex flex-1 items-center justify-center">
                <motion.span data-testid="perfect-week-check" className="inline-flex"
                  initial={false}
                  animate={calm ? { scale: 1 } : { scale: [1, 1.45, 0.9, 1] }}
                  transition={{ duration: 0.34, times: [0, 0.4, 0.75, 1], delay: (i * POP_GAP_MS) / 1000 }}>
                  <Check size={18} strokeWidth={3.5} color={TIER_CHECK[tier]} aria-hidden="true" />
                </motion.span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
