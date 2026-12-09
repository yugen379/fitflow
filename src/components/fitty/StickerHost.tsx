// Decides whether a sticker pop-up may appear. Manners first: at most three a
// day, one at a time, minutes apart, and never over a win screen, a sheet, a
// workout or someone typing. A request that cannot be shown soon is dropped.
//
// Off switch (proofs, demos): localStorage ff_stickers = 'off'.

import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { hasBackHandlers } from '../../lib/backButton';
import { getStreakState } from '../../services/analyticsService';
import { dayKey } from '../../services/retentionUtils';
import { FITTY_VICTORY_EVENT, useVictoryOpen } from './fittyVictory';
import { FittyErrorBoundary } from './FittyCharacter';
import { FittySticker } from './FittySticker';
import { STICKERS, type StickerKind } from './stickerMeta';
import { cancelSticker, showSticker, waitingStickers, type StickerRequest } from './stickerBus';
import { pickStickerLine, pickTierStickerLine } from './stickerLines';
import { tierForStreak } from './fittyTier';
import { TIER_STICKERS, tierPoseFor, type StickerArt } from './tierStickers';

const MAX_A_DAY = 3;
const GAP_MS = 4 * 60_000;
/** Nothing pops up in the first moments of a session. */
const BOOT_QUIET_MS = 6000;
/** The screen must have been free this long. */
const SETTLE_MS = 1200;
const BREAK_DAYS = 3;

const ORDER: readonly StickerKind[] = ['peek', 'wave', 'flex', 'thumbs', 'point', 'bottle'];
const HOME_ONLY: ReadonlySet<StickerKind> = new Set<StickerKind>(['peek', 'wave', 'point', 'bottle']);
const KEEPS_MS: Record<StickerKind, number> = {
  peek: 120_000, wave: 120_000, flex: 180_000, thumbs: 90_000, point: 90_000, bottle: 90_000,
};
const NO_ROUTES = ['/onboarding', '/track-activity', '/lab', '/pro'];

interface DayLog { day: string; kinds: StickerKind[]; lastAt: number }

const readLog = (uid: string): DayLog => {
  const today = dayKey(new Date());
  try {
    const log = JSON.parse(localStorage.getItem(`ff_sticker_day_${uid}`) || 'null') as DayLog | null;
    if (log && log.day === today && Array.isArray(log.kinds)) return log;
  } catch { /* unreadable: start the day again */ }
  return { day: today, kinds: [], lastAt: 0 };
};

const textFocused = (): boolean => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'file', 'submit'].includes((el as HTMLInputElement).type);
};

// Hidden dock tabs stay in the DOM but have no boxes, so they do not count.
const overlayOpen = (): boolean =>
  Array.from(document.querySelectorAll('[aria-modal="true"], [role="dialog"], .fixed.inset-0:not(.pointer-events-none)'))
    .some((el) => el.getClientRects().length > 0);

