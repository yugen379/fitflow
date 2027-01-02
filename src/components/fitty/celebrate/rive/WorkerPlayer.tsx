/**
 * The page's side of Fitty's own thread (riveWorker.ts): the same handle as RivePlayer, with nothing of Rive on this thread.
 * Used for files without the free-plan splash wherever a worker can draw (`riveWorkerOk`); RivePlayer stays the fallback.
 */
import { Capacitor } from '@capacitor/core';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import type { RiveAssetHandle } from './RiveAsset';
import { isIosApp } from '../../../../lib/platform';
import type { FromWorker, PlayerOp, Rehearsal, ToWorker } from './riveWorkerProtocol';
import { traceImpact } from '../impactTrace';
import type { FittyTier } from '../../fittyTier';

export interface WorkerPlayerProps {
  src: string;
  stateMachine: string;
  /** The streak colour he is drawn in (riveTint.ts); null, his own. */
  tint?: FittyTier | null;
  numbers?: Record<string, number>;
  bools?: Record<string, boolean>;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  alignBottom?: boolean;
  /** Home: he stops drawing while he is scrolled out of view, and is drawn less often while he only stands. */
  restUnseen?: boolean;
  /** Something opaque covers him: he stops drawing once the move under way is done. */
  paused?: boolean;
  onReady: () => void;
  onPlaying: () => void;
  onFail: (reason: string) => void;
}

const wasm = (): string => new URL(`${import.meta.env.BASE_URL}rive/rive.wasm`, window.location.href).href;
const abs = (src: string): string => new URL(src, window.location.href).href;

/** Files the thread has in, and who waits for one. A player answers (its ref is set) from then on, as RivePlayer does: a call
 *  made before is dropped, a call made while he is still being drawn for the first time waits for him. */
const filesIn = new Set<string>();
const fileKey = (src: string, tint: FittyTier | null): string => `${src}#${tint ?? ''}`;
/** Whether his file has been read in this colour. */
export const workerFileIn = (src: string, tint: FittyTier | null): boolean => filesIn.has(fileKey(abs(src), tint));
const fileWaits = new Set<() => void>();
/** Who waits for his preparation (warmRiveWorker): `null` when the file is in, then whether the rehearsal went well. */
const warmWaits = new Set<(src: string, ok: boolean | null) => void>();
type Listener = (m: FromWorker) => void;
const listeners = new Map<number, Listener>();
let worker: Worker | null = null;
let broken = false;
/** He has played on this thread, and how often it was lost since the start. */
let played = false;
let onPlayed: (() => void) | null = null;
let losses = 0;
const MAX_LOSSES = 3;
/** What a player hears when its thread was lost but a new one may be started (RiveAsset mounts him again). */
export const THREAD_LOST = 'thread lost';
let nextId = 0;

/** Whether this device can draw him on his own thread. */
const workerCanDraw = (): boolean => typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
  && typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function' && typeof createImageBitmap === 'function';
/** ... and it has not failed before in this session. */
export const riveWorkerOk = (): boolean => !broken && workerCanDraw();
/**
 * iPhone with a thread of his own: he is never started again on the page's thread. Seen on a slow simulated
 * iPhone (2026-12-31): the thread was given up after 45 s, the second start froze Home for over a minute and
 * the runtime stopped with "Out of bounds memory access". His still picture stays up instead.
 */
export const riveThreadOnly = (): boolean => isIosApp() && workerCanDraw();

