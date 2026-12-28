/**
 * The part of RiveAsset that touches the Rive runtime. It is only ever loaded
 * through React.lazy in RiveAsset.tsx, so @rive-app/react-canvas and its wasm stay
 * out of the main bundle until a celebration actually mounts.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alignment, EventType, Fit, Layout, Rive, RiveFile, RuntimeLoader, useRive, type ViewModelInstance } from '@rive-app/react-canvas';
import type { RiveAssetHandle, RivePlayerProps } from './RiveAsset';
import { traceImpact } from '../impactTrace';

// Self-hosted runtime: no CDN fetch (works offline in the APK and under a strict CSP).
// The fallback build would come from jsDelivr, so it is switched off.
RuntimeLoader.setWasmUrl(`${import.meta.env.BASE_URL}rive/rive.wasm`);
RuntimeLoader.setWasmFallbackUrl(null);

type Op = (vm: ViewModelInstance) => void;

// One layout object for every player: useRive must not see a new one each render.
const LAYOUT = new Layout({ fit: Fit.Contain, alignment: Alignment.Center });
// Bottom-aligned: a canvas taller than its artboard leaves headroom above it, so art that
// leaves the artboard (Fitty's raised hands at the top of his jump) is drawn, not cut.
const LAYOUT_BOTTOM = new Layout({ fit: Fit.Contain, alignment: Alignment.BottomCenter });

// What the first Rive instance of a page costs (phone trace, OPPO CPH2743, 2026-12-14):
// - mounting it: ~85 ms parsing the .riv in wasm and decoding its embedded images
//   (Blob + createObjectURL per image);
// - its first frame: ~260 ms (laptop ~1.3 s), all of it the runtime creating its one
//   offscreen WebGL2 renderer for the skinned image meshes: two WebGL contexts, ~120
//   synchronous GL queries (getExtension / getString) and its shader programs compiled
//   and linked. That renderer is a page-lifetime singleton in the runtime.
// Both are paid once per session, at idle and never while a celebration is on screen
// (warmGpu below): the file is parsed once and shared by every player, and a throwaway
// instance on a detached canvas draws ONE frame and is cleaned up at once (nothing keeps
// rendering: the earlier 0.01-opacity copy that drew every frame under the jump clip froze
// it and was removed, 3885d51).

/** Loads and compiles the wasm ahead of the first mount (warmRive). */
export const warmRuntime = (): Promise<unknown> => RuntimeLoader.awaitInstance();

// One parsed file per .riv for the whole session, shared by every player (and the warm).
const parsed = new Map<ArrayBuffer, RiveFile>();
const parsing = new Map<ArrayBuffer, Promise<RiveFile | null>>();

/** The .riv parsed once (wasm import + image decode); a player mounting later reuses it. */
const parseOnce = (buffer: ArrayBuffer): Promise<RiveFile | null> => {
  let p = parsing.get(buffer);
  if (!p) {
    p = new Promise<RiveFile | null>((done) => {
      const file = new RiveFile({ buffer });
      file.on(EventType.Load, () => {
        // our own reference: a player's cleanup must never release the shared file
        file.getInstance();
        parsed.set(buffer, file);
        done(file);
      });
      // a failed parse is not kept: the next mount tries again
      const fail = () => { parsing.delete(buffer); done(null); };
      file.on(EventType.LoadError, fail);
      file.init().catch(fail);
    });
    parsing.set(buffer, p);
  }
  return p;
};

const warmed = new Set<ArrayBuffer>();
/** How long the warm instance plays `celebrate` (in the page, at 1% opacity): the whole move, f0-f160. */
const WARM_PLAY_MS = 2700;
let warmStop = false;
/** Ends a GPU warm in progress (a celebration is coming up); a later warm of another file may still run. */
export const stopGpuWarm = (): void => { warmStop = true; };
/** The celebration that stopped it has gone: a later warm plays its whole move again (it was never reset). */
export const resumeGpuWarm = (): void => { warmStop = false; };

