/**
 * What the Rive runtime expects of a page and a web worker does not have. Imported before the runtime in riveWorker.ts.
 * - `new Image()` for the pictures inside a .riv: decoded with createImageBitmap, handed to the canvas calls as the bitmap. The
 *   runtime gives each one a blob: URL; the blob itself is kept, so no picture is fetched back through the browser.
 * - `document.createElement('canvas')` for the runtime's hidden WebGL2 canvas (skinned meshes): an OffscreenCanvas.
 * Everything else is only looked at (`instanceof HTMLCanvasElement`, document.timeline).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const g = globalThis as any;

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
    (mine ? Promise.resolve(mine) : fetch(url).then((r) => r.blob())).then((b) => createImageBitmap(b)).then((bitmap) => {
      this.bitmap = bitmap;
      this.width = bitmap.width;
      this.height = bitmap.height;
      this.onload?.();
    }).catch((e) => this.onerror?.(e));
  }
}
const unwrap = (a: unknown): unknown => (a instanceof WorkerImage ? a.bitmap : a);
const takeBitmaps = (proto: any, names: string[]): void => {
  for (const n of names) {
    const real = proto?.[n];
    if (typeof real === 'function') proto[n] = function patched(this: unknown, ...a: unknown[]) { return real.apply(this, a.map(unwrap)); };
  }
};

if (!g.document) {
  takeBitmaps(g.OffscreenCanvasRenderingContext2D?.prototype, ['drawImage', 'createPattern']);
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
    if (t - last < MIN_FRAME_MS) { real(frame); return; }
    last = t;
    asked = false;
    const now = waiting;
    waiting = new Map();
    // one cancelled by an earlier callback of this same frame is not run
    running = now;
    now.forEach((cb, id) => { if (now.has(id)) { try { cb(t); } catch (e) { console.error(e); } } });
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
