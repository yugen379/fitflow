import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SCROLL_TAIL_MS, isScrolling } from '../../lib/scrolling';
import { useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { riveThreadOnly } from './celebrate/rive/WorkerPlayer';
import { FittyLensFilter, FittyStandStill, rigLook } from './FittyRigLook';
import { sayMoment, warmVoiceInTurn, type VoiceFallback, type VoiceMoment } from './voice/voicePlayer';
import { isVictoryOpen, useIntroOpen } from './fittyVictory';
import type { FittyChargeLevel } from './fittyCharge';
import { TIER_VISUALS, type FittyTier } from './fittyTier';
import { FittyAura, type AuraHandle } from './FittyAura';
import { AWAY_AFTER_MS } from './FittyHomeTouches';
import {
  BORED_MS, FAST_CAMERA_IN_MS, FLEX_MS, FOLD_AT_S, FOLD_RATE, GREET_AGAIN_MS, HEAD_AT, HOME_TAU_MS, LOOK_CAP_X, LOOK_CAP_Y, LOOK_UP, NAP_CAP_Y, NAP_TICK_MS,
  SCROLL_HOLD_MS, SCROLL_HOME_TAU_MS, ScrollSteps, Squash, TAP_HOLD_MS, TAP_TAU_MS, TIRED_LOOK_Y, WAKE_FOLDED_MS, WAKE_HIT_MS, WAKE_MS, WAKE_RATE, WAKE_TAIL_AT_MS, WAKE_TAIL_RATE,
  awayDepth, coverOpen, lookAtFinger, sleepAura, sleepLookY, textFocused, type AwayDepth,
} from './fittyLook';
import { LIVE_CLOSEUPS, LIVE_PEAKS, MoveBag, TIER_INDEX, pickVersion, planBeats, starMs, voiceMs, voiceRoomMs, x3Key } from './liveBeats';
import { cancelPending, ctxAtPerf, playHitAt, wakeAudio, warmLiveSfx } from './liveSfx';

/**
 * Live Fitty on Home (owner-approved demo D, 2026-12-16: "put it in the app"). The rig (fitty_live.riv) plays his acting:
 *  - a reaction for each kind of win, one of two versions at random (react-<name> / react-<name>2), with sound effects on
 *    his moves (each version's own beats, liveBeats.ts, scheduled on the audio clock: liveSfx.ts) and a voice line at the
 *    end; workout and badge stay full body, streak / chest / rank push in once
 *  - tapped, or on a small log (CLAUDE.md s5: small logs get a micro-reaction): he dips on the touch, then throws both arms up
 *    (rig `hype`, 1 s) with happy eyes; the pop on the touch, a servo click and a thud on his moves. Mid-move a tap does nothing
 *  - a tap anywhere: he turns to it (a ~200 ms spring, capped so his head never tilts far) with a small dip, holds 1.2 s, looks
 *    home; the pointer moving near him: he follows it; a scroll: he looks the way the page goes; scrolled back to him, he greets you
 *  - left alone 15 s he is bored (half lids, looks about); 28 s: asleep on his feet (hands folded, head hanging, breathing); back
 *    after 10 min / 1 h / 1 day away he is asleep too. A touch or coming back wakes him: head up, eyes wide, a chirp, his hands
 *    open to you; with his comeback line after a deep sleep. Under a sheet, a celebration or while you type he does none of this
 *  - Low Flow (charge low or exhausted): the sleepy pose, head down; never dead (CLAUDE.md s5)
 *  - the sparkle aura (FittyAura, owner-approved 2026-12-17) around him in his tier colour, with a burst on each reaction
 * Reduced motion shows the still (FittyStandStill); a rig that cannot load calls onFail (Home then shows the Fitty video; on iPhone the still stays).
 * Sound follows the app's one sound switch and the Fitty SFX switch (Settings > Sounds).
 * Owner approval of the live touches and the sound: 2026-12-18 (item 4).
 */
export type FittyLiveReaction = 'workout' | 'streak' | 'badge' | 'chest' | 'rank' | 'poke';

// The voice line at the end: a random recorded line of the moment (voice/voicePlayer), never the same twice in a row.
// Until the owner's recordings exist each falls back to the clip it always played (goodjob / champ).
const VOICE: Record<Exclude<FittyLiveReaction, 'poke'>, [VoiceMoment, VoiceFallback]> = {
  workout: ['workout', 'goodjob'], streak: ['streak', 'goodjob'], badge: ['levelup', 'goodjob'], chest: ['chest', 'champ'], rank: ['levelup', 'champ'],
};
// rig moods (the Eyes layer): 0 his own, 2 happy, 3 wide, 4 shut, 7 half lids (sleepy)
const REACT_MS = 5300, MOOD_HAPPY = 2, MOOD_SLEEPY = 7, MOOD_WIDE = 3, MOOD_SHUT = 4;
/** Rig `handPose` 0: open hands. */
const OPEN_HAND = 0;
/** The tap's hit: both arms up (rig `hype`: his highest point 268-312 ms after the tap, measured on the real card). The card times his voice line on it. */
export const POKE_HIT_MS = 290;
/** A reaction's first beat, the star: the card's voice timing (onMove) keeps this; the aura bursts on each version's own star. */
const BURST_AT_MS = 450;
/** The camera pull-back: his soles' height in his box (FittyHomeCard FEET), the point the zoom keeps in place; the ease out
 *  and back (CLAUDE.md s3: 200-300 ms ease-out); and px of room kept under the ceiling for the per-frame sampling. */
// CAMERA_SPARE: two measurements of the same move differ by up to 0.007 of the box (about 5 px on a 707 px box), and 4 px
// let workout3 overshoot light theme's stage by 0.1 px at 411 x 903 (proof:homehero), so 8.
const CAMERA_ANCHOR = 1 - 0.037, CAMERA_IN_MS = 150, CAMERA_OUT_MS = 300, CAMERA_SPARE = 8, CLOSE_LEAD_MS = 60, CLOSE_LEAD_TIGHT_MS = 120, CLOSE_IN_MS = 150, CLOSE_OUT_MS = 200, CLOSE_WAKE_MS = 500, CLOSE_PAD_MS = 60, STEP_LEAD_MS = 60;
/** Home never gives up on a slow rig (0 = no timeout): Home stays mounted all session, so a slow cold start (runtime + wasm
 *  on a busy phone) must not leave the video up for good. His still stands in while it loads; only a real load failure
 *  (a missing or broken file, a runtime error) falls back to the Fitty video. */
const HOME_RIG_WAIT_MS = 0;
/** His big moves in turn (MoveBag): one as the app opens, one after SHOW_AFTER_MS alone on screen, one on every second tap.
 *  Kept for the whole session, so switching tabs never starts the same moves again. 'ff_fitty_show' = 'off' stops the ones he starts himself (proofs). */
const bag = new MoveBag();
const SHOW_AFTER_MS = 9000;
let shownOnOpen = false;
const showOn = (): boolean => { try { return localStorage.getItem('ff_fitty_show') !== 'off'; } catch { return true; } };
/** When the app was last seen (ms epoch), so a cold start after a day away opens with him asleep. */
const SEEN_KEY = 'ff_fitty_seen';
/** This page load already asked how long the app was closed. */
let opened = false;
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
  /** The camera pull-back (Home): px from the top of his box that no move may reach above; `closeUp` asks for the limit
   *  while a move is zoomed in on his face. Read as each move starts; null or unset: no pull-back. */
  ceiling?: (closeUp?: boolean) => number | null;
  className?: string;
  /** What he is doing about you (the card's idle line). */
  onState?: (s: FittyLiveState) => void;
}
export type FittyLiveState = 'awake' | 'bored' | 'asleep' | 'woke';