/**
 * Pays the page's one-time Rive costs for this file now (call it at idle, with nothing
 * animating): the file is parsed and kept for the players, then a throwaway instance on a
 * detached canvas (never in the page) draws one frame, which creates the runtime's WebGL2
 * renderer and compiles its shaders, and is cleaned up. Once per file per session.
 */
export const warmGpu = async (buffer: ArrayBuffer, stateMachine: string, width: number, height: number): Promise<void> => {
  if (warmed.has(buffer)) return;
  warmed.add(buffer);
  await RuntimeLoader.awaitInstance();
  const riveFile = await parseOnce(buffer);
  if (!riveFile) return;
  await new Promise<void>((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    // In the page, at the summary's own size and renderer (the player's: no offscreen renderer),
    // so the first COMPOSITE of a Rive canvas layer is paid here too. Detached, only the draw was
    // warmed, and the first summary's Fitty still cost one 150 ms GPU/compositor frame on the OPPO.
    // 1% opacity, never tappable, for WARM_FRAMES frames at idle before any celebration.
    const ratio = dpr();
    Object.assign(canvas.style, {
      position: 'fixed', left: '0', bottom: '0', width: `${canvas.width / ratio}px`, height: `${canvas.height / ratio}px`,
      opacity: '0.01', pointerEvents: 'none', zIndex: '2147483647',
    });
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    let r: Rive | null = null;
    const end = () => { try { r?.cleanup(); } catch { /* already gone */ } canvas.remove(); canvas.width = 0; canvas.height = 0; performance.mark('fitty-rive-warm'); done(); };
    try {
      r = new Rive({
        riveFile, canvas, stateMachines: stateMachine, autoplay: true, autoBind: true, layout: LAYOUT_BOTTOM,
        shouldDisableRiveListeners: true,
        // play the summary's own move (`celebrate`) through to its hero pose, drawn and composited, so
        // each of its poses is met once here and not in the first summary (phone: a 136 ms Rive frame
        // about 1 s into the first jump when only the idle pose was warmed); a celebration that comes
        // up meanwhile ends it at once (stopGpuWarm)
        onLoad: () => {
          try { r?.viewModelInstance?.trigger('celebrate')?.trigger(); } catch { /* no such trigger: idle pose only */ }
          const t0 = performance.now();
          const tick = () => { if (warmStop || performance.now() - t0 >= WARM_PLAY_MS) end(); else window.requestAnimationFrame(tick); };
          window.requestAnimationFrame(tick);
        },
        onLoadError: end,
      });
    } catch { end(); }
  });
};

/** The soles in a bottom-aligned Fitty box (FittyLive CAMERA_ANCHOR): the point squash and stretch keep in place. */
const SOLES_AT = 1 - 0.037;

// The canvas backing store follows its CSS box at the screen's pixel ratio, capped at 2:
// a 3x phone would paint 2.25x the pixels for no visible gain.
const dpr = (): number => Math.min(2, window.devicePixelRatio || 1);

// A file exported on Rive's free plan opens with Rive's own splash: the whole canvas is
// painted opaque black with the Rive logo for about 2.3 s, and the state machine only
// starts after it. The runtime reports nothing when it ends, so the first artwork frame
// is found by looking down the middle of the canvas. The splash is black, white and grey
// and, once faded in, has no transparent row. Artwork is the first frame with colour, or
// (grey artwork, the silver badge) painted rows next to transparent ones after the splash
// was seen, or for GREY_HOLD_MS with no splash at all. A file without the splash is
// "playing" on its first coloured frame.
const GREY_HOLD_MS = 500;
const PROBE_ROWS = 24;
/** The probe reads the canvas back at most this often (ms). */
const PROBE_EVERY_MS = 120;
/** The artwork was not seen this long after loading: go on as if it were (never hold a screen for ever). */
const PLAYING_TIMEOUT_MS = 5000;

