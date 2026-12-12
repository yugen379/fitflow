// A full-screen chest for every small log: meals, water, and recovery /
// wellness check-ins (the Recovery page and Rest Day Recharge both log 'wellness') (owner, 2026-12-12, on the phone: "when I log, I want a
// separate screen that unlocks a chest, with animation"; this replaces the small
// inline chest he had approved earlier the same day). Workouts, steps and runs
// keep their own win screens, which end in the same chest.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useAuth } from '../../hooks/useAuth';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { dayKey } from '../../services/retentionUtils';
import { XP_AWARDED_EVENT, comboToday, type XpAwardedDetail } from '../../services/xpService';
import { CHEST_CLOSE_MS, CHEST_TAPS, ChestScreen, type ChestLevel, type Combo } from './ChestScreen';
import { celebrateTask, setVictoryOpen } from './fittyVictory';
import { winStatsFor } from './winStats';
import { loadWinData } from './winData';
import { sfx } from './winSfx';
import { showSticker } from './stickerBus';

// Meals (owner, 2026-12-13, final rule):
//   1. the FIRST meal of the day opens only the common chest here (today's XP, nothing extra);
//   2. later meals open nothing;
//   3. the meal that COMPLETES the meal mission (calories on target) plays the full meal
//      flow in the victory stage (summary, streak, badge, mission chest), then the Grand
//      Finale when all three missions are done. If the first meal also completes the
//      mission, only the full flow plays (its chest replaces the common one).
const SMALL = new Set(['water', 'wellness']);
const readKey = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const writeKey = (key: string, v: string): void => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };
const missionMealDone = (state: string | undefined): boolean => state === 'done' || state === 'over';
const asCombo = (m: number): Combo => (m >= 10 ? 10 : m >= 5 ? 5 : 1);
const readNumber = (key: string): number | null => {
  try { const raw = localStorage.getItem(key); const n = raw === null ? NaN : Number(raw); return Number.isFinite(n) ? n : null; } catch { return null; }
};

interface Win { n: number; reason: string; awarded: number; points: number | null; multiplier: number }

const LogChest: React.FC<{ win: Win; onClose: () => void }> = ({ win, onClose }) => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const streak = profile?.streak ?? 0;
  const [taps, setTaps] = useState(0);
  const tapCount = useRef(0);
  const open = taps >= CHEST_TAPS;
  // Today's calories on target lift it to the Good Day chest (meals only can change that).
  const [earned, setEarned] = useState<ChestLevel>(0);
  useEffect(() => {
    if (!profile || win.reason !== 'meal') return;
    let live = true;
    void loadWinData(profile).then((d) => {
      if (live && d.mission?.tasks.find((task) => task.id === 'calories')?.state === 'done') setEarned(1);
    }).catch(() => { /* offline: the Basic chest */ });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, win.n]);
  useBackHandler(true, onClose);

  // "XP earned today": the day's total when this device knows where it started, else this log's XP.
  const total = win.points ?? profile?.points ?? win.awarded;
  const baseline = uid ? readNumber(`ff_points_day_${uid}_${dayKey(new Date())}`) : null;
  const xpToday = baseline === null ? win.awarded : Math.max(win.awarded, total - baseline);
  const combo = asCombo(Math.max(win.multiplier, uid ? comboToday(uid) : 1));

  // The first chest of the day takes the full two taps; later ones open in one,
  // so the eighth glass of water stays quick (motion board, owner 2026-12-12).
  const [repeat] = useState(() => {
    if (!uid) return false;
    const key = `ff_logchest_${uid}_${dayKey(new Date())}`;
    try { const n = Number(localStorage.getItem(key)) || 0; localStorage.setItem(key, String(n + 1)); return n > 0; } catch { return false; }
  });
  // The reveal must finish before a tap can close it: a quick double tap on a
  // one-tap chest used to open AND close it at once (owner, 2026-12-12: "the
  // chest came and it didn't even open, the page closed").
  const openedAt = useRef(0);
  // Owner (2026-12-13): the Energy comes out and hovers; Continue sends it to the counter, then the page closes.
  const [fly, setFly] = useState(false);
  const press = () => {
    if (open) { if (Date.now() - openedAt.current >= CHEST_CLOSE_MS) setFly(true); return; }
    if (tapCount.current >= CHEST_TAPS) return;
    if (repeat) tapCount.current = CHEST_TAPS - 1;
    const next = ++tapCount.current;
    setTaps(next);
    sfx.tap(next - 1);
    if (next < CHEST_TAPS) { void haptic('light'); return; }
    openedAt.current = Date.now();
    sfx.shake();
    void haptic('heavy');
    window.setTimeout(() => { sfx.open(); }, 150);
  };

  // nothing earned today at all (a capped log on a device that never saw the day start)
  useEffect(() => { if (xpToday <= 0) onClose(); }, [xpToday, onClose]);
  if (xpToday <= 0) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label={t('Chest unlocked')} data-testid="log-chest"
      className="fixed inset-0 z-[160] touch-none flex flex-col items-center px-6 pb-8 fitty-victory-in"
      style={{ background: '#000' }}>
      <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center">
        <ChestScreen xpToday={xpToday} total={total} taps={taps} open={open} onTap={press} streak={streak} earned={earned} combo={combo} flyNow={open ? fly : false} onFlown={onClose} />
      </div>
      {/* Continue rises in only once the reveal has played (a tap before it did nothing) */}
      <motion.button key={open ? 'go' : 'tap'} type="button" onClick={press} className="btn-slab h-[52px] w-full max-w-xs shrink-0"
        initial={open ? { y: 90, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 20, delay: open ? CHEST_CLOSE_MS / 1000 : 0 }}>
        {open ? t('Continue') : !repeat && taps < CHEST_TAPS - 1 ? t('Tap! Tap!') : t('Tap to open!')}
      </motion.button>
    </div>
  );
};

