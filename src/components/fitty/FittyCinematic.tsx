import React, { useEffect, useRef, useState } from 'react';
import { tierSuitFilter, type FittyTier } from './fittyTier';
import cinematicPosterUrl from '../../assets/fitty/fitty-cinematic-poster.webp';
import endholdBgUrl from '../../assets/fitty/fitty-endhold-bg.webp';
import endholdFgUrl from '../../assets/fitty/fitty-endhold-fg.webp';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';

export interface FittyCinematicProps {
  src: string;
  /** The picture before the film starts; its own first frame, or it jumps. */
  poster?: string;
  variant: 'full' | 'fast';
  charge: FittyChargeLevel;
  theme: 'dark' | 'light';
  muted: boolean;
  playKey?: number;
  onEnded?: () => void;
  onError?: () => void;
  onTimeUpdate?: (seconds: number) => void;
  className?: string;
  /** The streak tier: the intro wears the same colour as Home. */
  tier?: FittyTier;
}

interface HoldParticle {
  angle: number;
  dist: number;
  maxDist: number;
  speed: number;
  size: number;
  driftY: number;
  alpha: number;
  isShard: boolean;
  rot: number;
  rotSpeed: number;
}

function seedParticle(initial = false): HoldParticle {
  const angle = Math.random() * Math.PI * 2;
  const maxDist = 0.24 + Math.random() * 0.34;
  return {
    angle,
    dist: initial ? 0.04 + Math.random() * maxDist : 0.04 + Math.random() * 0.08,
    maxDist,
    speed: 0.045 + Math.random() * 0.075,
    size: 1.6 + Math.random() * 2.8,
    driftY: -0.015 - Math.random() * 0.035,
    alpha: 0.55 + Math.random() * 0.45,
    isShard: Math.random() < 0.16,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 1.4,
  };
}

/**
 * 60fps behind-character ambient screen-color particle canvas.
 * Streams glowing neon-emerald embers & crystal glints continuously BEHIND Fitty's
 * foreground silhouette after he finishes saying "Let's get started", so Fitty stays
 * poised in his exact pose while the background stays alive.
 */
