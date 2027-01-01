import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FITTY_REACT_EVENT, FITTY_VICTORY_EVENT, isVictoryOpen, useVictoryOpen, type FittyTaskKind } from './fittyVictory';
import { setFittyStreak } from './celebrate/rive/RiveAsset';
import { sayMoment, warmVoiceInTurn, type VoiceMoment } from './voice/voicePlayer';
import { VOICE_AFTER_HIT_MS, takeMealVoice, tapMaySpeak, tapSpoke } from './voice/voiceCues';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../hooks/useTheme';
import { Flame } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { FittyVideo, moveHitMs, type FittyClip } from './FittyVideo';
import { FittyHomeTouches } from './FittyHomeTouches';
import { FittyLive, type FittyLiveReaction, type FittyLiveState } from './FittyLive';
import { useFittyCharge } from './FittyChargeBadge';
import { getChargeLine, getStreakLine } from './fittyLines';
import { TIER_MIN_DAYS, TIER_VISUALS, nextEvolution, tierForStreak } from './fittyTier';
import type { HomeRecoveryInput } from './fittyCharge';

/** Owner reward spec 2026-12-13: one physical spring for the flame's moments. */
const SPRING = { type: 'spring', stiffness: 380, damping: 22, mass: 0.8 } as const;
/** Measured on the rig (idle, read off 1080 px renders): his figure from the top of his head to his soles is FIG of the
 *  box height; his head starts HEAD down from the top; his soles sit FEET up from the bottom. */
const FIG = 0.575, HEAD = 0.371, FEET = 0.037;
/** His figure's height as a share of the screen's height (variant A "Hero"). */
const HERO_SHARE = 0.45;
/** The rig canvas's width over its height (480 x 780 artboard, bottom-aligned, as tall as the box). */
const RIG_ASPECT = 480 / 780;
/** Light theme: his black stage is fitted to him (lead, 2026-12-18: the 198 px of room above his head was a black slab over
 *  65% of the screen and pushed the streak row under the nav): REST_ROOM above his resting head (his idle bob, his look up and
 *  his poke hop, 5-8 px), SOLE_ROOM under his soles. Shares of the box height. His bigger moves stay inside it because
 *  FittyLive's camera pulls back for them (the ceiling below). */
const REST_ROOM = 0.024, SOLE_ROOM = 0.012;
/** The camera pull-back's ceiling: he must stay fully visible (owner), so no move reaches above the top of Home's header. In
 *  dark mode he plays in front of the header and the level bar (variant A). Until 2026-12-24 the ceiling was 12 px under the
 *  level bar, which shrank him to 70-86% in every move. BAR_GAP: a close-up keeps that older limit (full size cost it its
 *  smoothness, see LIVE_CLOSEUPS), and so does a Home without a header. */
const BAR_GAP = 12;
/** An idle line (bored, asleep, woken) covers the streak or Low Flow line this long, ms. */
const IDLE_LINE_MS = 3500;
/** The pixel ratio Home's rig draws at, at most (see k below). */
const HOME_RIG_DPR = 2;

export interface FittyHomeCardProps {
  streak: number;
  input?: HomeRecoveryInput | null;
  className?: string;
  /** All three missions done today: the flame burns in its Super Streak state (owner spec 2026-12-13).
   *  The owner's reward spec keeps the flame's EXISTING colours: Super Streak is a bigger,
   *  lit flame and a label, never a colour change. */
  perfectDay?: boolean;
  /** At least one mission done today: the Master Daily Streak flame is lit (Screen 2/5).
   *  Before the first one it waits, dimmed and still, in the same colour. Omitted: lit. */
  activeToday?: boolean;
}

/**
 * Home mascot card — Fitty + streak flame + evolution progress.
 * Colour follows the streak (green -> red d7 -> cyan d14 -> purple d30); a drained
 * Fitty keeps his tired look. One flat surface, no nested cards.
 */
