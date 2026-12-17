import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { FittyLensFilter, FittyRigStill, rigLook } from './FittyRigLook';
import { cue, type SampleName } from './winSfx';
import { sayMoment, warmVoice, type VoiceFallback, type VoiceMoment } from './voice/voicePlayer';
import { isVictoryOpen } from './fittyVictory';
import type { FittyChargeLevel } from './fittyCharge';
import { TIER_VISUALS, type FittyTier } from './fittyTier';
import { FittyAura, type AuraHandle } from './FittyAura';
import { NAP_LOOK_Y, TIRED_LOOK_Y, WAKE_LOOK_Y, lookToward } from './fittyLook';

/**
 * Live Fitty on Home (owner-approved demo D, 2026-12-16: "put it in the app"). The rig (fitty_live.riv) plays his acting:
 *  - a reaction for each kind of win, one of two versions at random (react-<name> / react-<name>2), with sound effects on
 *    his moves and a voice line at the end; workout and badge stay full body, streak / chest / rank push in once
 *  - a 0.9 s happy wiggle (react-poke) when tapped or on a small log (CLAUDE.md s5: small logs get a micro-reaction)
 *  - he watches the finger while it moves near him, then looks home again
 *  - Low Flow (charge low or exhausted) and a long time alone make him sleepy: half lids, head down; a tap wakes him
 *  - the sparkle aura (FittyAura, owner-approved 2026-12-17) around him in his tier colour, with a burst on each reaction
 * Reduced motion shows the still (FittyRigStill); a rig that cannot load calls onFail (Home then shows the Fitty video).
 * Sound follows the app's one sound switch.
 */
export type FittyLiveReaction = 'workout' | 'streak' | 'badge' | 'chest' | 'rank' | 'poke';

// [seconds into the 5 s reaction, sound] (frames / 60, from rive/fitty_rig/acting: star ~0.45 s, jumps per body.cjs)
const VOICE_AT = 4.1;
const CUES: Record<Exclude<FittyLiveReaction, 'poke'>, [number, SampleName][]> = {
  workout: [[0.45, 'hero_sparkle'], [2.33, 'combo_stamp'], [2.7, 'combo_stamp'], [3.17, 'boost_power']],
  streak: [[0.45, 'hero_sparkle'], [1.75, 'fitty_launch'], [2.28, 'fitty_land'], [2.9, 'flame_ignite'], [3.93, 'energy_collect']],
  badge: [[0.45, 'hero_sparkle'], [1.9, 'badge_clang']],
  chest: [[0.45, 'hero_sparkle'], [1.6, 'chest_shake'], [2.32, 'chest_open'], [2.85, 'fitty_land'], [3.93, 'energy_collect']],
  rank: [[0.45, 'hero_sparkle'], [1.38, 'fitty_hop'], [1.75, 'fitty_land'], [2.4, 'league_surge'], [3.93, 'energy_collect']],
};
// The voice line at the end: a random recorded line of the moment (voice/voicePlayer), never the same twice in a row.
// Until the owner's recordings exist each falls back to the clip it always played (goodjob / champ).
const VOICE: Record<Exclude<FittyLiveReaction, 'poke'>, [VoiceMoment, VoiceFallback]> = {
  workout: ['workout', 'goodjob'], streak: ['streak', 'goodjob'], badge: ['levelup', 'goodjob'], chest: ['chest', 'champ'], rank: ['levelup', 'champ'],
};
const REACT_MS = 5300, POKE_MS = 950, SLEEP_AFTER_MS = 45000, MOOD_SLEEPY = 7, MOOD_WIDE = 3;
/** The poke's hit: frame 12 of its 54 at 60 fps (rive/fitty_rig/acting/poke.src: the eyes flare at f10, the hop peaks f12-17). */
export const POKE_HIT_MS = 200;
/** A reaction's first beat, the star (hero_sparkle, 0.45 s): the aura's burst goes with it. */
const BURST_AT_MS = 450;
/** Home never gives up on a slow rig (0 = no timeout): Home stays mounted all session, so a slow cold start (runtime + wasm
 *  on a busy phone) must not leave the video up for good. His still stands in while it loads; only a real load failure
 *  (a missing or broken file, a runtime error) falls back to the Fitty video. */
