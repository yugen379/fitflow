import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { FittyLensFilter, FittyRigStill, rigLook } from './FittyRigLook';
import { cue, type SampleName } from './winSfx';
import { sayMoment, warmVoice, type VoiceFallback, type VoiceMoment } from './voice/voicePlayer';
import { isVictoryOpen } from './fittyVictory';
import type { FittyChargeLevel } from './fittyCharge';
import type { FittyTier } from './fittyTier';

/**
 * Live Fitty on Home (owner-approved demo D, 2026-12-16: "put it in the app"). The rig (fitty_live.riv) plays his acting:
 *  - a reaction for each kind of win, one of two versions at random (react-<name> / react-<name>2), with sound effects on
 *    his moves and a voice line at the end; workout and badge stay full body, streak / chest / rank push in once
 *  - a 0.9 s happy wiggle (react-poke) when tapped or on a small log (CLAUDE.md s5: small logs get a micro-reaction)
 *  - he watches the finger while it moves near him, then looks home again
 *  - Low Flow (charge low or exhausted) and a long time alone make him sleepy: half lids, head down; a tap wakes him
 *  - an aura of a few slow motes in his tier colour behind him (owner: "particles around him, don't overdo it")
 * Reduced motion, or a rig that cannot load, shows the still (FittyRigStill). Sound follows the app's one sound switch.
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

// The aura: a few motes, fixed so every render is the same (no Math.random in render). left/bottom in % of the box,
// x/y drift in px, d duration s, w delay s, s size px, o peak opacity. Kept to the sides and behind him.
const MOTES = [
  { l: 22, b: 18, x: -6, y: -70, d: 6.5, w: 0, s: 3, o: 0.7 },
  { l: 76, b: 26, x: 8, y: -64, d: 7.2, w: 1.4, s: 2.5, o: 0.6 },
  { l: 30, b: 46, x: -10, y: -52, d: 5.8, w: 2.6, s: 2, o: 0.55 },
  { l: 68, b: 52, x: 6, y: -58, d: 6.8, w: 3.5, s: 3, o: 0.65 },
  { l: 16, b: 60, x: -4, y: -44, d: 7.6, w: 4.4, s: 2, o: 0.5 },
  { l: 82, b: 10, x: 4, y: -76, d: 6.1, w: 5.2, s: 2.5, o: 0.6 },
  { l: 40, b: 8, x: -8, y: -80, d: 7.9, w: 0.8, s: 2, o: 0.45 },
  { l: 60, b: 12, x: 9, y: -72, d: 6.9, w: 3.0, s: 2, o: 0.5 },
];
const AURA: Record<FittyTier, [string, string]> = {
  spark: ['#9DFF00', '#9DFF00'],
  blaze: ['#C4122F', '#8F001A'],
  frost: ['#0FA3A8', '#2ED4C7'],
  legend: ['#FFD700', '#A855F7'],
};

const FittyAura: React.FC<{ tier: FittyTier; dim: number }> = ({ tier, dim }) => {
  const [a, b] = AURA[tier];
  return (
    <div aria-hidden="true" data-testid="fitty-aura" className="pointer-events-none absolute inset-0" style={{ opacity: dim }}>
      {/* a soft floor glow under him, so he stands in his own light */}
      <div className="absolute left-1/2" style={{ bottom: '3%', width: '62%', height: '14%', transform: 'translateX(-50%)', borderRadius: '50%', background: `radial-gradient(closest-side, ${a}33, transparent)` }} />
      {MOTES.map((m, i) => (
        <span key={i} className="ff-mote" style={{
          left: `${m.l}%`, bottom: `${m.b}%`, width: m.s, height: m.s,
          background: i % 2 ? b : a, boxShadow: `0 0 ${m.s * 3}px ${i % 2 ? b : a}`,
          ['--x' as string]: `${m.x}px`, ['--y' as string]: `${m.y}px`, ['--d' as string]: `${m.d}s`, ['--w' as string]: `${m.w}s`, ['--o' as string]: m.o,
        } as React.CSSProperties} />
      ))}
    </div>
  );
};