const send = (m: ToWorker, move: Transferable[] = []): void => { thread()?.postMessage(m, move); };
const thread = (): Worker | null => {
  if (worker || broken) return worker;
  try {
    worker = new Worker(new URL('./riveWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FromWorker>) => { 
      const m = e.data;
      if (m.type === 'dead') { lostThread(m.reason); return; }
      if (m.type === 'playing') played = true;
      if (m.type === 'playing' || m.type === 'fail') onPlayed?.();
      if (m.type === 'file') { if (m.ok) { filesIn.add(fileKey(m.src, m.tint)); [...fileWaits].forEach((tell) => tell()); [...warmWaits].forEach((tell) => tell(m.src, null)); } } else if (m.type === 'warm') { if (m.ok) performance.mark('fitty-rive-warm'); [...warmWaits].forEach((tell) => tell(m.src, m.ok)); } else listeners.get(m.id)?.(m);
    };
    // the thread itself could not run: every Fitty on screen falls back, and later ones do not try again
    worker.onerror = (e) => {
      broken = true;
      worker?.terminate();
      worker = null;
      [...listeners].forEach(([id, tell]) => tell({ type: 'fail', id, reason: `worker: ${e.message || 'could not start'}` }));
      [...warmWaits].forEach((tell) => tell('', false));
    };
  } catch { broken = true; }
  return worker;
};

/**
 * The thread is ended with all its Fittys. One that had played is started afresh by the players themselves (the phone took the surface
 * away, for instance in the background); one that never played, or was lost too often, is not: this phone cannot draw him.
 */
const lostThread = (reason: string): void => {
  losses += 1;
  if (!played || losses > MAX_LOSSES) broken = true;
  worker?.terminate();
  worker = null;
  room = 0;
  filesIn.clear();
  asleep.forEach((l) => { listeners.delete(l.id); l.canvas.remove(); });
  asleep.clear();
  const told = [...listeners];
  listeners.clear();
  told.forEach(([id, tell]) => tell({ type: 'fail', id, reason: broken ? reason : THREAD_LOST }));
  [...warmWaits].forEach((tell) => tell('', false));
};

const dpr = (): number => Math.min(2, window.devicePixelRatio || 1);

// The runtime's hidden canvas keeps room for the big camera moves (RivePlayer holdRoom / roomFor, vite.config.ts riveRoom).
const MOVE_MS = 4100;
const ROOM = 2.05;
let roomTimer = 0;
let roomHeld = false;
let room = 0;
const setRoom = (blocks: number): void => { if (blocks !== room && worker) { room = blocks; send({ type: 'room', blocks }); } };
const blocksFor = (h: number): number => Math.min(8, Math.ceil((h * ROOM) / 256));
/** The win summary's canvas (bottom-aligned 480 x 780 artboard, its box min(the screen's height, 160vw)): RiveAsset scheduleGpuWarm. */
const rehearsal = (stateMachine: string): Rehearsal => {
  const height = Math.max(1, Math.round(Math.min(window.innerHeight, window.innerWidth * 1.6) * dpr()));
  return { width: Math.max(1, Math.round((height * 480) / 780)), height, blocks: blocksFor(window.innerHeight * dpr()), stateMachine };
};
/** Starts the thread, has it read the file and play the win's move once, unseen: later Fittys only have to be drawn. */
export const warmRiveWorker = (src: string, stateMachine: string): void => send({ type: 'warm', wasm: wasm(), src: abs(src), tint: lastTint(), rehearsal: rehearsal(stateMachine) });
/** The same, and settles when he is really ready (the loading bar). `onFile`: his file is in, the rehearsal is still to come. */
export const riveWorkerReady = (src: string, stateMachine: string, onFile: () => void): Promise<void> => new Promise((done, fail) => {
  const url = abs(src);
  const tell = (which: string, ok: boolean | null): void => {
    if (which !== '' && which !== url) return;
    if (ok === null) { onFile(); return; }
    warmWaits.delete(tell);
    if (ok) done(); else fail(new Error('Fitty could not be prepared'));
  };
  warmWaits.add(tell);
  warmRiveWorker(src, stateMachine);
  if (broken) tell('', false);
});
/**
 * His first picture on Home keeps the graphics chip 0.3-0.4 s (about 10 GPU programs). It began in the moment the splash left, so Home froze
 * there. In the Android app the splash now waits until the chip has finished it: at most `FIRST_PLAY_MS`, not at all where no Fitty is.
 */
const FIRST_PLAY_MS = 1500;
const coveredStart = (): boolean => Capacitor.getPlatform() === 'android' && !!document.getElementById('ff-splash');
export const workerFirstPlay = (): Promise<void> => new Promise((done) => {
  if (!coveredStart() || played || broken || !listeners.size) { done(); return; }
  const end = window.setTimeout(done, FIRST_PLAY_MS);
  onPlayed = () => { onPlayed = null; window.clearTimeout(end); done(); };
});
/** The colour he wore last, so a start reads his file in it: the streak is not known yet then. */
const TINT_KEY = 'ff_fitty_tint';
const TINTS: readonly string[] = ['blaze', 'frost', 'legend'];
const lastTint = (): FittyTier | null => {
  try { const v = localStorage.getItem(TINT_KEY); return v && TINTS.includes(v) ? (v as FittyTier) : null; } catch { return null; }
};
export const rememberTint = (t: FittyTier | null): void => { try { if ((t ?? '') !== (localStorage.getItem(TINT_KEY) ?? '')) localStorage.setItem(TINT_KEY, t ?? ''); } catch { /* private mode */ } };
export const holdWorkerRoom = (on: boolean): void => {
  roomHeld = on;
  window.clearTimeout(roomTimer);
  setRoom(on ? blocksFor(window.innerHeight * dpr()) : 0);
};
const roomFor = (height: number): void => {
  setRoom(Math.max(room, blocksFor(height)));
  window.clearTimeout(roomTimer);
  if (!roomHeld) roomTimer = window.setTimeout(() => setRoom(0), MOVE_MS);
};

/** A thread that says nothing for this long is given up. Long on purpose: a busy phone reads his file slowly, his still picture is up
 *  meanwhile (RiveAsset's own timeoutMs looks after a win screen), and giving up reads all of it again on the page's thread. At 8 s
 *  that is what happened on a loaded laptop (2026-12-28). A real failure is reported at once, not waited for. */
const LOAD_TIMEOUT_MS = 45_000;

/** One Fitty on the thread: its canvas, and (once bound) the names it answers to. */
interface Live { id: number; key: string; host: HTMLElement; canvas: HTMLCanvasElement; names: { fire: Set<string>; number: Set<string>; bool: Set<string> } | null; playing?: boolean }
/** Fittys in a hidden dock tab: asleep, kept with their canvas, so the tab shows him at once. One whose tab has gone for good is ended. */
const asleep = new Set<Live>();
const endLive = (l: Live): void => {
  asleep.delete(l);
  listeners.delete(l.id);
  send({ type: 'op', id: l.id, op: { op: 'end' } });
  l.canvas.remove();
};
const sweep = (): void => { [...asleep].forEach((l) => { if (!l.host.isConnected) endLive(l); }); };

const WorkerPlayerImpl = (
  { src, stateMachine, tint = null, numbers, bools, className, style, ariaLabel, alignBottom, restUnseen = false, paused = false, onReady, onPlaying, onFail }: WorkerPlayerProps,
  ref: React.ForwardedRef<RiveAssetHandle>,
) => {
  const box = useRef<HTMLDivElement | null>(null);
  const cb = useRef({ onReady, onPlaying, onFail });
  cb.current = { onReady, onPlaying, onFail };
  const values = useRef({ numbers: numbers ?? {}, bools: bools ?? {} });
  values.current = { numbers: numbers ?? {}, bools: bools ?? {} };
  const live = useRef<Live | null>(null);
  const [fileIn, setFileIn] = useState(() => workerFileIn(src, tint));
  useEffect(() => {
    const look = () => setFileIn(workerFileIn(src, tint));
    look();
    fileWaits.add(look);
    return () => { fileWaits.delete(look); };
  }, [src, tint]);
  /** Calls made before there is a player: sent to the first one, in order. */
  const early = useRef<PlayerOp[]>([]);
  const heightRef = useRef<() => number>(() => 0);
  const op = (o: PlayerOp): void => {
    if (live.current) send({ type: 'op', id: live.current.id, op: o });
    else early.current.push(o);
  };
  const opRef = useRef(op);
  opRef.current = op;

  // Resting: the thread stops drawing while nobody can see him (2027-01-01: he was drawn at the full rate under every win and with
  // Home scrolled away). Never before his first frame, never a hidden tab's (that one sleeps already), never in the middle of a move.
  const unseen = useRef(false);
  const moveUntil = useRef(0);
  const restTimer = useRef(0);
  const restNow = useRef<() => void>(() => {});
  restNow.current = () => {
    window.clearTimeout(restTimer.current);
    const l = live.current;
    if (!l?.playing || asleep.has(l)) return;
    if (!paused && !unseen.current) { opRef.current({ op: 'wake' }); return; }
    const left = moveUntil.current - performance.now();
    if (left > 0) { restTimer.current = window.setTimeout(() => restNow.current(), left); return; }
    opRef.current({ op: 'sleep' });
  };

  useEffect(() => {
    const host = box.current;
    if (!host) return undefined;
    sweep();
    const k0 = `${src}|${stateMachine}|${!!alignBottom}|${tint ?? ''}`;
    const size = (): { width: number; height: number } => {
      const k = dpr();
      return { width: Math.max(1, Math.round(host.clientWidth * k)), height: Math.max(1, Math.round(host.clientHeight * k)) };
    };
    let height = 0;
    heightRef.current = () => height;
    const follow = (): ResizeObserver => {
      const ro = new ResizeObserver(() => { if (host.clientWidth > 0) { const s = size(); height = s.height; opRef.current({ op: 'size', ...s }); } });
      ro.observe(host);
      return ro;
    };
    /** Effects end when the tab is hidden (the box stays in the page) and when he is really gone (it does not). */
    const leave = (l: Live, ro: ResizeObserver): void => {
      ro.disconnect();
      if (!host.isConnected) { endLive(l); if (live.current === l) live.current = null; return; }
      asleep.add(l);
      send({ type: 'op', id: l.id, op: { op: 'sleep' } });
    };
    const kept = live.current;
    if (kept && asleep.has(kept)) {
      if (kept.key === k0) {
        asleep.delete(kept);
        send({ type: 'op', id: kept.id, op: { op: 'wake' } });
        const ro = follow();
        return () => leave(kept, ro);
      }
      endLive(kept);
      live.current = null;
    }
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });
    const first = size();
    height = first.height;
    canvas.width = first.width;
    canvas.height = first.height;
    host.appendChild(canvas);
    nextId += 1;
    const id = nextId;
    // thread only: nothing to change to, so he may take as long as he needs
    const timer = riveThreadOnly() ? 0 : window.setTimeout(() => cb.current.onFail('rive load timed out'), LOAD_TIMEOUT_MS);
    const mine: Live = { id, key: k0, host, canvas, names: null };
    listeners.set(id, (m) => {
      if (m.type === 'ready') {
        window.clearTimeout(timer);
        mine.names = { fire: new Set(m.triggers), number: new Set(m.numbers), bool: new Set(m.bools) };
        cb.current.onReady();
      } else if (m.type === 'playing') { mine.playing = true; cb.current.onPlaying(); restNow.current(); }
      else if (m.type === 'fired') traceImpact('rive-fire', stateMachine, m.name);
      else if (m.type === 'fail') { window.clearTimeout(timer); cb.current.onFail(m.reason); }
    });
    try {
      const off = canvas.transferControlToOffscreen();
      send({ type: 'mount', id, canvas: off, wasm: wasm(), src: abs(src), tint, stateMachine, alignBottom: !!alignBottom, easy: restUnseen, covered: coveredStart(), ...values.current, rehearsal: rehearsal(stateMachine) }, [off]);
      if (broken) throw new Error('no worker');
    } catch (e) {
      window.clearTimeout(timer);
      queueMicrotask(() => cb.current.onFail(String(e)));
    }
    live.current = mine;
    early.current.splice(0).forEach((o) => opRef.current(o));
    const ro = follow();
    return () => {
      window.clearTimeout(timer);
      leave(mine, ro);
    };
  }, [src, stateMachine, alignBottom, tint]);

  // after the effect above: the player has to be there
  useEffect(() => {
    const host = box.current;
    if (!restUnseen || !host || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((es) => { unseen.current = !es[es.length - 1].isIntersecting; restNow.current(); }, { rootMargin: '120px 0px' });
    io.observe(host);
    return () => { io.disconnect(); window.clearTimeout(restTimer.current); unseen.current = false; };
  }, [restUnseen]);
  useEffect(() => {
    // the cover needs a moment to be opaque
    if (paused) moveUntil.current = Math.max(moveUntil.current, performance.now() + 400);
    restNow.current();
  }, [paused]);

  const key = JSON.stringify([numbers ?? {}, bools ?? {}]);
  useEffect(() => { if (live.current) opRef.current({ op: 'apply', ...values.current }); }, [key]);

  useImperativeHandle<RiveAssetHandle | null, RiveAssetHandle | null>(ref, () => (!fileIn ? null : {
    fire(trigger) {
      const n = live.current?.names;
      if (n && !n.fire.has(trigger)) return false;
      if (/^react-(?!poke)/.test(trigger)) roomFor(heightRef.current());
      moveUntil.current = Math.max(moveUntil.current, performance.now() + (trigger === 'react-poke' || trigger === 'hype' ? 1600 : 5600));
      const l = live.current;
      if (l?.playing && !asleep.has(l)) opRef.current({ op: 'wake' }); // he may be resting out of view: the move plays now, not late
      opRef.current({ op: 'fire', name: trigger });
      restNow.current();
      return true;
    },
    setNumber(path, value) {
      const n = live.current?.names;
      if (n && !n.number.has(path)) return false;
      opRef.current({ op: 'number', name: path, value });
      return true;
    },
    setBool(path, value) {
      const n = live.current?.names;
      if (n && !n.bool.has(path)) return false;
      opRef.current({ op: 'bool', name: path, value });
      return true;
    },
    hold() { opRef.current({ op: 'hold' }); },
    zoom(scale, anchor) {
      opRef.current({ op: 'zoom', scale, anchor });
      // RivePlayer applyZoom: what a close-up draws under its own fade must not lie over the row below him
      const c = live.current?.canvas;
      const cut = scale < 0.999 && anchor < 1 ? `inset(0 0 ${((1 - anchor) * 70).toFixed(2)}% 0)` : '';
      if (c && c.style.clipPath !== cut) c.style.clipPath = cut;
    },
    pose(sx, sy) { opRef.current({ op: 'pose', sx, sy }); },
    calm(ms) { opRef.current({ op: 'calm', ms }); },
    play(rate, stopAfter = Infinity) { if (!live.current?.names) return false; opRef.current({ op: 'play', rate, stopAfter }); return true; },
  }), [fileIn]);

  return <div ref={box} className={className} style={style} role={ariaLabel ? 'img' : undefined} aria-label={ariaLabel} aria-hidden={ariaLabel ? undefined : true} data-rive-thread="worker" />;
};

const WorkerPlayer = forwardRef<RiveAssetHandle, WorkerPlayerProps>(WorkerPlayerImpl);
export default WorkerPlayer;
