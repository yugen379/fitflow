import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
// Check is the app-wide "done" mark (mission rows, quests); kept for consistency.
// avoid-ai-design-ignore: I3
import { Check, Flag, Footprints, Minus, Plus } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';
import { useBackHandler } from '../lib/backButton';
import { haptic } from '../lib/haptics';
import { celebrateSmall } from '../lib/celebrate';
import { useUnits } from '../hooks/useUnits';
import { caloriesFor, distanceKmFor } from '../lib/stepFormulas';
import {
  clampStepGoal, DEFAULT_STEPS_GOAL, STEP_GOAL_INCREMENT, STEP_GOAL_MAX, STEP_GOAL_MIN,
} from '../services/missionUtils';
import { t } from '../i18n/i18n';

// The personal daily step goal (owner, 2026-12-12: "users can edit their steps,
// how much they want to walk, not like 10,000").
//
// Hero: the goal number. Primary action: Set goal. Controls: four preset pills,
// then -/slider/+ for fine tuning in 500-step increments. Flat sections on one
// surface, hairline between them, no boxes inside the sheet.

const PRESETS = [5000, 7500, 10000, 12000] as const;

/** The header button's mark: footprints with a goal flag. Unique to steps. */
export const StepGoalIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <span className="relative inline-flex" aria-hidden="true">
    <Footprints size={size} />
    <Flag size={Math.round(size * 0.55)} strokeWidth={2.75} fill="currentColor"
      className="absolute -top-1.5 -right-2 text-accent" />
  </span>
);

interface Props {
  open: boolean;
  goal: number;
  heightCm?: number;
  weightKg?: number;
  onClose: () => void;
  onSave: (goal: number) => unknown;
}

