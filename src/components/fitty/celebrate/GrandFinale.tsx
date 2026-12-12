// The "All 3 Missions Complete" Grand Finale (owner spec, 2026-12-13).
//   G1 Trifecta lockup: the workout, nutrition and steps badges fly in from the
//      left, bottom and right and snap into the Trifecta Crown; the master streak
//      flame goes Super; confetti and fireworks behind Fitty. -> OPEN GRAND CHEST
//   G2 Grand Chest (+N Energy, 2x XP potion; balls fly only on CLAIM REWARDS)
//   G3 2x XP BOOST ACTIVATED! (only when the server really started one)
//   G4 Weekly league surge
//   G5 is Home itself: the dialog fades away onto it.
// Every reward number comes from claimTrifecta; if the server cannot pay right
// now, the chest says so and offers a retry instead of showing made-up numbers.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { fireConfetti, warmConfetti } from './confettiWorker';
import { Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { useBackHandler } from '../../../lib/backButton';
import { buzz } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { claimTrifecta } from '../../../services/xpService';
import { BurstClip } from '../BurstClip';
import { FittyVideo } from '../FittyVideo';
import { tierForStreak, tierSuitFilter } from '../fittyTier';
import { SOUND_KEY, sfx, soundChanged, soundWanted, warmSfx } from '../winSfx';
import { BadgeCrest } from './BadgeCrest';
import { BoostScreen } from './BoostScreen';
import { GRAND_CONFETTI, GrandChest, type TrifectaReward } from './GrandChest';
import { LeagueSurge } from './LeagueSurge';
import { loadAllCatStreaks, type CatKind } from './categoryStreaks';

// avoid-ai-design-ignore: M1 M4 (fly-in, snap and fireworks are the owner's brief)

const GOLD = '#FFD700';
const WHITE = '#FFFFFF';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;
const SNAP_MS = 900;   // the three badges meet
const CROWN_MS = 1150; // the crown appears in the flash

type Step = 'lockup' | 'chest' | 'boost' | 'league';
const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The master daily streak flame in its Super state: a gold outer flame around the tier core. */
const SuperFlame: React.FC<{ streak: number; still: boolean }> = ({ streak, still }) => {
  const core = tierForStreak(streak) === 'spark' ? '#9DFF00' : tierForStreak(streak) === 'blaze' ? '#C4122F' : tierForStreak(streak) === 'frost' ? '#0FA3A8' : '#A855F7';
  return (
    <motion.div className="flex items-center gap-2" data-testid="grand-super-flame"
      initial={still ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...POP, delay: still ? 0 : CROWN_MS / 1000 }}>
      <motion.svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true"
        animate={still ? undefined : { scaleY: [1, 1.08, 0.96, 1], scaleX: [1, 0.96, 1.04, 1] }}
        transition={still ? undefined : { duration: 0.9, repeat: Infinity }} style={{ originY: 1 }}>
        <path d="M17 1 C22 10 33 16 33 27 C33 36 26 41 17 41 C8 41 1 36 1 27 C1 19 7 15 10 8 C12 14 14 15 16 15 C15 10 15 5 17 1 Z" fill={GOLD} />
        <path d="M17 17 C20 22 26 25 26 31 C26 36 22 39 17 39 C12 39 8 36 8 31 C8 26 12 24 14 20 C15 23 16 24 17 24 Z" fill={core} />
      </motion.svg>
      <div className="leading-none">
        <p className="font-display text-2xl font-extrabold tabular-nums" style={{ color: GOLD }}>{streak}</p>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: WHITE }}>{t('Super Streak')}</p>
      </div>
    </motion.div>
  );
};

const fireworks = (): (() => void) => {
  const ids: number[] = [];
  const shot = (x: number, y: number) => fireConfetti({ particleCount: 46, spread: 360, startVelocity: 26, gravity: 0.7, ticks: 160,
    colors: GRAND_CONFETTI, origin: { x, y }, scalar: 0.8, shapes: ['circle'], disableForReducedMotion: true });
  [[0.25, 0.25, 0], [0.75, 0.2, 350], [0.5, 0.15, 700], [0.2, 0.35, 1100], [0.8, 0.3, 1450]].forEach(([x, y, at]) => {
    ids.push(window.setTimeout(() => shot(x, y), CROWN_MS + at));
  });
  ids.push(window.setTimeout(() => fireConfetti({ particleCount: 140, spread: 100, startVelocity: 48, gravity: 0.9, ticks: 240,
    colors: GRAND_CONFETTI, origin: { x: 0.5, y: 0.6 }, disableForReducedMotion: true }), CROWN_MS));
  return () => ids.forEach((id) => window.clearTimeout(id));
};

const FROM: Record<CatKind, { x: string; y: string }> = {
  workout: { x: '-70vw', y: '0vh' },
  meal: { x: '0vw', y: '70vh' },
  steps: { x: '70vw', y: '0vh' },
};
const SEAT: Record<CatKind, { x: number; y: number }> = { workout: { x: -92, y: 18 }, meal: { x: 0, y: 70 }, steps: { x: 92, y: 18 } };

