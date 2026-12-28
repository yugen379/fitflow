// Fitty on the streak and badge screens (owner approved 2026-12-25): from the waist up, over the button, watching what happens above him (the streak flame, the falling medal) and cheering when it lands.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CELEBRATION_RIG, FittyLensFilter, lensFilterId } from '../FittyRigLook';
import { tierForStreak, tierRigFilterSteps } from '../fittyTier';
import { LOOK_CAP_X, LOOK_CAP_Y } from '../fittyLook';
import { setFittyStreak, RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './rive/RiveAsset';
import { SPRING, useCalm } from './motionKit';

// avoid-ai-design-ignore: M1 M4 (spring pops are the owner's brief)

/** What is happening over him: he waits (curious, eyes up), it lands (he cheers), the small thing after it (he glances there), done (he looks at you). */
export type PeekBeat = 'wait' | 'land' | 'after';
// the artboard is 480 x 780: the top of his head stands 300 down, his hips about 530 (rest pose)
const HEAD_TOP = 292 / 780;
const HIPS = 540 / 780;
/** The share of the canvas he shows, and the room over his head his raised fists need. */
const SHOWN = HIPS - HEAD_TOP;
const FIST_ROOM = 0.075;
const MIN_H = 130;
const MAX_H = 250;
const TAU_MS = 95;
const GLANCE_MS = 520;
const YOU_MS = 1250;

export const PeekFitty: React.FC<{ streak: number; beat: PeekBeat; cheer?: string; glanceX?: number; still?: boolean }> = ({ streak, beat, cheer = 'hype', glanceX = 1, still = false }) => {
  const calm = useCalm() || still;
  const rig = useRef<RiveAssetHandle | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const [h, setH] = useState(0);
  const [mood, setMood] = useState(0);
  const art = useRiveArt(!RIVE_SCREENS.summary, false);
  setFittyStreak(streak);
  const tier = tierForStreak(streak);
  const keyed = tierRigFilterSteps(tier).length > 0;
  const numbers = useRef({ mood: 0, lens: keyed ? 1 : 0, ribbon: 0, fx: 0 });
  const [nums, setNums] = useState(numbers.current);
  useEffect(() => setNums((n) => ({ ...n, mood, lens: keyed ? 1 : 0 })), [mood, keyed]);
  useLayoutEffect(() => {
    const fit = () => setH(box.current?.clientHeight ?? 0);
    fit();
    const seen = typeof ResizeObserver === 'undefined' || !box.current ? null : new ResizeObserver(fit);
    if (seen && box.current) seen.observe(box.current);
    return () => seen?.disconnect();
  }, []);
  // his look, eased; the loop runs only while it moves
  const G = useRef({ x: 0, y: 0, tx: 0, ty: 0, last: 0, raf: 0 });
  const look = useRef((x: number, y: number) => {
    const g = G.current;
    g.tx = x * LOOK_CAP_X; g.ty = y * LOOK_CAP_Y;
    const frame = (now: number) => {
      const k = 1 - Math.exp(-Math.min(64, now - g.last) / TAU_MS);
      g.last = now; g.x += (g.tx - g.x) * k; g.y += (g.ty - g.y) * k;
      const there = Math.abs(g.tx - g.x) + Math.abs(g.ty - g.y) < 0.004;
      if (there) { g.x = g.tx; g.y = g.ty; }
      rig.current?.setNumber('lookX', g.x); rig.current?.setNumber('lookY', g.y);
      g.raf = there ? 0 : requestAnimationFrame(frame);
    };
    if (!g.raf) { g.last = performance.now(); g.raf = requestAnimationFrame(frame); }
  });
  useEffect(() => () => cancelAnimationFrame(G.current.raf), []);
  useEffect(() => {
    if (calm || art.mode !== 'rive') return;
    const ids: number[] = [];
    if (beat === 'wait') look.current(0, -1);
    if (beat === 'land') { rig.current?.fire(cheer); setMood(2); }
    if (beat === 'after') {
      ids.push(window.setTimeout(() => { setMood(0); look.current(glanceX, -0.7); }, GLANCE_MS));
      ids.push(window.setTimeout(() => { look.current(0, 0); setMood(2); }, GLANCE_MS + YOU_MS));
      ids.push(window.setTimeout(() => setMood(0), GLANCE_MS + YOU_MS + 1900));
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [beat, calm, cheer, glanceX, art.mode]);
  const shownH = Math.min(MAX_H, h);
  const canvas = shownH / (SHOWN + FIST_ROOM);
  // reduced motion: he is not here at all, and takes no room (the screen centres what it has)
  if (art.props.calm) return null;
  return (
    <div ref={box} className="pointer-events-none relative min-h-0 w-full flex-1" data-testid="peek-fitty" data-beat={beat} data-art={art.mode} aria-hidden="true">
      {h >= MIN_H && art.mode !== 'fallback' && (
        <motion.div className="absolute bottom-0 left-1/2 overflow-hidden" style={{ width: '100vw', x: '-50%', height: shownH }}
          initial={calm ? false : { y: shownH * 0.35, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={calm ? { duration: 0 } : { ...SPRING, opacity: { duration: 0.12 } }}>
          {keyed && <FittyLensFilter tier={tier} />}
          <div className="absolute left-1/2" style={{ width: (canvas * 480) / 780, height: canvas, marginLeft: (-canvas * 480) / 780 / 2, top: -canvas * (HEAD_TOP - FIST_ROOM) }}>
            <RiveAsset ref={rig} name={CELEBRATION_RIG} fallback={null} placeholder={null} {...art.props} numbers={nums} alignBottom style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', filter: keyed ? `url(#${lensFilterId(tier)})` : undefined }} />
          </div>
          <div className="absolute inset-x-0 bottom-0" style={{ height: '26%', background: 'linear-gradient(to top, #000 8%, rgba(0,0,0,0))' }} />
        </motion.div>
      )}
    </div>
  );
};
