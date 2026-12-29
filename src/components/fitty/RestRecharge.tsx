// Rest Day Recharge (owner rules, CLAUDE.md section 5): a rest day is not a missed day.
// One recovery check-in (sleep, stretch/walk, calm moment) keeps today's streak and adds
// Energy. It is a wellness log, so it uses the same record, streak path and server XP as
// the Wellness page; the server awards a recharge 10 XP (functions/src/xp.ts).
//
// Motion (owner bug report 2026-12-18: "black screens, no animation, it just pauses, lag"):
// - the screen fades in over Home and fades out to it (no hard cut to black);
// - Collect answers on the tap: the orb fills and "+10" pops while the save runs in the
//   background (it used to wait for the server write, then up to 2.5 s for the award);
// - the XP charge cross-fades in on the same black, its art and burst clip loaded while the
//   user was still picking, and when it ends the screen closes by itself (it used to sit on
//   an empty black screen until Continue was tapped).
import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Moon, Wind, Leaf } from 'lucide-react';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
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
import { STICKERS } from './stickerMeta';
import { setVictoryOpen } from './fittyVictory';
import { warmSfx } from './winSfx';
import burstSrc from '../../assets/fitty/video/win-burst.mp4';
import { clipUrl } from '../../lib/clipStore';

export const RECHARGE_XP = 10;
const doneKey = (uid: string) => `ff_recharge_${uid}`;

/** Fade between Home, the check-in and the charge (CLAUDE.md s3: 200-300 ms ease-out). */
export const RECHARGE_FADE_MS = 260;
/** The inline reward on the tap: the orb fills and "+10" pops (CLAUDE.md s5: 0.5-1.2 s). */
export const RECHARGE_MICRO_MS = 650;
/** The longest the charge waits for the server's award, counted from the tap; then it shows RECHARGE_XP.
 *  The same as the reward: the charge follows the pop straight away, never a still screen waiting on the network. */
export const RECHARGE_AWARD_WAIT_MS = RECHARGE_MICRO_MS;
const EASE = [0.22, 1, 0.36, 1] as const;

/** Has this user already recharged today? */
export const rechargedToday = (uid?: string): boolean => {
  if (!uid) return false;
  try { return localStorage.getItem(doneKey(uid)) === dayKey(new Date()); } catch { return false; }
};

type Pick = 'sleep' | 'recovery' | 'calm';

