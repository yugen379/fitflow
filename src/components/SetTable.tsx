/**
 * Per-set entry for a strength exercise: one row per set with its own weight,
 * reps and optional RPE; the set number toggles warm-up; the tick marks a set
 * done (the parent starts the rest timer). Below it, the plate calculator for
 * the next set to lift. Logic lives in lib/setLog.ts (proof:setlog).
 */
import React, { useCallback, useImperativeHandle, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Minus, Plus } from 'lucide-react';
import { cn } from '../lib/utils';
import { t } from '../i18n/i18n';
import { UnitInput } from './UnitInput';
import { MAX_SETS, RPE_CHOICES, cleanSet, platesFor, type SetEntry } from '../lib/setLog';
import type { useUnits } from '../hooks/useUnits';
import { ComboBurst, countSet } from './fitty/SetCombo';

type Units = ReturnType<typeof useUnits>;

/** Lets the session's one big "Done set" button tick a row through the exact same path as the row's own tick. */
export interface SetTableHandle { tick: (index: number) => void }

interface Props {
  rows: SetEntry[];
  onRows: (rows: SetEntry[]) => void;
  /** A set was just ticked done (index). */
  onDone: (index: number) => void;
  units: Units;
  /** Bodyweight moves: no plate calculator. */
  bodyweight?: boolean;
  handle?: React.Ref<SetTableHandle>;
}

const nextRpe = (rpe: number | undefined): number | undefined => {
  if (rpe === undefined) return RPE_CHOICES[0];
  const i = RPE_CHOICES.indexOf(rpe as (typeof RPE_CHOICES)[number]);
  return i < 0 || i === RPE_CHOICES.length - 1 ? undefined : RPE_CHOICES[i + 1];
};

