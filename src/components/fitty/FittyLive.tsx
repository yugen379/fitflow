import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { FittyLensFilter, FittyRigStill, rigLook } from './FittyRigLook';
import { sayMoment, warmVoice, type VoiceFallback, type VoiceMoment } from './voice/voicePlayer';
import { isVictoryOpen, useIntroOpen } from './fittyVictory';
import type { FittyChargeLevel } from './fittyCharge';
import { TIER_VISUALS, type FittyTier } from './fittyTier';
import { FittyAura, type AuraHandle } from './FittyAura';
import {
  HAPPY_MS, HOME_TAU_MS, IDLE_DOZE_MS, LOOK_CAP_X, LOOK_CAP_Y, SCROLL_HOME_TAU_MS, SCROLL_STOP_MS, TAP_HOLD_MS, TAP_TAU_MS,
  TIRED_LOOK_Y, WAKE_HOP_MS, WAKE_LOOK_Y, awayDepth, lookToward, pokeLeadMs, scrollGlance, sleepAura, sleepLookY, type AwayDepth,
} from './fittyLook';
import { LIVE_PEAKS, TIER_INDEX, VOICE_AT, pickVersion, planBeats, starMs, x3Key } from './liveBeats';
import { cancelPending, ctxAtPerf, playHitAt, wakeAudio, warmLiveSfx } from './liveSfx';

/**
 * Live Fitty on Home (owner-approved demo D, 2026-12-16: "put it in the app"). The rig (fitty_live.riv) plays his acting:
 *  - a reaction for each kind of win, one of two versions at random (react-<name> / react-<name>2), with sound effects on
 *    his moves (each version's own beats, liveBeats.ts, scheduled on the audio clock: liveSfx.ts) and a voice line at the
 *    end; workout and badge stay full body, streak / chest / rank push in once
 *  - a 0.9 s happy wiggle (react-poke) when tapped or on a small log (CLAUDE.md s5: small logs get a micro-reaction): the
 *    pop on the touch, then a servo click and a thud on his moves, and happy eyes for 0.7 s; it starts ON the touch
 *  - a tap anywhere: he turns to it (a ~200 ms spring, capped so his head never tilts far), holds 1.2 s, looks home;
 *    the pointer moving near him: he follows it; a scroll: a small glance with the page
 *  - left alone 45 s he dozes; back after 10 min / 1 h / 1 day away he is dozing / asleep / deep asleep (half lids, head
 *    drooping, a slow breath, the aura dimmed, a soft doze sound); a touch or coming back wakes him (eyes wide, a chirp,
 *    a hop, happy), with his comeback line after a deep sleep
 *  - Low Flow (charge low or exhausted): the sleepy pose, head down; never dead (CLAUDE.md s5)
 *  - the sparkle aura (FittyAura, owner-approved 2026-12-17) around him in his tier colour, with a burst on each reaction
 * Reduced motion shows the still (FittyRigStill); a rig that cannot load calls onFail (Home then shows the Fitty video).
 * Sound follows the app's one sound switch and the Fitty SFX switch (Settings > Sounds).
 * Owner approval of the live touches and the sound: 2026-12-18 (item 4).
 */
export type FittyLiveReaction = 'workout' | 'streak' | 'badge' | 'chest' | 'rank' | 'poke';

// The voice line at the end: a random recorded line of the moment (voice/voicePlayer), never the same twice in a row.
// Until the owner's recordings exist each falls back to the clip it always played (goodjob / champ).
const VOICE: Record<Exclude<FittyLiveReaction, 'poke'>, [VoiceMoment, VoiceFallback]> = {
  workout: ['workout', 'goodjob'], streak: ['streak', 'goodjob'], badge: ['levelup', 'goodjob'], chest: ['chest', 'champ'], rank: ['levelup', 'champ'],
};
// rig moods (the Eyes layer): 0 his own, 2 happy, 3 wide, 7 half lids (sleepy)
const REACT_MS = 5300, POKE_MS = 950, MOOD_HAPPY = 2, MOOD_SLEEPY = 7, MOOD_WIDE = 3;
/** The poke's hit: frame 12 of its 54 at 60 fps (rive/fitty_rig/acting/poke.src: the eyes flare at f10, the hop peaks f12-17). */
export const POKE_HIT_MS = 200;
/** A reaction's first beat, the star: the card's voice timing (onMove) keeps this; the aura bursts on each version's own star. */
const BURST_AT_MS = 450;
/** The camera pull-back: his soles' height in his box (FittyHomeCard FEET), the point the zoom keeps in place; the ease out
 *  and back (CLAUDE.md s3: 200-300 ms ease-out); and px of room kept under the ceiling for the per-frame sampling. */