export interface FittyLiveProps {
  tier: FittyTier;
  charge: FittyChargeLevel;
  theme: 'dark' | 'light';
  /** A reaction to play; a new `reactKey` plays it again. */
  react?: FittyLiveReaction | null;
  reactKey?: number;
  /** Tapped (the card answers with a line and a haptic). */
  onTap?: () => void;
  className?: string;
}

export const FittyLive: React.FC<FittyLiveProps> = ({ tier, charge, theme, react = null, reactKey = 0, onTap, className = '' }) => {
  const reduced = !!useReducedMotion();
  const art = useRiveArt(false, false);
  const look = rigLook(tier);
  const rig = useRef<RiveAssetHandle | null>(null);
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
  const setLook = (x: number, y: number) => { rig.current?.setNumber('lookX', x); rig.current?.setNumber('lookY', y); };
  const setMood = (m: number) => rig.current?.setNumber('mood', m);
  // Low Flow rests in the sleepy pose; otherwise his own eyes (mood 0)
  const rest = useCallback(() => { setMood(tired ? MOOD_SLEEPY : 0); setLook(0, tired ? -0.45 : 0); }, [tired]);
  useEffect(() => { if (!sleepy.current && Date.now() > busyUntil.current) rest(); }, [rest]);

  const wake = (): boolean => {
    if (!sleepy.current) return false;
    sleepy.current = false;
    setMood(MOOD_WIDE); setLook(0, 0.2);
    later(450, rest);
    return true;
  };

  const play = useCallback((what: FittyLiveReaction) => {
    if (reduced || !rig.current) return;
    lastTouch.current = Date.now();
    const woke = wake();
    if (what === 'poke') {
      if (Date.now() < busyUntil.current) return;
      later(woke ? 450 : 0, () => { rig.current?.fire('react-poke'); cue('card_pop', 0.6); });
      busyUntil.current = Date.now() + POKE_MS + (woke ? 450 : 0);
      return;
    }
    clear(); setLook(0, 0); setMood(0);
    rig.current.fire(`react-${what}${Math.random() < 0.5 ? '2' : ''}`);
    busyUntil.current = Date.now() + REACT_MS;
    if (!isVictoryOpen()) {   // a full-screen win is talking: the card stays quiet under it
      for (const [at, name] of CUES[what]) later(at * 1000, () => cue(name));
      const [moment, fallback] = VOICE[what];
      stopVoice.current = sayMoment(moment, { delayMs: VOICE_AT * 1000, fallback });
    }
    later(REACT_MS, rest);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, rest]);

  useEffect(() => { if (react) play(react); }, [react, reactKey, play]);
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
        const r = el.getBoundingClientRect();
        const reach = Math.max(r.width, 260);
        const x = Math.max(-1, Math.min(1, (clientX - (r.left + r.width / 2)) / reach));
        const y = Math.max(-1, Math.min(1, ((r.top + r.height * 0.3) - clientY) / reach));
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
    const nap = () => { if (sleepy.current || Date.now() < busyUntil.current) return; sleepy.current = true; setMood(MOOD_SLEEPY); setLook(0, -0.55); };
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

  const tap = () => { onTap?.(); play('poke'); };
  const dim = charge === 'exhausted' ? 0.7 : charge === 'low' ? 0.85 : 1;
  const still = <FittyRigStill tier={tier} testId="fitty-live-still" />;
  return (
    <button ref={box} type="button" onClick={tap} aria-label={t('Tap Fitty')} data-testid="fitty-live" data-tier={tier} data-charge={charge}
      className={`relative block overflow-hidden rounded-[10px] p-0 border-0 ${className}`}
      style={{ background: theme === 'dark' ? 'transparent' : '#000000', cursor: 'pointer' }}>
      {!reduced && <FittyAura tier={tier} dim={dim} />}
      <div className="pointer-events-none absolute inset-0" style={{ opacity: dim, transition: 'opacity 400ms ease-out' }}>
        {reduced || art.mode === 'fallback' ? still : (
          <>
            {look.keyed && <FittyLensFilter tier={tier} />}
            <RiveAsset ref={rig} name="fitty_live" fallback={still} placeholder={null} {...art.props} alignBottom numbers={numbers}
              onPlaying={() => { art.props.onPlaying?.(); rest(); }}
              className="pointer-events-none absolute left-1/2"
              style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
          </>
        )}
      </div>
    </button>
  );
};