/** G1: the three badges lock into the Trifecta Crown. */
const Lockup: React.FC<{ streaks: Record<CatKind, number> | null; master: number; still: boolean }> = ({ streaks, master, still }) => {
  const [snapped, setSnapped] = useState(still);
  useEffect(() => {
    if (still) return;
    const id = window.setTimeout(() => { setSnapped(true); sfx.upgrade(2); }, SNAP_MS);
    const crown = window.setTimeout(() => sfx.chime(), CROWN_MS);
    const stopFw = fireworks();
    const stop = buzz([[300, 'light'], [450, 'light'], [600, 'light'], [SNAP_MS, 'heavy'], [CROWN_MS, 'success']]);
    return () => { window.clearTimeout(id); window.clearTimeout(crown); stopFw(); stop(); };
  }, [still]);
  const look = tierSuitFilter(tierForStreak(master), 'full', 'dark');
  return (
    <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-lockup">
      <SuperFlame streak={master} still={still} />
      <div className="relative mt-2 flex items-center justify-center" style={{ width: 'min(88vw, 340px, 42dvh)', aspectRatio: '1 / 1' }}>
        {/* Fitty behind, powering up, with the burst */}
        <div className="absolute inset-0 opacity-90">
          <FittyVideo charge="full" tier={tierForStreak(master)} theme="dark" react="power" reactKey={1} interactive={false} className="w-full h-full" />
        </div>
        {!still && <BurstClip play={snapped} left="50%" top="50%" size="130%" filter={look} />}
        {/* the three category badges */}
        {(['workout', 'meal', 'steps'] as const).map((k, i) => (
          <motion.div key={k} className="absolute" style={{ left: '50%', top: '50%', marginLeft: -40, marginTop: -40 }}
            initial={still ? false : { x: FROM[k].x, y: FROM[k].y, scale: 1.2, opacity: 0 }}
            animate={snapped ? { x: SEAT[k].x * 0.35, y: SEAT[k].y * 0.35 - 10, scale: 0.55, opacity: 0 }
              : { x: SEAT[k].x, y: SEAT[k].y, scale: 1, opacity: 1 }}
            transition={snapped ? { duration: 0.22, ease: 'easeIn' } : { type: 'spring', stiffness: 180, damping: 18, delay: 0.1 + i * 0.12 }}>
            <BadgeCrest kind={k} streak={streaks?.[k] ?? master} size={80} state="idle" />
          </motion.div>
        ))}
        {/* the crown: appears in a flash as they meet */}
        {snapped && (
          <>
            {!still && (
              <motion.span className="pointer-events-none absolute block rounded-full" aria-hidden="true"
                style={{ width: 80, height: 80, border: `6px solid ${GOLD}` }}
                initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: 4.5, opacity: 0 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
            )}
            <motion.div className="relative" initial={still ? false : { scale: 0.2, opacity: 0, rotate: -12 }} animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 13, delay: still ? 0 : (CROWN_MS - SNAP_MS) / 1000 }}>
              <BadgeCrest kind="trifecta" streak={master} size={170} state={still ? 'idle' : 'pulse'} />
            </motion.div>
          </>
        )}
      </div>
      <motion.h2 initial={still ? false : { opacity: 0, scale: 0.6, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ ...POP, delay: still ? 0 : CROWN_MS / 1000 + 0.1 }}
        className="mt-4 font-display text-[34px] font-extrabold leading-[1.05] text-center" style={{ color: WHITE }}>
        {t('ALL DAILY MISSIONS COMPLETE!')}
      </motion.h2>
      <motion.p initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: still ? 0 : CROWN_MS / 1000 + 0.35 }}
        className="mt-3 rounded-[10px] px-4 py-2 text-sm font-bold text-center" style={{ background: GOLD, color: '#0A0D0C' }}>
        {t('Trifecta Lockup & Super Streak Ignited!')}
      </motion.p>
    </div>
  );
};

/** onClose(claimed): claimed is true once the server answered the Trifecta claim, so the
 *  host marks the day only then (a failed claim keeps the Grand Chest "saved for today"). */