const HOME_RIG_WAIT_MS = 0;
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
  className?: string;
}

export const FittyLive: React.FC<FittyLiveProps> = ({ tier, charge, theme, react = null, reactKey = 0, onTap, onMove, onFail, paused = false, className = '' }) => {
  const reduced = !!useReducedMotion();
  const art = useRiveArt(false, false);
  const look = rigLook(tier);
  const rig = useRef<RiveAssetHandle | null>(null);
  const aura = useRef<AuraHandle | null>(null);
  const moved = useRef(onMove);
  moved.current = onMove;
  const failed = useRef(onFail);
  failed.current = onFail;
  useEffect(() => { if (art.mode === 'fallback' && !reduced) failed.current?.(); }, [art.mode, reduced]);
  const box = useRef<HTMLButtonElement | null>(null);
  const busyUntil = useRef(0);
  const sleepy = useRef(false);
  const lastTouch = useRef(Date.now());
  const timers = useRef<number[]>([]);
  const stopVoice = useRef<(() => void) | null>(null);
  const tired = charge === 'low' || charge === 'exhausted';
  const numbers = useMemo(() => ({ lens: look.keyed ? 1 : 0, ribbon: 0, mood: 0, lookX: 0, lookY: 0 }), [look.keyed]);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  const clear = () => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; stopVoice.current?.(); stopVoice.current = null; };
  const onScreen = () => { const el = box.current; return !!el && el.getClientRects().length > 0 && document.visibilityState === 'visible'; };
  // the look on screen as data-look="x,y" (proof:look reads it; set on the element, so it costs no render)
  const setLook = (x: number, y: number) => {
    rig.current?.setNumber('lookX', x); rig.current?.setNumber('lookY', y);
    if (box.current) box.current.dataset.look = `${x.toFixed(3)},${y.toFixed(3)}`;
  };
  const setMood = (m: number) => rig.current?.setNumber('mood', m);
  // Low Flow rests in the sleepy pose; otherwise his own eyes (mood 0)
  const rest = useCallback(() => { setMood(tired ? MOOD_SLEEPY : 0); setLook(0, tired ? TIRED_LOOK_Y : 0); }, [tired]);
  useEffect(() => { if (!sleepy.current && Date.now() > busyUntil.current) rest(); }, [rest]);

  const wake = (): boolean => {
    if (!sleepy.current) return false;
    sleepy.current = false;
    setMood(MOOD_WIDE); setLook(0, WAKE_LOOK_Y);
    later(450, rest);
    return true;
  };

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
  // `tapped`: a poke from a finger (the card shows its own tap ripple, no sparks); a poke from a log gets a small burst
  const play = useCallback((what: FittyLiveReaction, tapped = false) => {
    if (reduced || !rig.current) { moved.current?.(what, null); return; }
    lastTouch.current = Date.now();
    const woke = wake();
    if (what === 'poke') {
      if (Date.now() < busyUntil.current) { moved.current?.(what, null); return; }
      const lead = woke ? 450 : 0;
      later(lead, () => { rig.current?.fire('react-poke'); showMove('poke', POKE_MS); cue('card_pop', 0.6); if (!tapped) aura.current?.burst({ small: true }); });
      busyUntil.current = Date.now() + POKE_MS + lead;
      moved.current?.(what, lead + POKE_HIT_MS);
      return;
    }
    clear(); setLook(0, 0); setMood(0);
    rig.current.fire(`react-${what}${Math.random() < 0.5 ? '2' : ''}`);
    showMove(what, REACT_MS);
    busyUntil.current = Date.now() + REACT_MS;
    later(BURST_AT_MS, () => aura.current?.burst());
    if (!isVictoryOpen()) {   // a full-screen win is talking: the card stays quiet under it
      for (const [at, name] of CUES[what]) later(at * 1000, () => { if (!isVictoryOpen()) cue(name); });
      const [moment, fallback] = VOICE[what];
      stopVoice.current = sayMoment(moment, { delayMs: VOICE_AT * 1000, fallback });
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
  // Probe and preload his lines once Home has settled, so a reaction's line starts on its frame.
  useEffect(() => {
    const id = window.setTimeout(() => { void warmVoice(['workout', 'streak', 'levelup', 'chest']); }, 2500); // also preloads goodjob + champ
    return () => window.clearTimeout(id);
  }, []);

  // He watches the finger: any touch or pointer move over the page, relative to his head (about a third down his box).
  useEffect(() => {
    if (reduced) return undefined;
    let raf = 0, home = 0;
    const onMove = (e: PointerEvent) => {
      lastTouch.current = Date.now();
      if (sleepy.current || Date.now() < busyUntil.current || raf) return;
      const { clientX, clientY } = e;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = box.current;
        if (!el || !onScreen()) return;
        const { x, y } = lookToward(clientX, clientY, el.getBoundingClientRect());
        setLook(x, y);
        window.clearTimeout(home);
        home = window.setTimeout(() => { if (!sleepy.current && Date.now() > busyUntil.current) rest(); }, 1500);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', onMove); cancelAnimationFrame(raf); window.clearTimeout(home); };
  }, [reduced, rest]);

  // Left alone (on screen, nothing touched) he gets sleepy; back after a long time away, he starts sleepy and wakes up.
  useEffect(() => {
    if (reduced) return undefined;
    const nap = () => { if (sleepy.current || Date.now() < busyUntil.current) return; sleepy.current = true; setMood(MOOD_SLEEPY); setLook(0, NAP_LOOK_Y); };
    const id = window.setInterval(() => { if (onScreen() && Date.now() - lastTouch.current > SLEEP_AFTER_MS) nap(); }, 2000);
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000) { nap(); lastTouch.current = Date.now(); later(1400, () => { if (wake()) later(450, () => rig.current?.fire('react-poke')); }); }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const tap = () => { onTap?.(); play('poke', true); };
  const dim = charge === 'exhausted' ? 0.7 : charge === 'low' ? 0.85 : 1;
  const still = <FittyRigStill tier={tier} testId="fitty-live-still" />;
  return (
    <button ref={box} type="button" onClick={tap} aria-label={t('Tap Fitty')} data-testid="fitty-live" data-tier={tier} data-charge={charge} data-clip="idle"
      className={`relative block overflow-hidden rounded-[10px] p-0 border-0 ${className}`}
      style={{ background: theme === 'dark' ? 'transparent' : '#000000', cursor: 'pointer' }}>
      {/* the sparkle aura around him (back canvas, the rig, front canvas), in his streak-tier colour; dimmer while he is tired */}
      <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} strength={dim} paused={paused} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
        <div className="pointer-events-none absolute inset-0" style={{ opacity: dim, transition: 'opacity 400ms ease-out' }}>
          {reduced || art.mode === 'fallback' ? still : (
            <>
              {look.keyed && <FittyLensFilter tier={tier} />}
              {/* while the rig loads, his still stands where he will (never an empty box: CLAUDE.md s5) */}
              <RiveAsset ref={rig} name="fitty_live" fallback={still} placeholder={still} {...art.props} timeoutMs={HOME_RIG_WAIT_MS} alignBottom numbers={numbers}
                onPlaying={() => { art.props.onPlaying?.(); rest(); }}
                className="pointer-events-none absolute left-1/2"
                style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
            </>
          )}
        </div>
      </FittyAura>
    </button>
  );
};
