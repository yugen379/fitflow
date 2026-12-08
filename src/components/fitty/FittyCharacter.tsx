import React, { Component, useEffect, useRef, useState } from 'react';
import { FittyOrbit } from './FittyOrbit';
import layerHead from '../../assets/fitty/layer-head.webp';
import layerTorso from '../../assets/fitty/layer-torso.webp';
import layerArmLeftUpper from '../../assets/fitty/layer-arm-left-upper.webp';
import layerArmLeftForearm from '../../assets/fitty/layer-arm-left-forearm.webp';
import layerArmRightUpper from '../../assets/fitty/layer-arm-right-upper.webp';
import layerArmRightForearm from '../../assets/fitty/layer-arm-right-forearm.webp';
import layerRibbonsLeft from '../../assets/fitty/layer-ribbons-left.webp';
import layerRibbonsRight from '../../assets/fitty/layer-ribbons-right.webp';
import layerLegLeft from '../../assets/fitty/layer-leg-left.webp';
import layerLegRight from '../../assets/fitty/layer-leg-right.webp';
import layerShardsA from '../../assets/fitty/layer-shards-a.webp';
import layerShardsB from '../../assets/fitty/layer-shards-b.webp';
import { t } from '../../i18n/i18n';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';
import type { FittyFace, FittyMove } from './fittyStateMachine';
import './fitty.css';

import { TIER_VISUALS, tierApplies, tierSuitFilter, type FittyTier } from './fittyTier';

export interface FittyCharacterProps {
  charge: FittyChargeLevel;
  /** Streak evolution tier (colour). Ignored while drained (low/exhausted). */
  tier?: FittyTier;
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

const LAYER_IMG_STYLE: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  userSelect: 'none',
  pointerEvents: 'none',
};

/** Soft feathered luminous motes (radial-gradient only, ZERO flat boxes). */
const MOTE_COORDS = [
  { left: '16%', top: '36%', sx: '-14px', sy: '-20px', delay: '0ms', size: 18 },
  { left: '80%', top: '30%', sx: '16px', sy: '-22px', delay: '320ms', size: 16 },
  { left: '24%', top: '62%', sx: '-16px', sy: '-14px', delay: '640ms', size: 14 },
  { left: '74%', top: '58%', sx: '15px', sy: '-16px', delay: '920ms', size: 16 },
  { left: '48%', top: '12%', sx: '6px', sy: '-20px', delay: '480ms', size: 14 },
];

const BURST_SHARDS = [
  { bx: '-52px', by: '-44px' },
  { bx: '54px', by: '-46px' },
  { bx: '-62px', by: '12px' },
  { bx: '60px', by: '16px' },
  { bx: '-24px', by: '-62px' },
  { bx: '28px', by: '-60px' },
];

interface EyeGlowProfile {
  leftOpacity: number;
  rightOpacity: number;
  leftScaleX: number;
  leftScaleY: number;
  rightScaleX: number;
  rightScaleY: number;
  animClass: string;
  headDim: number;
}

