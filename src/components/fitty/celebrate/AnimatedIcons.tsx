// Hand-built, animated icons for the celebration screens (owner, 2026-12-13: "I want
// Duolingo level animation" on the icons). Each one has character: anticipation, a
// squash-and-stretch hit, an overshooting spring and a little secondary motion, then
// settles. Only transform, opacity and stroke-dashoffset move (GPU-cheap, no layout).
// Reduced motion shows the final pose. A short idle loop runs only while the icon is
// on screen (IntersectionObserver), so nothing keeps animating offscreen.
import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { physIn, physOut, SINE } from './motionKit';

// avoid-ai-design-ignore: M1 M4 (owner's brief: Duolingo-grade character motion)

export interface IconProps {
  size?: number;
  color: string;
  /** Seconds to wait before the entrance hit (matches the card pop it sits in). */
  delay?: number;
}

/** True while the element is on screen: idle loops pause offscreen. */
const useOnScreen = (): [React.RefObject<HTMLSpanElement | null>, boolean] => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setOn(true); return; }
    const io = new IntersectionObserver(([e]) => setOn(!!e?.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on];
};

/** The wrapper every icon uses: anticipation dip, squash-stretch pop, overshoot settle. */
const Pop: React.FC<{ size: number; delay: number; still: boolean; children: React.ReactNode; tilt?: number; testid: string; spanRef: React.RefObject<HTMLSpanElement | null> }> = ({ size, delay, still, children, tilt = 0, testid, spanRef }) => (
  <motion.span ref={spanRef} className="relative inline-flex" data-testid={testid}
    style={{ width: size, height: size, originY: 0.9 }}
    initial={still ? false : { scale: 0, rotate: -tilt }}
    animate={{ scale: still ? 1 : [0, 0.75, 1.32, 0.86, 1.08, 1], scaleY: still ? 1 : [1, 0.7, 1.18, 0.92, 1.03, 1], rotate: still ? 0 : [-tilt, -tilt, tilt * 0.6, -tilt * 0.3, 0, 0] }}
    transition={still ? { duration: 0 } : { duration: 0.62, delay, times: [0, 0.18, 0.42, 0.62, 0.82, 1], ease: physOut }}>
    {children}
  </motion.span>
);

/** Sparks that burst out once at the hit. */
const Sparks: React.FC<{ color: string; delay: number; size: number; n?: number }> = ({ color, delay, size, n = 6 }) => (
  <span className="pointer-events-none absolute inset-0" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => {
      // they fan out over the icon's top half only: an icon sits right above its number (the win summary's cards),
      // and a spark that fell on the number crossed it (Codex r10 evidence: 24 px clear round every total)
      const a = Math.PI + 0.5 + (n > 1 ? (i / (n - 1)) : 0.5) * (Math.PI - 1);
      return (
        <motion.span key={i} className="absolute rounded-full"
          style={{ left: '50%', top: '50%', width: Math.max(2, size * 0.13), height: Math.max(2, size * 0.13), marginLeft: -size * 0.065, marginTop: -size * 0.065, background: color }}
          initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
          animate={{ x: Math.cos(a) * size * 0.95, y: Math.sin(a) * size * 0.95, scale: [0, 1.2, 0], opacity: [0, 1, 0] }}
          transition={{ duration: 0.5, delay: delay + 0.22, ease: physOut }} />
      );
    })}
  </span>
);

