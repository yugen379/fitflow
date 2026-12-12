import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, ArrowUpRight, RotateCcw } from 'lucide-react';
import { t, tDyn } from '../../i18n/i18n';
import type { FormReview } from '../../lib/formReview';
import { ChunkyButton } from './ChunkyButton';
import { FittySlot } from './FittySlot';

interface Props {
  review: FormReview;
  /** XP this review earns (0 once the workout's form-check XP is used up). */
  xp: number;
  streak: number;
  onDone: () => void;
  onAgain: () => void;
}

const list = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.25 } },
};
const item = {
  hidden: { opacity: 0, x: -12 },
  show: { opacity: 1, x: 0, transition: { type: 'spring' as const, stiffness: 420, damping: 30 } },
};

/**
 * Fitty presents the photo review: score, what is already good, what to
 * improve, and the XP it is worth. A sheet over the frozen photo, inline,
 * never a full-screen video.
 */
export const FormReviewSheet: React.FC<Props> = ({ review, xp, streak, onDone, onAgain }) => {
  const reduce = useReducedMotion();
  const seen = review.score > 0;
  const tone = review.score >= 8 ? 'text-accent' : review.score >= 5 ? 'text-accent-4' : 'text-accent-2';
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { y: '100%' }}
      animate={reduce ? { opacity: 1 } : { y: 0 }}
      exit={reduce ? { opacity: 0 } : { y: '100%' }}
      transition={{ type: 'spring', stiffness: 360, damping: 34 }}
      role="dialog"
      aria-label={t('Form review')}
      data-testid="form-review"
      data-source={review.source}
      className="absolute inset-x-0 bottom-0 z-30 max-h-[78%] overflow-y-auto rounded-t-xl border-t border-white/[0.08] bg-surface px-5 pt-5 pb-[calc(env(safe-area-inset-bottom)+16px)]"
    >
      <div className="flex items-center gap-4">
        <FittySlot cue={seen ? (review.score >= 8 ? 'cheer' : 'proud') : 'nudge'} cueKey={1} size={72} streak={streak} />
        <div className="min-w-0 flex-1">
          <p className="text-eyebrow text-text-dim">{t('Form score')}</p>
          {seen ? (
            <p className={`num font-display text-[40px] font-bold leading-none tabular-nums ${tone}`} data-testid="form-score">
              {review.score}<span className="text-xl text-text-dim">/10</span>
            </p>
          ) : (
            <p className="mt-1 text-base font-semibold text-white">{t('I could not see you clearly.')}</p>
          )}
        </div>
        {xp > 0 && (
          <motion.span
            initial={reduce ? false : { scale: 0.4, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 18, delay: 0.35 }}
            className="num shrink-0 rounded-full bg-accent-4 px-3 py-1 text-sm font-extrabold tabular-nums text-[#1A1200]"
            data-testid="form-xp"
          >
            {t('+{n} XP', { n: xp })}
          </motion.span>
        )}
      </div>

      {review.good.length > 0 && (
        <section className="mt-5">
          <p className="text-eyebrow text-accent">{t("What's good")}</p>
          <motion.ul variants={list} initial="hidden" animate="show" className="mt-2 border-t border-white/[0.08]">
            {review.good.map((g, i) => (
              <motion.li key={i} variants={item} className="flex items-start gap-3 border-b border-white/[0.08] py-3">
                <Check size={18} strokeWidth={3} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                <span className="text-sm text-white">{tDyn(g)}</span>
              </motion.li>
            ))}
          </motion.ul>
        </section>
      )}

      {review.improve.length > 0 && (
        <section className="mt-5">
          <p className="text-eyebrow text-accent-4">{t('Improve')}</p>
          <motion.ul variants={list} initial="hidden" animate="show" className="mt-2 border-t border-white/[0.08]">
            {review.improve.map((g, i) => (
              <motion.li key={i} variants={item} className="flex items-start gap-3 border-b border-white/[0.08] py-3">
                <ArrowUpRight size={18} strokeWidth={2.5} className="mt-0.5 shrink-0 text-accent-4" aria-hidden="true" />
                <span className="text-sm text-white">{tDyn(g)}</span>
              </motion.li>
            ))}
          </motion.ul>
        </section>
      )}

      <p className="mt-4 text-xs leading-snug text-text-dim">
        {review.source === 'ai' ? t('Reviewed by AI from one photo.') : review.score > 0 ? t('Reviewed on your phone from your measured joint angles.') : null}
        {` ${t('The photo is not stored.')}`}
        {xp > 0 && ` ${t('XP banks when you finish the workout.')}`}
      </p>

      <div className="mt-5 space-y-3">
        <ChunkyButton onClick={onDone} data-testid="form-review-done">{t('Done')}</ChunkyButton>
        <button
          type="button"
          onClick={onAgain}
          className="flex h-11 w-full items-center justify-center gap-2 text-sm font-semibold text-text-dim"
          data-testid="form-review-again"
        >
          <RotateCcw size={14} aria-hidden="true" /> {t('Check again')}
        </button>
      </div>
    </motion.div>
  );
};