const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export const StickerHost: React.FC<{ uid?: string; streak?: number }> = ({ uid, streak = 0 }) => {
  const { pathname } = useLocation();
  const victory = useVictoryOpen();
  const [shown, setShown] = useState<{ id: number; kind: StickerKind; line: string; art?: StickerArt } | null>(null);
  const now = useRef({ pathname, victory, streak, shown: false });
  now.current = { pathname, victory, streak, shown: shown !== null };

  // First open of the day: a wave, or a peek after some days away. A paused
  // streak has its own screen (StreakReentry), so then he stays quiet.
  useEffect(() => {
    if (!uid) return;
    let live = true;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      const today = dayKey(new Date());
      const key = `ff_sticker_seen_${uid}`;
      let seen: string | null = null;
      try { seen = localStorage.getItem(key); } catch { return; }
      if (seen === today) return;
      const kind: StickerKind = seen && daysBetween(seen, today) >= BREAK_DAYS ? 'peek' : 'wave';
      // The day is marked only once the answer is in, so a torn-down first try
      // does not use it up.
      const greet = (paused: boolean) => {
        if (!live) return;
        try { localStorage.setItem(key, today); } catch { return; }
        if (!paused) showSticker(kind);
      };
      getStreakState(uid).then((s) => greet(s.paused)).catch(() => greet(false));
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => { live = false; document.removeEventListener('visibilitychange', look); };
  }, [uid]);

  // A workout or a streak step: he flexes once the win screens are gone.
  useEffect(() => {
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<unknown>).detail;
      if (kind === 'workout' || kind === 'streak' || kind === 'evolve') showSticker('flex');
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    return () => window.removeEventListener(FITTY_VICTORY_EVENT, onWin);
  }, []);

  useEffect(() => {
    if (!uid) return;
    const started = Date.now();
    let freeSince = 0;
    let loading = false;
    let live = true;

    const busy = (): boolean =>
      document.visibilityState !== 'visible' || now.current.victory
      || NO_ROUTES.includes(now.current.pathname) || textFocused() || overlayOpen();

    const next = (): StickerRequest | null => {
      const log = readLog(uid);
      const time = Date.now();
      let reentry = false;
      try { reentry = localStorage.getItem(`ff_reentry_${uid}`) === dayKey(new Date()); } catch { /* private mode */ }
      const open = waitingStickers().filter((r) => {
        const greeting = r.kind === 'peek' || r.kind === 'wave';
        // Stale, already said today, or the re-entry screen has greeted them.
        if (time - r.at > KEEPS_MS[r.kind] || log.kinds.includes(r.kind) || (greeting && reentry)) {
          cancelSticker(r.kind);
          return false;
        }
        return !HOME_ONLY.has(r.kind) || now.current.pathname === '/';
      });
      if (log.kinds.length >= MAX_A_DAY || time - log.lastAt < GAP_MS) return null;
      return open.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))[0] ?? null;
    };

    const tick = () => {
      if (now.current.shown) {
        // Something more important has arrived: get out of its way.
        if (busy()) setShown(null);
        return;
      }
      try { if (localStorage.getItem('ff_stickers') === 'off') return; } catch { return; }
      // Back handlers are what every open sheet and workout registers.
      if (busy() || hasBackHandlers()) { freeSince = 0; return; }
      const time = Date.now();
      freeSince ||= time;
      if (loading || time - started < BOOT_QUIET_MS || time - freeSince < SETTLE_MS) return;
      const request = next();
      if (!request) return;
      loading = true;
      // From Day 7 the owner's colour set for the tier, picked from the same streak as everything else.
      const tier = tierForStreak(now.current.streak);
      const pose = tier === 'spark' ? null : tierPoseFor(request.kind);
      const colour = tier !== 'spark' && pose ? TIER_STICKERS[`${tier}-${pose}`] : undefined;
      const art = new Image();
      art.src = (colour ?? STICKERS[request.kind]).src;
      art.decode().then(() => {
        if (!live || busy() || hasBackHandlers() || !waitingStickers().includes(request)) return;
        cancelSticker(request.kind);
        const facts = { ...request.context, hour: new Date().getHours(), streak: now.current.streak };
        const line = colour && tier !== 'spark' && pose ? pickTierStickerLine(tier, pose, facts) : pickStickerLine(request.kind, facts);
        if (!line) return;
        const log = readLog(uid);
        try {
          localStorage.setItem(`ff_sticker_day_${uid}`, JSON.stringify({ day: log.day, kinds: [...log.kinds, request.kind], lastAt: Date.now() }));
        } catch { return; } // cannot count them, so do not show any
        now.current.shown = true;
        setShown({ id: Date.now(), kind: request.kind, line, art: colour });
      }).catch(() => { cancelSticker(request.kind); /* art not cached and offline */ })
        .finally(() => { loading = false; });
    };

    const timer = window.setInterval(tick, 500);
    return () => { live = false; window.clearInterval(timer); };
  }, [uid]);

  // A win screen takes over at once, without waiting for the next tick.
  useEffect(() => { if (victory) setShown(null); }, [victory]);

  if (!shown || victory) return null;
  return (
    <FittyErrorBoundary key={shown.id} onFail={() => setShown(null)}>
      <FittySticker kind={shown.kind} line={shown.line} streak={streak} art={shown.art} onDone={() => setShown(null)} />
    </FittyErrorBoundary>
  );
};
