// Fitty inside the Train session, behind a small renderer adapter.
//
// RIVE: the owner asked for Rive. A Rive animation is a .riv file authored in
// the Rive editor, and none exists yet, so today every cue is rendered with
// the existing Fitty clips (FittyVideo) plus `motion` springs. When a .riv is
// ready, register a renderer once at startup:
//
//   registerFittyRenderer(RiveFitty)   // RiveFitty: React.FC<FittyRendererProps>
//
// where RiveFitty loads the .riv with @rive-app/react-canvas (not installed:
// its WASM runtime needs the owner's approval) and fires the state-machine
// trigger named after `cue` whenever `cueKey` changes. Nothing else in the
// session changes: every reaction already goes through this one slot.
//
// Fitty rules (CLAUDE.md s5): sealed black mask, tier colours only, a 0.5-1.2s
// inline reaction, never a full-screen video.

import React, { useEffect, useState } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'motion/react';
import { FittyVideo } from '../fitty/FittyVideo';
import { tierForStreak, type FittyTier } from '../fitty/fittyTier';
import { useTheme } from '../../hooks/useTheme';

/** What Fitty is reacting to. A .riv state machine should expose these as triggers. */
export type FittyCue = 'idle' | 'cheer' | 'proud' | 'think' | 'nudge';

export interface FittyRendererProps {
  cue: FittyCue;
  /** Changes every time the same cue should play again. */
  cueKey: number;
  size: number;
  tier: FittyTier;
  theme: 'dark' | 'light';
}

type Renderer = React.ComponentType<FittyRendererProps>;
let registered: Renderer | null = null;
const listeners = new Set<() => void>();

/** Swap the renderer for every Fitty slot (e.g. a Rive one). Pass null to go back to the clips. */
export const registerFittyRenderer = (renderer: Renderer | null): void => {
  registered = renderer;
  listeners.forEach((l) => l());
};

/** The default renderer: Fitty's own clips. Cheer and pride punch, thinking and nudges point. */
const ClipRenderer: Renderer = ({ cue, cueKey, tier, theme }) => {
  const react = cue === 'cheer' || cue === 'proud' ? 'punch' : cue === 'think' || cue === 'nudge' ? 'point' : null;
  return (
    <FittyVideo charge="full" tier={tier} theme={theme} react={react} reactKey={cueKey} interactive={false} className="h-full w-full" />
  );
};

export const FittySlot: React.FC<{ cue: FittyCue; cueKey: number; size?: number; streak?: number; className?: string }> = ({
  cue, cueKey, size = 72, streak = 0, className = '',
}) => {
  const { theme } = useTheme();
  const reduce = useReducedMotion();
  const controls = useAnimationControls();
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  // The hop: up and back in ~0.5s, a little bigger for a cheer. Reduced motion: none.
  useEffect(() => {
    if (reduce || cue === 'idle' || cueKey === 0) return;
    const big = cue === 'cheer' || cue === 'proud';
    void controls.start({
      y: [0, big ? -12 : -6, 0],
      scale: [1, big ? 1.1 : 1.04, 1],
      rotate: cue === 'nudge' ? [0, -6, 4, 0] : 0,
      transition: { duration: big ? 0.55 : 0.45, ease: [0.22, 1, 0.36, 1] },
    });
  }, [cue, cueKey, reduce, controls]);

  const Render = registered ?? ClipRenderer;
  return (
    <motion.div
      animate={controls}
      // Decoration only: the clip's own tap target must not take focus or taps mid-set.
      inert
      aria-hidden="true"
      data-testid="session-fitty"
      data-cue={cue}
      className={`pointer-events-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <Render cue={cue} cueKey={cueKey} size={size} tier={tierForStreak(streak)} theme={theme} />
    </motion.div>
  );
};