function getEyeGlowProfile(face: FittyFace, waving: boolean): EyeGlowProfile {
  const boost = waving ? 0.14 : 0;
  switch (face) {
    case 'excited':
      return {
        leftOpacity: Math.min(0.82, 0.72 + boost),
        rightOpacity: Math.min(0.82, 0.72 + boost),
        leftScaleX: 1.08,
        leftScaleY: 1.08,
        rightScaleX: 1.08,
        rightScaleY: 1.08,
        animClass: 'fitty-eye-excited',
        headDim: 1.05,
      };
    case 'surprised':
      return {
        leftOpacity: 0.88,
        rightOpacity: 0.88,
        leftScaleX: 1.16,
        leftScaleY: 1.24,
        rightScaleX: 1.16,
        rightScaleY: 1.24,
        animClass: 'fitty-eye-still',
        headDim: 1.07,
      };
    case 'proud':
      return {
        leftOpacity: Math.min(0.75, 0.62 + boost),
        rightOpacity: Math.min(0.75, 0.62 + boost),
        leftScaleX: 1.05,
        leftScaleY: 0.68,
        rightScaleX: 1.05,
        rightScaleY: 0.68,
        animClass: 'fitty-eye-normal',
        headDim: 1.02,
      };
    case 'wink':
      return {
        leftOpacity: Math.min(0.78, 0.68 + boost),
        rightOpacity: 0.0,
        leftScaleX: 1.05,
        leftScaleY: 1.0,
        rightScaleX: 0.5,
        rightScaleY: 0.2,
        animClass: 'fitty-eye-still',
        headDim: 1.02,
      };
    case 'tired':
      return {
        leftOpacity: 0.26,
        rightOpacity: 0.26,
        leftScaleX: 0.88,
        leftScaleY: 0.44,
        rightScaleX: 0.88,
        rightScaleY: 0.44,
        animClass: 'fitty-eye-slow',
        headDim: 0.88,
      };
    case 'sleepy':
      return {
        leftOpacity: 0.08,
        rightOpacity: 0.08,
        leftScaleX: 0.68,
        leftScaleY: 0.24,
        rightScaleX: 0.68,
        rightScaleY: 0.24,
        animClass: 'fitty-eye-still',
        headDim: 0.78,
      };
    case 'worried-but-kind':
      return {
        leftOpacity: 0.58,
        rightOpacity: 0.58,
        leftScaleX: 0.96,
        leftScaleY: 0.86,
        rightScaleX: 0.96,
        rightScaleY: 0.86,
        animClass: 'fitty-eye-normal',
        headDim: 0.96,
      };
    case 'happy':
    default:
      return {
        leftOpacity: Math.min(1, 0.74 + boost),
        rightOpacity: Math.min(1, 0.74 + boost),
        leftScaleX: 1.12,
        leftScaleY: 0.94,
        rightScaleX: 1.12,
        rightScaleY: 0.94,
        animClass: 'fitty-eye-normal',
        headDim: waving ? 1.05 : 1.0,
      };
  }
}

/**
 * Pure soft radial-gradient eye-glow overlays positioned directly over Fitty's real
 * visor eye coordinates (46.9% / 53.1%, 10.2%). Blended via `mix-blend-mode: screen`
 * with fully transparent edges — ZERO rectangles, ZERO black boxes on any theme!
 */
const SoftEyeGlowOverlay: React.FC<{
  face: FittyFace;
  eyeBloom: string;
  lookX: number;
  lookY: number;
  waving: boolean;
}> = ({ face, eyeBloom, lookX, lookY, waving }) => {
  const p = getEyeGlowProfile(face, waving);
  const gx = Math.max(-2.4, Math.min(2.4, lookX * 2.4));
  const gy = Math.max(-1.6, Math.min(1.6, lookY * 1.6));

  const sharedSpot: React.CSSProperties = {
    position: 'absolute',
    width: '9.5%',
    height: '4.6%',
    borderRadius: '50%',
    background: eyeBloom,
    mixBlendMode: 'screen',
    pointerEvents: 'none',
    transition: 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms ease-out',
  };

  return (
    <div
      aria-hidden="true"
      data-testid="fitty-visor-eyes"
      data-face={face}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      {/* Left visor eye tight soft radial glow (exact real coordinate: 46.9%, 10.2%) */}
      <div
        className={p.animClass}
        style={{
          position: 'absolute',
          left: '44.2%',
          top: '8.9%',
          width: '5.4%',
          height: '2.7%',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            ...sharedSpot,
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: p.leftOpacity,
            transform: `translate3d(${gx}px, ${gy}px, 0) scale(${p.leftScaleX}, ${p.leftScaleY})`,
          }}
        />
      </div>

      {/* Right visor eye tight soft radial glow (exact real coordinate: 53.1%, 10.2%) */}
      <div
        className={face === 'wink' ? 'fitty-eye-still' : p.animClass}
        style={{
          position: 'absolute',
          left: '50.4%',
          top: '8.9%',
          width: '5.4%',
          height: '2.7%',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            ...sharedSpot,
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: p.rightOpacity,
            transform: `translate3d(${gx}px, ${gy}px, 0) scale(${p.rightScaleX}, ${p.rightScaleY})`,
          }}
        />
      </div>
    </div>
  );
};

