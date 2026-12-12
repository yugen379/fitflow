// The owner's welcome clip, played once to a new user right after the
// onboarding questions (owner, 2026-12-10). Fitty speaks, ends on "Let's get
// started", and only then the Get Started button appears, pulsing so the
// user taps it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import welcomeSrc from '../../assets/fitty/video/fitty-welcome.mp4';
import welcomeEnd from '../../assets/fitty/video/fitty-welcome-end.webp';
import { t } from '../../i18n/i18n';
import { prefersReducedMotion } from '../../lib/motion';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { setVictoryOpen } from './fittyVictory';
import { soundWanted } from './winSfx';
import { speakThrough } from './voiceChannel';

import { welcomeKey, welcomePending } from './welcomeQueue';

// The button shows as his last line ends; the clip is 15 s.
const BUTTON_AT_S = 14.4;
// A clip that cannot load or play must never trap a new user.
const FAILSAFE_MS = 4000;

export const WelcomeVideo: React.FC<{ uid?: string }> = ({ uid }) => {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const reduced = prefersReducedMotion();

  useEffect(() => { setOpen(!!uid && welcomePending(uid)); }, [uid]);

  // Level-up card, stickers and other Fitty moments wait their turn.
  useEffect(() => {
    if (!open) return;
    setVictoryOpen(true, 'welcome');
    return () => setVictoryOpen(false, 'welcome');
  }, [open]);

  // Play with his voice when sound is on; a WebView that refuses sound plays muted.
  useEffect(() => {
    const v = video.current;
    if (!open || !v || reduced) return;
    v.muted = !soundWanted();
    const detach = speakThrough(v);
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => setFailed(true));
    });
    const failsafe = window.setTimeout(() => { if (v.currentTime === 0) setFailed(true); }, FAILSAFE_MS);
    return () => { window.clearTimeout(failsafe); detach(); };
  }, [open, reduced]);

  const showButton = ready || failed || reduced;
  useEffect(() => {
    if (!showButton || !open) return;
    haptic('light');
    button.current?.focus({ preventScroll: true });
  }, [showButton, open]);

  const close = useCallback(() => {
    if (uid) { try { localStorage.removeItem(welcomeKey(uid)); } catch { /* ignore */ } }
    video.current?.pause();
    setOpen(false);
  }, [uid]);
  // Back only works once he has finished, the same as the button.
  useBackHandler(open, () => { if (showButton) close(); return true; });

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Welcome to FitFlow')}
      data-testid="fitty-welcome"
      className="fixed inset-0 z-[150] flex flex-col"
      style={{ background: '#000' }}
    >
      {reduced || failed ? (
        <img src={welcomeEnd} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <video
          ref={video}
          src={welcomeSrc}
          poster={welcomeEnd}
          playsInline
          preload="auto"
          className="absolute inset-0 h-full w-full object-cover"
          onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= BUTTON_AT_S) setReady(true); }}
          onEnded={() => setReady(true)}
          onError={() => setFailed(true)}
        />
      )}
      <div className="relative mt-auto flex justify-center px-6 pb-10" style={{ paddingBottom: 'max(40px, env(safe-area-inset-bottom))' }}>
        {showButton && (
          <motion.div
            className="w-full max-w-xs"
            initial={{ opacity: 0, y: 16 }}
            animate={reduced ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: [1, 1.07, 1] }}
            transition={reduced
              ? { duration: 0.25, ease: 'easeOut' }
              : {
                  opacity: { duration: 0.25, ease: 'easeOut' },
                  y: { duration: 0.25, ease: 'easeOut' },
                  scale: { duration: 1.1, ease: 'easeInOut', repeat: Infinity, delay: 0.3 },
                }}
          >
            <button
              ref={button}
              type="button"
              data-testid="fitty-welcome-start"
              onClick={close}
              className="btn-slab h-[52px] w-full"
            >
              {t('Get Started')}
            </button>
          </motion.div>
        )}
      </div>
    </div>
  );
};

export default WelcomeVideo;
