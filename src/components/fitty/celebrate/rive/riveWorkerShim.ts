/**
 * What the Rive runtime expects of a page and a web worker does not have. Imported before the runtime in riveWorker.ts.
 * - `new Image()` for the pictures inside a .riv: decoded with createImageBitmap, handed to the canvas calls as the bitmap. The
 *   runtime gives each one a blob: URL; the blob itself is kept, so no picture is fetched back through the browser.
 * - `document.createElement('canvas')` for the runtime's hidden WebGL2 canvas (skinned meshes): an OffscreenCanvas.
 * Everything else is only looked at (`instanceof HTMLCanvasElement`, document.timeline).
 */
import type { Tint } from './riveTint';

/* eslint-disable @typescript-eslint/no-explicit-any */
const g = globalThis as any;

/** The colour of the file being read now (its pictures are decoded while it is), and of each canvas a tinted Fitty is drawn on. */
let reading: Tint | null = null;
export const readWith = (t: Tint | null): void => { reading = t; };
const tintOf = new WeakMap<object, Tint>();
export const tintCanvas = (canvas: object, t: Tint | null): void => { if (t) tintOf.set(canvas, t); };
/**
 * Soft (feathered) lines, such as the rims round his eyes, are drawn by the runtime's hidden WebGL2 canvas: their colours go there as
 * numbers and never pass a canvas paint. Taken where the runtime makes that paint, while a renderer of a tinted canvas draws.
 */
export const takeSoftPaints = (runtime: any): void => {
  if (runtime.__ffSoft) return;
  const make = runtime.makeWebGL2Paint;
  const proto = runtime.CanvasRenderer?.prototype;
  const draw = proto?._drawPath;
  if (typeof make !== 'function' || typeof draw !== 'function') throw new Error('this Rive version makes its soft paints another way (riveWorkerShim takeSoftPaints)');
  runtime.__ffSoft = true;
  let now: Tint | undefined;
  const canvasOf = new WeakMap<object, object>();
  proto._drawPath = function patched(this: any, ...a: unknown[]) {
    let canvas = canvasOf.get(this);
    if (!canvas) {
      canvas = Object.values(this).find((v) => v instanceof OffscreenCanvas) as object | undefined;
      if (canvas) canvasOf.set(this, canvas);
    }
    now = canvas && tintOf.get(canvas);
    try { return draw.apply(this, a); } finally { now = undefined; }
  };
  runtime.makeWebGL2Paint = function patched(this: unknown, ...a: any[]) {
    const t = now;
    if (t) { a[1] = t.ink(a[1]); if (a[7]) a[7] = Uint32Array.from(a[7] as Uint32Array, t.ink); }
    return make.apply(this, a);
  };
};
const tintBitmap = (b: ImageBitmap, t: Tint): ImageBitmap => {
  const c = new OffscreenCanvas(b.width, b.height);
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return b;
  x.drawImage(b, 0, 0);
  const d = x.getImageData(0, 0, b.width, b.height);
  t.pixels(d.data);
  x.putImageData(d, 0, 0);
  b.close();
  return c.transferToImageBitmap();
};

/** The blobs behind the URLs the runtime makes for its pictures. */
const blobs = new Map<string, Blob>();

class WorkerImage {
  width = 0;
  height = 0;
  bitmap: ImageBitmap | null = null;
  onload: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  set src(url: string) {
    const mine = blobs.get(url);
    const t = reading;
    (mine ? Promise.resolve(mine) : fetch(url).then((r) => r.blob())).then((b) => createImageBitmap(b)).then((b) => (t ? tintBitmap(b, t) : b)).then((bitmap) => {
      this.bitmap = bitmap;
      this.width = bitmap.width;
      this.height = bitmap.height;
      this.onload?.();
    }).catch((e) => this.onerror?.(e));
  }
}
/**
 * A canvas that shows more of its drawing step by step, from the back to the front: nothing, then 1/parts of it, up to all. The first drawing of each kind
 * makes the graphics driver prepare a program (about 9 ms each on the owner's phone); his first frame needs 37, and all at once they
 * stopped the whole screen for 330-390 ms, about 5 s into every start (2026-12-29). From the back on and not a slice at a time: the driver
 * draws neighbours together, and slices left some 25 programs for the first whole frame. Call it once per frame, with whether to go on to
 * the next part; it returns whether all is drawn.
 */