// CAMERA_SPARE: two measurements of the same move differ by up to 0.007 of the box (about 5 px on a 707 px box), and 4 px
// let workout3 overshoot light theme's stage by 0.1 px at 411 x 903 (proof:homehero), so 8.
const CAMERA_ANCHOR = 1 - 0.037, CAMERA_IN_MS = 250, CAMERA_OUT_MS = 300, CAMERA_SPARE = 8;
/** Home never gives up on a slow rig (0 = no timeout): Home stays mounted all session, so a slow cold start (runtime + wasm
 *  on a busy phone) must not leave the video up for good. His still stands in while it loads; only a real load failure
 *  (a missing or broken file, a runtime error) falls back to the Fitty video. */
const HOME_RIG_WAIT_MS = 0;
/** When the app was last seen (ms epoch), so a cold start after a day away opens with him asleep. */
const SEEN_KEY = 'ff_fitty_seen';
const readSeen = (): number => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
const writeSeen = (): void => { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* private mode */ } };
// The sparkle aura is FittyAura (owner-approved 2026-12-17). The old CSS motes and floor glow that sat here are gone:
// s5 forbids a floor glow under Fitty, and two mote layers would double up.

export interface FittyLiveProps {
  tier: FittyTier;
  charge: FittyChargeLevel;
  theme: 'dark' | 'light';
  /** A reaction to play; a new `reactKey` plays it again. */
  react?: FittyLiveReaction | null;
  reactKey?: number;
  /** Tapped (the card answers with a line and a haptic). */
  onTap?: () => void;
  /** A move asked for: `hitMs` is when its hit lands from now (the card times its voice lines on it), or null when
   *  the move did not start (he was mid-move), so the card drops the line it had armed. Called in the same click. */
  onMove?: (what: FittyLiveReaction, hitMs: number | null) => void;
  /** The rig cannot load: the card shows its fallback (the Fitty video). Never called for reduced motion. */
  onFail?: () => void;
  /** Stop the aura (a full-screen win covers Home). */
  paused?: boolean;
  /** Only the box below its top `hitTop` px takes taps (Home's hero: that headroom lies over the header and the level
   *  bar, which keep their taps). Unset: the whole box. */
  hitTop?: number;
  /** The camera pull-back (Home): px from the top of his box that no move may reach above (under the level bar). Read as
   *  each move starts; null or unset: no pull-back. */
  ceiling?: () => number | null;
  className?: string;
}

type Depth = 'awake' | AwayDepth;

/** Home's hero, measured on the OPPO (gfxinfo, 2026-12-18, rig at 2x): every composited layer over the animating rig costs
 *  frame time by its area, and a rounded overflow clip over the stacked canvases costs about 9 points of janky frames
 *  (21.8% rounded vs 12.7% square). So his box clips square (dark: black on black, the corner is invisible; light: the
 *  stage's own clip-path rounds it) and the aura canvases cover only his lower half (from AURA_TOP of the box, where his
 *  motes, orbit ring and bursts live): 8.3% janky. */
const AURA_TOP = 0.5;