// If the wasm or the file has not loaded by then (slow or blocked fetch, no fallback
// wasm), give up and let RiveAsset show the fallback instead of a blank box.
const LOAD_TIMEOUT_MS = 8000;

/** The rig's big moves push the camera in on him. The room that needs on Rive's hidden canvas is taken at the first frame, where nothing
 *  moves yet, and given back once the move is over (vite.config.ts, riveRoom). In blocks of 256 px, 2048 px at most. */
const MOVE_MS = 4100;
/** How much room, in canvas heights. Measured on the OPPO 2026-12-24: a 1008 px canvas needs 8 blocks (7 gave 83 ms stops), so 1.75 was too little for
 *  phones under about 650 px tall; taller ones already got the full 8. */
const ROOM = 2.05;
let roomTimer = 0;
let roomHeld = false;
/** A celebration is up: the hidden canvas keeps one size through all its screens. Each screen made it again otherwise (it shrinks after 1 s
 *  without a Rive frame), a 34 ms wait on the graphics chip as the screen came in (phone trace, OPPO, 2026-12-26). */
export const holdRoom = (on: boolean): void => {
  const g = globalThis as { __ffRoom?: number };
  roomHeld = on;
  window.clearTimeout(roomTimer);
  g.__ffRoom = on ? Math.min(8, Math.ceil((window.innerHeight * dpr() * ROOM) / 256)) : 0;
};
const roomFor = (canvas: HTMLCanvasElement) => {
  const g = globalThis as { __ffRoom?: number };
  g.__ffRoom = Math.max(g.__ffRoom ?? 0, Math.min(8, Math.ceil((canvas.height * ROOM) / 256)));
  window.clearTimeout(roomTimer);
  if (!roomHeld) roomTimer = window.setTimeout(() => { g.__ffRoom = 0; }, MOVE_MS);
};