export const FittyCharacter: React.FC<FittyCharacterProps> = ({
  charge,
  tier = 'spark',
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
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Replay one-shot animations (wave, jump, tumble, fly-in, victory, thumbs-up) cleanly
  // on repeated triggers WITHOUT unmounting/popping the DOM!
  useEffect(() => {
    const el = stageRef.current;
    if (!el || moveKey === 0 || typeof el.getAnimations !== 'function') return;
    for (const anim of el.getAnimations({ subtree: true })) {
      const timing = anim.effect?.getComputedTiming();
      if (timing && timing.iterations !== Infinity) {
        anim.cancel();
        anim.play();
      }
    }
  }, [moveKey, move]);

  useEffect(() => {
    if (forceImageError) {
      setImgFailed(true);
      onImageError?.();
    } else {
      setImgFailed(false);
    }
  }, [forceImageError, onImageError]);

  const spec = CHARGE_VISUALS[charge];
  const chargeFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;
  const evolve = tierSuitFilter(tier, charge, theme);
  const suitFilter = evolve === 'none' ? chargeFilter : `${evolve} ${chargeFilter}`.trim();
  const tierVis = TIER_VISUALS[tier];
  const energyColor = tierApplies(charge) && tier !== 'spark'
    ? (theme === 'light' ? tierVis.energyLight : tierVis.energyDark)
    : (theme === 'light' ? spec.energyLight : spec.energyDark);
  const bodyBloom = theme === 'light' ? spec.bodyBloomLight : spec.bodyBloomDark;
  const eyeBloom = theme === 'light' ? spec.eyeBloomLight : spec.eyeBloomDark;
  const eyeProfile = getEyeGlowProfile(face, move === 'wave');
  const moveClass =
    move === 'tumble' && doubleTumble ? 'fitty-move-tumble-double' : `fitty-move-${move}`;

  // Subtle finger-follow tracking & smooth face reaction posture (210ms blend, zero pop)
  const headTilt = Math.max(-7, Math.min(7, lookX * 7));
  const headFaceTilt =
    face === 'worried-but-kind'
      ? -6
      : face === 'wink'
        ? -5.5
        : face === 'tired'
          ? 4
          : face === 'sleepy'
            ? 7
            : face === 'proud'
              ? -2.5
              : 0;
  const headFaceY =
    face === 'proud'
      ? -2.5
      : face === 'surprised'
        ? -2
        : face === 'tired'
          ? 2.5
          : face === 'sleepy'
            ? 4.5
            : 0;

  // Low/exhausted natural arm & ribbon droop
  const armDroopLeft = charge === 'exhausted' ? -10 : charge === 'low' ? -5.5 : 0;
  const armDroopRight = -armDroopLeft;
  const handGlowOpacity =
    charge === 'full' ? 0.34 : charge === 'good' ? 0.18 : charge === 'low' ? 0.14 : 0.04;

  const wrapperVars = {
    '--fitty-hover-dur': `${spec.hoverDurationSec}s`,
    '--fitty-amp': `${spec.hoverAmplitudePx}px`,
    '--fitty-base-y': `${spec.hoverBaseOffsetPx}px`,
    '--fitty-ribbon-dur': `${spec.ribbonDurationSec}s`,
  } as React.CSSProperties;

  const handleImgErr = () => {
    setImgFailed(true);
    onImageError?.();
  };

  if (imgFailed) return null;

  // Soft radial-gradient luminous mote fill (green/lime from FitFlow tokens, zero flat squares)
  const moteGradient =
    theme === 'dark'
      ? 'radial-gradient(circle, rgba(232, 255, 160, 0.96) 0%, rgba(74, 222, 128, 0.52) 34%, rgba(74, 222, 128, 0) 70%)'
      : 'radial-gradient(circle, rgba(62, 127, 0, 0.72) 0%, rgba(74, 222, 128, 0.32) 38%, rgba(74, 222, 128, 0) 70%)';

  const content = (
    <div
      ref={stageRef}
      data-move-key={moveKey}
      style={{
        ...wrapperVars,
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'visible',
        transform:
          move === 'tilt'
            ? `translate3d(${lookX * 6}px, ${lookY * 4}px, 0) rotate(${headTilt}deg)`
            : undefined,
      }}
      className={`${moveClass} ${spec.flicker ? 'fitty-exhausted-flicker' : ''}`}
    >
      {/* Tight soft core bloom strictly behind Fitty (zero yellow-olive drop-shadow halo!) */}
      <div
        aria-hidden="true"
        data-testid="fitty-body-glow"
        className="fitty-core-bloom"
        style={{
          position: 'absolute',
          left: '14%',
          top: '10%',
          width: '72%',
          height: '66%',
          borderRadius: '50%',
          background: bodyBloom,
          mixBlendMode: theme === 'dark' ? 'screen' : 'normal',
          pointerEvents: 'none',
          transition: 'opacity 400ms ease-out',
        }}
      />

      <FittyOrbit side="back" charge={charge} color={energyColor} />

      {/* Unified 400ms smooth charge-colour transition across all 12 real-artwork layers */}
      <div
        data-testid="fitty-puppet"
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          overflow: 'visible',
          filter: suitFilter,
          transition: 'filter 400ms ease-out, opacity 400ms ease-out',
        }}
      >
        {/* 1 & 2. Independent Floating Translucent Glass Shard Layers */}
        <div data-part="shards-a" className="fitty-layer-shards-a" style={{ position: 'absolute', inset: 0 }}>
          <img src={layerShardsA} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
        </div>
        <div data-part="shards-b" className="fitty-layer-shards-b" style={{ position: 'absolute', inset: 0 }}>
          <img src={layerShardsB} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
        </div>

        {/* 3 & 4. Articulated Left & Right Legs (Hip Pivots) */}
        <div data-part="leg-left" className="fitty-layer-leg-l" style={{ position: 'absolute', inset: 0 }}>
          <img src={layerLegLeft} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
        </div>
        <div data-part="leg-right" className="fitty-layer-leg-r" style={{ position: 'absolute', inset: 0 }}>
          <img src={layerLegRight} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
        </div>

        {/* 5. TRUE 2-Joint Left Arm (Shoulder -> Elbow + Trailing Translucent Ribbons + Soft Hand Glow) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformOrigin: '37.6% 22.2%',
            transform: `rotate(${armDroopLeft}deg)`,
            transition: 'transform 400ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div data-part="arm-left-upper" className="fitty-layer-arm-l-upper" style={{ position: 'absolute', inset: 0 }}>
            <img src={layerArmLeftUpper} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
            <div data-part="arm-left-forearm" className="fitty-layer-arm-l-forearm" style={{ position: 'absolute', inset: 0 }}>
              <div data-part="ribbons-left" className="fitty-layer-ribbon-l" style={{ position: 'absolute', inset: 0 }}>
                <img src={layerRibbonsLeft} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
              </div>
              <img src={layerArmLeftForearm} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
              {/* Subtle tight radial left-wrist energy bloom (never obscures fingers!) */}
              <div
                aria-hidden="true"
                data-part="hand-glow-left"
                style={{
                  position: 'absolute',
                  left: '17.6%',
                  top: '39.4%',
                  width: '8.8%',
                  height: '7.6%',
                  borderRadius: '50%',
                  background: eyeBloom,
                  mixBlendMode: 'screen',
                  opacity: handGlowOpacity,
                  pointerEvents: 'none',
                  transition: 'opacity 360ms ease-out',
                }}
              />
            </div>
          </div>
        </div>

        {/* 6. Breathing Faceted Torso with Inpainted Obsidian Shoulder Sockets */}
        <div data-part="torso" className="fitty-layer-torso" style={{ position: 'absolute', inset: 0 }}>
          <img src={layerTorso} alt={t('Fitty, your FitFlow companion')} decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
        </div>

        {/* 7. TRUE 2-Joint Right Arm (Shoulder -> Elbow + Trailing Translucent Ribbons + Soft Hand Glow) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformOrigin: '62.4% 22.2%',
            transform: `rotate(${armDroopRight}deg)`,
            transition: 'transform 400ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div data-part="arm-right-upper" className="fitty-layer-arm-r-upper" style={{ position: 'absolute', inset: 0 }}>
            <img src={layerArmRightUpper} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
            <div data-part="arm-right-forearm" className="fitty-layer-arm-r-forearm" style={{ position: 'absolute', inset: 0 }}>
              <div data-part="ribbons-right" className="fitty-layer-ribbon-r" style={{ position: 'absolute', inset: 0 }}>
                <img src={layerRibbonsRight} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
              </div>
              <img src={layerArmRightForearm} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
              {/* Subtle tight radial right-wrist energy bloom (moves with waving hand!) */}
              <div
                aria-hidden="true"
                data-part="hand-glow-right"
                style={{
                  position: 'absolute',
                  left: '73.6%',
                  top: '39.4%',
                  width: '8.8%',
                  height: '7.6%',
                  borderRadius: '50%',
                  background: eyeBloom,
                  mixBlendMode: 'screen',
                  opacity: move === 'wave' ? Math.min(0.65, handGlowOpacity + 0.20) : handGlowOpacity,
                  pointerEvents: 'none',
                  transition: 'opacity 220ms ease-out',
                }}
              />
            </div>
          </div>
        </div>

        {/* 8. Articulated Helmet Head (Neck Pivot) + Pure Soft Radial Eye-Glow Overlay (ZERO black boxes!) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformOrigin: '50% 17.8%',
            transform: `translate3d(${lookX * 3}px, ${lookY * 2 + headFaceY}px, 0) rotate(${headTilt * 0.65 + headFaceTilt}deg)`,
            filter: `brightness(${eyeProfile.headDim})`,
            transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), filter 220ms ease-out',
          }}
        >
          <div data-part="head" className="fitty-layer-head" style={{ position: 'absolute', inset: 0 }}>
            <img src={layerHead} alt="" aria-hidden="true" decoding="async" onError={handleImgErr} style={LAYER_IMG_STYLE} />
            <SoftEyeGlowOverlay
              face={face}
              eyeBloom={eyeBloom}
              lookX={lookX}
              lookY={lookY}
              waving={move === 'wave'}
            />
          </div>
        </div>
      </div>

      <FittyOrbit side="front" charge={charge} color={energyColor} />

      {/* Soft feathered luminous energy motes when FULLY CHARGED (radial-gradient only, zero squares!) */}
      {spec.sparks && (
        <div aria-hidden="true" data-testid="fitty-sparks" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {MOTE_COORDS.map((p, i) => (
            <span
              key={i}
              className="fitty-mote"
              style={
                {
                  position: 'absolute',
                  left: p.left,
                  top: p.top,
                  width: p.size,
                  height: p.size,
                  borderRadius: '50%',
                  background: moteGradient,
                  mixBlendMode: theme === 'dark' ? 'screen' : 'normal',
                  animationDelay: p.delay,
                  '--sx': p.sx,
                  '--sy': p.sy,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Translucent luminous flare burst on milestone (7/30/100), goal done, or exit */}
      {shardBurst && (
        <div aria-hidden="true" data-testid="fitty-shard-burst" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {BURST_SHARDS.map((s, i) => (
            <span
              key={i}
              className="fitty-burst-shard"
              style={
                {
                  position: 'absolute',
                  left: '48%',
                  top: '40%',
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: moteGradient,
                  mixBlendMode: theme === 'dark' ? 'screen' : 'normal',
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
    'data-tier': tier,
    'data-move': move,
    'data-face': face,
    'data-glow-token': spec.glowToken,
    'data-energy-color': energyColor,
    className: `relative inline-flex items-center justify-center select-none ${hidden ? 'fitty-paused' : ''} ${className}`,
  };

  if (interactive && onTap) {
    return (
      <button
        type="button"
        onClick={onTap}
        aria-label={t('Tap Fitty')}
        style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer', overflow: 'visible' }}
        {...commonProps}
      >
        {content}
      </button>
    );
  }

  return (
    <div style={{ overflow: 'visible' }} {...commonProps}>
      {content}
    </div>
  );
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
