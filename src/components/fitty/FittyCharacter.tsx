import React, { Component, useEffect, useState } from 'react';
import fitty1x from '../../assets/fitty/fitty-cutout-1x.webp';
import fitty2x from '../../assets/fitty/fitty-cutout-2x.webp';
import { t } from '../../i18n/i18n';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';
import type { FittyFace, FittyMove } from './fittyStateMachine';
import './fitty.css';

export interface FittyCharacterProps {
  charge: FittyChargeLevel;
  move: FittyMove;
  face: FittyFace;
  theme: 'dark' | 'light';
  doubleTumble?: boolean;
  shardBurst?: boolean;
  lookX?: number; // -1..1 finger/pointer follow
  lookY?: number; // -1..1 finger/pointer follow
  moveKey?: number;
  interactive?: boolean;
  onTap?: (e: React.MouseEvent) => void;
  onImageError?: () => void;
  forceImageError?: boolean;
  className?: string;
}

const EYE_COLOUR: Record<FittyChargeLevel, { dark: string; light: string }> = {
  full: { dark: '#CCFF00', light: '#3E7F00' },
  good: { dark: '#9CFF1F', light: '#4A8F00' },
  low: { dark: '#FFB800', light: '#A36A00' },
  exhausted: { dark: '#9AA5B8', light: '#626E80' },
};

/**
 * Visor eye-glow overlay positioned over Fitty's exact measured visor coordinates
 * (left eye 46.7%/10.1%, right eye 53.2%/10.6% in the 420x459 cutout).
 * Implements all 8 named face reactions without altering Fitty's artwork.
 */
const VisorEyesOverlay: React.FC<{
  face: FittyFace;
  charge: FittyChargeLevel;
  theme: 'dark' | 'light';
  lookX: number;
  lookY: number;
}> = ({ face, charge, theme, lookX, lookY }) => {
  const color = theme === 'light' ? EYE_COLOUR[charge].light : EYE_COLOUR[charge].dark;
  const opacity =
    charge === 'full' ? 1 : charge === 'good' ? 0.92 : charge === 'low' ? 0.72 : 0.45;
  const dx = Math.max(-3, Math.min(3, lookX * 3));
  const dy = Math.max(-2.5, Math.min(2.5, lookY * 2.5));
  const blinkClass =
    face === 'tired' ? 'fitty-eye-yawn' : face === 'sleepy' ? '' : 'fitty-eye-blink';

  const renderEye = (side: 'left' | 'right') => {
    const cx = side === 'left' ? 46.7 : 53.2;
    const cy = side === 'left' ? 10.2 : 10.5;
    switch (face) {
      case 'happy':
        // Bright upward curved smile-eyes
        return (
          <path
            d={`M ${cx - 2.2} ${cy + 0.6} Q ${cx} ${cy - 1.5} ${cx + 2.2} ${cy + 0.6}`}
            fill="none"
            stroke={color}
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        );
      case 'excited':
        // Wide glowing eyes
        return (
          <ellipse cx={cx} cy={cy} rx="2.3" ry="1.5" fill={color} />
        );
      case 'tired':
        // Half-closed dim eyes
        return (
          <g>
            <line
              x1={cx - 2.1}
              y1={cy + 0.2}
              x2={cx + 2.1}
              y2={cy + 0.2}
              stroke={color}
              strokeWidth="0.95"
              strokeLinecap="round"
            />
            <ellipse cx={cx} cy={cy + 0.55} rx="1.6" ry="0.45" fill={color} opacity="0.7" />
          </g>
        );
      case 'sleepy':
        // Almost closed soft slits
        return (
          <path
            d={`M ${cx - 2.0} ${cy + 0.4} Q ${cx} ${cy + 1.1} ${cx + 2.0} ${cy + 0.4}`}
            fill="none"
            stroke={color}
            strokeWidth="0.85"
            strokeLinecap="round"
          />
        );
      case 'wink':
        if (side === 'right') {
          return (
            <path
              d={`M ${cx - 2.1} ${cy + 0.5} Q ${cx} ${cy - 1.2} ${cx + 2.1} ${cy + 0.5}`}
              fill="none"
              stroke={color}
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          );
        }
        return <ellipse cx={cx} cy={cy} rx="2.0" ry="1.2" fill={color} />;
      case 'surprised':
        // Popped wide circular eyes
        return (
          <circle cx={cx} cy={cy} r="2.0" fill="none" stroke={color} strokeWidth="1.25" />
        );
      case 'proud':
        // Confident soft squint
        return (
          <path
            d={`M ${cx - 2.1} ${cy + 0.2} L ${cx} ${cy - 0.6} L ${cx + 2.1} ${cy + 0.2}`}
            fill="none"
            stroke={color}
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'worried-but-kind':
        // Gentle empathetic slight upward inner tilt (never sad/angry)
        return side === 'left' ? (
          <path
            d={`M ${cx - 2.0} ${cy + 0.7} Q ${cx + 0.2} ${cy - 0.5} ${cx + 1.9} ${cy - 0.4}`}
            fill="none"
            stroke={color}
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        ) : (
          <path
            d={`M ${cx - 1.9} ${cy - 0.4} Q ${cx - 0.2} ${cy - 0.5} ${cx + 2.0} ${cy + 0.7}`}
            fill="none"
            stroke={color}
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        );
    }
  };

  const headTiltDeg =
    face === 'worried-but-kind'
      ? -5
      : face === 'tired' || face === 'sleepy'
        ? 3
        : face === 'proud'
          ? -2
          : 0;

  return (
    <svg
      viewBox="0 0 100 109.3"
      aria-hidden="true"
      data-testid="fitty-visor-eyes"
      data-face={face}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        opacity,
        transform: `translate3d(${dx}px, ${dy}px, 0) rotate(${headTiltDeg}deg)`,
        transition: 'transform 220ms ease-out, opacity 400ms ease-out',
      }}
    >
      <g className={blinkClass}>
        {renderEye('left')}
        {renderEye('right')}
      </g>
    </svg>
  );
};

