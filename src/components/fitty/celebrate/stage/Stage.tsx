// The reward stage's depth stack, bound to the DOM (engine.ts holds the clock and the physics).
// Back to front, and what may move with the camera:
//
//   <World>                      everything the camera moves
//     <Rays />                   back: one glow plate and two fans of light turning against each other
//     <ParticleCanvas back />    particles that are behind the hero (dimmer, smaller)
//     <Hero rig>...</Hero>       mid: the object, squashed, stretched, tilted and hopped by its rig
//     <ParticleCanvas front />   particles in front of it, stretched along their velocity
//   </World>
//   ...the screen's own text     UI: outside the World, so the camera never moves it, and listed in
//                                `clear`, so no particle is ever drawn within 24 px of it
//
// avoid-ai-design-ignore: M1 M4 (the spring overshoot and the impact light are the owner's brief)
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { motion, useAnimationFrame } from 'motion/react';
import { reducedMotion } from '../motionKit';
import { HeroRig, StageEngine } from './engine';

/**
 * One stage per reward screen: its engine and the single frame loop that drives it. `still` is
 * live: when the screen is skipped the camera levels, the rig rests and the air clears at once.
 * `clear`: the totals and headlines no particle may come near (every [data-total] and its
 * [data-total-label] under `root` are added by themselves).
 */
export const useStage = (still: boolean, clear: ReadonlyArray<React.RefObject<Element | null>> = [], root?: React.RefObject<Element | null>): StageEngine => {
  const [engine] = useState(() => new StageEngine(still || reducedMotion()));
  const refs = useRef(clear);
  refs.current = clear;
  useLayoutEffect(() => engine.wake(), [engine]);
  useLayoutEffect(() => {
    engine.particles.clear = () => [
      ...refs.current.map((r) => r.current),
      ...Array.from((root?.current ?? document).querySelectorAll('[data-total], [data-total-label]')),
    ];
  }, [engine, root]);
  useEffect(() => { if (still) engine.settle(); }, [still, engine]);
  useEffect(() => () => engine.dispose(), [engine]);
  useAnimationFrame((_, delta) => engine.tick(delta));
  return engine;
};

/** The hero's rig: springs for its body and for the parts that trail it. */
export const useRig = (stage: StageEngine): HeroRig => useState(() => stage.rig())[0];

/** Everything the camera moves. `origin`: where it pushes in on (the hero), in the box's own units. */
export const World: React.FC<{ stage: StageEngine; origin?: string; className?: string; style?: React.CSSProperties; children: React.ReactNode } & Record<`data-${string}`, string | undefined>> = ({ stage, origin = '50% 60%', className, style, children, ...data }) => (
  <motion.div {...data} className={className} data-stage="world"
    style={{ ...style, x: stage.camera.x, y: stage.camera.y, scale: stage.camera.scale, rotate: stage.camera.rotate, transformOrigin: origin, willChange: 'transform' }}>
    {children}
  </motion.div>
);

/** The midground object. `origin` is where it stands (its squash keeps that point on the ground). */
export const Hero: React.FC<{ rig: HeroRig; origin?: string; className?: string; style?: React.CSSProperties; children: React.ReactNode }> = ({ rig, origin = '50% 100%', className, style, children }) => (
  <motion.div className={className} data-stage="hero"
    style={{ ...style, y: rig.y, scaleX: rig.scaleX, scaleY: rig.scaleY, rotate: rig.rotate, transformOrigin: origin, willChange: 'transform' }}>
    {children}
  </motion.div>
);

/** One of the two particle canvases. `bleed`: how far past the World's box it reaches (px). */
export const ParticleCanvas: React.FC<{ stage: StageEngine; depth: 'back' | 'front'; bleed?: number; style?: React.CSSProperties }> = ({ stage, depth, bleed = 0, style }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useLayoutEffect(() => {
    stage.particles.attach(depth, ref.current, bleed);
    return () => stage.particles.attach(depth, null, bleed);
  }, [stage, depth, bleed]);
  return (
    <canvas ref={ref} aria-hidden="true" data-stage={`particles-${depth}`} className="pointer-events-none absolute"
      style={{ left: -bleed, top: -bleed, width: `calc(100% + ${bleed * 2}px)`, height: `calc(100% + ${bleed * 2}px)`, ...style }} />
  );
};

// The two fans: [direction in degrees, width in degrees, reach 0-1]. Uneven on purpose: evenly
// spaced, equal rays read as a stock sunburst.
const FAN_A: ReadonlyArray<readonly [number, number, number]> = [
  [-90, 13, 1], [-52, 8, 0.82], [-21, 11, 0.7], [14, 7, 0.6], [47, 10, 0.72], [128, 9, 0.7], [163, 7, 0.6], [196, 11, 0.74], [231, 8, 0.84],
];
const FAN_B: ReadonlyArray<readonly [number, number, number]> = [
  [-71, 6, 0.92], [-36, 5, 0.7], [-4, 6, 0.56], [31, 5, 0.62], [146, 5, 0.6], [180, 6, 0.55], [214, 5, 0.72], [250, 6, 0.9],
];
const wedge = ([deg, width, reach]: readonly [number, number, number]): string => {
  const a = (deg * Math.PI) / 180;
  const w = (width * Math.PI) / 360;
  const r = 100 * reach;
  const p = (t: number) => `${(Math.cos(t) * r).toFixed(1)} ${(Math.sin(t) * r).toFixed(1)}`;
  return `M0 0L${p(a - w)}L${p(a + w)}Z`;
};

/**
 * The back layer: one soft plate of light and two fans of rays that turn against each other.
 * Dark until the stage flares it (an impact), then it falls back to its resting level.
 * Positioned by the caller (give it left / top); it is centred on that point.
 */
export const Rays: React.FC<{ stage: StageEngine; color: string; size: number | string; style?: React.CSSProperties }> = ({ stage, color, size, style }) => {
  const id = `rays${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const { plate } = stage;
  return (
    <motion.div aria-hidden="true" data-stage="rays" className="pointer-events-none absolute"
      style={{ width: size, height: size, translateX: '-50%', translateY: '-50%', opacity: plate.opacity, scale: plate.scale, willChange: 'transform, opacity', ...style }}>
      <span className="absolute inset-[18%] block rounded-full" style={{ background: `radial-gradient(closest-side, ${color}, transparent)`, opacity: 0.2 }} />
      {[[FAN_B, plate.rotateBack, 0.5], [FAN_A, plate.rotate, 0.85]].map(([fan, rotate, strength], i) => (
        <motion.svg key={i} viewBox="-100 -100 200 200" className="absolute inset-0 h-full w-full" style={{ rotate: rotate as typeof plate.rotate, opacity: strength as number, willChange: 'transform' }}>
          <defs>
            <radialGradient id={`${id}${i}`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="100">
              <stop offset="0.16" stopColor={color} stopOpacity="0" />
              <stop offset="0.34" stopColor={color} stopOpacity="0.5" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </radialGradient>
          </defs>
          <path d={(fan as typeof FAN_A).map(wedge).join('')} fill={`url(#${id}${i})`} />
        </motion.svg>
      ))}
    </motion.div>
  );
};
