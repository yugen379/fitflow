import React, { useCallback, useEffect, useRef, useState } from 'react';
import idleSrc from '../../assets/fitty/video/fitty-idle.mp4';
import pointSrc from '../../assets/fitty/video/fitty-point.mp4';
import punchSrc from '../../assets/fitty/video/fitty-punch.mp4';
import posterSrc from '../../assets/fitty/video/fitty-idle-poster.webp';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';
import { tierSuitFilter, type FittyTier } from './fittyTier';
import { t } from '../../i18n/i18n';

// Fitty as the real 3D character from the hero footage: matte black armour, green X-straps,
// real hands. Idle loops (boomerang), tap = point / punch, then back to idle.
// Tier colour is a hue shift of the GREEN only (black stays black). Pauses when off-screen
// or the tab is hidden, and shows a still frame under reduced motion.

export type FittyClip = 'idle' | 'point' | 'punch';
const SRC: Record<FittyClip, string> = { idle: idleSrc, point: pointSrc, punch: punchSrc };

export interface FittyVideoProps {
  charge: FittyChargeLevel;
  tier: FittyTier;
  theme: 'dark' | 'light';
  /** Play a one-off reaction (e.g. 'punch' on tier-up). Change `reactKey` to retrigger. */
  react?: Exclude<FittyClip, 'idle'> | null;
  reactKey?: number;
  interactive?: boolean;
  onTap?: () => void;
  className?: string;
}

export const FittyVideo: React.FC<FittyVideoProps> = ({
  charge, tier, theme, react = null, reactKey = 0, interactive = true, onTap: onTapped, className = '',
}) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [clip, setClip] = useState<FittyClip>('idle');
  const [tapCount, setTapCount] = useState(0);
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => { if (react) setClip(react); }, [react, reactKey]);

  // swap source, always play from the start
  useEffect(() => {
    const v = ref.current;
    if (!v || reduced) return;
    v.load();
    v.play().catch(() => { /* autoplay blocked: poster stays */ });
  }, [clip, reduced]);

  // pause when off-screen / tab hidden (battery)
  useEffect(() => {
    const v = ref.current;
    if (!v || reduced) return;
    const vis = () => { if (document.visibilityState === 'hidden') v.pause(); else v.play().catch(() => {}); };
    document.addEventListener('visibilitychange', vis);
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); })
      : null;
    io?.observe(v);
    return () => { document.removeEventListener('visibilitychange', vis); io?.disconnect(); };
  }, [reduced]);

  const onTap = useCallback(() => {
    if (!interactive) return;
    onTapped?.();
    setTapCount((n) => n + 1);
    setClip((c) => (c !== 'idle' ? c : tapCount % 2 === 0 ? 'point' : 'punch'));
  }, [interactive, tapCount, onTapped]);

  const spec = CHARGE_VISUALS[charge];
  const chargeFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;
  const evolve = tierSuitFilter(tier, charge, theme);
  const filter = [evolve === 'none' ? '' : evolve, chargeFilter].join(' ').trim() || 'none';
  // dim a drained Fitty further so it reads as low power
  const dim = charge === 'exhausted' ? 0.55 : charge === 'low' ? 0.8 : 1;

  return (
    <button
      type="button"
      onClick={onTap}
      data-testid="fitty-video"
      aria-label={t('Tap Fitty')}
      data-clip={clip}
      data-tier={tier}
      data-charge={charge}
      className={`relative block overflow-hidden rounded-2xl p-0 border-0 ${className}`}
      style={{
        background: theme === 'dark' ? 'transparent' : '#05080A',
        cursor: interactive ? 'pointer' : 'default',
        WebkitMaskImage: theme === 'dark' ? 'radial-gradient(closest-side, #000 52%, rgba(0,0,0,0.55) 74%, transparent 100%)' : undefined,
        maskImage: theme === 'dark' ? 'radial-gradient(closest-side, #000 52%, rgba(0,0,0,0.55) 74%, transparent 100%)' : undefined,
      }}
    >
      <video
        ref={ref}
        src={SRC[clip]}
        poster={posterSrc}
        muted
        playsInline
        autoPlay={!reduced}
        loop={clip === 'idle'}
        preload="auto"
        disablePictureInPicture
        onEnded={() => { if (clip !== 'idle') setClip('idle'); }}
        style={{
          width: '100%', height: '100%', objectFit: 'cover', display: 'block',
          filter, opacity: dim, transition: 'filter 400ms ease-out, opacity 400ms ease-out',
          pointerEvents: 'none',
        }}
      />
    </button>
  );
};
