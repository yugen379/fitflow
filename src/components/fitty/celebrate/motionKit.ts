// The motion grammar every celebration screen shares (owner goal, 2026-12-13:
// "beat Duolingo in every measurable term"). One spring for anything that moves
// from A to B, a press that compresses and rebounds, a 0.8 -> 1.12 -> 1.0 pop,
// 90 ms cascades, the three Disney beats for a reward reveal, and a
// tap-anywhere-to-skip flag the screens read.
//
// No 'linear' / 'ease' / 'easeIn' / 'easeOut' / 'easeInOut' strings and no
// cubic-bezier curves for entrances or reward motion: two-state moves use SPRING;
// hand-authored keyframe sequences (a rattle, a pop) use the physical easing
// functions below; ambient loops (breathing, bobbing) use a sine wave.
import { createContext, useContext, useState } from 'react';
import type { LegacyAnimationControls } from 'motion/react';
import { haptic } from '../../../lib/haptics';
import { sfx } from '../winSfx';

/** The one spring (owner benchmark): stiffness 380, damping 22, mass 0.8. Settles in ~0.3 s with ~8% overshoot. */
export const SPRING = { type: 'spring', stiffness: 380, damping: 22, mass: 0.8 } as const;
/** The same spring with a delay. */
export const springAt = (delay: number) => ({ ...SPRING, delay });
/** Cascade gap between siblings (stat cards, week checkmarks, league rows). */
export const STAGGER = 0.09;

/** Ballistic deceleration: something thrown, slowing to rest. */
export const physOut = (u: number): number => 1 - (1 - u) ** 3;
/** Gravity: falls faster and faster (exits, drops). */
export const physIn = (u: number): number => u * u * u;
/** A full sine cycle half: for ambient breathing and bobbing loops only. */
export const SINE = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;

/** An ambient loop (breathing, bobbing, sloshing): a sine wave, mirrored forever. */
export const ambient = (duration: number, delay = 0) => ({ duration, delay, repeat: Infinity, ease: SINE });

/** The owner's pop, 0.8 -> 1.12 -> 1.0: up fast, settle back. */
export const POP_KEYS = [0.8, 1.12, 1] as const;
export const popT = (delay = 0, duration = 0.42) => ({ duration, delay, times: [0, 0.55, 1], ease: [physOut, physOut] });

/** The press: compresses to 0.96, rebounds to 1.0 on the spring. Spread on a motion.button (not one that also has a delayed entrance). */
export const PRESS = { whileTap: { scale: 0.96 }, transition: SPRING } as const;

/**
 * The three Disney beats for any reward reveal, on one element's controls:
 *   anticipation (squash, 220 ms) -> action (burst to 1.14x on the spring) -> follow-through (settle to 1).
 * Resolves when it has settled; the caller adds particles and the ambient float.
 */
/**
 * controls.start that never throws: a beat timer can fire in the frame before the element that
 * owns these controls has mounted (motion throws "controls.start() should only be called after a
 * component has mounted"). Then it waits one frame and tries once more, silently.
 */
export const safeStart = (c: LegacyAnimationControls, def: Parameters<LegacyAnimationControls['start']>[0]): Promise<unknown> => {
  try { return c.start(def); } catch {
    return new Promise((done) => requestAnimationFrame(() => { try { void c.start(def).then(done, done); } catch { done(undefined); } }));
  }
};

export const revealBeats = async (c: LegacyAnimationControls, opts: { squash?: number; peak?: number } = {}): Promise<void> => {
  const peak = opts.peak ?? 1.14;
  await safeStart(c, { scaleX: 1.08, scaleY: opts.squash ?? 0.9, transition: { duration: 0.22, ease: physOut } });
  await safeStart(c, { scaleX: peak, scaleY: peak, transition: { ...SPRING, stiffness: 520 } });
  await safeStart(c, { scaleX: 1, scaleY: 1, transition: SPRING });
};

// ── The button's clock ─────────────────────────────────────────────────────
/**
 * Every reward screen has a usable button this soon after it starts (Codex r8, 2026-12-14:
 * 1.5-2.0 s; the first button used to come 5.5-9 s into a mission), while its beats keep playing
 * behind it. Pressed early it fast-forwards what is left through the hurry path: the screen
 * settles (its numbers at their final value), then moves on. Untapped, the flow plays as before.
 */
export const CTA_AT_MS = 1600; // its 0.2 s fade-in ends at 1.8 s
/** The button pressed on a screen that is still playing: its settled pose is seen for this long, then it moves on. */
export const CTA_SETTLE_MS = 220;

// ── Tap anywhere to skip ───────────────────────────────────────────────────
/**
 * The screen that is up can be fast-forwarded: a tap on its background (not on a
 * button) sets `skipped`, the screen remounts in its settled pose (numbers at their
 * final value, the chest open, the balls hovering) and the bottom button unlocks
 * at once. Never skips a server claim: claims live in the parents, which do not remount.
 */
export const SkipContext = createContext<boolean>(false);
/** True once the user tapped to fast-forward the current screen. */
export const useSkip = (): boolean => useContext(SkipContext);

export const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Decided at mount: reduced motion, or the screen remounted after a skip. Either way it shows its final pose. */
export const useCalm = (): boolean => {
  const skipped = useSkip();
  const [calm] = useState(() => reducedMotion() || skipped);
  return calm;
};

/**
 * Live: true from the moment the user taps to skip (or always, with reduced motion). For
 * screens that settle in place instead of remounting, so the art they hold (a Rive
 * canvas) keeps playing through the skip.
 */
export const useCalmNow = (): boolean => {
  const skipped = useSkip();
  const [reduced] = useState(reducedMotion);
  return reduced || skipped;
};

/** A tap that should fast-forward: not on a button, link, chest or anything that opts out. */
export const isSkipTap = (target: EventTarget | null): boolean => {
  const el = target as Element | null;
  return !!el && typeof el.closest === 'function' && !el.closest('button, a, input, [role="button"], [data-no-skip]');
};

// ── Energy landing ─────────────────────────────────────────────────────────
/** One energy ball lands in the meter: its sound (the real file when the sound pack has it) and a light tap; the last one a success. */
export const energyLanded = (n: number, last: boolean): void => {
  const collect = (sfx as unknown as { energyCollect?: (n: number) => void }).energyCollect;
  if (typeof collect === 'function') collect(n); else sfx.orb(n);
  void haptic(last ? 'success' : 'light');
};

/** Plays the sound pack's real file when it has one (`sfx[name]`), else the synth fallback. */
export const sfxOr = (name: string, fallback: () => void, ...args: unknown[]): void => {
  const f = (sfx as unknown as Record<string, unknown>)[name];
  if (typeof f === 'function') (f as (...a: unknown[]) => void)(...args); else fallback();
};