const parted = new WeakMap<object, { at: number; i: number; upTo: number }>();
let partedNow = 0;
export const drawInParts = (canvas: object, parts: number): ((next: boolean) => boolean) => {
  const s = { at: 0, i: 0, upTo: 0 };
  parted.set(canvas, s);
  partedNow += 1;
  let most = 0;
  return (next) => {
    // the drawings of the frame before, let through or not: how many there are to share out
    most = Math.max(most, s.i);
    s.i = 0;
    if (next && most && s.at < parts) {
      s.at += 1;
      // counted down once only: a rehearsal cut off by its time limit had been counted already, the next canvas then drew uncounted and
      // the first Fitty never came alive (first start after an install, owner's phone, 2027-01-02; scripts/fitty-parts-proof.mjs)
      if (s.at === parts) stopParts(canvas);
    }
    s.upTo = (most * s.at) / parts;
    return s.at >= parts;
  };
};
/** Lets everything through again. */
export const stopParts = (canvas: object): void => { if (parted.delete(canvas)) partedNow -= 1; };
const takeParts = (proto: any): void => {
  for (const n of ['fill', 'stroke', 'drawImage']) {
    const real = proto?.[n];
    if (typeof real === 'function') proto[n] = function patched(this: any, ...a: unknown[]) {
      const s = partedNow ? parted.get(this.canvas) : undefined;
      if (s) { s.i += 1; if (s.i > s.upTo) return undefined; }
      return real.apply(this, a);
    };
  }
};
const unwrap = (a: unknown): unknown => (a instanceof WorkerImage ? a.bitmap : a);
const takeBitmaps = (proto: any, names: string[]): void => {
  for (const n of names) {
    const real = proto?.[n];
    if (typeof real === 'function') proto[n] = function patched(this: unknown, ...a: unknown[]) { return real.apply(this, a.map(unwrap)); };
  }
};

/** Every paint the runtime sets on a tinted canvas, tinted: plain colours and the stops of its gradients. */
const takePaints = (proto: any): void => {
  for (const n of ['fillStyle', 'strokeStyle']) {
    const real = proto && Object.getOwnPropertyDescriptor(proto, n);
    if (!real?.set) continue;
    Object.defineProperty(proto, n, { ...real, set(this: any, v: unknown) {
      const t = typeof v === 'string' ? tintOf.get(this.canvas) : undefined;
      real.set!.call(this, t ? t.paint(v as string) : v);
    } });
  }
  for (const n of ['createLinearGradient', 'createRadialGradient']) {
    const real = proto?.[n];
    if (typeof real === 'function') proto[n] = function patched(this: any, ...a: unknown[]) {
      const made = real.apply(this, a);
      const t = tintOf.get(this.canvas);
      if (t) tintOf.set(made, t);
      return made;
    };
  }
  const grad = g.CanvasGradient?.prototype;
  const add = grad?.addColorStop;
  if (typeof add === 'function') grad.addColorStop = function patched(this: any, at: number, color: string) { add.call(this, at, tintOf.get(this)?.paint(color) ?? color); };
};

/**
 * The phone can take the runtime's hidden WebGL2 surface away (iOS does; seen in the simulator, 2027-01-01). The runtime notices too
 * late: it goes on drawing, spoils its own memory, and from then on leaves out all he has but his eyes. So the thread is given up.
 */
let surface: any = null;
let onDead: (reason: string) => void = () => {};
export const whenDead = (cb: (reason: string) => void): void => { onDead = cb; };
export const surfaceLost = (): boolean => !!surface?.isContextLost();
const watchSurface = (proto: any): void => {
  const real = proto?.getContext;
  if (typeof real !== 'function') return;
  proto.getContext = function patched(this: any, kind: string, ...a: unknown[]) {
    const gl = real.call(this, kind, ...a);
    if (kind === 'webgl2' && gl && gl !== surface) {
      surface = gl;
      // one the runtime gives back itself (it tries two settings on some chips) has been replaced by then
      this.addEventListener('webglcontextlost', () => { if (surface === gl) onDead('graphics surface lost'); });
    }
    return gl;
  };
};