/** Hand-glow overlay positioned over Fitty's left/right hands (21.7%/42.9% & 77.8%/42.9%). */
const HandGlowOverlay: React.FC<{
  charge: FittyChargeLevel;
  move: FittyMove;
  theme: 'dark' | 'light';
}> = ({ charge, move, theme }) => {
  const color = theme === 'light' ? EYE_COLOUR[charge].light : EYE_COLOUR[charge].dark;
  const activeHand = move === 'wave' || move === 'thumbs-up' || move === 'victory';
  const baseOpacity =
    charge === 'full' ? 0.55 : charge === 'good' ? 0.32 : charge === 'low' ? 0.24 : 0.1;

  return (
    <svg
      viewBox="0 0 100 109.3"
      aria-hidden="true"
      data-testid="fitty-hand-glow"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        transition: 'opacity 400ms ease-out',
      }}
    >
      <circle
        cx="21.7"
        cy="46.8"
        r={activeHand ? 5.6 : 4.2}
        fill={color}
        opacity={move === 'victory' ? baseOpacity + 0.2 : baseOpacity}
      />
      <circle
        cx="77.8"
        cy="46.8"
        r={activeHand ? 6.2 : 4.2}
        fill={color}
        opacity={activeHand ? Math.min(0.85, baseOpacity + 0.3) : baseOpacity}
        className={activeHand ? 'fitty-hand-wave' : ''}
      />
    </svg>
  );
};

const SPARK_COORDS = [
  { left: '22%', top: '34%', sx: '-14px', sy: '-18px', delay: '0ms' },
  { left: '78%', top: '30%', sx: '16px', sy: '-20px', delay: '260ms' },
  { left: '30%', top: '62%', sx: '-18px', sy: '-12px', delay: '520ms' },
  { left: '72%', top: '58%', sx: '16px', sy: '-14px', delay: '780ms' },
  { left: '50%', top: '18%', sx: '6px', sy: '-22px', delay: '400ms' },
];

const BURST_SHARDS = [
  { bx: '-52px', by: '-44px' },
  { bx: '54px', by: '-46px' },
  { bx: '-62px', by: '12px' },
  { bx: '60px', by: '16px' },
  { bx: '-24px', by: '-62px' },
  { bx: '28px', by: '-60px' },
];

