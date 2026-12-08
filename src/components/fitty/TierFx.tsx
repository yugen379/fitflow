// Two canvases that bring the still artwork to life: a flame whose upper tongues
// sway while its crest stays put, and rising shards in the tier's colours.
// Both stop under reduced motion and while the tab is hidden (rAF does that).
import React, { useEffect, useRef } from 'react';

const still = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const dpr = (): number => Math.min(2, window.devicePixelRatio || 1);

export const LivingEmblem: React.FC<{ src: string; size: number }> = ({ src, size }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const img = new Image();
    let frame = 0;
    const draw = (now: number) => {
      const t = now / 1000;
      const { width: w, height: h } = canvas;
      const scale = Math.min((w * 0.92) / img.width, (h * 0.96) / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const left = (w - dw) / 2;
      const top = (h - dh) / 2;
      ctx.clearRect(0, 0, w, h);
      const slices = 56;
      for (let i = 0; i < slices; i++) {
        const y = i / slices;
        // 1 at the tip, 0 from the crest down.
        const lift = Math.max(0, (0.68 - y) / 0.68);
        const dx = still() ? 0 : Math.sin(t * 5.2 - y * 11) * lift * dw * 0.032 + Math.sin(t * 8.7 - y * 23) * lift * dw * 0.012;
        const stretch = still() ? 0 : Math.sin(t * 3.4) * lift * dh * 0.022;
        ctx.drawImage(img, 0, y * img.height, img.width, img.height / slices + 1, left + dx, top + y * dh - stretch, dw, dh / slices + 1.5);
      }
      if (!still()) frame = requestAnimationFrame(draw);
    };
    img.onload = () => { frame = requestAnimationFrame(draw); };
    img.src = src;
    return () => { img.onload = null; cancelAnimationFrame(frame); };
  }, [src]);
  return <canvas ref={ref} width={size * dpr()} height={size * dpr()} style={{ width: size, height: size }} aria-hidden="true" />;
};

export const Embers: React.FC<{ colors: readonly string[]; count?: number; speed?: number }> = ({ colors, count = 34, speed = 1 }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || still()) return;
    const scale = dpr();
    canvas.width = canvas.clientWidth * scale;
    canvas.height = canvas.clientHeight * scale;
    const spawn = (anywhere: boolean) => ({
      x: Math.random() * canvas.width,
      y: anywhere ? Math.random() * canvas.height : canvas.height + 20,
      r: (1.5 + Math.random() * 4.5) * scale,
      v: (14 + Math.random() * 46) * scale * speed,
      sway: Math.random() * Math.PI * 2,
      spin: Math.random() * 2 - 1,
      color: colors[Math.floor(Math.random() * colors.length)],
    });
    const parts = Array.from({ length: count }, () => spawn(true));
    let last = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach((p, i) => {
        p.y -= p.v * dt;
        p.sway += dt * 2;
        if (p.y < -20) parts[i] = spawn(false);
        // a thin crystal shard, like the ones in the artwork
        ctx.save();
        ctx.translate(p.x + Math.sin(p.sway) * 8 * scale, p.y);
        ctx.rotate(p.sway * p.spin);
        ctx.globalAlpha = Math.min(0.85, p.y / canvas.height + 0.1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.r * 1.8);
        ctx.lineTo(p.r * 0.6, 0);
        ctx.lineTo(0, p.r * 1.8);
        ctx.lineTo(-p.r * 0.6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [colors, count, speed]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />;
};
