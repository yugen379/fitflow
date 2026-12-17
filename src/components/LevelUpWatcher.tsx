import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../hooks/useAuth';
import { computeLevel } from '../services/missionUtils';
import { celebrateLevelUp } from '../lib/celebrate';
import { useBackHandler } from '../lib/backButton';
import { t } from '../i18n/i18n';
import { useVictoryOpen } from './fitty/fittyVictory';
import { sayMoment, warmVoice } from './fitty/voice/voicePlayer';
import { VOICE_AFTER_HIT_MS } from './fitty/voice/voiceCues';

// ---------------------------------------------------------------------------
// App-wide level-up moment.
//
// The celebration used to live in the Home XP bar, which only sees a points
// change while Home is on screen. XP is earned on Fuel and Train, so the
// level-up happened silently (seen on a real device: Lv 8 -> 9 with nothing).
// This watches the profile everywhere and remembers the last level the user
// was SHOWN, so a level reached anywhere — even offline — is celebrated once.
// ---------------------------------------------------------------------------

const seenKey = (uid: string) => `ff_level_seen_${uid}`;
const HOLD_MS = 4000;
/** The card's spring (stiffness 260, damping 18) peaks ~235 ms in: the line starts just after that hit. */
export const LEVELUP_VOICE_MS = 235 + VOICE_AFTER_HIT_MS;

export const LevelUpWatcher: React.FC = () => {
  const { profile } = useAuth();
  const [shown, setShown] = useState<number | null>(null);
  // Fitty's win moment goes first; the level card waits for it to close. The
  // XP can land seconds before Fitty does (a badge granted while the log is
  // still saving), so the card also holds back briefly before it opens.
  const waiting = useVictoryOpen();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (shown === null || waiting) { setOpen(false); return; }
    const timer = window.setTimeout(() => setOpen(true), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [shown, waiting]);
  const visible = open && shown !== null;
  useBackHandler(visible, () => setShown(null));
  useEffect(() => { if (visible) celebrateLevelUp(); }, [visible]);
  // Fitty's level-up line: his lines are buffered while the card holds back, and one lands just after the
  // card's spring has popped it in (the confetti and the buzz are the hit). Closing the card stops it.
  useEffect(() => { if (shown !== null) void warmVoice(['levelup'], false); }, [shown]);
  useEffect(() => (visible ? sayMoment('levelup', { delayMs: LEVELUP_VOICE_MS, fallback: false }) : undefined), [visible]);

  useEffect(() => {
    const uid = profile?.uid;
    if (!uid || typeof profile?.points !== 'number') return;
    const level = computeLevel(profile.points).level;
    let seen: number | null = null;
    try { const raw = localStorage.getItem(seenKey(uid)); seen = raw ? Number(raw) : null; } catch {}
    // First run on this device: record silently (no fanfare for old news).
    if (seen === null || !Number.isFinite(seen)) {
      try { localStorage.setItem(seenKey(uid), String(level)); } catch {}
      return;
    }
    if (level > seen) {
      try { localStorage.setItem(seenKey(uid), String(level)); } catch {}
      setShown(level);
    }
  }, [profile?.uid, profile?.points]);

  return (
    <AnimatePresence>
      {visible && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-6" role="dialog" aria-label={t('Level {n} reached', { n: shown })}>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShown(null)}
          />
          <motion.div
            initial={{ scale: 0.8, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            className="relative glass rounded-3xl p-7 w-full max-w-xs text-center space-y-3"
          >
            <p className="text-eyebrow text-accent">{t('Level up')}</p>
            <p className="num font-display text-6xl font-bold text-white leading-none">{shown}</p>
            <p className="text-sm text-text-dim">
              {t('Every log and every session got you here. Keep the streak going.')}
            </p>
            <button onClick={() => setShown(null)} className="btn-3d h-12 w-full">{t('Let’s go')}</button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