export const SetTable: React.FC<Props> = ({ rows, onRows, onDone, units, bodyweight, handle }) => {
  const [combo, setCombo] = useState<number | null>(null);
  const endCombo = useCallback(() => setCombo(null), []);
  const update = (i: number, patch: Partial<SetEntry>) =>
    onRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const addSet = () => {
    if (rows.length >= MAX_SETS) return;
    const last = rows[rows.length - 1];
    onRows([...rows, cleanSet({ weight: last?.weight ?? 0, reps: last?.reps ?? 10, rpe: last?.rpe })]);
  };
  const removeSet = () => { if (rows.length > 1) onRows(rows.slice(0, -1)); };

  /** Tick or untick set i: the combo counter, then the parent's rest logic. */
  const toggle = (i: number) => {
    const r = rows[i];
    if (!r) return;
    const done = !r.done;
    update(i, { done });
    const hit = countSet(done ? 1 : -1);
    if (hit) setCombo(hit);
    if (done) onDone(i);
  };
  useImperativeHandle(handle, () => ({ tick: (i: number) => { if (rows[i] && !rows[i].done) toggle(i); } }));

  let n = 0; // working-set number shown in the badge
  const next = rows.find((r) => !r.done && !r.warmup && r.weight > 0) ?? rows.find((r) => !r.done && r.weight > 0);
  const unit = units.loadUnit;
  const plates = !bodyweight && next ? platesFor(units.loadValue(next.weight), unit) : null;
  const fmt = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0$/, '')}`;

  return (
    <div className="space-y-2" data-testid="set-table">
      <div className="grid grid-cols-[2.5rem_1fr_4.25rem_3.25rem_2.75rem] gap-2 px-1 text-[11px] text-text-dim font-medium">
        <span>{t('Set')}</span>
        <span>{t('Weight ({unit})', { unit })}</span>
        <span>{t('Reps')}</span>
        <span>{t('RPE')}</span>
        <span className="sr-only">{t('Done')}</span>
      </div>
      {rows.map((r, i) => {
        if (!r.warmup) n += 1;
        const label = r.warmup ? 'W' : String(n);
        return (
          <div
            key={i}
            data-testid={`set-row-${i}`}
            className={cn(
              'grid grid-cols-[2.5rem_1fr_4.25rem_3.25rem_2.75rem] gap-2 items-center rounded-2xl transition-colors',
              r.done && 'bg-accent/[0.07]',
            )}
          >
            <button
              type="button"
              onClick={() => update(i, { warmup: !r.warmup })}
              aria-label={r.warmup ? t('Set {n}: warm-up. Tap to make it a working set.', { n: i + 1 }) : t('Set {n}: working set. Tap to mark it a warm-up.', { n: i + 1 })}
              className={cn(
                'h-11 rounded-xl text-sm font-bold num border',
                r.warmup ? 'border-accent-4/50 text-accent-4 bg-accent-4/10' : 'border-white/10 text-white bg-white/[0.03]',
              )}
            >
              {label}
            </button>
            <UnitInput
              aria-label={t('Set {n} weight', { n: i + 1 })}
              value={r.weight}
              unit={unit}
              toDisplay={units.loadValue}
              fromDisplay={units.loadToKg}
              onValue={(kg) => update(i, { weight: kg })}
              className="num w-full h-11 glass rounded-xl text-center text-lg font-semibold text-white focus:outline-none focus:border-accent/40"
            />
            <input
              type="number"
              inputMode="numeric"
              aria-label={t('Set {n} reps', { n: i + 1 })}
              value={r.reps}
              onChange={(e) => update(i, { reps: Math.max(0, Math.min(1000, parseInt(e.target.value) || 0)) })}
              className="num w-full h-11 glass rounded-xl text-center text-lg font-semibold text-white focus:outline-none focus:border-accent/40"
            />
            <button
              type="button"
              onClick={() => update(i, { rpe: nextRpe(r.rpe) })}
              aria-label={t('Set {n} effort (RPE): {value}. Tap to change.', { n: i + 1, value: r.rpe ?? '-' })}
              className={cn('h-11 rounded-xl text-sm font-semibold num border', r.rpe ? 'border-accent/40 text-accent' : 'border-white/10 text-text-dim')}
            >
              {r.rpe ?? '–'}
            </button>
            <button
              type="button"
              onClick={() => toggle(i)}
              aria-pressed={!!r.done}
              aria-label={r.done ? t('Set {n} done. Tap to undo.', { n: i + 1 }) : t('Mark set {n} done', { n: i + 1 })}
              className={cn(
                'h-11 rounded-xl flex items-center justify-center border transition-colors',
                r.done ? 'bg-accent text-bg border-accent' : 'border-white/10 text-text-dim',
              )}
            >
              <motion.span key={String(!!r.done)} initial={r.done ? { scale: 2, rotate: -30 } : false} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}>
                <Check size={18} strokeWidth={3} />
              </motion.span>
            </button>
          </div>
        );
      })}

      {combo !== null && <ComboBurst key={combo} count={combo} onDone={endCombo} />}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={addSet}
          disabled={rows.length >= MAX_SETS}
          className="flex-1 h-11 rounded-xl border border-white/10 text-sm font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <Plus size={15} /> {t('Add set')}
        </button>
        <button
          type="button"
          onClick={removeSet}
          disabled={rows.length <= 1}
          aria-label={t('Remove last set')}
          className="w-11 h-11 rounded-xl border border-white/10 text-text-dim flex items-center justify-center disabled:opacity-40"
        >
          <Minus size={15} />
        </button>
      </div>

      {plates && (
        <p className="text-xs text-text-dim px-1 pt-1" data-testid="plate-calc">
          {plates.belowBar
            ? t('Lighter than the empty bar ({bar})', { bar: `${plates.bar} ${unit}` })
            : plates.perSide.length === 0
              ? t('Empty bar ({bar})', { bar: `${plates.bar} ${unit}` })
              : t('Plates per side: {plates} on a {bar} bar', { plates: plates.perSide.map(fmt).join(' + '), bar: `${plates.bar} ${unit}` })}
          {plates.shortBy > 0 && ` · ${t('{amount} short with standard plates', { amount: `${fmt(plates.shortBy)} ${unit}` })}`}
        </p>
      )}
      <p className="text-[11px] text-text-dim/70 px-1">{t('Tap a set number to mark a warm-up. Tick each set as you finish it.')}</p>
    </div>
  );
};