type Depth = 'awake' | AwayDepth;

/** Home's hero, measured on the OPPO (gfxinfo, 2026-12-18, rig at 2x): every composited layer over the animating rig costs
 *  frame time by its area, and a rounded overflow clip over the stacked canvases costs about 9 points of janky frames
 *  (21.8% rounded vs 12.7% square). So his box clips square (dark: black on black, the corner is invisible; light: the
 *  stage's own clip-path rounds it) and the aura canvases cover only his lower half (from AURA_TOP of the box, where his
 *  motes, orbit ring and bursts live): 8.3% janky. */
const AURA_TOP = 0.5;

export const FittyLive: React.FC<FittyLiveProps> = ({ tier, charge, theme, react = null, reactKey = 0, onTap, onMove, onFail, paused = false, hitTop, ceiling, className = '', onState }) => {
  const said = useRef(onState);
  said.current = onState;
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
  // On iPhone he then stands as his picture, in the look he has now: the video is his look from before.
  useEffect(() => { if (art.mode === 'fallback' && !reduced && !riveThreadOnly()) failed.current?.(); }, [art.mode, reduced]);
  const intro = useIntroOpen();
  const introRef = useRef(intro);
  introRef.current = intro;
  const box = useRef<HTMLButtonElement | null>(null);
  const busyUntil = useRef(0);
  const bigUntil = useRef(0);
  const depth = useRef<Depth>('awake');
  const [sleepDim, setSleepDim] = useState(1);
  const [asleep, setAsleep] = useState(false);
  /** Asleep in the held fold (false: this runtime has no clock, he only droops). */
  const folded = useRef(false);
  const napFrom = useRef(0);
  /** When he got bored (performance.now), 0 = he is not. */
  const bored = useRef(0);
  const squash = useRef(new Squash());
  /** The box his picture stands in: leaned as a whole while the page scrolls. */
  const figure = useRef<HTMLDivElement | null>(null);
  const drawnAt = useRef({ x: 1, y: 1 });
  const greetedAt = useRef(-Infinity);
  /** His box is in view (IntersectionObserver). */
  const seen = useRef(true);
  /** Asleep from a long time away: when to wake him (performance.now), as soon as nothing covers Home. 0: not coming back. */
  const wakeAt = useRef(0);
  /** A log's nod that waits for a sheet to close. */
  const nod = useRef(false);
  const zs = useRef<(HTMLElement | null)[]>([]);
  /** A sheet lies over him (water, the bell): blurred and dark, and each frame of his behind it was a new blur. */
  const [covered, setCovered] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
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
  const numbers = useMemo(() => ({ lens: look.keyed ? 1 : 0, ribbon: 0, tier: tierN }), [look.keyed, tierN]);
  // (mood and look are not in it: sent again with a new tier, they opened his eyes while he slept. A fresh rig has them at 0.)
  /** His artwork is on screen (his player says so), not only mounted. */
  const up = useRef(false);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  // back to rest: one timer, replaced each time (an older one must not end the next reaction)
  const restT = useRef(0);
  const restIn = (ms: number, f: () => void = () => rest()) => { window.clearTimeout(restT.current); restT.current = window.setTimeout(f, ms); };
  const clear = () => { window.clearTimeout(restT.current); timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; stopVoice.current?.(); stopVoice.current = null; };
  const onScreen = () => { const el = box.current; return !!el && el.getClientRects().length > 0 && document.visibilityState === 'visible'; };
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const live = () => seen.current && !pausedRef.current && !coveredRef.current && document.visibilityState === 'visible';
  /** A full-screen win is over him: he makes no sound. */
  const hushed = () => pausedRef.current || isVictoryOpen();
  /** Something is over Home, or you are typing: he starts nothing of his own. A tap right on him counts even while a field has the focus. */
  const blocked = (tapped = false) => pausedRef.current || introRef.current || isVictoryOpen() || coverOpen() || (!tapped && textFocused());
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
  const slowT = useRef(0);
  step.current = (now: number) => {
    raf.current = 0;
    const G = gaze.current;
    const dt = Math.min(120, Math.max(0, now - (lastStep.current || now - 16)));
    lastStep.current = now;
    const awake = depth.current === 'awake';
    let tx = 0, ty = homeY(now), capY = LOOK_CAP_Y;
    if (!awake) {
      capY = NAP_CAP_Y;
      // his head sinks slowly to one side, then he catches it
      if (folded.current) { const c = (now % 5200) / 5200, sink = c < 0.82 ? c / 0.82 : 1 - (c - 0.82) / 0.18; tx = 0.33 + 0.27 * sink; ty = 0.46 + 0.36 * sink; G.tau = 220; }
    } else if (now < bigUntil.current) { /* a big reaction acts his head itself: home */ } else if (now < G.hold) { tx = G.tx; ty = G.ty; } else if (bored.current && !G.sx && !G.sy) {
      // he looks about: left, you, right
      const c = ((now - bored.current) % 5600) / 5600;
      tx = c < 0.4 ? -LOOK_CAP_X : c < 0.5 ? 0 : c < 0.9 ? LOOK_CAP_X : 0; ty = LOOK_CAP_Y; G.tau = 320;
    } else { tx = G.sx; ty += G.sy; }
    tx = Math.max(-LOOK_CAP_X, Math.min(LOOK_CAP_X, tx)); ty = Math.max(-LOOK_CAP_Y, Math.min(capY, ty));
    // The page scrolls: he is not drawn (riveWorker `gap`), so his last picture leans as a whole, which costs the phone nothing, and his
    // eyes wait where they are: they turn the way the page went as soon as he is drawn again.
    const held = awake && now >= bigUntil.current && isScrolling() && !!rig.current?.calm;
    const k = held ? 0 : 1 - Math.exp(-dt / G.tau);
    const nx = G.x + (tx - G.x) * k, ny = G.y + (ty - G.y) * k;
    if (Math.abs(nx - G.x) > 0.0005 || Math.abs(ny - G.y) > 0.0005) setLook(nx, ny);
    G.x = nx; G.y = ny;
    const springing = squash.current.step(dt, !awake && folded.current ? 0.975 + 0.018 * Math.sin((now / 3400) * Math.PI * 2) : 1);
    const body = figure.current, q = squash.current, at = drawnAt.current;
    // over what his last picture leans already, so nothing jumps when a scroll begins or ends in the middle of a lean
    const lean = held ? `scale(${(q.x / at.x).toFixed(4)}, ${(q.y / at.y).toFixed(4)})` : '';
    if (body && body.style.transform !== lean) body.style.transform = lean;
    if (!held) { rig.current?.pose?.(q.x, q.y); at.x = q.x; at.y = q.y; } // after the look: asleep, this is what draws him
    if (!awake) zs.current.forEach((z, i) => {
      if (!z) return;
      const p = (((now - napFrom.current) / 2600 - i * 0.5) % 1 + 1) % 1;
      z.style.opacity = now < napFrom.current ? '0' : (Math.min(1, p * 5, (1 - p) * 3) * 0.9).toFixed(2);
      z.style.transform = `translate(${(p * 26).toFixed(1)}px, ${(14 - p * 58).toFixed(1)}px) scale(${(0.6 + p * 0.65).toFixed(2)})`;
    });
    if (now > G.hold && Math.abs(G.sx) + Math.abs(G.sy) < 0.01) G.tau = awake ? HOME_TAU_MS : 600;
    const moving = Math.abs(tx - G.x) + Math.abs(ty - G.y) > 0.002;
    if (reduced) return;
    if (live() && (!awake || held || springing || moving || now < G.hold || !!bored.current)) {
      // asleep and settled: about 12 frames a second
      if (!awake && now > napFrom.current) slowT.current = window.setTimeout(() => { slowT.current = 0; raf.current = requestAnimationFrame((t) => step.current(t)); }, NAP_TICK_MS);
      else raf.current = requestAnimationFrame((t) => step.current(t));
    } else lastStep.current = 0;
  };
  const kick = () => {
    if (slowT.current) { window.clearTimeout(slowT.current); slowT.current = 0; }
    if (!raf.current && !reduced && live()) raf.current = requestAnimationFrame((t) => step.current(t));
  };
  // (zeroed too: Home is only hidden behind another tab, its refs live on, and kick() starts nothing while one of these is set)
  useEffect(() => () => { cancelAnimationFrame(raf.current); window.clearTimeout(slowT.current); raf.current = 0; slowT.current = 0; lastStep.current = 0; }, []);
  // a full-screen win opened over him: the win speaks now, so his waiting line and sounds are dropped (both used to play, 0.4 s apart)
  useEffect(() => {
    if (!paused) { kick(); return; }
    stopVoice.current?.(); stopVoice.current = null; cancelPending();
  }, [paused]);
  // the sheet over him has gone: his loop goes on
  useEffect(() => { if (!covered) kick(); }, [covered]);
  /** Turn to a point on screen and hold it. */
  const lookAt = (clientX: number, clientY: number, holdMs = TAP_HOLD_MS) => {
    const el = box.current;
    if (!el) return;
    const { x, y } = lookAtFinger(clientX, clientY, el.getBoundingClientRect());
    const G = gaze.current;
    G.tx = x; G.ty = y; G.tau = TAP_TAU_MS; G.hold = performance.now() + holdMs;
    kick();
  };

  // Low Flow rests in the sleepy pose, head down; otherwise his own eyes (mood 0)
  const rest = useCallback(() => {
    if (depth.current !== 'awake') return;
    rig.current?.play?.(1); // a move that ends the wake early must not leave his clock at WAKE_RATE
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
  const camCues = useRef<number[]>([]);
  const zoomTo = (s: number) => {
    if (s === cam.current) return;
    cam.current = s;
    rig.current?.zoom?.(s, CAMERA_ANCHOR);
    aura.current?.zoom(s, CAMERA_ANCHOR);
    if (box.current) box.current.dataset.camera = s.toFixed(3);
  };
  const camera = (to: number, ms: number) => {
    cancelAnimationFrame(camRaf.current);
    const from = cam.current, t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      zoomTo(p < 1 ? from + (to - from) * (1 - (1 - p) ** 3) : to);
      camRaf.current = p < 1 ? requestAnimationFrame(step) : 0;
    };
    camRaf.current = requestAnimationFrame(step);
  };
  /** The close-up's camera: from `body` to `close` at `inAt` and back at `outAt` (ms after `t0`, the move's start). Every frame
   *  reads its size off the move's own clock, so a stalled frame or a late timer cannot leave the camera behind the rig. */
  const closeUp = (t0: number, body: number, close: number, inAt: number, outAt: number, inMs = CLOSE_IN_MS, outMs = CLOSE_OUT_MS) => {
    cancelAnimationFrame(camRaf.current);
    const ease = (p: number) => { const q = Math.max(0, Math.min(1, p)); return q * q * (3 - 2 * q); };
    const step = (now: number) => {
      const t = now - t0;
      zoomTo(body + (close - body) * (ease((t - inAt) / inMs) - ease((t - outAt) / outMs)));
      camRaf.current = t < outAt + outMs ? requestAnimationFrame(step) : 0;
    };
    camRaf.current = requestAnimationFrame(step);
  };
  const pullBack = (key: string, ms: number, inMs = CAMERA_IN_MS) => {
    const el = box.current;
    const c = ceilingRef.current?.();
    const peak = LIVE_PEAKS[key];
    if (!el || c == null || peak == null) return;
    const H = el.getBoundingClientRect().height;
    const sole = CAMERA_ANCHOR * H;
    const fit = (limit: number, top: number) => Math.max(0.4, Math.min(1, (sole - limit - CAMERA_SPARE) / (sole - top * H)));
    const up = LIVE_CLOSEUPS[key];
    const body = fit(c, up ? up[4] : peak);
    camCues.current.forEach((id) => window.clearTimeout(id));
    camCues.current = [];
    const at = (t: number, f: () => void) => { camCues.current.push(window.setTimeout(f, t)); };
    if (body < 0.999 || cam.current < 0.999) camera(body, inMs);
    if (up) {
      // the close-up: down to its own limit as the rig zooms in, back up once the rig is well on its way out. The timing was
      // searched on his traced heights (turn_demo/camopt.cjs): his size on screen dips by 2% going in and 6% coming out (a plain
      // ease back with the rig sent him 12-45 px over the ceiling). The timer only wakes the loop, CLOSE_WAKE_MS early: timers
      // that did the easing themselves fired up to 200 ms late on a busy machine and let him 14-53 px over it (light theme)
      const tight = up[6] ? c : ceilingRef.current?.(true) ?? c; // light theme: the same limit all through, so no room for a camera that comes late
      const inside = up[5];
      const close = inside == null ? Math.min(body, fit(tight, peak)) : fit(tight, inside);
      if (inside != null) {
        // the rig stops at twice his size and stays under the limit by itself, so there is nothing to undo: two cameras working against each other
        // made him shrink 8% before he grew. Where a jump holds him small (light theme) this camera grows WITH the rig, on the rig's own times
        const lead = up[6] ? STEP_LEAD_MS : 0; // his step forward lifts him before the rig zooms: without it he stood 2.7 px over the header (411 px)
        const t0 = performance.now(), inAt = up[0] - CLOSE_PAD_MS - lead, outAt = up[2] - CLOSE_PAD_MS;
        if (Math.abs(close - body) > 0.02) at(inAt - CLOSE_WAKE_MS, () => closeUp(t0, body, close, inAt, outAt, up[1] - up[0] + 2 * CLOSE_PAD_MS + lead, up[3] - up[2] + 2 * CLOSE_PAD_MS));
      } else if (close < body - 0.001) {
        const t0 = performance.now(), inAt = up[0] - (tight === c ? CLOSE_LEAD_TIGHT_MS : CLOSE_LEAD_MS);
        at(inAt - CLOSE_WAKE_MS, () => closeUp(t0, body, close, inAt, up[2] + (up[3] - up[2]) * 0.45));
      }
    }
    if (ms !== Infinity) at(ms, () => { if (cam.current < 0.999) camera(1, CAMERA_OUT_MS); }); // Infinity: until the next move
  };
  useEffect(() => () => { cancelAnimationFrame(camRaf.current); camCues.current.forEach((id) => window.clearTimeout(id)); }, []);

  // Another tab hides Home: every effect is cleaned up, but refs and state live on, and the rig is built anew when Home is shown.
  // So he starts over, standing and awake. (The rig, the aura and his box are only reachable again once he is back: they are set then.)
  const left = useRef(false);
  useEffect(() => {
    if (left.current) {
      left.current = false;
      rig.current?.zoom?.(1, CAMERA_ANCHOR); aura.current?.zoom(1, CAMERA_ANCHOR);
      showDepth('awake'); setLook(gaze.current.x, gaze.current.y);
      if (box.current) { box.current.dataset.clip = 'idle'; box.current.dataset.camera = '1.000'; }
    }
    return () => {
      left.current = true; up.current = false;
      const G = gaze.current;
      G.sx = 0; G.sy = 0; G.tx = 0; G.ty = 0; G.x = 0; G.y = 0; G.hold = 0; G.tau = HOME_TAU_MS;
      cam.current = 1; squash.current = new Squash();
      busyUntil.current = 0; bigUntil.current = 0; bored.current = 0; folded.current = false; wakeAt.current = 0;
      showDepth('awake'); setAsleep(false); setSleepDim(1);
      said.current?.('awake');
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The sound beats of `trigger`, on the audio clock, from the frame the rig takes it on (the next animation frame). */
  const scheduleBeats = (trigger: string, withStar: boolean) => {
    requestAnimationFrame((anchor) => {
      if (hushed()) return; // a win opened over him since the move began
      for (const hit of planBeats(trigger)) {
        const at = ctxAtPerf(anchor + hit.ms);
        if (at != null) playHitAt(hit.sound, at, hit.level);
      }
      const star = withStar ? starMs(trigger) : null;
      if (star != null) later(Math.max(0, anchor + star - performance.now()), () => aura.current?.burst());
    });
  };

  /** Attentive again (bored ends). */
  const perkUp = () => {
    if (!bored.current) return;
    bored.current = 0;
    rig.current?.play?.(1);
    setMood(tiredRef.current ? MOOD_SLEEPY : 0);
    said.current?.('awake');
    kick();
  };
  /** Scrolled back to him: he turns, opens both arms and sways (rig `react-poke`), not the tap's two arms up. */
  const greet = (): boolean => {
    if (!rig.current || Date.now() < busyUntil.current || blocked(false)) return false;
    squash.current.hit(-1.2);
    rig.current.play?.(1);
    rig.current.setNumber('handPose', OPEN_HAND);
    rig.current.fire('react-poke');
    pullBack('react-poke', 1333, FAST_CAMERA_IN_MS);
    showMove('poke', 1333);
    busyUntil.current = Date.now() + 1333;
    setMood(MOOD_HAPPY);
    restIn(1483);
    kick();
    return true;
  };
  /** The poke, now: a dip on the touch, both arms up, happy eyes. `silent`: a greeting, not a touch. */
  const flex = (tapped: boolean, silent = false): boolean => {
    if (!rig.current || Date.now() < busyUntil.current || blocked(tapped && !silent)) return false;
    squash.current.hit(-1.9);
    // `hype` swings his arms through level on the way up (f3-6) and down (f44-56): the clock runs faster there, so no T shows
    rig.current.play?.(1.6);
    later(110, () => rig.current?.play?.(1));
    later(700, () => rig.current?.play?.(2.6));
    later(830, () => rig.current?.play?.(1));
    rig.current.setNumber('handPose', OPEN_HAND);
    rig.current.fire('hype');
    pullBack('hype', FLEX_MS, FAST_CAMERA_IN_MS);
    showMove('poke', FLEX_MS);
    busyUntil.current = Date.now() + FLEX_MS;
    if (!silent) {
      playHitAt('pop', null); // the touch's own sound: instant feedback, on the touch
      requestAnimationFrame((anchor) => {
        if (hushed()) return;
        for (const [ms, sound, level] of [[130, 'servo', 0.6], [440, 'thud', 0.4]] as const) { const at = ctxAtPerf(anchor + ms); if (at != null) playHitAt(sound, at, level); }
      });
    }
    if (!tapped) aura.current?.burst({ small: true });
    setMood(MOOD_HAPPY);
    restIn(FLEX_MS + 150);
    kick();
    return true;
  };

  /** Asleep. `back`: you were away a long time (then he is asleep under an intro or a win too, and wakes after it). */
  const goAway = (d: AwayDepth, back = false) => {
    if (reduced || Date.now() < busyUntil.current || depth.current === d || (!back && blocked())) return;
    const wasAwake = depth.current === 'awake';
    bored.current = 0;
    if (!back) wakeAt.current = 0;
    showDepth(d);
    gaze.current.hold = 0; gaze.current.tau = 600;
    if (wasAwake) { // (already asleep: only deeper, he does not fold twice)
      clear();
      // he folds his hands, slowly, and the rig's clock stops there; the loop above breathes and nods him
      folded.current = !!rig.current?.play?.(FOLD_RATE, FOLD_AT_S);
      napFrom.current = performance.now() + (FOLD_AT_S / FOLD_RATE) * 1000 + 400;
      setMood(MOOD_SLEEPY);
      if (folded.current) {
        rig.current?.setNumber('handPose', OPEN_HAND);
        rig.current?.fire('react-foryou');
        later(350, () => { if (depth.current !== 'awake') setMood(MOOD_SHUT); });
      }
      // asleep he already stands where the wake needs him: his first frame up is his highest, and no camera is that fast
      pullBack('react-foryou', Infinity);
      setAsleep(true);
      said.current?.('asleep');
    }
    setSleepDim(sleepAura(d));
    if (onScreen() && !blocked()) playHitAt('doze', null, d === 'doze' ? 0.7 : 1);
    kick();
  };
  /** Wakes him (true if he was asleep and may). `pokeNow`: the touch was ON him (his move answers it, and the card hears of it). */
  const wake = (pokeNow: boolean): boolean => {
    if (depth.current === 'awake' || blocked(pokeNow)) return false;
    const was = depth.current;
    const wokeFolded = folded.current, wakeMs = wokeFolded ? WAKE_FOLDED_MS : WAKE_MS;
    showDepth('awake');
    wakeAt.current = 0;
    lastTouch.current = Date.now();
    clear();
    setAsleep(false);
    said.current?.('woke');
    // head up and wide eyes on the touch, a chirp on the snap, and the held move runs on: his hands open to you
    setMood(MOOD_WIDE);
    squash.current.hit(0.3);
    if (wokeFolded) { rig.current?.play?.(WAKE_RATE); pullBack('react-foryou', wakeMs, FAST_CAMERA_IN_MS); }
    else { rig.current?.fire('react-poke'); pullBack('react-poke', wakeMs); }
    folded.current = false;
    const G = gaze.current;
    G.tx = 0; G.ty = LOOK_UP * LOOK_CAP_Y; G.sx = 0; G.sy = 0; G.tau = 55; G.hold = performance.now() + 700;
    kick();
    setSleepDim(1);
    if (pokeNow) playHitAt('pop', null);
    playHitAt('chirp', ctxAtPerf(performance.now() + 90));
    busyUntil.current = Date.now() + wakeMs;
    showMove('poke', wakeMs);
    // only a tap on him is a move the card asked for here (null would make it drop a meal line it holds)
    if (pokeNow) moved.current?.('poke', WAKE_HIT_MS);
    later(480, () => { setMood(MOOD_HAPPY); aura.current?.burst({ small: true }); });
    if (wokeFolded) later(WAKE_TAIL_AT_MS, () => rig.current?.play?.(WAKE_TAIL_RATE));
    restIn(wakeMs);
    // his comeback line after a deep sleep (never under the intro or a full-screen win: blocked, above)
    if (was === 'deep') stopVoice.current = sayMoment('comeback', { delayMs: 1100, fallback: false });
    return true;
  };

  // `tapped`: a poke from a finger (the card shows its own tap ripple, no sparks); a poke from a log gets a small burst
  // `show`: one of his big moves with no win behind it: this version, no praise; from a tap with its sounds, by himself silent
  const play = useCallback((what: FittyLiveReaction, tapped = false, show: '' | '2' | '3' | null = null) => {
    // a log before his artwork plays: he nods once he is up (the card keeps its meal line until then). Not `rig.current`: that is
    // there as soon as the player mounts, and a nod then was heard and not seen (review, 2026-12-23)
    if (!reduced && !up.current && what === 'poke' && !tapped) { nod.current = true; return; }
    if (reduced || !rig.current) { moved.current?.(what, null); return; }
    lastTouch.current = Date.now();
    if (what === 'poke') {
      // a log under a sheet: he nods when you can see him (the card keeps its meal line until then)
      if (!tapped && blocked()) { nod.current = true; return; }
      perkUp();
      // asleep: a tap on him wakes him on the touch (wake reports the move); a log wakes him the same way
      if (depth.current !== 'awake') { if (!wake(tapped)) moved.current?.(what, null); else if (!tapped) moved.current?.(what, WAKE_HIT_MS); return; }
      const went = flex(tapped); // on its own line: no onMove, no call, and its arguments are never run
      moved.current?.(what, went ? POKE_HIT_MS : null);
      return;
    }
    perkUp();
    nod.current = false;
    // a big win wakes him at once (no surprise beat: the reaction itself is the answer)
    if (depth.current !== 'awake') { showDepth('awake'); folded.current = false; setSleepDim(1); setAsleep(false); said.current?.('awake'); }
    clear(); cancelPending();
    rig.current.play?.(1);
    rig.current.setNumber('handPose', OPEN_HAND);
    setMood(0);
    const G = gaze.current;
    G.hold = 0; G.sx = 0; G.sy = 0; G.tau = HOME_TAU_MS;
    // one of three versions at random; the third one plays at his streak tier (number `tier`, set before the trigger). A rig
    // without the third versions (fire returns false: no such trigger) plays version 1 or 2 instead.
    const v = show ?? pickVersion(Math.random());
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
    if (show !== null) {
      if (tapped) { playHitAt('pop', null); scheduleBeats(beats, true); } else { const star = starMs(beats); if (star != null) later(star, () => aura.current?.burst()); }
      // a tap: the card's own tap line, where this move leaves room for it
      if (tapped) moved.current?.('poke', voiceMs(beats));
      restIn(REACT_MS);
      return;
    }
    if (!isVictoryOpen()) {   // a full-screen win is talking: the card stays quiet under it
      scheduleBeats(beats, true);
      const [moment, fallback] = VOICE[what];
      stopVoice.current = sayMoment(moment, { delayMs: voiceMs(beats), fitMs: voiceRoomMs(beats), fallback, onPhrase: (i: number) => { squash.current.hit(i ? -1.3 : -0.8); kick(); } }); // kick: his loop sleeps by then
    } else {
      const star = starMs(beats);
      if (star != null) later(star, () => aura.current?.burst());
    }
    moved.current?.(what, BURST_AT_MS);
    restIn(REACT_MS);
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
    const id = window.setTimeout(() => { void warmVoiceInTurn(['workout', 'streak', 'levelup', 'chest', 'comeback'], undefined, { held: isVictoryOpen }); }, 2500); // also preloads goodjob + champ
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
      if (!onScreen() || blocked()) return;
      perkUp();
      const onHim = !!box.current && e.target instanceof Node && box.current.contains(e.target);
      if (depth.current !== 'awake') { if (!onHim) wake(false); return; }
      if (performance.now() < bigUntil.current) return; // a big reaction acts his head itself
      lookAt(e.clientX, e.clientY);
      // beside him: head and shoulders dip toward it, eyes wide
      if (!onHim && Date.now() >= busyUntil.current) { squash.current.hit(-0.9); setMood(MOOD_WIDE); restIn(800); }
    };
    const move = (e: PointerEvent) => {
      lastTouch.current = Date.now();
      if (e.buttons && e.pointerType === 'touch') return; // a finger dragging is a scroll: the scroll glance answers it
      if (depth.current !== 'awake' || !onScreen() || blocked()) return;
      perkUp();
      if (performance.now() < bigUntil.current) return;
      lookAt(e.clientX, e.clientY, 1500);
    };
    window.addEventListener('pointerdown', down, { passive: true, capture: true });
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointerdown', down, { capture: true }); window.removeEventListener('pointermove', move); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // A scroll by hand: he looks the way the page goes and leans into it, holds it a moment after it stops, and greets you when his head
  // is back on screen. The size of each step sets the look (not px/ms: the first event of a scroll had the time since the LAST scroll in
  // it, so one flick came out as ~0). The page moving by itself, or a jitter, is not a scroll by hand (ScrollSteps).
  const steps = useRef(new ScrollSteps());
  const headOut = useRef(false);
  const isHeadOut = (): boolean => { const r = box.current?.getBoundingClientRect(); return r && r.height ? r.top + r.height * HEAD_AT < 40 : headOut.current; };
  useEffect(() => {
    if (reduced) return undefined;
    let stopT = 0, calmAt = -Infinity;
    const by = () => steps.current.touch(performance.now());
    const key = (e: KeyboardEvent) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) by(); };
    const onScroll = () => {
      const now = performance.now(), dy = steps.current.step(window.scrollY, now);
      // every scroll, by hand or not, from its first step on: the page gets the frames
      if (now - calmAt > 60) { calmAt = now; rig.current?.calm?.(SCROLL_TAIL_MS + 60); }
      if (dy === null) { headOut.current = isHeadOut(); return; }
      lastTouch.current = Date.now();
      if (!dy || !onScreen()) return;
      const cameBack = headOut.current;
      headOut.current = isHeadOut();
      if (blocked()) return;
      if (depth.current !== 'awake') { wake(false); return; }
      perkUp();
      if (now < bigUntil.current) return;
      const G = gaze.current, a = Math.max(0.8, Math.min(1, Math.abs(dy) / 40)) * Math.sign(dy);
      window.clearTimeout(stopT);
      if (cameBack && !headOut.current) {
        G.sx = 0; G.sy = 0; G.tx = 0; G.ty = LOOK_UP * LOOK_CAP_Y; G.tau = TAP_TAU_MS; G.hold = now + 600;
        if (now - greetedAt.current > GREET_AGAIN_MS && greet()) greetedAt.current = now;
        else if (Date.now() >= busyUntil.current) { squash.current.hit(-1.6); setMood(MOOD_HAPPY); restIn(900); }
      } else {
        G.hold = 0; // the finger that started this swipe was not a tap: the scroll wins over its glance
        G.sx = LOOK_CAP_X * 0.8 * a; G.sy = LOOK_CAP_Y * a; G.tau = TAP_TAU_MS;
        if (squash.current.y > 0.97) squash.current.hit(-0.35 * Math.abs(a));
        stopT = window.setTimeout(() => { G.sx = 0; G.sy = 0; G.tau = SCROLL_HOME_TAU_MS; kick(); }, SCROLL_HOLD_MS);
      }
      kick();
    };
    const on = { passive: true, capture: true };
    window.addEventListener('touchmove', by, on); window.addEventListener('wheel', by, on); window.addEventListener('keydown', key, on);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('touchmove', by, on); window.removeEventListener('wheel', by, on); window.removeEventListener('keydown', key, on);
      window.removeEventListener('scroll', onScroll); window.clearTimeout(stopT);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  // Home shown again, or he comes back into view: where he is now is where he starts (no greeting for a tab switch), and his loop runs on
  useEffect(() => {
    if (reduced || !box.current || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((es) => {
      const was = seen.current;
      seen.current = es[es.length - 1].isIntersecting;
      // out of view his loop stops, so his eyes go home at once: he must not come back still looking where the last scroll went
      if (!seen.current) { const G = gaze.current; G.x = 0; G.y = 0; G.sx = 0; G.sy = 0; G.tx = 0; G.ty = 0; G.hold = 0; if (depth.current === 'awake') setLook(0, 0); }
      if (!seen.current || was) return;
      lastTouch.current = Date.now();
      headOut.current = isHeadOut();
      if (isScrolling()) rig.current?.calm?.(260); // his tab is being shown: the page gets the frames first
      kick();
    });
    io.observe(box.current);
    return () => { io.disconnect(); seen.current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // Left alone on screen he dozes; back after a long time away (or opened again after one) he is asleep, then wakes.
  // Not under the intro, a sheet or a full-screen win (their own voice and moment): the interval below waits for them, however long.
  const taps = useRef(0);
  /** He already showed a move in this quiet spell. */
  const showedAt = useRef(0);
  const wakeSoon = () => { wakeAt.current = performance.now() + 1200; };
  const awayOnOpen = useRef<AwayDepth | null>(null);
  useEffect(() => {
    if (reduced) return undefined;
    lastTouch.current = Date.now(); bored.current = 0; // shown again: the time on another tab is not time alone
    if (!opened) { opened = true; awayOnOpen.current = awayDepth(Date.now() - (readSeen() || Date.now())); } // the app was opened: once, not each time Home is shown
    writeSeen();
    const id = window.setInterval(() => {
      setCovered(!pausedRef.current && coverOpen());
      if (blocked()) { lastTouch.current = Date.now(); perkUp(); return; }
      if (wakeAt.current && performance.now() >= wakeAt.current && live()) { wakeAt.current = 0; wake(false); return; }
      if (nod.current && up.current && onScreen() && Date.now() >= busyUntil.current) { nod.current = false; play('poke'); return; }
      if (depth.current !== 'awake' || !live() || Date.now() < busyUntil.current) return;
      const alone = Date.now() - lastTouch.current;
      if (!tiredRef.current && up.current && !textFocused() && showOn()) {
        const opening = !shownOnOpen && alone > 1200;
        if (opening || (alone > SHOW_AFTER_MS && showedAt.current !== lastTouch.current)) {
          shownOnOpen = true;
          const m = bag.next();
          const from = opening ? 0 : lastTouch.current;
          play(m.what, false, m.v);
          // the quiet spell runs on behind the move (play counts as a touch): after it he may get bored and doze off
          if (from) { lastTouch.current = from; showedAt.current = from; }
          return;
        }
      }
      if (alone > AWAY_AFTER_MS) goAway('doze');
      else if (alone > BORED_MS && !bored.current && !tiredRef.current) {
        bored.current = performance.now();
        setMood(MOOD_SLEEPY); rig.current?.play?.(0.75); squash.current.hit(-0.5);
        said.current?.('bored');
        kick();
      }
    }, 500);
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); writeSeen(); return; }
      writeSeen();
      const d = hiddenAt ? awayDepth(Date.now() - hiddenAt) : null;
      hiddenAt = 0;
      lastTouch.current = Date.now(); // the time away is not time alone
      if (d) goAway(d, true);
      if (depth.current !== 'awake') wakeSoon(); // asleep from before counts too: you are back
      kick();
    };
    const onHide = () => writeSeen();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); writeSeen(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  /** The rig is up: a cold start after a long time away opens with him asleep, and he wakes. */
  const onRigPlaying = () => {
    up.current = true;
    rest();
    const d = awayOnOpen.current;
    awayOnOpen.current = null;
    if (!d) return;
    // behind the splash nobody would see him come back (WorkerPlayer workerFirstPlay)
    const back = (): void => { if (document.getElementById('ff-splash')) { window.setTimeout(back, 100); return; } if (box.current?.isConnected) { goAway(d, true); wakeSoon(); } };
    back();
  };

  const tap = () => {
    onTap?.();
    // every second tap is answered with his next big move; asleep, tired or mid-move it stays the poke
    if (depth.current === 'awake' && !tiredRef.current && !reduced && rig.current && Date.now() >= busyUntil.current && !blocked(true)) {
      taps.current += 1;
      if (taps.current % 2 === 0 && showOn()) { const m = bag.next(); play(m.what, true, m.v); return; }
    }
    play('poke', true);
  };
  const dim = (charge === 'exhausted' ? 0.7 : charge === 'low' ? 0.85 : 1) * sleepDim;
  const still = <FittyStandStill tier={tier} testId="fitty-live-still" />;
  return (
    <button ref={box} type="button" onClick={tap} aria-label={t('Tap Fitty')} data-testid="fitty-live" data-tier={tier} data-charge={charge} data-clip="idle" data-depth="awake"
      className={`relative block overflow-hidden p-0 border-0 ${className}`}
      style={{ background: theme === 'dark' ? 'transparent' : '#000000', cursor: 'pointer', pointerEvents: hitTop != null ? 'none' : undefined }}>
      {/* his hit area when the top of the box is headroom over other rows (a click on it is the button's click) */}
      {hitTop != null && <span aria-hidden="true" data-hit="fitty" style={{ position: 'absolute', left: 0, right: 0, top: hitTop, bottom: 0, pointerEvents: 'auto' }} />}
      {/* the sparkle aura around him (back canvas, the rig, front canvas), in his streak-tier colour; dimmer while he is tired or asleep */}
      <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} strength={dim} paused={paused || covered} slow={asleep} top={AURA_TOP} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
        <div ref={figure} className="pointer-events-none absolute inset-0" style={{ opacity: dim, transition: 'opacity 600ms ease-out', transformOrigin: `50% ${CAMERA_ANCHOR * 100}%` }}>
          {reduced || art.mode === 'fallback' ? still : (
            <>
              {look.keyed && <FittyLensFilter tier={tier} />}
              {/* while the rig loads, his still stands where he will (never an empty box: CLAUDE.md s5) */}
              <RiveAsset ref={rig} name="fitty_live" recolours restUnseen paused={paused || covered} fallback={still} placeholder={<FittyStandStill tier={tier} tinted testId="fitty-live-still" />} {...art.props} timeoutMs={HOME_RIG_WAIT_MS} alignBottom numbers={numbers}
                onPlaying={() => { art.props.onPlaying?.(); onRigPlaying(); }}
                className="pointer-events-none absolute left-1/2"
                style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
            </>
          )}
        </div>
      </FittyAura>
      {/* asleep: two z's drift up beside his head, in his tier colour (moved by his own loop, so they stop with it) */}
      {asleep && !reduced && (
        <span aria-hidden="true" data-testid="fitty-zzz" style={{ position: 'absolute', left: '64%', top: '36%', color: TIER_VISUALS[tier].energyDark, pointerEvents: 'none' }}>
          {[26, 34].map((px, i) => <b key={px} ref={(el) => { zs.current[i] = el; }} className="font-display" style={{ position: 'absolute', left: 0, top: 0, fontSize: px, lineHeight: 1, opacity: 0 }}>z</b>)}
        </span>
      )}
    </button>
  );
};