/** XP: a lightning bolt that charges (a fill sweeps up it), then zaps with a crackle. */
export const BoltIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref, on] = useOnScreen();
  const clip = `ff-bolt-${useId().replace(/:/g, '')}`;
  return (
    <Pop size={size} delay={delay} still={still} tilt={14} testid="icon-bolt" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <defs>
          <clipPath id={clip}><path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.6L13.5 2Z" /></clipPath>
        </defs>
        <path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.6L13.5 2Z" fill={color} opacity="0.28" />
        <g clipPath={`url(#${clip})`}>
          <motion.rect x="0" y="0" width="24" height="24" fill={color} style={{ originY: 1 }}
            initial={still ? false : { scaleY: 0 }} animate={{ scaleY: 1 }}
            transition={still ? { duration: 0 } : { duration: 0.35, delay: delay + 0.08, ease: physIn }} />
          {!still && on && (
            <motion.rect x="-6" y="0" width="5" height="24" fill="#FFFFFF" opacity="0.7" style={{ skewX: -20 }}
              animate={{ x: [-6, 30] }} transition={{ duration: 0.5, delay: delay + 0.9, repeat: Infinity, repeatDelay: 2.6, ease: SINE }} />
          )}
        </g>
        {!still && (
          <motion.path d="M3 6 1 5M21 4l2-1M2 19l-2 1M22 17l2 1" stroke={color} strokeWidth="1.6" strokeLinecap="round" fill="none"
            initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0], scale: [0.6, 1.2, 1.3] }}
            transition={{ duration: 0.45, delay: delay + 0.42, ease: physOut }} style={{ originX: 0.5, originY: 0.5 }} />
        )}
      </svg>
      {!still && <Sparks color={color} delay={delay} size={size} />}
    </Pop>
  );
};

/** Completion: a target whose check draws on, then a ring pings out of the bullseye. */
export const TargetCheckIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref] = useOnScreen();
  return (
    <Pop size={size} delay={delay} still={still} testid="icon-target" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <circle cx="12" cy="12" r="10" fill="none" stroke={color} strokeWidth="2" opacity="0.45" />
        <circle cx="12" cy="12" r="6" fill="none" stroke={color} strokeWidth="2" opacity="0.7" />
        <motion.path d="M7.5 12.4 10.6 15.4 16.8 8.8" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
          initial={still ? false : { pathLength: 0 }} animate={{ pathLength: 1 }}
          transition={still ? { duration: 0 } : { duration: 0.32, delay: delay + 0.36, ease: physOut }} />
        {!still && (
          <motion.circle cx="12" cy="12" r="10" fill="none" stroke={color} strokeWidth="2"
            initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: [0.6, 1.5], opacity: [0.9, 0] }}
            transition={{ duration: 0.55, delay: delay + 0.66, ease: physOut }} style={{ originX: 0.5, originY: 0.5 }} />
        )}
      </svg>
    </Pop>
  );
};

/** kcal: a layered flame. The core and tongue flicker out of step while it is on screen. */
export const FlameIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref, on] = useOnScreen();
  const live = !still && on;
  return (
    <Pop size={size} delay={delay} still={still} tilt={-8} testid="icon-flame" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <motion.path d="M12 1.5c1.6 3.4 6.5 5.6 6.5 11.4A6.5 6.5 0 0 1 12 22a6.5 6.5 0 0 1-6.5-6.6c0-3.6 2.4-5 3.2-8 1 1.5 1.6 2.2 2.6 2.7.4-2.6.2-5.6.7-8.6Z"
          fill={color} style={{ originX: 0.5, originY: 1 }}
          animate={live ? { scaleY: [1, 1.07, 0.97, 1.04, 1], scaleX: [1, 0.96, 1.03, 0.98, 1] } : { scaleY: 1, scaleX: 1 }}
          transition={live ? { duration: 1.1, repeat: Infinity, ease: SINE, delay: delay + 0.6 } : { duration: 0 }} />
        <motion.path d="M12 10.5c.9 2 3.4 3.1 3.4 6.1A3.4 3.4 0 0 1 12 20a3.4 3.4 0 0 1-3.4-3.4c0-2.2 1.9-3.4 3.4-6.1Z"
          fill="#000000" opacity="0.32" style={{ originX: 0.5, originY: 1 }}
          animate={live ? { scaleY: [1, 0.86, 1.1, 0.94, 1], x: [0, 0.5, -0.4, 0.2, 0] } : { scaleY: 1, x: 0 }}
          transition={live ? { duration: 0.8, repeat: Infinity, ease: SINE, delay: delay + 0.75 } : { duration: 0 }} />
        {live && [0, 1].map((i) => (
          <motion.circle key={i} cx={10 + i * 4} cy="6" r="0.9" fill={color}
            animate={{ y: [4, -6], opacity: [0, 1, 0] }} transition={{ duration: 1.2, repeat: Infinity, delay: delay + 0.8 + i * 0.6, ease: physOut }} />
        ))}
      </svg>
    </Pop>
  );
};

