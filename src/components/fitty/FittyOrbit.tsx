import React, { useId } from 'react';
import type { FittyChargeLevel } from './fittyCharge';

// Energy ribbons + crystal shards that ORBIT Fitty: each ring is drawn twice, the far half
// BEHIND his body and the near half IN FRONT, so the energy visibly wraps around him
// (the look of the cinematic intro). Pure SVG + CSS, no images, tinted by the tier colour.

interface Ring {
  tilt: number; rx: number; ry: number; cy: number; dur: number; reverse: boolean; shards: number;
}

const RINGS: Ring[] = [
  { tilt: -16, rx: 172, ry: 46, cy: 150, dur: 6.4, reverse: false, shards: 3 },
  { tilt: 13, rx: 152, ry: 42, cy: 275, dur: 7.6, reverse: true, shards: 3 },
  { tilt: -36, rx: 198, ry: 64, cy: 212, dur: 9.2, reverse: false, shards: 4 },
  { tilt: 64, rx: 124, ry: 38, cy: 218, dur: 8.2, reverse: true, shards: 2 },
];
const CX = 210;

const COMET: Array<{ len: number; w: number; o: number }> = [
  { len: 78, w: 18, o: 0.1 },
  { len: 74, w: 8, o: 0.2 },
  { len: 54, w: 8, o: 0.42 },
  { len: 30, w: 8, o: 0.9 },
  { len: 26, w: 2.4, o: 1 },
];
const MAX_LEN = 78;

// Each ring = a circle that ROTATES (transform only, GPU) inside a group squashed to the
// ring's ellipse; the squash also thins the ribbon where it passes near/far, like real depth.
const RingLayer: React.FC<{
  ring: Ring; clipId: string; color: string; hi: string; speed: number; ringIndex: number;
}> = ({ ring, clipId, color, hi, speed, ringIndex }) => {
  const T = ring.dur * speed;
  const squash = ring.ry / ring.rx;
  const phase = -((ringIndex * 0.37) % 1) * T;
  const circle = `M ${ring.rx} 0 A ${ring.rx} ${ring.rx} 0 1 1 ${-ring.rx} 0 A ${ring.rx} ${ring.rx} 0 1 1 ${ring.rx} 0`;
  return (
    <g transform={`translate(${CX} ${ring.cy}) rotate(${ring.tilt})`}>
      <g clipPath={`url(#${clipId})`}>
        <g transform={`scale(1 ${squash})`}>
          <g
            className="fitty-orbit-spin"
            style={{
              animationDuration: `${T}s`,
              animationDelay: `${phase}s`,
              animationDirection: ring.reverse ? 'reverse' : 'normal',
            }}
          >
            {COMET.map((c, i) => (
              <path
                key={i}
                d={circle}
                pathLength={100}
                fill="none"
                stroke={i === 4 ? hi : color}
                strokeOpacity={c.o}
                strokeWidth={c.w}
                strokeLinecap="round"
                strokeDasharray={`${c.len} ${100 - c.len}`}
                strokeDashoffset={-(MAX_LEN - c.len)}
              />
            ))}
            {Array.from({ length: ring.shards }).map((_, i) => {
              const ang = ((i + 0.5) / ring.shards) * Math.PI * 2 + ringIndex;
              return (
                <polygon
                  key={`s${i}`}
                  transform={`translate(${Math.cos(ang) * ring.rx} ${Math.sin(ang) * ring.rx}) scale(1 ${1 / squash})`}
                  points="0,-7 4,0 0,7 -4,0"
                  fill={hi}
                  fillOpacity={0.9}
                />
              );
            })}
          </g>
        </g>
      </g>
    </g>
  );
};

export interface FittyOrbitProps {
  side: 'back' | 'front';
  charge: FittyChargeLevel;
  color: string;
  highlight?: string;
}

export const FittyOrbit: React.FC<FittyOrbitProps> = ({ side, charge, color, highlight = '#F2FFD6' }) => {
  const uid = useId().replace(/:/g, '');
  if (charge === 'exhausted') return null;
  const count = charge === 'full' ? 4 : charge === 'good' ? 3 : 2;
  const speed = charge === 'full' ? 1 : charge === 'good' ? 1.3 : 2.2;
  const opacity = charge === 'low' ? 0.55 : 1;
  const rings = RINGS.slice(0, count);
  return (
    <svg
      aria-hidden="true"
      data-testid={`fitty-orbit-${side}`}
      viewBox="0 0 420 460"
      preserveAspectRatio="xMidYMid meet"
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible',
        pointerEvents: 'none', mixBlendMode: 'screen', opacity,
        zIndex: side === 'front' ? 3 : 0,
      }}
    >
      <defs>
        {/* ring-local frame: y>0 is the NEAR half, y<0 the FAR half */}
        <clipPath id={`${uid}-front`} clipPathUnits="userSpaceOnUse"><path d="M-400 0H400V400H-400Z" /></clipPath>
        <clipPath id={`${uid}-back`} clipPathUnits="userSpaceOnUse"><path d="M-400 -400H400V0H-400Z" /></clipPath>
      </defs>
      {rings.map((ring, i) => (
        <RingLayer
          key={i}
          ring={ring}
          clipId={`${uid}-${side}`}
          color={color}
          hi={highlight}
          speed={speed}
          ringIndex={i}
        />
      ))}
    </svg>
  );
};