export const FittyLive: React.FC<FittyLiveProps> = ({ tier, charge, theme, react = null, reactKey = 0, onTap, onMove, onFail, paused = false, hitTop, ceiling, className = '' }) => {
  const reduced = !!useReducedMotion();
  const art = useRiveArt(false, false);
  const look = rigLook(tier);
  const rig = useRef<RiveAssetHandle | null>(null);
  const aura = useRef<AuraHandle | null>(null);
  const moved = useRef(onMove);
  moved.current = onMove;
  const failed = useRef(onFail);
  failed.current = onFail;
  const ceilingRef = useRef(ceiling);
  ceilingRef.current = ceiling;
  useEffect(() => { if (art.mode === 'fallback' && !reduced) failed.current?.(); }, [art.mode, reduced]);
  const intro = useIntroOpen();
  const introRef = useRef(intro);
  introRef.current = intro;
  const box = useRef<HTMLButtonElement | null>(null);
  const busyUntil = useRef(0);
  const bigUntil = useRef(0);
  const depth = useRef<Depth>('awake');
  const [sleepDim, setSleepDim] = useState(1);
  const lastTouch = useRef(Date.now());
  const timers = useRef<number[]>([]);
  const stopVoice = useRef<(() => void) | null>(null);
  const tired = charge === 'low' || charge === 'exhausted';
  const tiredRef = useRef(tired);
  tiredRef.current = tired;
  // `tier`: the rig's third versions (react-<r>3) pick their streak-tier timeline by it (a rig without it ignores it)
  const tierN = TIER_INDEX[tier] ?? 0;
  const tierRef = useRef(tierN);
  tierRef.current = tierN;
  const numbers = useMemo(() => ({ lens: look.keyed ? 1 : 0, ribbon: 0, mood: 0, lookX: 0, lookY: 0, tier: tierN }), [look.keyed, tierN]);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  const clear = () => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; stopVoice.current?.(); stopVoice.current = null; };
  const onScreen = () => { const el = box.current; return !!el && el.getClientRects().length > 0 && document.visibilityState === 'visible'; };
  // the look on screen as data-look="x,y" (proof:look reads it; set on the element, so it costs no render)
  const setLook = (x: number, y: number) => {
    rig.current?.setNumber('lookX', x); rig.current?.setNumber('lookY', y);
    if (box.current) box.current.dataset.look = `${x.toFixed(3)},${y.toFixed(3)}`;
  };
  const setMood = (m: number) => rig.current?.setNumber('mood', m);
  const showDepth = (d: Depth) => { depth.current = d; if (box.current) box.current.dataset.depth = d; };

  // ── his gaze: a target the eyes and head spring to (never set in one frame: that read as a pop). The loop runs only
  // while the look is still moving, a hold is on, or he breathes asleep on screen: Home stays mounted all session. ──
  const gaze = useRef({ x: 0, y: 0, tx: 0, ty: 0, sx: 0, sy: 0, tau: HOME_TAU_MS, hold: 0 });
  const raf = useRef(0);
  const homeY = (now: number): number => (depth.current !== 'awake' ? sleepLookY(depth.current, now) : tiredRef.current ? TIRED_LOOK_Y : 0);
  const step = useRef<(now: number) => void>(() => {});
  const lastStep = useRef(0);
  step.current = (now: number) => {
    raf.current = 0;
    const G = gaze.current;
    const dt = Math.min(64, Math.max(0, now - (lastStep.current || now - 16)));
    lastStep.current = now;
    let tx = 0, ty = homeY(now);
    if (depth.current === 'awake' && now < bigUntil.current) { /* a big reaction acts his head itself: home */ } else if (depth.current === 'awake' && now < G.hold) { tx = G.tx; ty = G.ty; } else if (depth.current === 'awake') { tx = G.sx; ty += G.sy; }
    const k = 1 - Math.exp(-dt / G.tau);
    const nx = G.x + (tx - G.x) * k, ny = G.y + (ty - G.y) * k;
    if (Math.abs(nx - G.x) > 0.0005 || Math.abs(ny - G.y) > 0.0005) setLook(nx, ny);
    G.x = nx; G.y = ny;
    if (now > G.hold && Math.abs(G.sx) + Math.abs(G.sy) < 0.01) G.tau = depth.current === 'awake' ? HOME_TAU_MS : 600;
    const breathing = depth.current === 'sleep' || depth.current === 'deep';
    const moving = Math.abs(tx - G.x) + Math.abs(ty - G.y) > 0.002;
    if ((moving || now < G.hold || (breathing && onScreen())) && !reduced) raf.current = requestAnimationFrame((t) => step.current(t));
    else lastStep.current = 0;
  };
  const kick = () => { if (!raf.current && !reduced) raf.current = requestAnimationFrame((t) => step.current(t)); };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  /** Turn to a point on screen and hold it. */
  const lookAt = (clientX: number, clientY: number, holdMs = TAP_HOLD_MS) => {
    const el = box.current;
    if (!el) return;
    const { x, y } = lookToward(clientX, clientY, el.getBoundingClientRect(), LOOK_CAP_X, LOOK_CAP_Y);
    const G = gaze.current;
    G.tx = x; G.ty = y; G.tau = TAP_TAU_MS; G.hold = performance.now() + holdMs;
    kick();
  };

  // Low Flow rests in the sleepy pose, head down; otherwise his own eyes (mood 0)
  const rest = useCallback(() => {
    if (depth.current !== 'awake') return;
    setMood(tiredRef.current ? MOOD_SLEEPY : 0);
    kick();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (depth.current === 'awake' && Date.now() > busyUntil.current) rest(); }, [rest, tired]);

  // The move on screen, as data-clip on his button ('idle' between moves), the same attribute the video Fitty carries:
  // the frame a move starts, for the voice-wire proof. Set on the element, so it costs no render.
  const moveEnd = useRef(0);
  const showMove = (what: FittyLiveReaction, ms: number) => {
    const el = box.current;
    if (!el) return;
    el.dataset.clip = what;
    window.clearTimeout(moveEnd.current);
    moveEnd.current = window.setTimeout(() => { if (box.current) box.current.dataset.clip = 'idle'; }, ms);
  };
  useEffect(() => () => window.clearTimeout(moveEnd.current), []);

  // ── the camera pull-back (lead, 2026-12-18: he must stay fully on screen): a move whose measured peak (LIVE_PEAKS) would
  // reach above the ceiling zooms the rig and the aura out about his soles, so that peak lands CAMERA_SPARE px under it;
  // eased out over CAMERA_IN_MS, held for the move, eased back over CAMERA_OUT_MS. The rig's layout bounds change, never the
  // canvas's size or a CSS transform (a scaled composited canvas cost Home ~40 points of janky frames on the OPPO). ──
  const cam = useRef(1);
  const camRaf = useRef(0);
  const camBack = useRef(0);
  const camera = (to: number, ms: number) => {
    cancelAnimationFrame(camRaf.current);
    const from = cam.current, t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const s = from + (to - from) * (1 - (1 - p) ** 3);
      cam.current = s;
      rig.current?.zoom?.(s, CAMERA_ANCHOR);
      aura.current?.zoom(s, CAMERA_ANCHOR);
      if (box.current) box.current.dataset.camera = s.toFixed(3);
      camRaf.current = p < 1 ? requestAnimationFrame(step) : 0;
    };
    camRaf.current = requestAnimationFrame(step);
  };
  const pullBack = (key: string, ms: number) => {
    const el = box.current;
    const c = ceilingRef.current?.();
    const peak = LIVE_PEAKS[key];
    if (!el || c == null || peak == null) return;
    const H = el.getBoundingClientRect().height;
    const sole = CAMERA_ANCHOR * H;
    const s = Math.min(1, (sole - c - CAMERA_SPARE) / (sole - peak * H));
    window.clearTimeout(camBack.current);
    if (s >= 0.999 && cam.current >= 0.999) return;
    camera(Math.max(0.4, Math.min(1, s)), CAMERA_IN_MS);
    camBack.current = window.setTimeout(() => camera(1, CAMERA_OUT_MS), ms);
  };
  useEffect(() => () => { cancelAnimationFrame(camRaf.current); window.clearTimeout(camBack.current); }, []);

  /** The sound beats of `trigger`, on the audio clock, from the frame the rig takes it on (the next animation frame). */
  const scheduleBeats = (trigger: string, withStar: boolean) => {
    requestAnimationFrame((anchor) => {
      for (const hit of planBeats(trigger)) {
        const at = ctxAtPerf(anchor + hit.ms);
        if (at != null) playHitAt(hit.sound, at, hit.level);
      }
      const star = withStar ? starMs(trigger) : null;
      if (star != null) later(Math.max(0, anchor + star - performance.now()), () => aura.current?.burst());
    });
  };

  /** The poke, now. `wide`: he is waking (his surprised eyes stay, then happy). */
  const poke = (tapped: boolean, wide = false): boolean => {
    if (!rig.current || Date.now() < busyUntil.current) return false;
    rig.current.fire('react-poke');
    pullBack('react-poke', POKE_MS);
    showMove('poke', POKE_MS);
    busyUntil.current = Date.now() + POKE_MS;
    playHitAt('pop', null); // the touch's own sound: instant feedback, on the touch
    scheduleBeats('react-poke', false);
    if (!tapped) aura.current?.burst({ small: true });
    if (!wide) { setMood(MOOD_HAPPY); later(HAPPY_MS, rest); }
    return true;
  };

  const goAway = (d: AwayDepth) => {
    if (reduced || Date.now() < busyUntil.current || depth.current === d) return;
    showDepth(d);
    gaze.current.hold = 0; gaze.current.tau = 600;
    setMood(MOOD_SLEEPY);
    setSleepDim(sleepAura(d));
    if (onScreen()) playHitAt('doze', null, d === 'doze' ? 0.7 : 1);
    kick();
  };
  /** Wakes him (true if he was asleep). `pokeNow`: the touch was ON him, so his hop starts on it. */
  const wake = (pokeNow: boolean): boolean => {
    if (depth.current === 'awake') return false;
    const was = depth.current;
    showDepth('awake');
    lastTouch.current = Date.now();
    clear();
    // 1. surprise: eyes wide, head snaps up to you, a chirp on the snap
    setMood(MOOD_WIDE);
    const G = gaze.current;
    G.tx = 0; G.ty = WAKE_LOOK_Y; G.tau = 60; G.hold = performance.now() + 420;
    kick();
    setSleepDim(1);
    const at = ctxAtPerf(performance.now() + 90);
    playHitAt('chirp', at);
    // 2. the happy hop (react-poke, with its hop and landing sounds), then happy eyes, then his own eyes again
    const lead = pokeLeadMs(pokeNow, true);
    busyUntil.current = 0;
    if (lead === 0) { if (poke(true, true)) moved.current?.('poke', POKE_HIT_MS); else moved.current?.('poke', null); } else later(lead, () => { busyUntil.current = 0; poke(true, true); aura.current?.burst({ small: true }); });
    later(HAPPY_MS, () => setMood(MOOD_HAPPY));
    later(was === 'deep' ? 2000 : 1500, rest);
    // his comeback line after a deep sleep, never under the intro or a full-screen win (one voice at a time)
    if (was === 'deep' && !introRef.current && !isVictoryOpen()) stopVoice.current = sayMoment('comeback', { delayMs: 1100, fallback: false });
    return true;
  };

  // `tapped`: a poke from a finger (the card shows its own tap ripple, no sparks); a poke from a log gets a small burst
  const play = useCallback((what: FittyLiveReaction, tapped = false) => {
    if (reduced || !rig.current) { moved.current?.(what, null); return; }
    lastTouch.current = Date.now();
    if (what === 'poke') {
      // asleep: a tap on him wakes him with the poke on the touch (wake reports the move); a log wakes him, hop after his surprise
      if (depth.current !== 'awake') { wake(tapped); if (!tapped) moved.current?.(what, WAKE_HOP_MS + POKE_HIT_MS); return; }
      const lead = pokeLeadMs(tapped, false);
      if (!poke(tapped)) { moved.current?.(what, null); return; }
      moved.current?.(what, lead + POKE_HIT_MS);
      return;
    }
    // a big win wakes him at once (no surprise beat: the reaction itself is the answer)
    if (depth.current !== 'awake') { showDepth('awake'); setSleepDim(1); }
    clear(); cancelPending();
    setMood(0);
    const G = gaze.current;
    G.hold = 0; G.sx = 0; G.sy = 0; G.tau = HOME_TAU_MS;
    // one of three versions at random; the third one plays at his streak tier (number `tier`, set before the trigger). A rig
    // without the third versions (fire returns false: no such trigger) plays version 1 or 2 instead.
    const v = pickVersion(Math.random());
    let trigger = `react-${what}${v}`;
    let beats = trigger;
    if (v === '3') {
      rig.current.setNumber('tier', tierRef.current);
      beats = x3Key(what, tierRef.current);
      if (!rig.current.fire(trigger)) { trigger = `react-${what}${Math.random() < 0.5 ? '2' : ''}`; beats = trigger; rig.current.fire(trigger); }
    } else rig.current.fire(trigger);
    if (box.current) box.current.dataset.version = beats;
    pullBack(beats, REACT_MS);
    showMove(what, REACT_MS);
    busyUntil.current = Date.now() + REACT_MS;
    bigUntil.current = performance.now() + REACT_MS;
    kick();
    if (!isVictoryOpen()) {   // a full-screen win is talking: the card stays quiet under it
      scheduleBeats(beats, true);
      const [moment, fallback] = VOICE[what];
      stopVoice.current = sayMoment(moment, { delayMs: VOICE_AT * 1000, fallback });
    } else {
      const star = starMs(beats);
      if (star != null) later(star, () => aura.current?.burst());
    }
    moved.current?.(what, BURST_AT_MS);
    later(REACT_MS, rest);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, rest]);

  // each reactKey plays once: `play` changes when his charge does, and must not replay the last reaction then
  const playedKey = useRef(0);
  useEffect(() => {
    if (!react || reactKey === playedKey.current) return;
    playedKey.current = reactKey;
    play(react);
  }, [react, reactKey, play]);
  useEffect(() => () => clear(), []);
  // Probe and preload his lines once Home has settled, so a reaction's line starts on its frame. The sound files are
  // decoded on mount (an idle moment), so the first reaction's beats are never silent.
  useEffect(() => {
    const id = window.setTimeout(() => { void warmVoice(['workout', 'streak', 'levelup', 'chest', 'comeback']); }, 2500); // also preloads goodjob + champ
    const ric = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const sid = ric ? ric(warmLiveSfx, { timeout: 1500 }) : window.setTimeout(warmLiveSfx, 300);
    return () => { window.clearTimeout(id); if (!ric) window.clearTimeout(sid); };
  }, []);

  // Touches anywhere: the first one lets the audio engine run; one while he sleeps wakes him; otherwise he turns to it.
  // A touch on him is his own tap (onClick): his poke starts on it. The pointer moving: he follows it.
  useEffect(() => {
    if (reduced) return undefined;
    const down = (e: PointerEvent) => {
      wakeAudio();
      lastTouch.current = Date.now();
      if (!onScreen()) return;
      const onHim = !!box.current && e.target instanceof Node && box.current.contains(e.target);
      if (depth.current !== 'awake') { if (!onHim) wake(false); return; }
      if (performance.now() < bigUntil.current) return; // a big reaction acts his head itself
      lookAt(e.clientX, e.clientY);
    };
    const move = (e: PointerEvent) => {
      lastTouch.current = Date.now();
      if (e.buttons && e.pointerType === 'touch') return; // a finger dragging is a scroll: the scroll glance answers it
      if (depth.current !== 'awake' || performance.now() < bigUntil.current || !onScreen()) return;
      lookAt(e.clientX, e.clientY, 1500);
    };
    window.addEventListener('pointerdown', down, { passive: true, capture: true });
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointerdown', down, { capture: true }); window.removeEventListener('pointermove', move); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // A scroll: his eyes go a little with the page (it moves up: he glances up), home again ~0.6 s after it stops.
  useEffect(() => {
    if (reduced) return undefined;
    let lastY = window.scrollY, lastT = performance.now(), v = 0, stopT = 0;
    const onScroll = () => {
      lastTouch.current = Date.now();
      const now = performance.now(), dy = window.scrollY - lastY, dt = Math.max(8, now - lastT);
      lastY = window.scrollY; lastT = now;
      if (depth.current !== 'awake' || now < bigUntil.current || !onScreen()) return;
      v = v * 0.6 + (dy / dt) * 0.4; // px/ms, smoothed
      const G = gaze.current, g = scrollGlance(v);
      G.hold = 0; // the finger that started this swipe was not a tap: the scroll wins over its glance
      G.sx = g.x; G.sy = g.y; G.tau = 90;
      kick();
      window.clearTimeout(stopT);
      stopT = window.setTimeout(() => { G.sx = 0; G.sy = 0; G.tau = SCROLL_HOME_TAU_MS; v = 0; kick(); }, SCROLL_STOP_MS);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); window.clearTimeout(stopT); };
  }, [reduced]);

  // Left alone on screen he dozes; back after a long time away (or opened again after one) he is asleep, then wakes.
  const wakeSoon = (tries = 0) => {
    later(tries ? 600 : 1400, () => {
      if (depth.current === 'awake') return;
      // not under the intro or a full-screen win (their own voice and moment): wait for them, up to ~20 s
      if (introRef.current || isVictoryOpen() || !onScreen()) { if (tries < 30) wakeSoon(tries + 1); return; }
      wake(false);
    });
  };
  const awayOnOpen = useRef<AwayDepth | null>(null);
  useEffect(() => {
    if (reduced) return undefined;
    awayOnOpen.current = awayDepth(Date.now() - (readSeen() || Date.now()));
    writeSeen();
    const id = window.setInterval(() => {
      if (depth.current === 'awake' && onScreen() && Date.now() - lastTouch.current > IDLE_DOZE_MS) goAway('doze');
    }, 2000);
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); writeSeen(); return; }
      writeSeen();
      const d = hiddenAt ? awayDepth(Date.now() - hiddenAt) : null;
      hiddenAt = 0;
      if (d) { goAway(d); lastTouch.current = Date.now(); wakeSoon(); }
    };
    const onHide = () => writeSeen();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  /** The rig is up: a cold start after a long time away opens with him asleep, and he wakes. */
  const onRigPlaying = () => {
    rest();
    const d = awayOnOpen.current;
    awayOnOpen.current = null;
    if (d) { goAway(d); wakeSoon(); }
  };

  const tap = () => { onTap?.(); play('poke', true); };
  const dim = (charge === 'exhausted' ? 0.7 : charge === 'low' ? 0.85 : 1) * sleepDim;
  const still = <FittyRigStill tier={tier} testId="fitty-live-still" />;
  return (
    <button ref={box} type="button" onClick={tap} aria-label={t('Tap Fitty')} data-testid="fitty-live" data-tier={tier} data-charge={charge} data-clip="idle" data-depth="awake"
      className={`relative block overflow-hidden p-0 border-0 ${className}`}
      style={{ background: theme === 'dark' ? 'transparent' : '#000000', cursor: 'pointer', pointerEvents: hitTop != null ? 'none' : undefined }}>
      {/* his hit area when the top of the box is headroom over other rows (a click on it is the button's click) */}
      {hitTop != null && <span aria-hidden="true" data-hit="fitty" style={{ position: 'absolute', left: 0, right: 0, top: hitTop, bottom: 0, pointerEvents: 'auto' }} />}
      {/* the sparkle aura around him (back canvas, the rig, front canvas), in his streak-tier colour; dimmer while he is tired or asleep */}
      <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} strength={dim} paused={paused} top={AURA_TOP} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
        <div className="pointer-events-none absolute inset-0" style={{ opacity: dim, transition: 'opacity 600ms ease-out' }}>
          {reduced || art.mode === 'fallback' ? still : (
            <>
              {look.keyed && <FittyLensFilter tier={tier} />}
              {/* while the rig loads, his still stands where he will (never an empty box: CLAUDE.md s5) */}
              <RiveAsset ref={rig} name="fitty_live" fallback={still} placeholder={still} {...art.props} timeoutMs={HOME_RIG_WAIT_MS} alignBottom numbers={numbers}
                onPlaying={() => { art.props.onPlaying?.(); onRigPlaying(); }}
                className="pointer-events-none absolute left-1/2"
                style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
            </>
          )}
        </div>
      </FittyAura>
    </button>
  );
};
