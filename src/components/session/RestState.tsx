import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Timer } from 'lucide-react';
import { t } from '../../i18n/i18n';
import { ChunkyButton } from './ChunkyButton';
import { FittySlot } from './FittySlot';

interface Props {
  remaining: number;
  total: number;
  /** What comes after the rest: the same exercise's next set, or the next exercise. */
  nextName: string;
  nextDetail: string;
  streak: number;
  onSkip: () => void;
}

const R = 46;
const CIRC = 2 * Math.PI * R;

/**
 * Rest as its own focused state: one number, one ring, what is up next, and
 * one action. Fitty breathes with you; nothing else competes for attention.
 */
export const RestState: React.FC<Props> = ({ remaining, total, nextName, nextDetail, streak, onSkip }) => {
  const reduce = useReducedMotion();
  const left = Math.max(0, remaining);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      data-testid="rest-state"
      className="absolute inset-0 z-10 flex flex-col bg-bg px-6 pb-8 pt-10"
    >
      <div className="flex flex-1 flex-col items-center justify-center">
        <p className="text-eyebrow text-accent">{t('Rest')}</p>
        <div className="relative mt-5 h-56 w-56">
          <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r={R} stroke="var(--color-glass-border)" strokeWidth="5" fill="none" />
            <motion.circle
              cx="50" cy="50" r={R}
              stroke="var(--color-accent)"
              strokeWidth="5"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={CIRC}
              initial={false}
              animate={{ strokeDashoffset: CIRC * (1 - left / Math.max(1, total)) }}
              transition={{ duration: reduce ? 0 : 0.4, ease: 'linear' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <motion.span
              key={left}
              initial={reduce ? false : { scale: 1.12, opacity: 0.6 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="num font-display text-7xl font-bold text-white tabular-nums"
              aria-live="off"
            >
              {left}
            </motion.span>
            <span className="mt-1 text-sm text-text-dim">{t('seconds')}</span>
          </div>
        </div>
        {/* Up next: a flat row, no card. */}
        <div className="mt-8 flex w-full max-w-sm items-center gap-3 border-t border-white/[0.08] pt-4">
          <FittySlot cue="idle" cueKey={0} size={56} streak={streak} />
          <div className="min-w-0 flex-1">
            <p className="text-eyebrow text-text-dim">{t('Up next')}</p>
            <p className="mt-0.5 truncate text-base font-semibold text-white">{nextName}</p>
            {nextDetail && <p className="num text-xs text-text-dim tabular-nums">{nextDetail}</p>}
          </div>
        </div>
      </div>
      <ChunkyButton onClick={onSkip}>
        <Timer size={16} aria-hidden="true" /> {t('Skip rest')}
      </ChunkyButton>
    </motion.div>
  );
};
