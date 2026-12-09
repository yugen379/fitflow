// Rest Day Recharge (owner rules, CLAUDE.md section 5): a rest day is not a missed day.
// One recovery check-in (sleep, stretch/walk, calm moment) keeps today's streak and adds
// Energy. It is a wellness log, so it uses the same record, streak path and server XP as
// the Wellness page; the server awards a recharge 10 XP (functions/src/xp.ts).
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Moon, Wind, Leaf } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firestore';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { awardFor, awardXp } from '../../services/xpService';
import { checkAndUpdateStreak } from '../../services/dataService';
import { dayKey } from '../../services/retentionUtils';
import { reportSwallowed } from '../../lib/telemetry';
import { t } from '../../i18n/i18n';
import { EnergyOrb } from './EnergyOrb';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import { XpCharge } from './XpCharge';

export const RECHARGE_XP = 10;
const doneKey = (uid: string) => `ff_recharge_${uid}`;

/** Has this user already recharged today? */
export const rechargedToday = (uid?: string): boolean => {
  if (!uid) return false;
  try { return localStorage.getItem(doneKey(uid)) === dayKey(new Date()); } catch { return false; }
};

type Pick = 'sleep' | 'recovery' | 'calm';

export const RestRecharge: React.FC<{ uid: string; streak: number; points: number; onClose: (recharged: boolean) => void }> = ({ uid, streak, points, onClose }) => {
  const [picked, setPicked] = useState<Pick[]>([]);
  const [state, setState] = useState<'pick' | 'saving' | 'done'>('pick');
  // After collecting, Fitty charges up exactly like the workout win's XP charge.
  const [charge, setCharge] = useState<{ gained: number; total: number } | null>(null);
  const first = useRef<HTMLButtonElement | null>(null);
  const finished = state === 'done';
  useBackHandler(true, () => { onClose(finished); return true; });
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);

  const toggle = (k: Pick) => {
    if (state !== 'pick') return;
    void haptic('light');
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  };

  const collect = async () => {
    if (!picked.length || state !== 'pick') return;
    setState('saving');
    try {
      const ref = await addDoc(collection(db, 'wellness_logs'), {
        userId: uid,
        mood: 'rested',
        stressLevel: picked.includes('calm') ? 2 : 3,
        recharge: picked,
        timestamp: serverTimestamp(),
      });
      try { localStorage.setItem(doneKey(uid), dayKey(new Date())); } catch { /* private mode */ }
      void checkAndUpdateStreak(uid).catch(() => {}); // a rest day keeps the streak
      void awardXp(uid, 'wellness', ref.id);
      void haptic('success');
      // What the server actually gave (10 once the recharge rule is deployed); never wait long.
      const result = await Promise.race([awardFor(ref.id), new Promise<null>((r) => window.setTimeout(() => r(null), 2500))]);
      const gained = result && result.awarded > 0 ? result.awarded : RECHARGE_XP;
      const total = result && result.points > 0 ? result.points : points + gained;
      setState('done');
      setCharge({ gained, total });
    } catch (err) {
      reportSwallowed('restRecharge.save', err, { uid });
      setState('pick');
    }
  };

  const Item: React.FC<{ k: Pick; icon: typeof Moon; label: string; refEl?: React.Ref<HTMLButtonElement> }> = ({ k, icon: Icon, label, refEl }) => {
    const on = picked.includes(k);
    return (
      <button ref={refEl} type="button" onClick={() => toggle(k)} aria-pressed={on}
        className="flex min-h-[56px] w-full items-center gap-3 border-t border-white/[0.08] py-3 text-left">
        <Icon size={20} aria-hidden="true" className={on ? 'text-accent' : 'text-white/50'} />
        <span className="flex-1 text-sm font-semibold text-white">{label}</span>
        <span aria-hidden="true" className={`h-6 w-6 rounded-full border-2 ${on ? 'border-accent bg-accent' : 'border-white/30'}`} />
      </button>
    );
  };

  if (charge) {
    return (
      <div role="dialog" aria-modal="true" aria-label={t('Rest day recharge')} data-testid="rest-recharge-charge"
        className="fixed inset-0 z-[115] flex flex-col items-center px-6 pb-8" style={{ background: '#000' }}>
        <XpCharge gained={charge.gained} total={charge.total} streak={streak} />
        <button type="button" className="btn-slab h-[52px] w-full max-w-xs shrink-0" onClick={() => onClose(true)}>{t('Continue')}</button>
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t('Rest day recharge')} data-testid="rest-recharge"
      className="fixed inset-0 z-[115] flex flex-col items-center px-6 pb-8 pt-12" style={{ background: '#000' }}>
      <p className="text-eyebrow text-accent">{t('Rest day recharge')}</p>
      <h2 className="mt-2 text-center font-display text-3xl font-bold leading-tight text-white">{t('Rest counts. Your streak is safe.')}</h2>
      <div className="relative my-6">
        <EnergyOrb size={150} charge={finished ? 1 : 0.45} filter={tierSuitFilter(tierForStreak(streak), 'full', 'dark')} />
        {finished && (
          <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 18 }}
            className="absolute inset-0 flex items-center justify-center font-display text-3xl font-bold tabular-nums text-white">
            +{RECHARGE_XP}
          </motion.div>
        )}
      </div>
      <div className="w-full max-w-sm">
        <Item k="sleep" icon={Moon} label={t('I slept well')} refEl={first} />
        <Item k="recovery" icon={Wind} label={t('I stretched or walked')} />
        <Item k="calm" icon={Leaf} label={t('I took a calm moment')} />
      </div>
      <p className="mt-4 text-center text-sm text-white/60" aria-live="polite">
        {finished ? t('Energy added. Streak protected for today.') : t('Pick one thing you did to recover.')}
      </p>
      <div className="flex-1" />
      {finished ? (
        <button type="button" className="btn-slab h-[52px] w-full max-w-xs" onClick={() => onClose(true)}>{t('Continue')}</button>
      ) : (
        <>
          <button type="button" className="btn-slab h-[52px] w-full max-w-xs disabled:opacity-40" disabled={!picked.length || state === 'saving'}
            onClick={() => void collect()}>
            {t('Collect +{n} Energy', { n: RECHARGE_XP })}
          </button>
          <button type="button" className="mt-2 h-11 w-full max-w-xs text-sm font-semibold text-white/55" onClick={() => onClose(false)}>{t('Not today')}</button>
        </>
      )}
    </div>
  );
};