/** Meal kcal: a plate with fork and knife that clink together, tilt, and settle. */
export const PlateIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref] = useOnScreen();
  const springAt = (d: number) => (still ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 9, delay: delay + d });
  return (
    <Pop size={size} delay={delay} still={still} tilt={10} testid="icon-plate" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <circle cx="12" cy="13" r="7" fill="none" stroke={color} strokeWidth="2" />
        <circle cx="12" cy="13" r="3.6" fill={color} opacity="0.35" />
        <motion.g style={{ originX: '4px', originY: '21px' }} initial={still ? false : { rotate: -28 }} animate={{ rotate: 0 }} transition={springAt(0.35)}>
          <path d="M3 3v5a1.5 1.5 0 0 0 3 0V3M4.5 8v13" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
        </motion.g>
        <motion.g style={{ originX: '20px', originY: '21px' }} initial={still ? false : { rotate: 28 }} animate={{ rotate: 0 }} transition={springAt(0.35)}>
          <path d="M20 21V3c-1.8 1-2.6 3.4-2.6 6.4h2.6" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </motion.g>
        {!still && (
          <motion.path d="M12 2.5v-2M9.6 3.2 8.6 1.6M14.4 3.2l1-1.6" stroke={color} strokeWidth="1.4" strokeLinecap="round"
            initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 0] }} transition={{ duration: 0.4, delay: delay + 0.42, ease: physOut }} />
        )}
      </svg>
    </Pop>
  );
};

/** Protein: a flexing arm. The bicep pumps up twice, then holds the pose. */
export const MuscleIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref] = useOnScreen();
  return (
    <Pop size={size} delay={delay} still={still} tilt={-12} testid="icon-muscle" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <path d="M3 20.5c0-4.2 1.4-7.6 4-10.2L9.6 4.4c.5-1.2 2-1.6 3-.8l1 .8-1.6 3.4 1.6 1.4" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <motion.path d="M8.2 12.8c2.6-2.4 7.4-3.2 10.4-.8 2.6 2 2.4 6.6-.6 8.2-2.6 1.4-9.2.8-15 .3"
          fill={color} fillOpacity="0.3" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          style={{ originX: '8px', originY: '19px' }}
          initial={false}
          animate={still ? { scale: 1 } : { scale: [1, 1, 1.16, 0.97, 1.13, 1] }}
          transition={still ? { duration: 0 } : { duration: 0.9, delay: delay + 0.3, times: [0, 0.1, 0.35, 0.55, 0.75, 1], ease: SINE }} />
      </svg>
      {!still && <Sparks color={color} delay={delay + 0.35} size={size} n={4} />}
    </Pop>
  );
};