export const GrandFinale: React.FC<{ onClose: (claimed: boolean) => void }> = ({ onClose }) => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const master = profile?.streak ?? 0;
  const [still] = useState(reducedMotion);
  const [step, setStep] = useState<Step>('lockup');
  const [leaving, setLeaving] = useState(false);
  const [reward, setReward] = useState<TrifectaReward | null | undefined>(undefined);
  const [streaks, setStreaks] = useState<Record<CatKind, number> | null>(null);
  const [opened, setOpened] = useState(false);
  const [claim, setClaim] = useState(false);
  const [sound, setSound] = useState(soundWanted);
  const asked = useRef(false);
  // before the first firework (1.15 s in): the cannon and the audio engine, if idle did not
  useEffect(() => { warmConfetti(); warmSfx(); }, []);

  // Ask the server for the Trifecta as the lockup plays, so the chest is ready.
  const ask = useCallback(() => {
    if (!uid) return;
    setReward(undefined);
    void claimTrifecta(uid).then((r) => setReward(r ?? null)).catch(() => setReward(null));
  }, [uid]);
  useEffect(() => {
    if (!uid || asked.current) return;
    asked.current = true;
    ask();
  }, [uid, ask]);
  useEffect(() => {
    if (!profile) return;
    let live = true;
    void loadAllCatStreaks(profile).then((s) => {
      if (live) setStreaks({ workout: s.workout.count, meal: s.meal.count, steps: s.steps.count });
    }).catch(() => { /* the badges wear the master streak colour */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const answered = useRef(false);
  answered.current = !!reward;
  const leave = useCallback(() => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => onClose(answered.current), still ? 0 : 320);
  }, [leaving, onClose, still]);
  useBackHandler(true, leave);

  const boostOn = !!reward && reward.boostUntil > Date.now();
  const order: Step[] = ['lockup', 'chest', ...(boostOn ? ['boost' as const] : []), 'league'];
  const next = useCallback(() => {
    const i = order.indexOf(step);
    if (i >= order.length - 1) leave(); else setStep(order[i + 1]);
  }, [order, step, leave]);
  const claimed = useCallback(() => { window.setTimeout(next, still ? 0 : 350); }, [next, still]);

  // a tap meant for one screen must not also skip the next
  const movedAt = useRef(0);
  useEffect(() => { movedAt.current = Date.now(); }, [step]);
  const press = () => {
    if (Date.now() - movedAt.current < 500) return;
    if (step === 'chest') {
      if (reward === null) { ask(); return; }
      if (opened && !claim) setClaim(true);
      return;
    }
    next();
  };

  const label = step === 'lockup' ? t('OPEN GRAND CHEST')
    : step === 'chest' ? (reward === null ? t('Try again') : t('CLAIM REWARDS'))
      : t('CONTINUE');
  const ctaShown = step !== 'chest' || reward === null || (opened && !claim);

  // the Escape key, the page behind not scrolling
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') leave(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', onKey); };
  }, [leave]);

  const toggleSound = () => setSound((on) => {
    try { localStorage.setItem(SOUND_KEY, on ? 'off' : 'on'); } catch { /* private mode */ }
    soundChanged();
    return !on;
  });

  return (
    <motion.div role="dialog" aria-modal="true" aria-label={t('ALL DAILY MISSIONS COMPLETE!')} data-testid="grand-finale" data-step={step}
      className="fixed inset-0 z-[165] touch-none flex flex-col items-center px-6 pb-8"
      style={{ background: '#000', paddingTop: 'max(3.5rem, calc(env(safe-area-inset-top) + 2.5rem))' }}
      initial={still ? false : { opacity: 0 }} animate={{ opacity: leaving ? 0 : 1 }} transition={{ duration: 0.3, ease: 'easeOut' }}>
      <button type="button" onClick={toggleSound} aria-label={sound ? t('Sound on') : t('Sound off')} aria-pressed={sound}
        className="absolute right-3 z-10 flex h-11 w-11 items-center justify-center rounded-[10px]"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top))', color: WHITE, background: 'rgba(0,0,0,0.6)' }}>
        {sound ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} aria-hidden="true" />}
      </button>

      <motion.div key={step} className="flex w-full max-w-md flex-1 min-h-0 flex-col items-center"
        initial={still ? false : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}>
        {step === 'lockup' && <Lockup streaks={streaks} master={master} still={still} />}
        {step === 'chest' && (
          <>
            <GrandChest reward={reward} still={still} claim={claim} onOpened={() => setOpened(true)} onClaimed={claimed} />
            {reward === null && (
              <p className="mb-2 max-w-xs text-sm text-center" style={{ color: WHITE }} data-testid="grand-offline">
                {t("Couldn't reach the server. Your Grand Chest is saved for today: try again when you're online.")}
              </p>
            )}
          </>
        )}
        {step === 'boost' && reward && <BoostScreen boostUntil={reward.boostUntil} still={still} />}
        {step === 'league' && <LeagueSurge uid={uid} gain={(reward?.chest ?? 0) + (reward?.bonus ?? 0)} chest={reward?.chest ?? 0} bonus={reward?.bonus ?? 0} still={still} />}
      </motion.div>

      <div className="flex w-full max-w-xs shrink-0 flex-col items-center gap-2" style={{ minHeight: 52 }}>
        {ctaShown && (
          <motion.button key={`${step}-${reward === null}`} type="button" onClick={press} className="btn-slab h-[52px] w-full" data-testid="grand-cta"
            initial={still ? false : { y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 20, delay: still ? 0 : step === 'lockup' ? CROWN_MS / 1000 + 0.6 : 0.2 }}>
            {label}
          </motion.button>
        )}
        {step === 'chest' && reward === null && (
          <button type="button" onClick={leave} className="h-11 text-sm font-bold" style={{ color: 'rgba(255,255,255,0.72)' }}>{t('Skip for now')}</button>
        )}
      </div>
    </motion.div>
  );
};