const BehindCharacterParticles: React.FC<{ active: boolean }> = ({ active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const particles: HoldParticle[] = Array.from({ length: 76 }, () => seedParticle(true));
    let rafId = 0;
    let lastTs = performance.now();
    let pulseTime = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.visibilityState === 'hidden') {
        lastTs = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      if (!reducedMotion) pulseTime += dt;

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.47;

      // Soft breathing emerald screen-color aura behind Fitty's shoulders & head
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const auraPulse = 0.16 + 0.06 * Math.sin(pulseTime * 1.9);
      const auraGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, w * 0.54);
      auraGrad.addColorStop(0, `rgba(36, 242, 112, ${auraPulse.toFixed(3)})`);
      auraGrad.addColorStop(0.48, `rgba(18, 168, 74, ${(auraPulse * 0.45).toFixed(3)})`);
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, h * 0.16, w, h * 0.64);

      // Draw 76 flowing embers & emerald shard glints streaming outward & upward behind Fitty
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!reducedMotion) {
          p.dist += p.speed * dt;
          p.rot += p.rotSpeed * dt;
          if (p.dist >= p.maxDist) {
            particles[i] = seedParticle(false);
            continue;
          }
        }

        const life = p.dist / p.maxDist;
        const fade = Math.sin(life * Math.PI);
        const px = cx + Math.cos(p.angle) * (p.dist * w * 1.12);
        const py = cy + Math.sin(p.angle) * (p.dist * h * 0.42) + p.driftY * life * h;

        // Soft vertical window fade matching the 9:16 video hero band (y in 20%..74%)
        const bandFade =
          Math.min(1, Math.max(0, (py - h * 0.2) / (h * 0.08))) *
          Math.min(1, Math.max(0, (h * 0.74 - py) / (h * 0.08)));
        const a = p.alpha * fade * bandFade;
        if (a <= 0.01) continue;

        ctx.save();
        ctx.translate(px, py);

        if (p.isShard) {
          // Crisp translucent emerald crystal splinter
          ctx.rotate(p.rot);
          const sw = p.size * 1.5;
          const sh = p.size * 3.2;
          ctx.fillStyle = `rgba(38, 238, 126, ${(a * 0.55).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(0, -sh);
          ctx.lineTo(sw, -sh * 0.15);
          ctx.lineTo(0, sh);
          ctx.lineTo(-sw * 0.8, sh * 0.1);
          ctx.closePath();
          ctx.fill();
        } else {
          // Motion-streaked glowing neon-emerald screen-color spark
          ctx.rotate(p.angle);
          const r = p.size * 2.4;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
          g.addColorStop(0, `rgba(225, 255, 200, ${a.toFixed(3)})`);
          g.addColorStop(0.32, `rgba(72, 255, 118, ${(a * 0.75).toFixed(3)})`);
          g.addColorStop(1, 'rgba(24, 220, 90, 0)');
          ctx.fillStyle = g;
          ctx.scale(1.65, 0.85);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="fitty-hold-particles"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    />
  );
};

/**
 * Full-bleed 9:16 portrait video stage for Fitty's cinematic entry sequence.
 * On the full 15s intro, as soon as Fitty finishes speaking "Let's get started",
 * crossfades into the live End-Hold stage where Fitty stays poised in his exact
 * final pose while glowing screen-color particles flow continuously behind him.
 */
export const FittyCinematic: React.FC<FittyCinematicProps> = ({
  src,
  poster = cinematicPosterUrl,
  variant,
  charge,
  theme,
  muted,
  playKey = 0,
  onEnded,
  onError,
  onTimeUpdate,
  className = '',
  tier = 'spark',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [holdActive, setHoldActive] = useState(false);
  const spec = CHARGE_VISUALS[charge];
  const chargeFilter = theme === 'light' ? spec.suitFilterLight : spec.suitFilterDark;
  const tierFilter = tierSuitFilter(tier, charge, theme);
  const suitFilter = [chargeFilter, tierFilter].filter((f) => f && f !== 'none').join(' ') || 'none';

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
  }, [muted]);

  useEffect(() => {
    setHoldActive(false);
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
      data-hold-active={holdActive ? 'true' : 'false'}
      className={`relative w-full h-full overflow-hidden flex items-center justify-center ${className}`}
      style={{ backgroundColor: '#04060A' }}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        autoPlay
        muted={muted}
        playsInline
        preload="auto"
        onEnded={() => {
          if (variant === 'full') setHoldActive(true);
          onEnded?.();
        }}
        onError={onError}
        onTimeUpdate={(e) => {
          const sec = e.currentTarget.currentTime;
          // Smoothly engage live behind-character particle hold right after "Let's get started" (~14.55s)
          if (variant === 'full' && sec >= 14.55 && !holdActive) {
            setHoldActive(true);
          }
          onTimeUpdate?.(sec);
        }}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          filter: suitFilter,
          transition: 'filter 400ms ease-out',
        }}
      />

      {/* Live Post-Speech Hold Stage: Fitty stays poised while behind-particles flow continuously! */}
      {variant === 'full' && (
        <div
          data-testid="fitty-end-hold"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: holdActive ? 1 : 0,
            pointerEvents: 'none',
            filter: suitFilter,
            transition: 'opacity 380ms ease-out, filter 400ms ease-out',
          }}
        >
          {/* 1. Spark-free dark emerald ambient void backdrop */}
          <img
            src={endholdBgUrl}
            alt=""
            decoding="async"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
          />

          {/* 2. 60fps live flowing screen-color particles BEHIND Fitty */}
          <BehindCharacterParticles active={holdActive} />

          {/* 3. Fitty's exact poised foreground silhouette sitting IN FRONT OF the flowing particles */}
          <img
            src={endholdFgUrl}
            alt=""
            decoding="async"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>
      )}
    </div>
  );
};