export const LogChestHost: React.FC = () => {
  const [queue, setQueue] = useState<Win[]>([]);
  const seq = useRef(0);
  const { profile } = useAuth();
  const profileRef = useRef(profile);
  profileRef.current = profile;
  useEffect(() => {
    const onAward = (e: Event) => {
      const d = (e as CustomEvent<XpAwardedDetail>).detail;
      // every log, also one past the daily XP cap: the chest then shows the day so far
      if (!d) return;
      if (d.reason === 'meal') {
        const prof = profileRef.current;
        const uid = prof?.uid ?? '';
        if (!uid || !prof) return;
        const today = dayKey(new Date());
        // the meal's numbers (dataService) join the XP the server just paid
        const stats = { ...(winStatsFor('meal') ?? {}), xp: Promise.resolve({ awarded: d.awarded, capped: d.awarded <= 0 }) };
        const firstChest = readKey(`ff_meal_chest_${uid}`) !== today;
        const missionShown = readKey(`ff_meal_mission_${uid}`) === today;
        const commonChest = () => {
          if (!firstChest || readKey(`ff_meal_chest_${uid}`) === today) return;
          writeKey(`ff_meal_chest_${uid}`, today);
          const n = ++seq.current;
          setQueue((q) => [...q, { n, reason: d.reason, awarded: d.awarded, points: d.points ?? null, multiplier: d.multiplier }]);
        };
        if (missionShown) return; // later meals after the mission: nothing
        // Did this meal complete the meal mission? Read today once the meal has landed
        // (once more 1.5 s later if the total had not caught up yet).
        const check = (retry: boolean): void => {
          void loadWinData(prof).then((w) => {
            if (readKey(`ff_meal_mission_${uid}`) === today) return;
            const cal = w.mission?.tasks.find((task) => task.id === 'calories');
            if (missionMealDone(cal?.state)) {
              writeKey(`ff_meal_mission_${uid}`, today);
              writeKey(`ff_meal_chest_${uid}`, today);
              celebrateTask('meal', stats);
            } else if (retry) window.setTimeout(() => check(false), 1500);
            else commonChest();
          }).catch(() => { if (retry) window.setTimeout(() => check(false), 1500); else commonChest(); });
        };
        check(true);
        return;
      }
      if (!SMALL.has(d.reason)) return;
      const n = ++seq.current;
      setQueue((q) => [...q, { n, reason: d.reason, awarded: d.awarded, points: d.points ?? null, multiplier: d.multiplier }]);
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => { window.removeEventListener(XP_AWARDED_EVENT, onAward); setVictoryOpen(false, 'log'); };
  }, []);
  const current = queue[0] ?? null;
  // Other pop-ups (level-up, stickers) wait while the chest is up.
  const busy = current !== null;
  useEffect(() => { setVictoryOpen(busy, 'log'); }, [busy]);
  const close = useCallback(() => setQueue((q) => {
    // A meal or a recovery check-in: Fitty gives a thumbs-up once the chest is
    // gone (water already gets his thumbs-up from Home).
    const done = q[0];
    if (done && done.reason !== 'water' && q.length === 1) showSticker('thumbs');
    return q.slice(1);
  }), []);
  if (!current) return null;
  return <LogChest key={current.n} win={current} onClose={close} />;
};
