import React, { Component, useEffect, useState } from 'react';
import { t } from '../i18n/i18n';
import type { CharacterTheme, FlowStateId, StreakTierId } from './characterEngine';

const TIER_STROKE: Record<StreakTierId, string> = {
  spark: '#CCFF00',
  blaze: '#FF5A1F',
  volt: '#00F5FF',
  apex: '#FFB800',
};

const TIER_STROKE_LIGHT: Record<StreakTierId, string> = {
  spark: '#3E7F00',
  blaze: '#C93A00',
  volt: '#007F9A',
  apex: '#A36A00',
};

/** Inline SVG armor silhouette shown if an artwork file fails to load. */
const CharacterSvgFallback: React.FC<{
  tierId: StreakTierId;
  flowState: FlowStateId;
  theme: CharacterTheme;
}> = ({ tierId, flowState, theme }) => {
  const stroke = theme === 'light' ? TIER_STROKE_LIGHT[tierId] : TIER_STROKE[tierId];
  const dimmed = flowState === 'low' || flowState === 'broken';
  return (
    <div
      data-testid="character-fallback-svg"
      className="w-full h-full flex flex-col items-center justify-center gap-2 p-4"
      role="img"
      aria-label={t('FitFlow companion fallback graphic')}
    >
      <svg viewBox="0 0 120 180" className="w-28 h-44" aria-hidden="true">
        <circle cx="60" cy="30" r="16" fill="none" stroke={stroke} strokeWidth="2.5" opacity={dimmed ? 0.45 : 0.95} />
        <path
          d="M34 56 L86 56 L78 112 L42 112 Z"
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          opacity={dimmed ? 0.45 : 0.95}
        />
        <path d="M46 66 L74 96 M74 66 L46 96" stroke={stroke} strokeWidth="3" strokeLinecap="round" opacity={dimmed ? 0.35 : 1} />
        <path d="M44 114 L38 166 M76 114 L82 166" stroke={stroke} strokeWidth="3" strokeLinecap="round" opacity={dimmed ? 0.4 : 0.9} />
      </svg>
      <span className="text-[11px] font-medium text-text-dim">{t('Offline visual')}</span>
    </div>
  );
};

export interface CharacterPortraitProps {
  src: string;
  tierId: StreakTierId;
  flowState: FlowStateId;
  theme: CharacterTheme;
  dimmed: boolean;
  elevated: boolean;
  usesTransparentHero?: boolean;
  forceError?: boolean;
  borderless?: boolean;
  bounceKey?: number;
  onTap?: () => void;
  alt: string;
  className?: string;
}

export const CharacterPortrait: React.FC<CharacterPortraitProps> = ({
  src,
  tierId,
  flowState,
  theme,
  dimmed,
  elevated,
  usesTransparentHero = false,
  forceError = false,
  borderless = false,
  bounceKey = 0,
  onTap,
  alt,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, forceError]);

  const showFallback = forceError || failed || !src;
  const animClass =
    flowState === 'full'
      ? 'ff-char-anim-full'
      : flowState === 'low'
        ? 'ff-char-anim-low'
        : flowState === 'broken'
          ? 'ff-char-anim-broken'
          : 'ff-char-anim-standby';

  const stageStyle: React.CSSProperties = borderless
    ? {
        backgroundColor: usesTransparentHero && theme === 'light' ? 'transparent' : theme === 'light' ? '#101417' : 'transparent',
      }
    : {
        backgroundColor: usesTransparentHero && theme === 'light' ? 'var(--surface)' : '#101417',
      };

  const imgMaskStyle: React.CSSProperties = usesTransparentHero
    ? {}
    : borderless && theme === 'dark'
      ? {
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 82% at 50% 48%, black 52%, transparent 96%)',
          maskImage:
            'radial-gradient(ellipse 68% 82% at 50% 48%, black 52%, transparent 96%)',
        }
      : {
          WebkitMaskImage:
            'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)',
          maskImage:
            'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)',
        };

  const inner = showFallback ? (
    <CharacterSvgFallback tierId={tierId} flowState={flowState} theme={theme} />
  ) : (
    <div
      key={bounceKey > 0 ? `tap-${bounceKey}` : 'idle'}
      className={`w-full h-full flex items-center justify-center ${bounceKey > 0 ? 'ff-char-tap-bounce' : ''}`}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          objectPosition: 'center',
          ...imgMaskStyle,
        }}
        className={`select-none transition-all duration-300 ease-out ${animClass} ${
          flowState === 'broken'
            ? 'opacity-75 saturate-50 scale-95'
            : dimmed
              ? 'opacity-80 brightness-75 saturate-75'
              : elevated
                ? 'opacity-100 brightness-110'
                : 'opacity-100'
        }`}
      />
    </div>
  );

  const containerClass = borderless
    ? `relative overflow-hidden ${
        !usesTransparentHero && theme === 'light' ? 'rounded-xl border border-white/[0.08]' : 'rounded-xl'
      } flex items-center justify-center ${className}`
    : `relative overflow-hidden rounded-xl border border-white/[0.08] flex items-center justify-center transition-all duration-200 ease-out ${className}`;

  if (onTap) {
    return (
      <button
        type="button"
        onClick={onTap}
        data-testid="character-stage"
        data-flow-state={flowState}
        data-tier={tierId}
        aria-label={t('Tap companion to interact')}
        style={stageStyle}
        className={`${containerClass} cursor-pointer focus-visible:outline-none`}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      data-testid="character-stage"
      data-flow-state={flowState}
      data-tier={tierId}
      style={stageStyle}
      className={containerClass}
    >
      {inner}
    </div>
  );
};