const RivePlayerImpl = (
  { buffer, stateMachine, numbers, bools, className, style, ariaLabel, alignBottom, splash = true, onReady, onPlaying, onFail }: RivePlayerProps,
  ref: React.ForwardedRef<RiveAssetHandle>,
) => {
  const pending = useRef<Op[]>([]);
  const vmRef = useRef<ViewModelInstance | null>(null);
  // Imperative calls wait for the first artwork frame, so a trigger never plays under the splash.
  const playing = useRef(false);
  const readyRef = useRef(onReady);
  const playingRef = useRef(onPlaying);
  const failRef = useRef(onFail);
  readyRef.current = onReady;
  playingRef.current = onPlaying;
  failRef.current = onFail;

  const [ratio] = useState(dpr);
  const riveRef = useRef<Rive | null>(null);
  // The one parsed file of the session. The first player parses it here; the warm and every later player reuse it. (Home gave the
  // runtime the bytes instead, so the warm parsed all 14 MB a second time while he moved: a 0.4 s freeze about 4 s after opening the app.)
  const [shared, setShared] = useState(() => parsed.get(buffer) ?? null);
  useEffect(() => {
    if (shared) return;
    let gone = false;
    void parseOnce(buffer).then((file) => {
      if (gone) return;
      if (file) setShared(file); else failRef.current('rive runtime could not load the file');
    });
    return () => { gone = true; };
  }, [buffer, shared]);
  // The instance is made (and its first frame drawn, ~35 ms on the OPPO) in a task of its own, just after
  // the screen's mount: in the mount's own task the two made one 100 ms frame on the phone.
  const [go, setGo] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setGo(true), 0); return () => window.clearTimeout(id); }, []);
  const { rive, canvas, RiveComponent } = useRive(!go || !shared ? null : {
    riveFile: shared,
    stateMachines: stateMachine,
    autoplay: true,
    autoBind: true,
    layout: alignBottom ? LAYOUT_BOTTOM : LAYOUT,
    onLoadError: () => failRef.current('rive runtime could not load the file'),
  }, { useDevicePixelRatio: true, customDevicePixelRatio: ratio });

  useEffect(() => {
    if (rive) return;
    const t = window.setTimeout(() => failRef.current('rive load timed out'), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [rive]);

  // The core runtime sizes the drawing surface itself, at the full device pixel ratio, each
  // time the canvas goes from no size to a size (it does on mount), which undoes the cap
  // on a 3x screen. Put the capped size back whenever that happens.
  useEffect(() => {
    if (!rive || !canvas || (window.devicePixelRatio || 1) <= ratio) return;
    const cap = () => {
      const want = Math.round(canvas.clientWidth * ratio);
      if (want > 0 && Math.abs(canvas.width - want) > 1) { rive.resizeDrawingSurfaceToCanvas(ratio); applyZoom.current(); }
    };
    cap();
    const ro = new ResizeObserver(cap);
    ro.observe(canvas);
    const id = window.requestAnimationFrame(cap);
    return () => { ro.disconnect(); window.cancelAnimationFrame(id); };
  }, [rive, canvas, ratio]);

  useEffect(() => { riveRef.current = rive; }, [rive]);

  // The camera pull-back (handle.zoom): the artboard laid out in smaller bounds of the same drawing surface.
  const zoomRef = useRef({ scale: 1, anchor: 1 });
  const applyZoom = useRef<() => void>(() => {});
  // Squash and stretch (handle.pose: sx, sy about the soles) and the rig's own clock (handle.play: a rate, and where to stop).
  const poseRef = useRef({ sx: 1, sy: 1 });
  const clock = useRef({ rate: 1, left: Infinity, resumed: false });
  // The clock is put in on the first play() only: every other rig runs the runtime untouched. It needs one method the runtime does
  // not document; without it (a later version) play() says false and nothing changes.
  const clocked = useRef<Rive | null>(null);
  const takeClock = (r: Rive): boolean => {
    if (clocked.current === r) return true;
    type Inner = { advanceAndReportChanges?: (dt: number, frameTime?: number | null) => boolean; _needsRedraw?: boolean };
    const inner = r as unknown as Inner;
    const real = inner.advanceAndReportChanges;
    if (typeof real !== 'function' || typeof r.stopRendering !== 'function' || typeof r.drawFrame !== 'function') return false;
    inner.advanceAndReportChanges = (dt, frameTime) => {
      const c = clock.current;
      // the first timed frame after a hold carries the whole hold in its dt
      if (c.resumed && dt > 0) { c.resumed = false; dt = Math.min(dt, 1 / 60); }
      if (c.rate === 1 && c.left === Infinity) return real.call(r, dt, frameTime);
      const step = Math.min(c.left, dt * c.rate);
      if (c.left !== Infinity) c.left -= step;
      const more = real.call(r, step, frameTime);
      inner._needsRedraw = true; // a stopped clock reports no change, but the look and the pose may have moved
      // held: this frame is drawn, then the loop stops; pose() draws the next one
      if (c.left <= 0) queueMicrotask(() => { if (clock.current.left <= 0 && riveRef.current === r) r.stopRendering(); });
      return more || c.left > 0;
    };
    clocked.current = r;
    return true;
  };
  applyZoom.current = () => {
    const base = alignBottom ? LAYOUT_BOTTOM : LAYOUT;
    if (!rive || !canvas || !canvas.width || !canvas.height) return;
    const { scale, anchor } = zoomRef.current;
    const { sx, sy } = poseRef.current;
    // pulled back, the canvas ends a little under his soles: a close-up's own fade, and what it draws under that fade, would lie
    // over the row below him (Home: the streak number)
    const cut = scale < 0.999 && anchor < 1 ? `inset(0 0 ${((1 - anchor) * 70).toFixed(2)}% 0)` : '';
    if (canvas.style.clipPath !== cut) canvas.style.clipPath = cut;
    if (sx !== 1 || sy !== 1) {
      // Fill over the box the artboard really takes up in the normal layout. The canvas is taller than the artboard (780 to 720): filling
      // the canvas itself drew him 8% too tall for as long as a squash lasted, and all the time he slept (review, 2026-12-23)
      const cw = canvas.width, ch = canvas.height, b = rive.bounds, floor = anchor * ch;
      const aw = b ? b.maxX - b.minX : cw, ah = b ? b.maxY - b.minY : ch, fitTo = Math.min(cw / aw, ch / ah);
      const w = aw * fitTo * scale * sx, h0 = ah * fitTo, top = alignBottom ? ch - h0 : (ch - h0) / 2, k = scale * sy;
      rive.layout = new Layout({ fit: Fit.Fill, alignment: Alignment.Center, minX: (cw - w) / 2, maxX: (cw + w) / 2, minY: floor - (floor - top) * k, maxY: floor + (top + h0 - floor) * k });
      return;
    }
    if (scale >= 0.999) {
      // bounds left at 0: the runtime sizes them to the canvas again
      if (rive.layout.fit !== base.fit || rive.layout.maxX !== canvas.width || rive.layout.minX !== 0 || rive.layout.maxY !== canvas.height) rive.layout = base;
      return;
    }
    const W = canvas.width, H = canvas.height;
    const maxY = anchor * H + (1 - anchor) * H * scale;
    const minX = (W * (1 - scale)) / 2;
    rive.layout = base.copyWith({ minX, maxX: W - minX, minY: maxY - H * scale, maxY });
  };

  // Once loaded: grab the auto-bound view model instance and report ready (the canvas shows now).
  useEffect(() => {
    if (!rive) return;
    const vm = rive.viewModelInstance;
    if (!vm) {
      failRef.current(`no view model bound for ${stateMachine}`);
      return;
    }
    vmRef.current = vm;
    readyRef.current();
    // this instance is going (a dock tab hidden): a call before the next one plays has to wait in the queue, not reach the dead one
    return () => { vmRef.current = null; };
  }, [rive, stateMachine]);

  // Watch for the first artwork frame, then flush the queued calls and report playing.
  useEffect(() => {
    if (!rive || !canvas) return;
    let raf = 0;
    const started = performance.now();
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = PROBE_ROWS;
    const g = probe.getContext('2d', { willReadFrequently: true });
    let splashSeen = false;
    let greySince = 0;
    const begin = () => {
      playing.current = true;
      const vm = vmRef.current;
      const queued = pending.current;
      pending.current = [];
      if (vm) queued.forEach((op) => op(vm));
      playingRef.current();
    };
    let sampledAt = -Infinity;
    const look = () => {
      // a file with no splash plays its artwork from its first frame: nothing to look for, no read-back
      let art = !splash || !g || performance.now() - started > PLAYING_TIMEOUT_MS;
      // Reading the canvas back syncs with the GPU (Codex r10 evidence: 0.2-0.5 s of main thread per
      // screen when it ran every frame). It is sampled every PROBE_EVERY_MS: the splash lasts ~2.3 s,
      // so it is still seen many times, and the first artwork frame is found within one interval.
      if (!art && performance.now() - sampledAt < PROBE_EVERY_MS) { raf = window.requestAnimationFrame(look); return; }
      sampledAt = performance.now();
      if (!art && g && canvas.width > 0 && canvas.height > 0) {
        try {
          g.clearRect(0, 0, 1, PROBE_ROWS);
          // the middle column, squeezed to a few rows on a small CPU canvas: the Rive canvas itself is never read back
          g.drawImage(canvas, canvas.width >> 1, 0, 1, canvas.height, 0, 0, 1, PROBE_ROWS);
          const d = g.getImageData(0, 0, 1, PROBE_ROWS).data;
          let painted = 0;
          let coloured = false;
          for (let r = 0; r < PROBE_ROWS; r += 1) {
            const i = r * 4;
            if (d[i + 3] <= 24) continue;
            painted += 1;
            if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 40) coloured = true;
          }
          const now = performance.now();
          if (coloured) art = true;
          else if (painted === PROBE_ROWS) { splashSeen = true; greySince = 0; }
          else if (painted > 0) {
            if (!greySince) greySince = now;
            art = splashSeen || now - greySince > GREY_HOLD_MS;
          } else greySince = 0;
        } catch {
          art = true;
        }
      }
      if (art) begin();
      else raf = window.requestAnimationFrame(look);
    };
    raf = window.requestAnimationFrame(look);
    return () => { window.cancelAnimationFrame(raf); playing.current = false; };
  }, [rive, canvas, splash]);

  const canvasNow = useRef(canvas);
  canvasNow.current = canvas;
  const takeClockRef = useRef(takeClock);
  takeClockRef.current = takeClock;

  /** Declarative values: as soon as the file is loaded, so the first artwork frame is already right. */
  const apply = (op: Op) => {
    if (vmRef.current) op(vmRef.current);
  };
  /** Imperative calls: at once when the artwork is playing, else queued until it is. */
  const run = (op: Op) => {
    if (playing.current && vmRef.current) op(vmRef.current);
    else pending.current.push(op);
  };

  useImperativeHandle(
    ref,
    () => ({
      fire(trigger) {
        const vm = vmRef.current;
        if (vm && !vm.trigger(trigger)) return false;
        run((v) => {
          if (/^react-(?!poke)/.test(trigger) && canvasNow.current) roomFor(canvasNow.current);
          v.trigger(trigger)?.trigger();
          // dev only: the frame the trigger really reached the file, for the sound-sync proof
          traceImpact('rive-fire', stateMachine, trigger);
        });
        return true;
      },
      setNumber(path, value) {
        const vm = vmRef.current;
        if (vm && !vm.number(path)) return false;
        run((v) => {
          const p = v.number(path);
          if (p) p.value = value;
        });
        return true;
      },
      hold() {
        // never under the splash: it would stay on screen
        if (playing.current) riveRef.current?.pause();
      },
      zoom(scale, anchor) {
        zoomRef.current = { scale, anchor };
        applyZoom.current();
      },
      pose(sx, sy) {
        const p = poseRef.current, held = clock.current.left <= 0;
        if (!held && p.sx === sx && p.sy === sy) return;
        poseRef.current = { sx, sy };
        // about his soles, also before the first pull-back
        if (zoomRef.current.anchor === 1) zoomRef.current = { ...zoomRef.current, anchor: SOLES_AT };
        applyZoom.current();
        if (held) riveRef.current?.drawFrame();
      },
      play(rate, stopAfter = Infinity) {
        const r = riveRef.current;
        if (!r || !takeClockRef.current(r)) return false;
        const held = clock.current.left <= 0;
        clock.current = { rate, left: stopAfter, resumed: held || clock.current.resumed };
        if (held) r.startRendering();
        return true;
      },
      setBool(path, value) {
        const vm = vmRef.current;
        if (vm && !vm.boolean(path)) return false;
        run((v) => {
          const p = v.boolean(path);
          if (p) p.value = value;
        });
        return true;
      },
    }),
    [],
  );

  // Declarative values: applied on load and on every change.
  const numbersKey = JSON.stringify(numbers ?? {});
  const boolsKey = JSON.stringify(bools ?? {});
  useEffect(() => {
    const n = JSON.parse(numbersKey) as Record<string, number>;
    const b = JSON.parse(boolsKey) as Record<string, boolean>;
    apply((v) => {
      for (const [k, val] of Object.entries(n)) {
        const p = v.number(k);
        if (p) p.value = val;
      }
      for (const [k, val] of Object.entries(b)) {
        const p = v.boolean(k);
        if (p) p.value = val;
      }
    });
    // apply is stable in behaviour (reads refs only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numbersKey, boolsKey, rive]);

  return (
    <RiveComponent
      className={className}
      style={style}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    />
  );
};

const RivePlayer = forwardRef<RiveAssetHandle, RivePlayerProps>(RivePlayerImpl);
export default RivePlayer;
