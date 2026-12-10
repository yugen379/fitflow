// A lightning strike for the set combo: a jagged bolt from the top of the screen
// into its lower part, with spark debris where it lands. Flat fills, no glow.
import React, { useEffect, useRef } from 'react';

const REVEAL_MS = 110;
const END_MS = 1100;
/** Bolt colours: the outer bolt, its bright core, and the three spark colours. */
export interface BoltColours { outer: string; core: string; sparks: [string, string, string] }

type Point = [number, number];

const jagged = (from: Point, to: Point, joints: number, spread: number): Point[] =>
  Array.from({ length: joints + 1 }, (_, i) => {
    const k = i / joints;
    const side = i === 0 || i === joints ? 0 : (i % 2 ? 1 : -1) * spread * (0.35 + Math.random() * 0.65);
    return [from[0] + (to[0] - from[0]) * k + side, from[1] + (to[1] - from[1]) * k];
  });

const stroke = (ctx: CanvasRenderingContext2D, points: Point[], shown: number, wide: number, thin: number, color: string): void => {
  ctx.strokeStyle = color;
  const segments = points.length - 1;
  for (let i = 0; i < segments && i < shown * segments; i++) {
    const part = Math.min(1, shown * segments - i);
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    ctx.lineWidth = wide + (thin - wide) * (i / segments);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + (x2 - x1) * part, y1 + (y2 - y1) * part);
    ctx.stroke();
  }
};

/** `delay` is the ms from mount to the strike. */
export const LightningStrike: React.FC<{ delay: number; colours: BoltColours }> = ({ delay, colours }) => {
  const { outer: GOLD, core: PALE } = colours;
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * scale;
    canvas.height = h * scale;
    const hit: Point = [w * 0.5, h * 0.74];
    const build = () => {
      const main = jagged([w * 0.62, -12], hit, 8, w * 0.09);
      return {
        main,
        branches: [
          jagged(main[3], [main[3][0] - w * 0.24, main[3][1] + h * 0.11], 4, w * 0.035),
          jagged(main[5], [main[5][0] + w * 0.22, main[5][1] + h * 0.09], 3, w * 0.03),
        ],
      };
    };
    // three shapes, swapped in turn, make the bolt flicker
    const shapes = [build(), build(), build()];
    const sparks = Array.from({ length: 36 }, (_, i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      const speed = 180 + Math.random() * 420;
      return {
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 0.4 + Math.random() * 0.45,
        size: 3 + Math.random() * 6, spin: Math.random() * 12 - 6, color: colours.sparks[i % 3],
      };
    });
    const start = performance.now() + delay;
    let frame = 0;
    const draw = (now: number) => {
      const ms = now - start;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (ms >= END_MS) return;
      if (ms >= 0) {
        const alpha = ms < 420 ? 1 : Math.max(0, 1 - (ms - 420) / 260);
        if (alpha > 0) {
          const shape = shapes[ms < 220 ? 0 : ms < 330 ? 1 : 2];
          const shown = Math.min(1, ms / REVEAL_MS);
          ctx.globalAlpha = alpha;
          ctx.lineCap = 'round';
          stroke(ctx, shape.main, shown, 18, 7, GOLD);
          stroke(ctx, shape.main, shown, 7, 2.5, PALE);
          shape.branches.forEach((b) => stroke(ctx, b, Math.max(0, shown * 2 - 1), 7, 2, GOLD));
        }
        const t = (ms - REVEAL_MS) / 1000;
        if (t > 0) {
          if (t < 0.28) {
            ctx.globalAlpha = 1 - t / 0.28;
            ctx.strokeStyle = GOLD;
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.ellipse(hit[0], hit[1], 20 + t * 600, 6 + t * 130, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          sparks.forEach((p) => {
            if (t >= p.life) return;
            ctx.save();
            ctx.translate(hit[0] + p.vx * t, hit[1] + p.vy * t + 450 * t * t);
            ctx.rotate(p.spin * t);
            ctx.globalAlpha = 1 - t / p.life;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.moveTo(0, -p.size * 1.6);
            ctx.lineTo(p.size * 0.7, p.size * 0.2);
            ctx.lineTo(-p.size * 0.4, p.size);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          });
        }
        ctx.globalAlpha = 1;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one strike per mount
  }, [delay]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden="true" />;
};