export const StepGoalSheet: React.FC<Props> = ({ open, goal, heightCm, weightKg, onClose, onSave }) => {
  const units = useUnits();
  const [draft, setDraft] = useState(goal);
  const [saved, setSaved] = useState(false);
  const closeTimer = useRef<number | null>(null);

  // Every open starts from the goal in force, never a half-edited draft.
  useEffect(() => {
    if (!open) return;
    setDraft(goal);
    setSaved(false);
  }, [open, goal]);
  useEffect(() => () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }, []);

  useBackHandler(open, () => { onClose(); return true; });

  const set = (v: number) => {
    const next = clampStepGoal(v);
    if (next !== draft) void haptic('selection');
    setDraft(next);
  };

  const save = () => {
    if (saved) return;
    setSaved(true);
    void onSave(draft);
    void haptic('success');
    celebrateSmall();
    closeTimer.current = window.setTimeout(onClose, 750);
  };

  const pct = ((draft - STEP_GOAL_MIN) / (STEP_GOAL_MAX - STEP_GOAL_MIN)) * 100;
  const km = distanceKmFor(draft, heightCm);
  const kcal = Math.round(caloriesFor(draft, weightKg));

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex flex-col justify-end sm:justify-center sm:items-center sm:p-4"
          role="dialog" aria-modal="true" aria-labelledby="step-goal-title" data-testid="step-goal-sheet">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/70" onClick={onClose}
          />
          <motion.div
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="relative bg-surface w-full sm:max-w-sm rounded-t-xl sm:rounded-xl border-t border-white/[0.08] px-6 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <p className="text-eyebrow text-accent inline-flex items-center gap-2">
              <StepGoalIcon size={14} />
              <span className="ml-1">{t('Daily step goal')}</span>
            </p>
            <h2 id="step-goal-title" className="font-display text-xl font-bold text-white tracking-tight mt-2">
              {t('How much do you want to walk?')}
            </h2>

            {/* Hero: the number being chosen. */}
            <div className="mt-6 flex items-baseline gap-2">
              <motion.span
                key={saved ? 'saved' : 'draft'}
                initial={saved ? { scale: 1 } : false}
                animate={saved ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
                className={`num font-display text-[40px] font-bold leading-none tabular-nums ${saved ? 'text-accent' : 'text-white'}`}
                style={{ originX: 0 }}
                data-testid="step-goal-value"
              >
                <AnimatedNumber value={draft} duration={250} fromZero={false} format={(n) => Math.round(n).toLocaleString()} />
              </motion.span>
              <span className="text-sm text-text-dim">{t('steps a day')}</span>
            </div>
            <p className="num text-xs text-text-dim tabular-nums mt-2">
              {t('About {distance} · {energy}', { distance: units.formatDistance(km), energy: units.formatEnergy(kcal) })}
            </p>

            {/* Presets */}
            <div className="mt-6 pt-5 border-t border-white/[0.08] flex flex-wrap gap-2" role="group" aria-label={t('Quick picks')}>
              {PRESETS.map((p) => {
                const on = draft === p;
                return (
                  <motion.button
                    key={p}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => set(p)}
                    aria-pressed={on}
                    className={`num h-12 min-w-[72px] flex-1 px-3 rounded-full text-sm font-bold tabular-nums border transition-colors duration-200 ${
                      on ? 'bg-accent text-bg border-accent' : 'bg-white/[0.04] text-white border-white/[0.10]'
                    }`}
                  >
                    {p.toLocaleString()}
                  </motion.button>
                );
              })}
            </div>

            {/* Fine tuning: 500 steps a tap, or drag. */}
            <div className="mt-5 flex items-center gap-3">
              <motion.button
                type="button" whileTap={{ scale: 0.9 }}
                onClick={() => set(draft - STEP_GOAL_INCREMENT)}
                disabled={draft <= STEP_GOAL_MIN}
                aria-label={t('500 fewer steps')}
                className="w-12 h-12 shrink-0 rounded-full border border-white/[0.12] bg-white/[0.04] text-white flex items-center justify-center disabled:opacity-35"
              >
                <Minus size={20} aria-hidden="true" />
              </motion.button>
              <div className="relative flex-1 h-12">
                <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-white/[0.08] overflow-hidden" aria-hidden="true">
                  <span className="block h-full bg-accent rounded-full transition-[width] duration-200 ease-out" style={{ width: `${pct}%` }} />
                </span>
                <input
                  type="range"
                  min={STEP_GOAL_MIN} max={STEP_GOAL_MAX} step={STEP_GOAL_INCREMENT}
                  value={draft}
                  onChange={(e) => set(Number(e.target.value))}
                  aria-label={t('Step goal')}
                  aria-valuetext={t('{n} steps', { n: draft.toLocaleString() })}
                  className="ff-scrubber absolute inset-0 w-full h-12 bg-transparent cursor-pointer"
                  data-testid="step-goal-slider"
                />
              </div>
              <motion.button
                type="button" whileTap={{ scale: 0.9 }}
                onClick={() => set(draft + STEP_GOAL_INCREMENT)}
                disabled={draft >= STEP_GOAL_MAX}
                aria-label={t('500 more steps')}
                className="w-12 h-12 shrink-0 rounded-full border border-white/[0.12] bg-white/[0.04] text-white flex items-center justify-center disabled:opacity-35"
              >
                <Plus size={20} aria-hidden="true" />
              </motion.button>
            </div>
            <p className="text-[11px] text-text-mute mt-2 leading-relaxed">
              {t('Pick a number you can hit most days. The classic is {n}; change it anytime.', { n: DEFAULT_STEPS_GOAL.toLocaleString() })}
            </p>

            <motion.button
              type="button"
              whileTap={saved ? undefined : { scale: 0.97 }}
              onClick={save}
              className="mt-6 w-full h-[52px] rounded-full bg-accent text-bg font-bold text-base flex items-center justify-center gap-2 overflow-hidden"
              data-testid="step-goal-save"
            >
              <AnimatePresence mode="wait" initial={false}>
                {saved ? (
                  <motion.span key="done" className="inline-flex items-center gap-2"
                    initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
                    <motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 14, delay: 0.05 }} className="inline-flex">
                      <Check size={20} strokeWidth={3.5} aria-hidden="true" />
                    </motion.span>
                    {t('Goal set!')}
                  </motion.span>
                ) : (
                  <motion.span key="set" initial={{ y: -18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }} transition={{ duration: 0.15 }}>
                    {t('Set goal')}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
            <button type="button" onClick={onClose} className="btn-ghost h-12 w-full mt-2">{t('Cancel')}</button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default StepGoalSheet;