export const FittyCharacter: React.FC<FittyCharacterProps> = ({
  charge,
  move,
  face,
  theme,
  doubleTumble = false,
  shardBurst = false,
  lookX = 0,
  lookY = 0,
  moveKey = 0,
  interactive = true,
  onTap,
  onImageError,
  forceImageError = false,
  className = '',
}) => {
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (forceImageError) {
      setImgFailed(true);
      onImageError?.();
    } else {
      setImgFailed(false);
    }
  }, [forceImageError, onImageError]);

  const spec = CHARGE_VISUALS[charge];
  const suitFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;
  const moveClass =
    move === 'tumble' && doubleTumble ? 'fitty-move-tumble-double' : `fitty-move-${move}`;

  const tiltDeg = Math.max(-7, Math.min(7, lookX * 7));
  const tiltY = Math.max(-5, Math.min(5, lookY * 5));

  const wrapperVars = {
    '--fitty-hover-dur': `${spec.hoverDurationSec}s`,
    '--fitty-amp': `${spec.hoverAmplitudePx}px`,
    '--fitty-base-y': `${spec.hoverBaseOffsetPx}px`,
  } as React.CSSProperties;

  if (imgFailed) {
    return null;
  }

  const content = (
    <div
      key={`${move}-${moveKey}`}
      style={{
        ...wrapperVars,
        position: 'relative',
        width: '100%',
        height: '100%',
        transform: move === 'tilt' ? `translate3d(${lookX * 6}px, ${tiltY}px, 0) rotate(${tiltDeg}deg)` : undefined,
      }}
      className={`${moveClass} ${spec.flicker ? 'fitty-exhausted-flicker' : ''}`}
    >
      {/* Fitty transparent cutout — NO box, NO background rectangle, smooth 400ms charge colour shift */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          transform: `rotate(${tiltDeg * 0.45}deg)`,
          transition: 'transform 220ms ease-out',
        }}
      >
        <img
          src={fitty2x}
          srcSet={`${fitty1x} 1x, ${fitty2x} 2x`}
          alt={t('Fitty, your FitFlow companion')}
          decoding="async"
          onError={() => {
            setImgFailed(true);
            onImageError?.();
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            filter: suitFilter,
            transition: 'filter 400ms ease-out, opacity 400ms ease-out',
            userSelect: 'none',
            pointerEvents: 'none',
          }}
        />
        <VisorEyesOverlay face={face} charge={charge} theme={theme} lookX={lookX} lookY={lookY} />
        <HandGlowOverlay charge={charge} move={move} theme={theme} />
      </div>

      {/* Crackling spark particles when FULLY CHARGED */}
      {spec.sparks && (
        <div aria-hidden="true" data-testid="fitty-sparks" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {SPARK_COORDS.map((p, i) => (
            <span
              key={i}
              className="fitty-spark"
              style={
                {
                  position: 'absolute',
                  left: p.left,
                  top: p.top,
                  width: 6,
                  height: 6,
                  borderRadius: '1px',
                  transform: 'rotate(45deg)',
                  backgroundColor: theme === 'light' ? '#3E7F00' : '#CCFF00',
                  animationDelay: p.delay,
                  '--sx': p.sx,
                  '--sy': p.sy,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Green shard burst on milestone (7/30/100), goal done, or exit */}
      {shardBurst && (
        <div aria-hidden="true" data-testid="fitty-shard-burst" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {BURST_SHARDS.map((s, i) => (
            <span
              key={i}
              className="fitty-burst-shard"
              style={
                {
                  position: 'absolute',
                  left: '50%',
                  top: '42%',
                  width: 7,
                  height: 11,
                  clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
                  backgroundColor: theme === 'light' ? '#3E7F00' : '#CCFF00',
                  '--bx': s.bx,
                  '--by': s.by,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
    </div>
  );

  const commonProps = {
    'data-testid': 'fitty-character',
    'data-charge': charge,
    'data-move': move,
    'data-face': face,
    'data-glow-token': spec.glowToken,
    className: `relative inline-flex items-center justify-center select-none ${hidden ? 'fitty-paused' : ''} ${className}`,
  };

  if (interactive && onTap) {
    return (
      <button
        type="button"
        onClick={onTap}
        aria-label={t('Tap Fitty')}
        style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }}
        {...commonProps}
      >
        {content}
      </button>
    );
  }

  return <div {...commonProps}>{content}</div>;
};

interface FittyBoundaryState {
  failed: boolean;
}

/** Fail-safe ErrorBoundary: if anything inside Fitty throws, skip silently so the app never crashes. */
export class FittyErrorBoundary extends Component<
  { children: React.ReactNode; onFail?: () => void },
  FittyBoundaryState
> {
  state: FittyBoundaryState = { failed: false };

  static getDerivedStateFromError(): FittyBoundaryState {
    return { failed: true };
  }

  componentDidCatch(): void {
    this.props.onFail?.();
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}