export const FittyHomeCard = React.memo<FittyHomeCardProps>(({ streak, input, className = '', perfectDay = false, activeToday = true }) => {
  const days = Math.max(0, Math.floor(Number.isFinite(streak) ? streak : 0));
  setFittyStreak(days);
  // the streak rose while Home was open: pop the flame once, with a buzz
  const seenDays = useRef(days);
  const popDay = days > seenDays.current;
  useEffect(() => {
    if (days > seenDays.current) void haptic('medium');
    seenDays.current = days;
  }, [days]);
  // The flame lights on the first finished mission of the day, and pops as it does.
  const lit = activeToday || perfectDay;
  const wasLit = useRef(lit);
  const ignite = lit && !wasLit.current;
  useEffect(() => { wasLit.current = lit; }, [lit]);
  const still = !!useReducedMotion();
  const snapshot = useFittyCharge({ ...(input || {}), streak: days });
  const tier = tierForStreak(days);
  const vis = TIER_VISUALS[tier];
  const next = nextEvolution(days);
  const { theme } = useTheme();
  const accent = theme === 'light' ? vis.energyLight : vis.energyDark;
  // One colour for the streak everywhere: the tier's, even when he is tired (owner, 2026-12-10).
  const flame = accent;
  // Tapping Fitty answers with one short line for a few seconds.
  const [taps, setTaps] = useState(0);
  const [talking, setTalking] = useState(false);
  // His spoken lines (voice/voiceCues), each timed after the hit of the move it goes with (onMove, below):
  //  - a tap: about one in three, at most one line per 8 s, on the move that tap starts;
  //  - a meal log: one line with the nod the log gets, once per log action, at most once per 20 s.
  const tapArmed = useRef(false);
  /** Inside the click on him: the move reported now is the tap's, and a meal's line is not its to say or to drop. */
  const tapping = useRef(false);
  const reactArmed = useRef(false);
  const lineTimer = useRef(0);
  const stopLine = useRef<(() => void) | null>(null);
  const onTap = useCallback(() => {
    void haptic('light');
    setTaps((n) => n + 1);
    setTalking(true);
    tapping.current = true;
    queueMicrotask(() => { tapping.current = false; });
    if (tapMaySpeak()) {
      tapArmed.current = true;
      // FittyLive (or the FittyVideo fallback) starts the tap's move in this same click; a tap mid-move starts none, and gets no line
      queueMicrotask(() => { tapArmed.current = false; });
    }
  }, []);
  // A move started (the live Fitty, or the video when it is the fallback): its line comes `hitMs` after now.
  // null: the move asked for did not start (he was mid-move), so nothing is armed for a later one.
  const speakAfter = useCallback((hitMs: number | null) => {
    if (hitMs === null) { tapArmed.current = false; if (!tapping.current) reactArmed.current = false; return; }
    let moment: VoiceMoment | null = null;
    if (tapArmed.current) { tapArmed.current = false; moment = 'tap'; tapSpoke(); } else if (reactArmed.current && !tapping.current) {
      reactArmed.current = false;
      if (takeMealVoice()) moment = 'meal';
    }
    if (!moment) return;
    const say = moment;
    window.clearTimeout(lineTimer.current);
    lineTimer.current = window.setTimeout(() => {
      // a full-screen win (or the re-entry) is up and says its own line: the card stays quiet under it
      if (isVictoryOpen()) return;
      stopLine.current?.();
      stopLine.current = sayMoment(say, { fallback: false });
    }, hitMs + VOICE_AFTER_HIT_MS);
  }, []);
  const onMove = useCallback((m: Exclude<FittyClip, 'idle'>) => { if (m !== 'rest') speakAfter(moveHitMs(m)); }, [speakAfter]);
  const onLiveMove = useCallback((_: FittyLiveReaction, hitMs: number | null) => speakAfter(hitMs), [speakAfter]);
  // the camera pull-back's ceiling, px from the top of his box, read as each move starts: the top of Home's header in dark
  // mode (12 px under the level bar for a close-up), the top of his black stage in light theme (geom is this render's layout,
  // set below)
  const geom = useRef({ light: false, stageTop: 0 });
  const ceiling = useCallback((closeUp = false): number | null => {
    const sec = card.current;
    const box = sec?.firstElementChild;
    if (!sec || !box) return null;
    const top = box.getBoundingClientRect().top;
    const bar = sec.previousElementSibling?.getBoundingClientRect();
    const underBar = (bar ? bar.bottom : top) + BAR_GAP - top;
    if (geom.current.light) return Math.max(underBar, geom.current.stageTop);
    const header = closeUp ? null : sec.parentElement?.querySelector(':scope > header');
    return header ? header.getBoundingClientRect().top - top : underBar;
  }, []);
  useEffect(() => {
    // his lines are probed and buffered once Home has settled, so a line starts on its frame
    const warm = window.setTimeout(() => { void warmVoiceInTurn(['meal', 'tap'], false, { held: isVictoryOpen }); }, 2500);
    return () => { window.clearTimeout(warm); window.clearTimeout(lineTimer.current); stopLine.current?.(); };
  }, []);
  useEffect(() => {
    if (!talking) return;
    const timer = window.setTimeout(() => { setTalking(false); setMind('awake'); }, 2800);
    return () => window.clearTimeout(timer);
  }, [talking, taps]);
  // What he is doing about you, in words, for a few seconds: bored, asleep, woken. Then the streak or Low Flow line is back.
  const [mind, setMind] = useState<FittyLiveState>('awake');
  const [mindKey, setMindKey] = useState(0);
  const onLiveState = useCallback((s: FittyLiveState) => { setMind(s); setMindKey((n) => n + 1); }, []);
  useEffect(() => {
    if (mind === 'awake') return;
    const timer = window.setTimeout(() => setMind('awake'), IDLE_LINE_MS);
    return () => window.clearTimeout(timer);
  }, [mind, mindKey]);
  const idleLine = talking || mind === 'awake' ? null : mind === 'bored' ? t('Still here when you are.') : mind === 'asleep' ? t('Resting my eyes. Tap to wake me.') : t('There you are! Good to see you.');
  const replies = [t('Ready when you are.'), t('Let’s beat yesterday.'), t('One small win. Go.')];

  // Fitty answers every log (owner, 2026-12-11): a workout or steps win gets his
  // punch, a meal or water his point. Logged from another tab, he reacts the
  // moment Home is on screen again (the dock keeps Home mounted but hidden).
  // The live Fitty (owner, 2026-12-17: "put him on Home") answers with his acted reactions: a workout or steps win his
  // workout one, a streak day his streak one, a new tier his rank one, a meal mission his badge one, a small log (meal,
  // water) the 0.9 s poke. Each reaction keeps the video's clip beside it, for when the video is the fallback.
  const card = useRef<HTMLElement | null>(null);
  type Clip = 'punch' | 'point' | 'rest' | 'power';
  type Pending = { clip: Clip; live: FittyLiveReaction | null };
  const pending = useRef<Pending | null>(null);
  const pendingMeal = useRef(false);
  const [react, setReact] = useState<{ clip: Clip; live: FittyLiveReaction | null; key: number } | null>(null);
  // a reaction that lands while a full-screen win is up waits for it to close (he would act unseen under it)
  const victoryOpen = useVictoryOpen();
  const victoryOpenRef = useRef(victoryOpen);
  victoryOpenRef.current = victoryOpen;
  const playRef = useRef<() => void>(() => {});
  const heldUnderWin = useRef(false);
  useEffect(() => {
    const play = () => {
      const el = card.current;
      if (pending.current && victoryOpenRef.current) heldUnderWin.current = true;
      if (!pending.current || !el || el.getClientRects().length === 0 || document.visibilityState !== 'visible' || victoryOpenRef.current) return;
      const { clip, live } = pending.current;
      pending.current = null;
      // only a meal's nod may carry a meal line (onMove): never a water, wellness or win reaction
      reactArmed.current = pendingMeal.current;
      // a nod held back under a full-screen win: the win said its own line, so the late nod stays quiet
      // (before, the nod played under the win and its line was dropped there by the isVictoryOpen check)
      if (heldUnderWin.current) reactArmed.current = false;
      heldUnderWin.current = false;
      pendingMeal.current = false;
      setReact((r) => ({ clip, live, key: (r?.key ?? 0) + 1 }));
    };
    playRef.current = play;
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<FittyTaskKind>).detail;
      // a new tier powers him up; other big wins land a punch
      pending.current = {
        clip: kind === 'evolve' ? 'power' : kind === 'workout' || kind === 'steps' ? 'punch' : 'point',
        live: kind === 'evolve' ? 'rank' : kind === 'workout' || kind === 'steps' ? 'workout' : kind === 'streak' ? 'streak' : 'badge',
      };
      pendingMeal.current = false;
      play();
    };
    const onLog = (e: Event) => {
      if ((e as CustomEvent<'meal' | null>).detail === 'meal') pendingMeal.current = true;
      pending.current ??= { clip: 'point', live: 'poke' };
      play();
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    window.addEventListener(FITTY_REACT_EVENT, onLog);
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(() => play()) : null;
    if (card.current) io?.observe(card.current);
    document.addEventListener('visibilitychange', play);
    return () => {
      window.removeEventListener(FITTY_VICTORY_EVENT, onWin);
      window.removeEventListener(FITTY_REACT_EVENT, onLog);
      io?.disconnect();
      document.removeEventListener('visibilitychange', play);
    };
  }, []);
  // the full-screen win closed: a reaction waiting under it plays now
  useEffect(() => { if (!victoryOpen) playRef.current(); }, [victoryOpen]);
  // the rig cannot load on this device: the Fitty video takes his place, with every behaviour it had
  const [rigFailed, setRigFailed] = useState(false);
  const onRigFail = useCallback(() => setRigFailed(true), []);
  // Low Flow: once a session, a few seconds after Home shows, he plays his tired
  // rest clip (dim and tired, never dead: CLAUDE.md s5)
  const lowFlow = snapshot.level === 'exhausted' || snapshot.level === 'low';
  useEffect(() => {
    if (!lowFlow) return;
    let done = false;
    try { done = sessionStorage.getItem('ff_fitty_rest') === '1'; } catch { /* private mode */ }
    if (done) return;
    const id = window.setTimeout(() => {
      const el = card.current;
      if (!el || el.getClientRects().length === 0 || document.visibilityState !== 'visible') return;
      try { sessionStorage.setItem('ff_fitty_rest', '1'); } catch { /* fine */ }
      // the live Fitty holds his sleepy pose by itself while the charge is low: 'rest' is the video's clip only
      setReact((r) => ({ clip: 'rest', live: null, key: (r?.key ?? 0) + 1 }));
    }, 3000);
    return () => window.clearTimeout(id);
  }, [lowFlow]);
  const line = talking
    ? replies[(taps - 1) % replies.length]
    : getStreakLine(days) ?? getChargeLine(snapshot.level);
  const base = TIER_MIN_DAYS[tier];
  const pct = next ? Math.min(100, Math.round(((days - base) / (TIER_MIN_DAYS[next.tier] - base)) * 100)) : 100;

  // ── Layout: Fitty is the screen's hero (owner-approved variant A, 2026-12-18: "1A"): no card, full bleed, his figure
  // about 45% of the screen's height (~404 px on a 411 x 903 phone), the streak, his line and the evolve bar under him.
  // His box's empty headroom slides up under the rows above (header, level bar): it takes no taps there (FittyLive's hit
  // area starts at his head), and his jumps are drawn over those rows, never behind them.
  const [vh, setVh] = useState(() => window.innerHeight);
  const [w, setW] = useState(() => document.documentElement.clientWidth);
  useLayoutEffect(() => {
    const el = card.current;
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener('resize', onResize);
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(() => setW(el.clientWidth)) : null;
    // The observer reports the width before the first paint. Reading it here made the phone lay out the whole page in the
    // middle of every return to Home (181 ms of the tap at 4x slowdown, 2027-01-01).
    if (ro && el) ro.observe(el); else if (el) setW(el.clientWidth);
    return () => { window.removeEventListener('resize', onResize); ro?.disconnect(); };
  }, []);
  const boxH = Math.round((vh * HERO_SHARE) / FIG);
  const tuck = Math.round(HEAD * boxH);
  const feet = Math.round(FEET * boxH);
  // on a wide screen (tablet, landscape) his box keeps about his own proportions, centred (a phone is narrower: full width)
  const fw = Math.max(1, Math.min(w, Math.round(boxH * 0.8)));
  const bodyW = boxH * RIG_ASPECT * 0.42;
  // RivePlayer draws at most 2x. Laying the rig out k times bigger and scaling it back down lands its backing store at
  // min(dpr, HOME_RIG_DPR) on the screen. At the full 2.6x (vc47) the hero-size rig and both aura canvases cost Home its
  // frame rate on the OPPO (gfxinfo: 82% janky frames, p50 61 ms), so it is capped at HOME_RIG_DPR (k = 1 there).
  const k = Math.max(1, Math.min(window.devicePixelRatio || 1, HOME_RIG_DPR) / 2);
  // light theme: the rig draws on its own black (CLAUDE.md s5), so his headroom is cut off there: the black stage is fitted
  // to him (REST_ROOM over his head, SOLE_ROOM under his soles), and his bigger moves stay inside it through the camera
  // pull-back (ceiling). In dark mode Home is pure black and he moves over the rows above, unclipped, under the same ceiling.
  const light = theme === 'light';
  const restRoom = Math.round(REST_ROOM * boxH);
  const room = light ? restRoom : 0;
  const soleCut = light ? Math.max(0, feet - Math.round(SOLE_ROOM * boxH)) : 0;
  const clip = light ? `inset(${tuck - room}px 0 ${soleCut}px 0 round 10px)` : undefined;
  geom.current = { light, stageTop: tuck - room };
  const videoSide = Math.min(fw, boxH - tuck);

  return (
    <section
      ref={card}
      data-testid="fitty-home-card"
      data-tier={tier}
      data-charge={snapshot.level}
      data-variant="hero"
      className={`relative flow-root -mx-4 ${className}`}
    >
      {/* the box takes no taps itself (its headroom lies over the rows above); his hit area and the video take them. The section
          is a flow root, so this negative margin does not collapse through it (the section's own box would then cover the header) */}
      <div style={{ position: 'relative', marginTop: room - tuck, height: boxH, clipPath: clip, pointerEvents: 'none' }}>
        <div style={{ width: fw, margin: '0 auto' }}>
          {/* Live touches around him, never on him (owner, 2026-12-17): a tap ripple, a brighten when you come
              back, sleepy when left alone, sparks on a log. The live Fitty draws the particles itself (FittyAura: the motes
              and the log/win sparks), so the touches keep only their own motes and sparks for the video fallback. */}
          <FittyHomeTouches tier={tier} lowFlow={lowFlow} burstKey={react && react.clip !== 'rest' ? react.key : 0} w={fw} h={boxH} bodyW={bodyW} hitTop={tuck} particles={rigFailed}>
            {rigFailed
              ? (
                // the video is a square bust clip: as wide as the box, on its floor, never under the rows above
                <div style={{ position: 'absolute', bottom: 0, left: (fw - videoSide) / 2, width: videoSide, height: videoSide, pointerEvents: 'auto' }}>
                  <FittyVideo charge={snapshot.level} tier={tier} theme={theme} onTap={onTap} onMove={onMove} react={react?.clip ?? null} reactKey={react?.key ?? 0} className="w-full h-full" />
                </div>
              )
              : (
                <div data-sharp={k.toFixed(3)} style={{ position: 'absolute', left: 0, top: 0, width: fw * k, height: boxH * k, transform: k === 1 ? undefined : `scale(${1 / k})`, transformOrigin: '0 0' }}>
                  <FittyLive charge={snapshot.level} tier={tier} theme={theme} onTap={onTap} onMove={onLiveMove} onFail={onRigFail} paused={victoryOpen}
                    react={react?.live ?? null} reactKey={react?.key ?? 0} hitTop={tuck * k} ceiling={ceiling} onState={onLiveState} className="w-full h-full" />
                </div>
              )}
          </FittyHomeTouches>
        </div>
      </div>
      {/* dark: the rows tuck up under his soles (black on black); light: they start under his black stage, never under it */}
      <div className="px-4" style={{ marginTop: light ? -soleCut + 8 : -feet + 8 }}>
        {/* over his box: his close-up fades to black at the box's bottom edge and cut the top off the number as he zoomed back out; his feet stay tappable through it */}
        <div className="relative pointer-events-none mb-3 flex items-center gap-2" data-testid="fitty-flame">
          {/* The flame flickers; a new streak day pops it and the number (motion board). */}
          {/* Lit when today has a finished mission; the colour is always the existing flame colour. */}
          <div className="flex items-center gap-1.5">
            <motion.span key={`f${days}-${lit ? 1 : 0}-${perfectDay ? 1 : 0}`} className="inline-flex" data-lit={lit ? '1' : '0'}
              initial={(popDay || ignite) && !still ? { scale: 0.8 } : false}
              animate={{ scale: 1, opacity: lit ? 1 : 0.45 }}
              transition={{ ...SPRING, stiffness: 520, damping: 14 }}>
              <Flame size={perfectDay ? 30 : 26} aria-hidden="true" className={lit ? 'ff-flicker' : undefined} style={{ color: flame }} fill="currentColor" />
            </motion.span>
            {perfectDay && (
              <motion.span data-testid="super-streak" className="text-xs font-extrabold uppercase tracking-wider" style={{ color: flame }}
                initial={still ? false : { scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING}>
                {t('Super')}
              </motion.span>
            )}
            <motion.span key={`d${days}`} className="font-display text-[40px] font-bold tabular-nums leading-none" style={{ color: flame }}
              initial={popDay ? { y: 8, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }} transition={SPRING}>{days}</motion.span>
          </div>
          <span className="text-[13px] text-text-dim">{t('day streak')}</span>
        </div>
        {/* the live region keeps the streak or Low Flow line (or his reply); an idle line lies over it for a moment (one grid cell: a line that wraps makes room) and is never read out */}
        <div className="grid text-[15px] font-semibold text-white leading-snug">
          <p aria-live="polite" style={{ gridArea: '1 / 1', opacity: idleLine ? 0 : 1 }}>{line}</p>
          {idleLine && <p aria-hidden="true" data-testid="fitty-idle-line" style={{ gridArea: '1 / 1' }}>{idleLine}</p>}
        </div>
        <div className="mt-3 h-1.5 rounded-full bg-white/[0.08] overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%`, backgroundColor: accent, transition: 'width 400ms ease-out' }} className="h-full rounded-full" />
        </div>
        <p className="mt-2 text-xs text-text-dim">
          {!next ? t('Fitty is fully evolved') : next.daysLeft === 1 ? t('1 day to evolve') : t('{n} days to evolve', { n: next.daysLeft })}
        </p>
      </div>
    </section>
  );
});
