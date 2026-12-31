// Mounts the Grand Finale when all three daily missions are done (window event
// 'fitty:grand-finale', dispatched by the victory stage when its flow closes).
// The day is marked done only once the server has answered the Trifecta claim
// (ff_grand_shown_${uid}); a claim that failed or was skipped leaves the Grand Chest
// "saved for today": it opens again on the next qualifying close, or the next time
// the app is opened with the mission complete (QA, 2026-12-13).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { dayKey } from '../../../services/retentionUtils';
import { setVictoryOpen, useVictoryOpen } from '../fittyVictory';
import { loadWinData } from '../winData';
import { GrandFinale } from './GrandFinale';
import { warmConfetti } from './confettiWorker';
import { warmRive } from './rive/RiveAsset';
import { warmSfx } from '../winSfx';
import { warmVoice } from '../voice/voicePlayer';

export const GRAND_FINALE_EVENT = 'fitty:grand-finale';
/** Sent when a claimed Grand Finale closes: the app lands on Home, where the Perfect Day state is (Grand Screen 5). */
export const GRAND_DONE_EVENT = 'fitty:grand-done';
const shownKey = (uid: string) => `ff_grand_shown_${uid}`;
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const forget = (k: string): void => { try { localStorage.removeItem(k); } catch { /* private mode */ } };

export const GrandFinaleHost: React.FC = () => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;
  const busy = useVictoryOpen();
  // The confetti worker and the audio engine are set up at idle, so the lockup's first
  // firework and chime do not pay for them mid-animation (perf, 2026-12-13).
  useEffect(() => {
    if (!uid) return;
    const id = window.setTimeout(() => {
      warmConfetti(); warmSfx(); warmRive();
      // his finale and chest lines too: probed and buffered now, not in the lockup's first second
      void warmVoice(['finale', 'chestwait', 'chest'], false);
    }, 6000);
    return () => window.clearTimeout(id);
  }, [uid]);
  useEffect(() => {
    if (!uid) return;
    const onGrand = () => {
      if (openRef.current || read(shownKey(uid)) === dayKey(new Date())) return;
      setOpen(true);
    };
    window.addEventListener(GRAND_FINALE_EVENT, onGrand);
    return () => window.removeEventListener(GRAND_FINALE_EVENT, onGrand);
  }, [uid]);
  // A Grand Chest still waiting today (claim failed, skipped, or the app closed
  // mid-way): offer it again once per app session, when nothing else is on screen.
  const retried = useRef('');
  useEffect(() => {
    if (!profile || !uid || busy || open) return;
    const today = dayKey(new Date());
    if (retried.current === today || read(shownKey(uid)) === today) return;
    let live = true;
    const id = window.setTimeout(() => {
      retried.current = today;
      void loadWinData(profile).then((d) => {
        if (live && d.mission?.complete && read(shownKey(uid)) !== today) window.dispatchEvent(new Event(GRAND_FINALE_EVENT));
      }).catch(() => { /* offline: next session */ });
    }, 3000);
    return () => { live = false; window.clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, busy, open]);
  // Other pop-ups (level-up, stickers) wait while it is up.
  useEffect(() => {
    setVictoryOpen(open, 'grand');
    return () => setVictoryOpen(false, 'grand');
  }, [open]);
  const close = useCallback((claimed: boolean) => {
    const today = dayKey(new Date());
    if (claimed) { write(shownKey(uid), today); write(`ff_grand_${uid}`, today); }
    else forget(`ff_grand_${uid}`); // the victory stage may offer it again today
    setOpen(false);
    if (claimed) window.dispatchEvent(new Event(GRAND_DONE_EVENT));
  }, [uid]);
  if (!open || !uid) return null;
  return <GrandFinale onClose={close} />;
};
