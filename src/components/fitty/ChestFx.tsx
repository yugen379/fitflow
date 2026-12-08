// The opening of the drawn chest: turning light rays behind it, a flash, and XP
// crystals that bounce on the floor and then fly into the counter. Plus the XP
// burst on the result screen. Canvas only: no library, no files.
import React, { useEffect, useRef } from 'react';

const W = 600;
const H = 700;
const MOUTH = { x: 300, y: 440 };
const FLOOR = 650;
const HUD = { x: 74, y: 44 };
const LIDOFF = 0.15; // the shake before the lid goes
const FLY = 1.73;    // crystals leave the floor
const FLIGHT = 0.5;
const COLORS = ['#CCFF00', '#CCFF00', '#FFB800'];

const crystal = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s * 1.5);
  ctx.lineTo(x + s * 0.75, y - s * 0.2);
  ctx.lineTo(x, y + s * 1.2);
  ctx.lineTo(x - s * 0.75, y - s * 0.2);
  ctx.closePath();
  ctx.fill();
};

const useScene = (draw: (ctx: CanvasRenderingContext2D, time: number, dt: number) => void, width = W, height = H, style?: React.CSSProperties) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const saved = useRef(draw);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const start = performance.now();
    let last = start;
    let frame = 0;
    const tick = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      saved.current(ctx, (now - start) / 1000, Math.min(0.05, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} width={width} height={height} className="pointer-events-none absolute inset-0 h-full w-full" style={style} aria-hidden="true" />;
};

// the rays fade out before the canvas edge, never cut flat
const FADE = 'radial-gradient(closest-side at 50% 63%, #000 45%, transparent 100%)';
const SOFT_EDGE: React.CSSProperties = { maskImage: FADE, WebkitMaskImage: FADE };

/** Behind the chest. */
export const ChestRays: React.FC = () => useScene((ctx, time) => {
  const grow = Math.min(1, Math.max(0, (time - LIDOFF) / 0.45));
  if (!grow) return;
  ctx.save();
  ctx.translate(MOUTH.x, MOUTH.y);
  ctx.scale(grow, grow);
  ctx.rotate((time / 8) * Math.PI * 2);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const half = 0.06 + (i % 3) * 0.03;
    const long = 330 + (i % 4) * 30;
    const rgb = i % 2 ? '255,184,0' : '204,255,0';
    const paint = ctx.createRadialGradient(0, 0, 0, 0, 0, long);
    paint.addColorStop(0, `rgba(${rgb},0.4)`);
    paint.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = paint;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - half) * long, Math.sin(a - half) * long);
    ctx.lineTo(Math.cos(a + half) * long, Math.sin(a + half) * long);
    ctx.fill();
  }
  ctx.restore();
}, W, H, SOFT_EDGE);

/** In front of the chest: flash, sparks, and the crystals that pay out. */
export const ChestBurst: React.FC = () => {
  const orbs = useRef(Array.from({ length: 9 }, (_, i) => ({
    x: MOUTH.x, y: MOUTH.y, vx: (i - 4) * 52 + Math.random() * 28 - 14, vy: -(520 + Math.random() * 180),
    floor: FLOOR - Math.random() * 26, from: LIDOFF + 0.05 + i * 0.033, leave: FLY + i * 0.05,
  })));
  const sparks = useRef(Array.from({ length: 22 }, (_, i) => ({
    angle: -Math.PI / 2 + (i / 22 - 0.5) * 4.4 + Math.random() * 0.24 - 0.12, speed: 430 + Math.random() * 330,
  })));
  return useScene((ctx, time, dt) => {
    const since = time - LIDOFF;
    if (since < 0) return;
    if (since < 0.3) {
      const flash = ctx.createRadialGradient(MOUTH.x, MOUTH.y, 0, MOUTH.x, MOUTH.y, 280);
      flash.addColorStop(0, '#FFFFFF');
      flash.addColorStop(0.3, 'rgba(255,241,184,0.8)');
      flash.addColorStop(1, 'rgba(255,184,0,0)');
      ctx.globalAlpha = 0.95 * (1 - since / 0.3);
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, W, H);
    }
    if (since < 0.6) {
      ctx.globalAlpha = 1 - since / 0.6;
      const reach = (1 - Math.exp(-3.2 * since)) / 3.2;
      sparks.current.forEach((p, i) => crystal(ctx,
        MOUTH.x + Math.cos(p.angle) * p.speed * reach,
        MOUTH.y + Math.sin(p.angle) * p.speed * reach + 420 * since * since,
        6 + ((i * 5) % 9), ['#CCFF00', '#FFB800', '#FFF1B8'][i % 3]));
    }
    ctx.globalAlpha = 1;
    orbs.current.forEach((o, i) => {
      if (time < o.from) return;
      let { x, y } = o;
      if (time < o.leave) {
        o.vy += 1900 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        if (o.y > o.floor && o.vy > 0) { o.y = o.floor; o.vy *= -0.46; o.vx *= 0.62; }
        ({ x, y } = o);
      } else {
        const u = (time - o.leave) / FLIGHT;
        if (u >= 1) return;
        const e = u * u * (1.6 - 0.6 * u);
        const bend = { x: o.x + (i % 2 ? 40 : -150), y: o.y - 360 };
        x = (1 - e) ** 2 * o.x + 2 * (1 - e) * e * bend.x + e * e * HUD.x;
        y = (1 - e) ** 2 * o.y + 2 * (1 - e) * e * bend.y + e * e * HUD.y;
      }
      crystal(ctx, x, y, 15, COLORS[i % 3]);
      crystal(ctx, x, y - 3, 7, '#FFFFFF');
    });
  });
};

/** XP landing on the result: crystals rush in, pop into a ring and scatter. */
export const XpBurst: React.FC<{ className?: string }> = ({ className }) => {
  const HIT = 0.57;
  const inbound = useRef(Array.from({ length: 14 }, (_, i) => ({
    angle: (i / 14) * Math.PI * 2 + Math.random() * 0.4 - 0.2, far: 210 + Math.random() * 75, late: (i % 5) * 0.033,
  })));
  const canvas = useScene((ctx, time) => {
    const c = 300;
    if (time < HIT) {
      inbound.current.forEach((p, i) => {
        const u = Math.max(0, Math.min(1, (time - p.late) / (HIT - p.late)));
        if (!u) return;
        const left = p.far * (1 - u ** 3);
        const bend = Math.sin(u * Math.PI) * 70;
        ctx.globalAlpha = Math.min(1, u * 4);
        crystal(ctx, c + Math.cos(p.angle) * left - Math.sin(p.angle) * bend,
          c + Math.sin(p.angle) * left + Math.cos(p.angle) * bend, 11 + (i % 4) * 2, i % 3 ? '#FFB800' : '#CCFF00');
      });
      return;
    }
    const t = time - HIT;
    if (t >= 0.5) return;
    const out = 1 - t / 0.5;
    ctx.globalAlpha = out;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#FFB800';
    ctx.beginPath();
    ctx.arc(c, c, 15 + 225 * (1 - out ** 3), 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const d = ((1 - Math.exp(-5 * t)) / 5) * (700 + (i % 3) * 160);
      crystal(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d + 300 * t * t, 6 + (i % 3) * 2, '#FFF1B8');
    }
  }, 600, 600);
  return <div className={className}>{canvas}</div>;
};