/**
 * Android: the runtime's WebGL2 start asked the graphics chip some 50 questions, and his thread stood still for each until the chip, busy behind
 * the splash, got to it: 2.3 s of waiting in one start (owner's phone, 2027-01-02). Not asked any more: features he never uses (compressed
 * pictures, timers, the renderer's name, which only matters on a Mac), the list of features a second time, and whether a surface is complete.
 */
const UNUSED = /compressed_texture|texture_compression|disjoint_timer|debug_/;
const COMPLETE = 0x8cd5;
const askLess = (proto: any): void => {
  if (!proto) return;
  const { getExtension, getSupportedExtensions, checkFramebufferStatus } = proto;
  const lists = new WeakMap<object, string[]>();
  proto.getExtension = function patched(this: any, name: string) { return UNUSED.test(name) ? null : getExtension.call(this, name); };
  proto.getSupportedExtensions = function patched(this: any) {
    let l = lists.get(this);
    if (!l) { l = ((getSupportedExtensions.call(this) ?? []) as string[]).filter((n) => !UNUSED.test(n)); if (l.length) lists.set(this, l); }
    return [...l];
  };
  proto.checkFramebufferStatus = function patched(this: any, target: number) { return this.isContextLost() ? checkFramebufferStatus.call(this, target) : COMPLETE; };
};

if (!g.document) {
  if (/Android/.test(g.navigator?.userAgent ?? '')) askLess(g.WebGL2RenderingContext?.prototype);
  watchSurface(g.OffscreenCanvas?.prototype);
  takePaints(g.OffscreenCanvasRenderingContext2D?.prototype);
  takeBitmaps(g.OffscreenCanvasRenderingContext2D?.prototype, ['drawImage', 'createPattern']);
  takeParts(g.OffscreenCanvasRenderingContext2D?.prototype);
  takeBitmaps(g.WebGL2RenderingContext?.prototype, ['texImage2D', 'texSubImage2D']);
  g.URL.createObjectURL = (b: Blob): string => { const url = `rive-picture:${blobs.size}`; blobs.set(url, b); return url; };
  g.URL.revokeObjectURL = (url: string): void => { blobs.set(url, new Blob()); };
  g.window = g;
  g.Image = WorkerImage;
  g.HTMLCanvasElement = class HTMLCanvasElement {};
  const none = () => {};
  const node = () => ({ style: {}, appendChild: none, remove: none, setAttribute: none, addEventListener: none, removeEventListener: none });
  g.document = {
    createElement: (tag: string) => (tag === 'canvas' ? new g.OffscreenCanvas(1, 1) : node()),
    addEventListener: none,
    removeEventListener: none,
    body: node(),
    baseURI: g.location?.href,
    timeline: { get currentTime() { return performance.now(); } },
  };
}

/**
 * On a 120 or 144 Hz screen he draws every second frame (60 or 72 a second). Drawing all of them took the graphics chip from the
 * rest of a win screen: the summary dropped 42 % of its frames beside him, 31 % when he drew on the page (laptop, 2026-12-28).
 * 60 and 90 Hz screens get every frame. All callbacks of one frame run together, as with the real one.
 */
const MIN_FRAME_MS = 10.5;
if (!g.HTMLElement && typeof g.requestAnimationFrame === 'function') {
  const real: (cb: (t: number) => void) => number = g.requestAnimationFrame.bind(g);
  let waiting = new Map<number, (t: number) => void>();
  let next = 0;
  let asked = false;
  let last = -Infinity;
  const frame = (t: number): void => {
    if (t - last < Math.max(g.__ffGap?.() ?? 0, MIN_FRAME_MS)) { real(frame); return; }
    last = t;
    asked = false;
    g.__ffFrames = (g.__ffFrames ?? 0) + 1; // read by scripts/fitty-rest-proof.mjs
    const now = waiting;
    waiting = new Map();
    // one cancelled by an earlier callback of this same frame is not run
    running = now;
    now.forEach((cb, id) => { if (now.has(id)) { try { cb(t); } catch (e) { console.error(e); if (e instanceof WebAssembly.RuntimeError) onDead('the runtime crashed'); } } });
    running = null;
  };
  let running: Map<number, (t: number) => void> | null = null;
  g.requestAnimationFrame = (cb: (t: number) => void): number => {
    next += 1;
    waiting.set(next, cb);
    if (!asked) { asked = true; real(frame); }
    return next;
  };
  g.cancelAnimationFrame = (id: number): void => { waiting.delete(id); running?.delete(id); };
}
