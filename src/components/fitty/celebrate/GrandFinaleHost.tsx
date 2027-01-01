// Mounts the Grand Finale when all three daily missions are done (window event
// 'fitty:grand-finale', dispatched by the victory stage when its flow closes).
// The day is marked done only once the server has answered the Trifecta claim
// (ff_grand_shown_${uid}); a claim that failed or was skipped leaves the Grand Chest
// "saved for today": it opens again on the next qualifying close, or the next time
// the app is opened with the mission complete (QA, 2026-12-13).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { dayKey } from '../../../services/retentionUtils';
import { isVictoryOpen, setVictoryOpen, useVictoryOpen } from '../fittyVictory';
import { stepsKnownFor } from '../winStats';
import { runInTurn } from '../../../lib/idleQueue';
import { loadWinData } from '../winData';
import { prizeWaiting } from '../../../services/prizeDay';
import { GrandFinale } from './GrandFinale';
import { warmConfetti } from './confettiWorker';
import { warmRive } from './rive/RiveAsset';
import { warmSfx } from '../winSfx';
import { warmVoiceInTurn } from '../voice/voicePlayer';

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
    // one at a time, a drawn frame between them, held while a win is up: all at once they stalled the first scrolls (2027-01-01)
    let gone = false;
    const rules = { held: isVictoryOpen, stopped: () => gone };
    const id = window.setTimeout(() => {
      // his finale and chest lines too: probed and buffered now, not in the lockup's first second
      void runInTurn([warmConfetti, warmSfx, () => warmRive(), () => warmVoiceInTurn(['finale', 'chestwait', 'chest'], false, rules)], rules);
    }, 6000);
    return () => { gone = true; window.clearTimeout(id); };
  }, [uid]);
  const retried = useRef('');
  useEffect(() => {
    if (!uid) return;
    const onGrand = () => {
      if (openRef.current || read(shownKey(uid)) === dayKey(new Date())) return;
      // another win is still up or waiting: never on top of it. The check below brings the Grand Prize once the screen is free.
      if (isVictoryOpen()) { forget(`ff_grand_${uid}`); return; }
      retried.current = dayKey(new Date()); // shown: closed without a claim, it waits for the next app start
      setOpen(true);
    };
    window.addEventListener(GRAND_FINALE_EVENT, onGrand);
    return () => window.removeEventListener(GRAND_FINALE_EVENT, onGrand);
  }, [uid]);
  // A Grand Chest still waiting today (claim failed, skipped, or the app closed
  // mid-way): offer it again once per app session, when nothing else is on screen.
  useEffect(() => {
    if (!profile || !uid || busy || open) return;
    const today = dayKey(new Date());
    if (retried.current === today || read(shownKey(uid)) === today) return;
    let live = true;
    const id = window.setTimeout(() => {
      void loadWinData(profile).then((d) => {
        // a single prize still to be shown goes first; closing it brings this check back
        if (live && d.mission?.complete && !prizeWaiting(uid, [stepsKnownFor(uid, today) === null ? 'steps' : null]) && read(shownKey(uid)) !== today) window.dispatchEvent(new Event(GRAND_FINALE_EVENT));
      }).catch(() => { /* offline: next session */ });
    // Home has not read the step count yet: give the steps prize its turn first
    }, stepsKnownFor(uid, today) === null ? 9000 : 3000);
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