/** Steps: a sneaker that does a quick step cycle (heel lift, toe roll, land) with dust puffs. */
export const SneakerIcon: React.FC<IconProps> = ({ size = 22, color, delay = 0 }) => {
  const still = !!useReducedMotion();
  const [ref, on] = useOnScreen();
  const live = !still && on;
  return (
    <Pop size={size} delay={delay} still={still} tilt={-10} testid="icon-sneaker" spanRef={ref}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" overflow="visible">
        <motion.g style={{ originX: '20px', originY: '19px' }}
          animate={live ? { rotate: [0, 0, -14, 4, 0], y: [0, 0, -2.5, 0.4, 0] } : { rotate: 0, y: 0 }}
          transition={live ? { duration: 0.7, delay: delay + 0.5, repeat: Infinity, repeatDelay: 1.6, times: [0, 0.15, 0.45, 0.75, 1] } : { duration: 0 }}>
          <path d="M3 9.5c1.6-.3 2.8.6 3.8 1.8l1.2 1.4 7.6 1.8c2.6.6 4.6 1.8 4.6 3.6V19H3.2c-.6-3-.8-6.6-.2-9.5Z" fill={color} />
          <path d="M3.2 19H20.2v1.6H3.4Z" fill={color} opacity="0.55" />
          <path d="M9.6 13.4 11 11.6M12.4 14 13.8 12.2" stroke="#000000" strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
        </motion.g>
        {live && [0, 1].map((i) => (
          <motion.circle key={i} cx={4 + i * 3} cy="21.5" r="1.1" fill={color}
            animate={{ x: [0, -3 - i * 2], scale: [0.4, 1.2, 0], opacity: [0, 0.8, 0] }}
            transition={{ duration: 0.6, delay: delay + 0.8 + i * 0.08, repeat: Infinity, repeatDelay: 1.7, ease: physOut }} />
        ))}
      </svg>
    </Pop>
  );
};

/**
 * The 2x XP potion (Grand Chest, owner 2026-12-13): a flat flask silhouette with lime
 * liquid that sloshes slowly and two small bubbles rising. Idle motion pauses offscreen;
 * reduced motion shows it still.
 */
export const PotionIcon: React.FC<{ size?: number; still?: boolean }> = ({ size = 92, still: stillProp = false }) => {
  const reduce = useReducedMotion();
  const still = stillProp || !!reduce;
  const [ref, on] = useOnScreen();
  const id = useId().replace(/:/g, '');
  const live = !still && on;
  const LIQ = '#CCFF00';
  return (
    <span ref={ref} className="relative inline-flex" style={{ width: size, height: size }} data-testid="potion-icon">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <clipPath id={`flask${id}`}>
            <path d="M26 8 H38 V24 L51 46 A8 8 0 0 1 44 58 H20 A8 8 0 0 1 13 46 L26 24 Z" />
          </clipPath>
        </defs>
        {/* glass */}
        <path d="M26 8 H38 V24 L51 46 A8 8 0 0 1 44 58 H20 A8 8 0 0 1 13 46 L26 24 Z" fill="#11161C" />
        {/* liquid: a wave that slides back and forth */}
        <g clipPath={`url(#flask${id})`}>
          <motion.path d="M-8 38 Q4 34 16 38 T40 38 T64 38 T88 38 V64 H-8 Z" fill={LIQ}
            animate={live ? { x: [-6, 6, -6] } : { x: 0 }}
            transition={live ? { duration: 3, repeat: Infinity, ease: SINE } : { duration: 0 }} />
          <path d="M-8 44 H88 V64 H-8 Z" fill={LIQ} />
          <path d="M18 46 Q20 52 25 54" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="2.5" strokeLinecap="round" />
          {[{ x: 28, d: 0, r: 2 }, { x: 37, d: 1.1, r: 1.5 }].map((b) => (
            <motion.circle key={b.x} cx={b.x} cy={52} r={b.r} fill="#0A0D0C" fillOpacity="0.45"
              animate={live ? { y: [0, -14], opacity: [0, 1, 0] } : { opacity: 0 }}
              transition={live ? { duration: 2.2, delay: b.d, repeat: Infinity, ease: physOut } : { duration: 0 }} />
          ))}
        </g>
        {/* outline, neck rim and cork */}
        <path d="M26 8 H38 V24 L51 46 A8 8 0 0 1 44 58 H20 A8 8 0 0 1 13 46 L26 24 Z" fill="none" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="23" y="5" width="18" height="5" rx="2" fill="#FFFFFF" fillOpacity="0.85" />
        <rect x="27" y="1" width="10" height="5" rx="1.5" fill="#FFB800" />
        <text x="32" y="51" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0A0D0C" fontFamily="inherit">2x</text>
      </svg>
    </span>
  );
};