export interface StreakFlameCrestProps {
  src: string;
  tierId: StreakTierId;
  theme: CharacterTheme;
  size?: number;
  alive?: boolean;
  forceError?: boolean;
  alt: string;
}

export const StreakFlameCrest: React.FC<StreakFlameCrestProps> = ({
  src,
  tierId,
  theme,
  size = 36,
  alive = false,
  forceError = false,
  alt,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, forceError]);

  const stroke = theme === 'light' ? TIER_STROKE_LIGHT[tierId] : TIER_STROKE[tierId];

  if (forceError || failed || !src) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        role="img"
        aria-label={alt}
        data-testid="flame-fallback-svg"
        className={`shrink-0 ${alive ? 'ff-flame-alive' : ''}`}
      >
        <path
          d="M18 4 C23 11, 27 16, 27 22 A9 9 0 0 1 9 22 C9 16, 13 11, 18 4 Z"
          fill="none"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M18 14 C20 18, 22 20, 22 23 A4 4 0 0 1 14 23 C14 20, 16 18, 18 14 Z" fill={stroke} opacity="0.45" />
      </svg>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`object-contain shrink-0 select-none ${alive ? 'ff-flame-alive' : ''}`}
    />
  );
};

export interface EnergyOrbMarkProps {
  src: string;
  score: number;
  theme: CharacterTheme;
  size?: number;
  forceError?: boolean;
  alt: string;
}

export const EnergyOrbMark: React.FC<EnergyOrbMarkProps> = ({
  src,
  score,
  theme,
  size = 34,
  forceError = false,
  alt,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, forceError]);

  const stroke = theme === 'light' ? '#3E7F00' : '#CCFF00';
  const dimClass = score <= 10 ? 'opacity-45 grayscale' : score < 50 ? 'opacity-85' : 'opacity-100';

  if (forceError || failed || !src) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        role="img"
        aria-label={alt}
        data-testid="orb-fallback-svg"
        className={`shrink-0 transition-opacity duration-200 ${dimClass}`}
      >
        <circle cx="18" cy="18" r="13" fill="none" stroke={stroke} strokeWidth="2.4" />
        <path d="M20 9 L13 19 H18 L16 27 L23 17 H18 Z" fill={stroke} />
      </svg>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`object-contain shrink-0 select-none transition-all duration-200 ease-out ${dimClass}`}
    />
  );
};

interface BoundaryState {
  hasError: boolean;
}

/** Isolates the character feature so any unexpected error degrades gracefully and never crashes a screen. */
export class CharacterErrorBoundary extends Component<
  { children: React.ReactNode; onReset?: () => void },
  BoundaryState
> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          data-testid="character-error-boundary"
          className="p-4 rounded-xl bg-surface-2 border border-white/[0.08] text-center space-y-2"
        >
          <p className="text-sm font-semibold text-white">{t('Companion unavailable')}</p>
          <p className="text-xs text-text-dim">{t('Your streak and workouts are safe.')}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false });
              this.props.onReset?.();
            }}
            className="min-h-[48px] px-4 rounded-full bg-accent text-bg text-xs font-bold"
          >
            {t('Reload companion')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