export const RestRecharge: React.FC<{ uid: string; streak: number; points: number; onClose: (recharged: boolean) => void }> = ({ uid, streak, points, onClose }) => {
  const [picked, setPicked] = useState<Pick[]>([]);
  const [state, setState] = useState<'pick' | 'done'>('pick');
  // After collecting, Fitty charges up exactly like the workout win's XP charge.
  const [charge, setCharge] = useState<{ gained: number; total: number } | null>(null);
  // The charge is mounted (held, invisible) a frame after the tap, so its slow first mount is paid while the
  // reward plays on the compositor; it starts (`charge`) when the reward is done.
  const [stage, setStage] = useState<{ gained: number; total: number } | null>(null);
  // the check-in has faded out under the charge: unmount it (its orb has its own loop)
  const [pickGone, setPickGone] = useState(false);
  // the charge is up and drawing (two frames after it mounted): only then does the check-in fade out over it,
  // so a slow first frame of the charge never leaves a bare black screen between the two
  const [pickOut, setPickOut] = useState(false);
  useEffect(() => {
    if (!charge) { setPickOut(false); return undefined; }
    let raf = window.requestAnimationFrame(() => { raf = window.requestAnimationFrame(() => setPickOut(true)); });
    return () => window.cancelAnimationFrame(raf);
  }, [charge]);
  // closing: fade out, then tell Home (true = recharged)
  const [leaving, setLeaving] = useState<boolean | null>(null);
  const first = useRef<HTMLButtonElement | null>(null);
  const alive = useRef(true);
  const failed = useRef(false);
  const reduced = !!useReducedMotion();
  const fade = reduced ? 0 : RECHARGE_FADE_MS / 1000;
  const finished = state === 'done';

  const leave = (recharged: boolean) => setLeaving((l) => (l === null ? recharged : l));
  useBackHandler(true, () => { leave(finished); return true; });
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => () => { alive.current = false; }, []);

  // Fitty has the screen: Home's Fitty holds his reaction for when Home shows again, his aura
  // stops under this screen, and no sticker pops up over it.
  useEffect(() => {
    setVictoryOpen(true, 'recharge');
    return () => setVictoryOpen(false, 'recharge');
  }, []);

  // The charge's art and burst clip load while the user picks, so it starts on its first frame.
  // After the fade-in: started in the opening frame, they held the fade back on a slow phone.
  useEffect(() => {
    let clip: HTMLVideoElement | null = null;
    const id = window.setTimeout(() => {
      // the charge's sounds: the audio engine and its samples, built now instead of on the charge's first beat
      // (creating it is 100+ ms on a mid phone, and the charge froze on it)
      warmSfx();
      const art = new Image();
      art.src = STICKERS.point.src;
      void art.decode?.().catch(() => { /* shown when it arrives */ });
      clip = document.createElement('video');
      clip.muted = true;
      clip.preload = 'auto';
      clip.src = clipUrl(burstSrc);
      try { clip.load(); } catch { /* no media support: the burst skips itself */ }
    }, RECHARGE_FADE_MS + 40);
    return () => { window.clearTimeout(id); clip?.removeAttribute('src'); };
  }, []);

  // A fade with nothing to animate (reduced motion) still has to close.
  useEffect(() => {
    if (leaving === null || fade > 0) return;
    onClose(leaving);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, fade]);

  const toggle = (k: Pick) => {
    if (state !== 'pick') return;
    void haptic('light');
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  };

  const collect = () => {
    if (!picked.length || state !== 'pick') return;
    const tappedAt = Date.now();
    const today = dayKey(new Date());
    // Optimistic: the reward shows on the tap; the save runs behind it.
    setState('done');
    void haptic('success');
    try { localStorage.setItem(doneKey(uid), today); } catch { /* private mode */ }
    // the reward paints first; the held charge mounts on the frame after it
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (alive.current && !failed.current) setStage((st) => st ?? { gained: RECHARGE_XP, total: points + RECHARGE_XP });
    }));
    // The id is made here, so nothing waits for the server to name the record.
    const ref = doc(collection(db, 'wellness_logs'));
    const record = {
      userId: uid,
      mood: 'rested',
      stressLevel: picked.includes('calm') ? 2 : 3,
      recharge: picked,
      timestamp: serverTimestamp(),
    };
    // The write starts once the reward has painted, so the tap's frame only has the reward to draw.
    const painted = new Promise<void>((r) => window.requestAnimationFrame(() => window.setTimeout(r, 0)));
    const saved = painted.then(() => setDoc(ref, record)).then(() => {
      void checkAndUpdateStreak(uid).catch(() => {}); // a rest day keeps the streak
      void awardXp(uid, 'wellness', ref.id);
      // What the server actually gave (10 once the recharge rule is deployed).
      return awardFor(ref.id);
    });
    saved.catch((err) => {
      // Not saved: today is not recharged after all, and the check-in comes back.
      failed.current = true;
      reportSwallowed('restRecharge.save', err, { uid });
      try { if (localStorage.getItem(doneKey(uid)) === today) localStorage.removeItem(doneKey(uid)); } catch { /* private mode */ }
      if (!alive.current) return;
      setCharge(null);
      setStage(null);
      setPickGone(false);
      setState('pick');
    });
    // The orb's pop covers the wait for the award; it never waits long (offline it never answers).
    const wait = (ms: number) => new Promise<null>((r) => window.setTimeout(() => r(null), Math.max(0, ms)));
    void Promise.all([
      wait(RECHARGE_MICRO_MS),
      Promise.race([saved.catch(() => null), wait(RECHARGE_AWARD_WAIT_MS - (Date.now() - tappedAt))]),
    ]).then(([, result]) => {
      if (!alive.current || failed.current) return;
      const gained = result && result.awarded > 0 ? result.awarded : RECHARGE_XP;
      const total = result && result.points > 0 ? result.points : points + gained;
      setStage({ gained, total });
      setCharge((c) => c ?? { gained, total });
    });
  };

  // The charge has played (Fitty gone, the orb in the counter): back to Home by itself, never an empty black
  // screen waiting for Continue (Continue still skips it at any point).
  const chargeDone = () => { if (alive.current) leave(true); };

  const item = (k: Pick, Icon: typeof Moon, label: string, refEl?: React.Ref<HTMLButtonElement>) => {
    const on = picked.includes(k);
    return (
      <button key={k} ref={refEl} type="button" onClick={() => toggle(k)} aria-pressed={on}
        className="flex min-h-[56px] w-full items-center gap-3 border-t border-white/[0.08] py-3 text-left">
        <Icon size={20} aria-hidden="true" className={on ? 'text-accent' : 'text-white/50'} />
        <span className="flex-1 text-sm font-semibold text-white">{label}</span>
        <span aria-hidden="true" className={`h-6 w-6 rounded-full border-2 ${on ? 'border-accent bg-accent' : 'border-white/30'}`} />
      </button>
    );
  };

  return (
    // One black surface for the whole flow: it fades in over Home and out to it, and the two
    // screens cross-fade on it, so no step is ever a hard cut or a bare black frame.
    // Opacity only: a transform here would trap the charge's full-screen layer.
    <motion.div role="dialog" aria-modal="true" aria-label={t('Rest day recharge')}
      data-testid={charge ? 'rest-recharge-charge' : 'rest-recharge'} data-state={charge ? 'charge' : state}
      className="fixed inset-0 z-[115]" style={{ background: '#000' }}
      initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: leaving === null ? 1 : 0 }}
      transition={{ duration: leaving === null ? fade : fade * 0.85, ease: EASE }}
      onAnimationComplete={() => { if (leaving !== null) onClose(leaving); }}>
      {/* The check-in leaves a beat after the charge starts, so Fitty is already sliding in under it. */}
      {!pickGone && (
        <motion.div className="absolute inset-0 flex flex-col items-center px-6 pb-8 pt-12"
          initial={false} animate={{ opacity: pickOut ? 0 : 1 }} transition={{ duration: fade, delay: pickOut && !reduced ? 0.12 : 0, ease: EASE }}
          onAnimationComplete={() => { if (pickOut) setPickGone(true); }}
          style={{ pointerEvents: charge ? 'none' : undefined }} aria-hidden={charge ? true : undefined}>
          <p className="text-eyebrow text-accent">{t('Rest day recharge')}</p>
          <h2 className="mt-2 text-center font-display text-3xl font-bold leading-tight text-white">{t('Rest counts. Your streak is safe.')}</h2>
          {/* The inline reward (CLAUDE.md s5, 0.5-1.2 s): the orb fills and swells, "+10" pops and rises, then the charge. */}
          <motion.div className="relative my-6"
            animate={finished && !reduced ? { transform: ['scale(1)', 'scale(1.16)', 'scale(0.96)', 'scale(1.04)', 'scale(1)'] } : { transform: 'scale(1)' }}
            transition={{ duration: RECHARGE_MICRO_MS / 1000, ease: 'easeOut', times: [0, 0.22, 0.48, 0.74, 1] }}>
            <EnergyOrb size={150} charge={finished ? 1 : 0.45} paused={!!charge} filter={tierSuitFilter(tierForStreak(streak), 'full', 'dark')} />
            {/* the orb pop: two thin rings of its energy run out from it, one after the other */}
            {finished && !reduced && [0, 0.22].map((delay) => (
              <motion.span key={delay} aria-hidden="true" data-testid="rest-recharge-ring"
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-accent"
                initial={{ transform: 'scale(0.5)', opacity: 0.9 }} animate={{ transform: 'scale(1.9)', opacity: 0 }}
                transition={{ duration: 0.58, delay, ease: 'easeOut' }} />
            ))}
            {finished && (
              <motion.div data-testid="rest-recharge-pop" initial={reduced ? false : { transform: 'translateY(0px) scale(0.55)', opacity: 0.7 }}
                animate={reduced ? { opacity: 1 } : { transform: ['translateY(0px) scale(0.55)', 'translateY(-6px) scale(1.25)', 'translateY(-18px) scale(1)'], opacity: 1 }}
                transition={reduced ? { duration: 0 } : { duration: RECHARGE_MICRO_MS / 1000, ease: 'easeOut', times: [0, 0.3, 1] }}
                className="absolute inset-0 flex items-center justify-center font-display text-3xl font-bold tabular-nums text-white">
                +{RECHARGE_XP}
              </motion.div>
            )}
          </motion.div>
          <div className="w-full max-w-sm">
            {item('sleep', Moon, t('I slept well'), first)}
            {item('recovery', Wind, t('I stretched or walked'))}
            {item('calm', Leaf, t('I took a calm moment'))}
          </div>
          <p className="mt-4 text-center text-sm text-white/60" aria-live="polite">
            {finished ? t('Energy added. Streak protected for today.') : t('Pick one thing you did to recover.')}
          </p>
          <div className="flex-1" />
          {finished ? (
            <button type="button" className="btn-slab h-[52px] w-full max-w-xs" onClick={() => leave(true)}>{t('Continue')}</button>
          ) : (
            <>
              <button type="button" className="btn-slab h-[52px] w-full max-w-xs disabled:opacity-40" disabled={!picked.length}
                onClick={collect}>
                {t('Collect +{n} Energy', { n: RECHARGE_XP })}
              </button>
              <button type="button" className="mt-2 h-11 w-full max-w-xs text-sm font-semibold text-white/55" onClick={() => leave(false)}>{t('Not today')}</button>
            </>
          )}
        </motion.div>
      )}
      {stage && (
        <motion.div className="absolute inset-0 flex flex-col items-center px-6 pb-8" data-testid="rest-recharge-charge-layer"
          initial={{ opacity: 0 }} animate={{ opacity: charge ? 1 : 0 }} transition={{ duration: charge ? fade : 0, ease: EASE }}
          style={{ pointerEvents: charge ? undefined : 'none' }} aria-hidden={charge ? undefined : true}>
          <XpCharge gained={(charge ?? stage).gained} total={(charge ?? stage).total} streak={streak} hold={!charge} onLanded={chargeDone} onDone={chargeDone} />
          <button type="button" className="btn-slab h-[52px] w-full max-w-xs shrink-0" onClick={() => leave(true)}>{t('Continue')}</button>
        </motion.div>
      )}
    </motion.div>
  );
};
