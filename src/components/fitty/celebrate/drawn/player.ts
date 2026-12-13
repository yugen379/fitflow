// Plays a drawn scene the way the Rive runtime plays the file it came from: the same
// state machine rules (layers applied in order, transitions blended over their time, a
// trigger that arrives while a layer is blending is lost), the same keyframes and the
// same cubic eases. It only produces numbers: `store` holds x, y, rotation, scaleX,
// scaleY and opacity for every animated object, and the view writes them as transforms.
import type { DrawnAnim, DrawnKey, DrawnMachine, DrawnMachineLayer, DrawnScene, DrawnState, DrawnTransition } from './types';

export const PROPS = 6;
const FPS = 60;

/** y of the cubic bezier (0,0) (x1,y1) (x2,y2) (1,1) at x. */
const ease = (x: number, x1: number, y1: number, x2: number, y2: number): number => {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  let t = x;
  for (let i = 0; i < 8; i += 1) {
    const err = ((ax * t + bx) * t + cx) * t - x;
    if (Math.abs(err) < 1e-6) break;
    const d = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  if (t < 0 || t > 1 || Math.abs(((ax * t + bx) * t + cx) * t - x) > 1e-4) {
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i += 1) {
      const v = ((ax * t + bx) * t + cx) * t;
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
  }
  return ((ay * t + by) * t + cy) * t;
};

const sample = (keys: DrawnKey[], frame: number): number => {
  const last = keys.length - 1;
  if (frame <= keys[0][0]) return keys[0][1];
  if (frame >= keys[last][0]) return keys[last][1];
  let i = 0;
  while (keys[i + 1][0] <= frame) i += 1;
  const a = keys[i], b = keys[i + 1];
  if (a.length === 3) return a[1];
  const u = (frame - a[0]) / (b[0] - a[0]);
  return a[1] + (b[1] - a[1]) * (a.length === 6 ? ease(u, a[2], a[3], a[4], a[5]) : u);
};

class Clip {
  time = 0;
  private readonly len: number;
  constructor(private readonly anim: DrawnAnim) { this.len = anim.dur / FPS; }
  advance(dt: number): void {
    this.time += dt;
    if (this.anim.loop && this.time >= this.len) this.time %= this.len;
  }
  get ended(): boolean { return !this.anim.loop && this.time >= this.len; }
  apply(store: Float64Array, mix: number): void {
    if (mix <= 0) return;
    const frame = Math.min(this.time, this.len) * FPS;
    for (const [obj, prop, keys] of this.anim.tracks) {
      const i = obj * PROPS + prop;
      const v = sample(keys, frame);
      store[i] = mix >= 1 ? v : store[i] + (v - store[i]) * mix;
    }
  }
}

interface Live { name: string; def: DrawnState; clip?: Clip; poses?: [number, Clip][] }

class Layer {
  cur: Live | null = null;
  private from: Live | null = null;
  private mix = 1;
  private mixFrom = 1;
  private blendMs = 0;
  constructor(private readonly def: DrawnMachineLayer, private readonly player: DrawnPlayer) {}

  private make(name: string): Live {
    const def = this.def.states[name];
    const anims = this.player.scene.anims;
    return {
      name, def,
      clip: def.anim ? new Clip(anims[def.anim]) : undefined,
      poses: def.blend ? def.blend.stops.map(([at, a]) => [at, new Clip(anims[a])]) : undefined,
    };
  }
  private applyLive(s: Live, mix: number): void {
    const store = this.player.store;
    if (s.clip) s.clip.apply(store, mix);
    if (s.poses && s.def.blend) {
      const v = (this.player.numbers[s.def.blend.input] ?? 0) * s.def.blend.scale;
      const p = s.poses;
      let hi = p.findIndex(([at]) => at >= v);
      if (hi < 0) hi = p.length - 1;
      const lo = hi > 0 && p[hi][0] > v ? hi - 1 : -1;
      const u = lo < 0 ? 1 : (v - p[lo][0]) / (p[hi][0] - p[lo][0]);
      if (lo >= 0) p[lo][1].apply(store, mix * (1 - u));
      p[hi][1].apply(store, mix * u);
    }
  }
  private apply(): void {
    if (this.from && this.mix < 1) this.applyLive(this.from, this.mixFrom);
    if (this.cur) this.applyLive(this.cur, this.mix);
  }
  private allowed(t: DrawnTransition, from: Live | null, noTriggers: boolean): boolean {
    if (t.trigger !== undefined && (noTriggers || !this.player.triggers.has(t.trigger))) return false;
    if (t.bool && (this.player.bools[t.bool[0]] ?? false) !== t.bool[1]) return false;
    if (t.atEnd && !(from?.clip?.ended)) return false;
    return true;
  }
  private tryFrom(list: DrawnTransition[] | undefined, from: Live | null, noTriggers: boolean): boolean {
    if (!list) return false;
    for (const t of list) {
      if (t.to === this.cur?.name || !this.allowed(t, from, noTriggers)) continue;
      this.from = this.cur;
      this.mixFrom = this.mix;
      this.cur = this.make(t.to);
      this.blendMs = t.ms ?? 0;
      this.mix = this.blendMs > 0 && this.from ? 0 : 1;
      if (this.mix >= 1) this.from = null;
      return true;
    }
    return false;
  }
  private change(noTriggers: boolean): boolean {
    if (this.from && this.mix < 1) return false; // blending: nothing can interrupt it
    if (!this.cur) { this.cur = this.make(this.def.entry); this.mix = 1; return true; }
    return this.tryFrom(this.def.any, this.cur, noTriggers) || this.tryFrom(this.cur.def.to, this.cur, noTriggers);
  }
  advance(dt: number): void {
    this.cur?.clip?.advance(dt);
    if (this.from && this.blendMs > 0) {
      this.mix = Math.min(1, this.mix + (dt * 1000) / this.blendMs);
      if (this.mix < 1) this.from.clip?.advance(dt);
      else this.from = null;
    } else this.mix = 1;
    this.apply();
    for (let i = 0; i < 8; i += 1) {
      if (!this.change(i !== 0)) break;
      this.apply();
    }
  }
  get state(): string { return this.cur?.name ?? ''; }
}

export class DrawnPlayer {
  readonly store: Float64Array;
  readonly triggers = new Set<string>();
  readonly numbers: Record<string, number>;
  readonly bools: Record<string, boolean>;
  private readonly layers: Layer[];

  constructor(readonly scene: DrawnScene, readonly machine: DrawnMachine) {
    this.store = new Float64Array(scene.objs.length * PROPS);
    scene.objs.forEach((rest, i) => this.store.set(rest, i * PROPS));
    this.numbers = { ...machine.numbers };
    this.bools = { ...machine.bools };
    this.layers = machine.layers.map((l) => new Layer(l, this));
  }
  /** False when the machine has no such trigger. */
  fire(name: string): boolean {
    const known = this.machine.layers.some((l) => [...(l.any ?? []), ...Object.values(l.states).flatMap((s) => s.to ?? [])].some((t) => t.trigger === name));
    if (known) this.triggers.add(name);
    return known;
  }
  setNumber(name: string, value: number): boolean {
    if (!(name in this.numbers)) return false;
    this.numbers[name] = value;
    return true;
  }
  setBool(name: string, value: boolean): boolean {
    if (!(name in this.bools)) return false;
    this.bools[name] = value;
    return true;
  }
  /** One step of `dt` seconds. A trigger is seen by this step only. */
  advance(dt: number): void {
    for (const l of this.layers) l.advance(dt);
    this.triggers.clear();
  }
  /** Runs ahead without drawing (reduced motion: the pose once everything has played). */
  settle(seconds = 4): void {
    for (let i = 0; i < seconds * FPS; i += 1) this.advance(1 / FPS);
  }
  get states(): string[] { return this.layers.map((l) => l.state); }
}
