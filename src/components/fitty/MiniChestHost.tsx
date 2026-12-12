// Plays the inline Basic chest (MiniChest) for every small log the server paid
// XP for: meals, water and wellness check-ins. Workouts, steps and runs have the
// full victory screen instead. Each log gets its own chest, even when two land
// close together (owner's demo test, 2026-12-12: a second quick water log was
// lost when they shared one slot).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { XP_AWARDED_EVENT, type XpAwardedDetail } from '../../services/xpService';
import { xpAnchorRect } from './xpAnchor';
import { MiniChest } from './MiniChest';

const SMALL = new Set(['meal', 'water', 'wellness']);
const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Run { n: number; x: number; y: number; base: number; multiplier: number; fly: { x: number; y: number } }

export const MiniChestHost: React.FC = () => {
  const [runs, setRuns] = useState<Run[]>([]);
  const seq = useRef(0);
  // The chest lands where the user just tapped (Log, Save, +250 ml...).
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => { lastTap.current = { x: e.clientX, y: e.clientY, at: Date.now() }; };
    window.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    return () => window.removeEventListener('pointerdown', onDown, { capture: true });
  }, []);
  useEffect(() => {
    const onAward = (e: Event) => {
      const d = (e as CustomEvent<XpAwardedDetail>).detail;
      if (!d || !SMALL.has(d.reason) || d.awarded <= 0 || reducedMotion()) return;
      if (document.visibilityState !== 'visible') return;
      const w = window.innerWidth, h = window.innerHeight;
      const tap = lastTap.current && Date.now() - lastTap.current.at < 15_000 ? lastTap.current : { x: w / 2, y: h * 0.6 };
      // keep the chest and its chip on screen
      const x = Math.min(w - 56, Math.max(56, tap.x));
      const y = Math.min(h - 90, Math.max(120, tap.y));
      const target = xpAnchorRect();
      const fly = target
        ? { x: target.left + target.width / 2 - x, y: target.top + target.height / 2 - y }
        : { x: 0, y: -110 };
      const n = ++seq.current;
      // a second chest close behind the first lands a little to the side
      setRuns((list) => [...list, { n, x: x + (list.length % 2 ? 26 : list.length ? -26 : 0), y, base: d.base, multiplier: d.multiplier, fly }]);
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => window.removeEventListener(XP_AWARDED_EVENT, onAward);
  }, []);
  const done = useCallback((n: number) => setRuns((list) => list.filter((r) => r.n !== n)), []);
  return (
    <>
      {runs.map((r) => (
        <MiniChest key={r.n} x={r.x} y={r.y} base={r.base} multiplier={r.multiplier} flyTo={r.fly} onDone={() => done(r.n)} />
      ))}
    </>
  );
};
