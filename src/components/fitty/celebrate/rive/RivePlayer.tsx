/**
 * The part of RiveAsset that touches the Rive runtime. It is only ever loaded
 * through React.lazy in RiveAsset.tsx, so @rive-app/react-canvas and its wasm stay
 * out of the main bundle until a celebration actually mounts.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alignment, Fit, Layout, RuntimeLoader, useRive, type ViewModelInstance } from '@rive-app/react-canvas';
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

// Measured (laptop, Chrome): the first Rive instance of a page session stalls the main
// thread once, for about 1.3 s, on its first artwork frame, as the splash ends; later
// instances cost 0.1-0.2 s. Paying it early on a hidden instance was tried and dropped:
// it moved the stall into ordinary app use (and more than once), for sessions that never
// celebrate. Left here it lands while the screen is still showing the splash.

/** Loads and compiles the wasm ahead of the first mount (warmRive). */
export const warmRuntime = (): Promise<unknown> => RuntimeLoader.awaitInstance();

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

const RivePlayerImpl = (
  { buffer, stateMachine, numbers, bools, className, style, ariaLabel, alignBottom, onReady, onPlaying, onFail }: RivePlayerProps,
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
  const riveRef = useRef<{ pause: () => void } | null>(null);
  const { rive, canvas, RiveComponent } = useRive({
    buffer,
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
      if (want > 0 && Math.abs(canvas.width - want) > 1) rive.resizeDrawingSurfaceToCanvas(ratio);
    };
    cap();
    const ro = new ResizeObserver(cap);
    ro.observe(canvas);
    const id = window.requestAnimationFrame(cap);
    return () => { ro.disconnect(); window.cancelAnimationFrame(id); };
  }, [rive, canvas, ratio]);

  useEffect(() => { riveRef.current = rive; }, [rive]);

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
      let art = !g || performance.now() - started > PLAYING_TIMEOUT_MS;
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
    return () => window.cancelAnimationFrame(raf);
  }, [rive, canvas]);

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
