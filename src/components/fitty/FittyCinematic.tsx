import React, { useEffect, useRef } from 'react';
import cinematicPosterUrl from '../../assets/fitty/fitty-cinematic-poster.webp';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';

export interface FittyCinematicProps {
  src: string;
  variant: 'full' | 'fast';
  charge: FittyChargeLevel;
  theme: 'dark' | 'light';
  muted: boolean;
  playKey?: number;
  onEnded?: () => void;
  onError?: () => void;
  onTimeUpdate?: (seconds: number) => void;
  className?: string;
}

/**
 * Full-bleed 9:16 portrait video stage for Fitty's cinematic entry sequence.
 * Fits 100% inside a 9:16 phone viewport with live 400ms charge-colour tinting,
 * visibility-aware pause/resume, and automatic fallback hooks.
 */
export const FittyCinematic: React.FC<FittyCinematicProps> = ({
  src,
  variant,
  charge,
  theme,
  muted,
  playKey = 0,
  onEnded,
  onError,
  onTimeUpdate,
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const spec = CHARGE_VISUALS[charge];
  const suitFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
  }, [muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    try {
      v.currentTime = 0;
    } catch {
      // Ignore seek error before metadata loads
    }
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!v.muted) {
          v.muted = true;
          v.play().catch(() => {});
        }
      });
    }
  }, [playKey, src]);

  useEffect(() => {
    const onVis = () => {
      const v = videoRef.current;
      if (!v) return;
      if (document.visibilityState === 'hidden') {
        v.pause();
      } else if (!v.ended) {
        v.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  return (
    <div
      data-testid="fitty-cinematic"
      data-variant={variant}
      data-charge={charge}
      className={`relative w-full h-full overflow-hidden flex items-center justify-center ${className}`}
      style={{ backgroundColor: '#04060A' }}
    >
      <video
        ref={videoRef}
        src={src}
        poster={cinematicPosterUrl}
        autoPlay
        muted={muted}
        playsInline
        preload="auto"
        onEnded={onEnded}
        onError={onError}
        onTimeUpdate={(e) => onTimeUpdate?.(e.currentTarget.currentTime)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          filter: suitFilter,
          transition: 'filter 400ms ease-out',
        }}
      />
    </div>
  );
};
