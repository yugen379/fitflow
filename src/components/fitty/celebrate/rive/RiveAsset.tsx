/**
 * RiveAsset: plays one of FitFlow's Rive celebration files, or shows `fallback`.
 *
 *   <RiveAsset name="reward_chest" ref={chest} bools={{ isLegendary }} fallback={<GrandChest … />} />
 *   chest.current?.fire('open');
 *
 * - The Rive runtime (JS + 2.3 MB wasm) is loaded only when a RiveAsset mounts:
 *   RivePlayer is a lazy chunk, and the wasm is self-hosted at /rive/rive.wasm
 *   (no CDN fetch, so it works offline in the APK).
 * - The .riv is fetched from /animations/<name>.riv first and checked for the
 *   "RIVE" magic bytes. Firebase Hosting answers a missing file with index.html
 *   (status 200), so a plain 404 check is not enough. Anything other than a real
 *   .riv, a runtime load error or a render crash shows `fallback` instead.
 * - The box is reserved from the first frame: the same sized wrapper is rendered while
 *   the file loads and once it plays (data-rive="loading" | "ready"), so nothing shifts
 *   or pops when the animation appears. A failure renders `fallback` on its own.
 * - `useRiveArt()` tells a screen which art it has (wait / rive / fallback), so its
 *   beats start once and never swap art mid-sequence. Reduced motion never loads Rive:
 *   the screen keeps its still fallback art.
 * - `warmRive()` fetches the three files, the player chunk and the wasm ahead of the
 *   first celebration.
 * - Free-plan files open with Rive's splash (about 2.3 s: the canvas is black with the
 *   Rive logo, then the artwork starts). The splash is shown as it is, never hidden or
 *   pre-played. `onReady` fires when the file is loaded (the splash begins), `onPlaying`
 *   on the first artwork frame; the wrapper carries data-rive="loading" | "splash" | "playing".
 * - Inputs are view-model properties (Rive's data binding), not the deprecated
 *   state-machine inputs. fire / setNumber / setBool calls made before the artwork
 *   plays are queued and run on its first frame.
 * - `drawn`: the same art drawn by the app (drawn/DrawnAsset: the same scenes, moves and
 *   handle, no runtime and no splash). A screen whose RIVE_SCREENS flag is off plays the
 *   drawn art; so does reduced motion (its settled pose) and a Rive file that cannot load.
 */
import {
  Component,
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { DrawnAsset, warmDrawn, type DrawnName } from '../drawn/DrawnAsset';
import { isVictoryOpen } from '../../fittyVictory';
import { tierMayChange, type FittyTier } from '../../fittyTier';
import WorkerPlayer, { THREAD_LOST, holdWorkerRoom, rememberTint, riveThreadOnly, riveWorkerOk, riveWorkerReady, workerFirstPlay, warmRiveWorker, workerFileIn } from './WorkerPlayer';

export type RiveAssetName = 'mascot_celebrate' | 'fitty_rig' | 'fitty_live' | 'badge_crest' | 'reward_chest';

/** The state machine each file plays, as authored in rive/<name>/scene.rml. */
export const RIVE_STATE_MACHINE: Record<RiveAssetName, string> = {
  mascot_celebrate: 'MascotSM',
  fitty_rig: 'MascotSM',
  fitty_live: 'MascotSM',
  badge_crest: 'BadgeSM',
  reward_chest: 'ChestSM',
};

/** Whether the file opens with Rive's free-plan splash (fitty_rig is published on the paid plan: its first frame is artwork). */
const RIVE_SPLASH: Record<RiveAssetName, boolean> = {
  mascot_celebrate: true,
  fitty_rig: false,
  fitty_live: false,
  badge_crest: true,
  reward_chest: true,
};

/**
 * The view-model properties each file exposes (exact names):
 * - mascot_celebrate (MascotVM): trigger `celebrate`
 * - fitty_live (MascotVM, Home's live Fitty, rive/fitty_rig built as demo D, owner-approved 2026-12-16): everything fitty_rig has,
 *   plus triggers react-workout / react-streak / react-badge / react-chest / react-rank (5 s each), their second versions
 *   react-<name>2, and react-poke (0.9 s tap wiggle); numbers lookX / lookY (-1..1) and mood (7 = sleepy half lids).
 * - fitty_rig (MascotVM): trigger `celebrate`; trigger `hype` (1 s opening: flex pumps and hops, the first-win screen); number `lens` (0 white lens cores, 1 the key colour for the summary's lens filter); number `ribbon` (0, the default and the summary: no arm ribbons; 1 the arm ribbon FX while he celebrates); number `mood` (0 the rig's own eyes, 1 normal, 2 happy, 3 wide, 4 blink, 5 wink,
 *   6 determined, 7 half, 8 proud, 9 sad, 10 look left, 11 look right). The bendable Fitty (bones + skinned image meshes + leg IK,
 *   rive/fitty_rig); the same handle and beats as mascot_celebrate, whose drawn scene is its fallback.
 * - badge_crest (BadgeVM): trigger `evolve`, number `tierColorIndex` 0 bronze, 1 silver, 2 gold, 3 emerald, 4 diamond
 * - reward_chest (ChestVM): triggers `shake`, `open`; boolean `isLegendary`
 */
export interface RiveAssetHandle {
  /** Fires a view-model trigger. Returns false only if the property does not exist. */
  fire(trigger: string): boolean;
  setNumber(path: string, value: number): boolean;
  setBool(path: string, value: boolean): boolean;
  /**
   * Holds the artwork on its current frame (it stops redrawing). Rive's canvas renderer
   * costs frames while it runs, so a screen holds it once its last move has played and
   * something else needs the frame budget. Ignored until the artwork is on screen.
   */
  hold(): void;
  /**
   * Draws the artboard `scale` times its size inside the same canvas (a camera pull-back), keeping the point `anchor` of
   * the way down the artboard (Home: his soles) where it stands; 1 is the normal layout. Layout bounds only: the canvas
   * keeps its size and gets no CSS transform. Optional (the drawn art has no camera).
   */
  zoom?(scale: number, anchor: number): void;
  /** Squash and stretch about his soles: width x sx, height x sy (layout bounds only, like zoom). */
  pose?(sx: number, sy: number): void;
  /** The page is being scrolled for the next `ms`: he may be drawn less often. */
  calm?(ms: number): void;
  /** The rig's own clock. `rate` 1 = real time; with `stopAfter` (rig seconds from now) it stops there and holds that pose, drawn again
   *  only on the next pose(), until the next play(). False: this runtime cannot (nothing changed). */
  play?(rate: number, stopAfter?: number): boolean;
}

export interface RiveAssetProps {
  name: RiveAssetName;
  /** reward_chest drawn by the app only: the Grand Prize dress (drawn/scenes/grandSkin). */
  skin?: 'grand';
  /** Shown while nothing is playable: on any load failure, and while loading unless `placeholder` is given. */
  fallback: ReactNode;
  /** Shown while the runtime and file load. Defaults to `fallback`. */
  placeholder?: ReactNode;
  /** Overrides the state machine; defaults to RIVE_STATE_MACHINE[name]. */
  stateMachine?: string;
  /** Overrides /animations/<name>.riv. */
  src?: string;
  /** Declarative number properties, applied on load and whenever they change. */
  numbers?: Record<string, number>;
  /** Declarative boolean properties, applied on load and whenever they change. */
  bools?: Record<string, boolean>;
  className?: string;
  style?: CSSProperties;
  /** Accessible label; the canvas is decorative (aria-hidden) when omitted. */
  ariaLabel?: string;
  /** Pin the artboard to the canvas bottom (headroom above it for art that leaves the artboard). */
  alignBottom?: boolean;
  /** True: nothing is loaded and `fallback` is rendered as it is. */
  disabled?: boolean;
  /** True: the app's own drawn art plays instead of the .riv (same handle, no Rive runtime). */
  drawn?: boolean;
  /** With `drawn`: reduced motion, the settled pose with no clock. */
  calm?: boolean;
  /** Fitty stays up for long (Home): a new streak colour is put into his pictures once no win is open. */
  recolours?: boolean;
  /** Home: he rests while out of view (his own thread only; RivePlayer's canvas does that by itself). */
  restUnseen?: boolean;
  /** Covered by something opaque: he rests. */
  paused?: boolean;
  /** Not playing this long after mount: give up and show `fallback` (onFail is called). */
  timeoutMs?: number;
  /** The file is loaded and its canvas shows (a free-plan file plays Rive's splash first). */
  onReady?: () => void;
  /** The first artwork frame is on screen: start the screen's beats from here. Queued calls run now. */
  onPlaying?: () => void;
  onFail?: (reason: string) => void;
}

/** Props the lazy player receives once the .riv bytes are known to be valid. */
export interface RivePlayerProps {
  buffer: ArrayBuffer;
  stateMachine: string;
  numbers?: Record<string, number>;
  bools?: Record<string, boolean>;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  alignBottom?: boolean;
  /** False: the file has no free-plan splash, so its first frame is artwork (no canvas read-back). */
  splash?: boolean;
  onReady: () => void;
  onPlaying: () => void;
  onFail: (reason: string) => void;
}

/** Files drawn on Fitty's own thread (riveWorker.ts), where the device can: only those whose first frame is artwork. */
const onThread = (name: RiveAssetName, custom?: string): boolean => custom === undefined && !RIVE_SPLASH[name] && riveWorkerOk();

/** His thread has failed and he may not be drawn on the page's (iPhone): the still picture. */
const onlyStill = (name: RiveAssetName, custom?: string): boolean => custom === undefined && !RIVE_SPLASH[name] && riveThreadOnly() && !riveWorkerOk();

// Once the player chunk is in (warmRive), a mount renders it directly: React.lazy would
// still suspend once and hold the canvas back ~300 ms behind its Suspense fallback.
let playerNow: (typeof import('./RivePlayer'))['default'] | null = null;
let playerMod: typeof import('./RivePlayer') | null = null;
const loadPlayer = () => import('./RivePlayer').then((m) => { playerNow = m.default; playerMod = m; if (warmHolds > 0) m.holdRoom(true); return m; });
const RivePlayer = lazy(loadPlayer);

// One fetch per file per session, shared by every mount.
const fileCache = new Map<string, Promise<ArrayBuffer | null>>();

function isRiv(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const b = new Uint8Array(buf, 0, 4);
  return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x56 && b[3] === 0x45; // "RIVE"
}

function loadRiv(src: string): Promise<ArrayBuffer | null> {
  let p = fileCache.get(src);
  if (!p) {
    p = fetch(src)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf && isRiv(buf) ? buf : null))
      .catch(() => null);
    // A failed fetch may be a flaky network: let a later mount try again.
    p.then((buf) => {
      if (!buf) fileCache.delete(src);
    });
    fileCache.set(src, p);
  }
  return p;
}

/** Catches a crash inside the lazy chunk or the runtime and swaps in the fallback. */
class RiveBoundary extends Component<{ fallback: ReactNode; onError: (reason: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error instanceof Error ? error.message : String(error));
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The app-drawn scene that stands in for each file (fitty_rig has no drawn copy of its own: the drawn mascot plays). */
const DRAWN_OF: Record<RiveAssetName, DrawnName> = {
  mascot_celebrate: 'mascot_celebrate',
  fitty_rig: 'mascot_celebrate',
  fitty_live: 'mascot_celebrate',
  badge_crest: 'badge_crest',
  reward_chest: 'reward_chest',
};

/** The file each screen plays when its RIVE_SCREENS flag is on (only these are fetched ahead). */
const SCREEN_FILE: Record<keyof typeof RIVE_SCREENS, RiveAssetName> = {
  summary: 'fitty_live',
  badge: 'badge_crest',
  questChest: 'reward_chest',
  grandChest: 'reward_chest',
};

const urlOf = (name: RiveAssetName): string => `${import.meta.env.BASE_URL}animations/${name}.riv`;

// The one-time GPU warm (RivePlayer.warmGpu): run at idle, never while a celebration is up.
// (Measured 2026-12-17: run under the first win's video instead, it cost a 0.8-1.0 s long task there
// and the video dropped 13 of 34 frames, while the summary's mount was 0.06-0.14 s either way.)
let warmHolds = 0;
let gpuWanted = false;
let gpuDone = false;
let gpuTask = 0;
type Idle = { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
const idle = (cb: () => void): number => {
  const w = window as unknown as Idle;
  return w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 4000 }) : window.setTimeout(cb, 200);
};
const cancelIdle = (id: number): void => {
  const w = window as unknown as Idle;
  if (w.cancelIdleCallback) w.cancelIdleCallback(id); else window.clearTimeout(id);
};

/**
 * What the idle warm does now. 'stop': done, or a celebration holds it (its release schedules it
 * again). 'retry': another full-screen moment (PushPrimer, re-entry, welcome) is open or the page is
 * hidden; nothing releases those, so it tries again a second later instead of giving up.
 */
export const gpuWarmStep = (s: { done: boolean; holds: number; open: boolean; visible: boolean }): 'run' | 'retry' | 'stop' =>
  s.done || s.holds > 0 ? 'stop' : s.open || !s.visible ? 'retry' : 'run';

const scheduleGpuWarm = (): void => {
  if (gpuDone || gpuTask || warmHolds > 0 || !gpuWanted) return;
  gpuTask = idle(() => {
    gpuTask = 0;
    const next = gpuWarmStep({ done: gpuDone, holds: warmHolds, open: isVictoryOpen(), visible: document.visibilityState === 'visible' });
    if (next === 'retry') { window.setTimeout(scheduleGpuWarm, 1000); return; }
    if (next === 'stop') return;
    gpuDone = true;
    const name = SCREEN_FILE.summary;
    void Promise.all([loadRiv(urlOf(name)), loadPlayer()]).then(([buf, m]) => {
      if (!buf) return;
      // at least the summary's canvas (bottom-aligned 480 x 780 artboard, up to 2x pixels: its box is
      // min(the screen's height, 160vw)), so the renderer's offscreen surface is made no smaller than it
      // will draw at. Warmed at 62% of the height it was too small on a 360 x 790 phone: the first summary
      // grew it to 2048 px mid-jump (a 65 ms GL wait on the main thread and a 167 ms frame, phone trace).
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const h = Math.min(window.innerHeight, window.innerWidth * 1.6) * ratio;
      return m.warmGpu(buf, RIVE_STATE_MACHINE[name], (h * 480) / 780, h);
    }).catch(() => {});
  });
};

/** Starts his own thread at launch (lib/bootWarm.ts) and settles when he is read and rehearsed. Nothing where he is drawn on the page. */
export const warmLiveFitty = (onFile: () => void = () => {}): Promise<void> =>
  (onThread('fitty_live') ? riveWorkerReady(urlOf('fitty_live'), RIVE_STATE_MACHINE.fitty_live, onFile).then(workerFirstPlay) : Promise.resolve());

/**
 * While a celebration is mounted the one-time GPU warm never runs (it would stall a frame
 * of the celebration). Returns the release, for a useEffect cleanup.
 */
export const holdRiveWarm = (): (() => void) => {
  warmHolds += 1;
  if (gpuTask) { cancelIdle(gpuTask); gpuTask = 0; }
  // a warm already playing (in the page, at 1% opacity) ends now: it never shares frames with a celebration
  playerMod?.stopGpuWarm();
  playerMod?.holdRoom(true);
  holdWorkerRoom(true);
  return () => {
    warmHolds = Math.max(0, warmHolds - 1);
    // the celebration has gone: a later warm plays its whole move again
    if (warmHolds === 0) { playerMod?.resumeGpuWarm(); playerMod?.holdRoom(false); holdWorkerRoom(false); }
    scheduleGpuWarm();
  };
};

/**
 * Fetches the three .riv files, the player chunk and the Rive wasm before the first
 * celebration, so its first frame does not wait on the network. Safe to call often:
 * every part is fetched once per session.
 *
 * With `gpu` (the default; pass false where a celebration is about to start), it also pays
 * the summary rig's one-time costs at the next idle moment: the .riv parse and image decode,
 * and the runtime's WebGL2 renderer and shaders (one frame on a detached canvas, ~0.26 s of
 * main thread once per session on the phone, instead of a frozen first frame of Fitty's jump).
 */
export const warmRive = ({ gpu = true }: { gpu?: boolean } = {}): void => {
  // the drawn scenes (small lazy chunks): every screen can fall back on them
  warmDrawn();
  // no screen uses Rive: download nothing (no wasm, no files)
  if (!Object.values(RIVE_SCREENS).some(Boolean)) return;
  // on his own thread there is nothing left to pay on this one: the thread starts and reads the file, and that is all
  const files = (Object.keys(RIVE_SCREENS) as (keyof typeof RIVE_SCREENS)[]).filter((k) => RIVE_SCREENS[k]).map((k) => SCREEN_FILE[k]);
  files.filter((n) => onThread(n)).forEach((n) => warmRiveWorker(urlOf(n), RIVE_STATE_MACHINE[n]));
  if (files.every((n) => onThread(n) || onlyStill(n))) return;
  (Object.keys(RIVE_SCREENS) as (keyof typeof RIVE_SCREENS)[]).forEach((k) => { if (RIVE_SCREENS[k]) void loadRiv(urlOf(SCREEN_FILE[k])); });
  void loadPlayer().then((m) => m.warmRuntime()).catch(() => {});
  // reduced motion never plays Rive
  if (gpu && RIVE_SCREENS.summary && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    gpuWanted = true;
    scheduleGpuWarm();
  }
};

/**
 * Which celebration screens play their .riv file. A screen set to false plays the same
 * art drawn by the app (drawn/DrawnAsset), with the same moves and timing and no splash
 * (one line per screen, so the owner can judge each).
 */
// Owner 2026-12-13: Rive off on every screen. The free-plan RIVE logo splash broke each
// celebration (Codex phone test 4/10), so the art is drawn by the app, exactly like the
// Rive scenes. Turn a screen back on with a paid plan.
export const RIVE_SCREENS = {
  /** Screen 1, the summary: the bendable Fitty (fitty_rig.riv, published on the paid Cadet plan: no splash). */
  summary: true,
  /** Screen 3, the badge: the big crest (badge_crest.riv). */
  badge: false,
  /** Screen 4, the quest chests (reward_chest.riv). */
  questChest: false,
  /** Grand Screen 2, the Grand Chest (reward_chest.riv, legendary). */
  grandChest: false,
};

export type RiveArtMode = 'wait' | 'rive' | 'fallback';
/** What is on screen once the mode has left 'wait': the .riv, the app's drawn art, or the screen's old fallback art. */
export type RiveArtKind = 'rive' | 'drawn' | 'fallback';
/** How long a screen waits for the Rive file to load before it plays with the drawn art instead. */
export const RIVE_WAIT_MS = 1500;

/**
 * Which art a screen has, decided once per mount. `mode` is 'wait' until the art is on
 * screen, then 'rive': the screen runs its Rive-timed beats, whether the .riv or the
 * drawn art plays them (`kind` says which; both answer the same handle). Screens start
 * their beats when the mode leaves 'wait'. Spread `props` on the RiveAsset.
 *
 * - `off` (the screen's RIVE_SCREENS flag is false), reduced motion, or a .riv that fails
 *   or is not loaded within RIVE_WAIT_MS: the drawn art (reduced motion: its settled pose).
 * - `drawn` false (a screen with no drawn art, the daily chest): those cases give
 *   'fallback' instead, and the screen shows its own fallback art.
 */
export const useRiveArt = (off = false, drawn = true): { mode: RiveArtMode; kind: RiveArtKind; props: Pick<RiveAssetProps, 'disabled' | 'drawn' | 'calm' | 'timeoutMs' | 'onPlaying' | 'onFail'> } => {
  const [calm] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [useDrawn, setUseDrawn] = useState(drawn && (off || calm));
  const disabled = !drawn && (off || calm);
  const [mode, setMode] = useState<RiveArtMode>(disabled ? 'fallback' : 'wait');
  const onPlaying = useCallback(() => setMode('rive'), []);
  const onFail = useCallback(() => { if (drawn) setUseDrawn(true); else setMode('fallback'); }, [drawn]);
  return { mode, kind: mode === 'fallback' ? 'fallback' : useDrawn ? 'drawn' : 'rive', props: { disabled, drawn: useDrawn, calm, timeoutMs: RIVE_WAIT_MS, onPlaying, onFail } };
};

type Status = 'loading' | 'splash' | 'playing' | 'failed';

/**
 * On the days around a new colour (day 6-7, 13-14, 29-30) it changes while he is in the air (proof:daychange), and colour that is in
 * his pictures cannot: those days he keeps the filter. Set by the parents that know the streak, before he renders.
 */
let colourMoves = false;
/** The app was opened with this streak. Opened ON a colour's first day (7, 14, 30), that change is behind him: no filter that day either
 *  (measured on the owner's phone on day 14, 2027-01-02: it slowed every frame he is in). */
let openedWith = 0;
export const setFittyStreak = (streak: number): void => {
  if (!openedWith && streak > 0) openedWith = streak;
  colourMoves = tierMayChange(streak) && !(streak === openedWith && !tierMayChange(streak + 1) && tierMayChange(streak - 1));
};

/** The streak colour asked for as the lens filter (FittyRigLook lensFilterId): on his own thread it goes into his pictures instead. */
const tintIn = (style?: CSSProperties): FittyTier | null => (/^url\(#fitty-lens-(blaze|frost|legend)\)$/.exec(String(style?.filter ?? ''))?.[1] ?? null) as FittyTier | null;

const RiveAssetImpl = (
  { name, skin, fallback, placeholder, stateMachine, src, numbers, bools, className, style, ariaLabel, alignBottom, disabled = false, drawn = false, calm = false, recolours = false, restUnseen, paused, timeoutMs, onReady, onPlaying, onFail }: RiveAssetProps,
  ref: React.ForwardedRef<RiveAssetHandle>,
) => {
  const url = src ?? urlOf(name);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  // chosen once per mount: swapping the component type later would remount the canvas
  const [Player] = useState(() => playerNow ?? RivePlayer);
  // his own thread; a failure there falls back to the player on this thread
  const [threaded, setThreaded] = useState(() => !disabled && !drawn && onThread(name, src));
  // The colour in his pictures (null: none, the filter does it), chosen as he appears: the one asked for, or what is already read,
  // so a win never waits for his file. Only `recolours` (Home) takes another one later, and never under a win.
  const tier = tintIn(style);
  const wanted = colourMoves ? null : tier;
  const [tint, setTint] = useState<FittyTier | null>(() => (recolours ? wanted : [wanted, tier, null].find((t) => workerFileIn(url, t)) ?? wanted));
  // what the next start reads ahead: the colour asked for, whatever he wears now
  useEffect(() => { if (threaded) rememberTint(wanted); }, [threaded, wanted]);
  useEffect(() => {
    if (!recolours || wanted === tint) return undefined;
    let id = 0;
    const go = () => { if (isVictoryOpen()) id = window.setTimeout(go, 500); else { setStatus('loading'); setTint(wanted); } };
    go();
    return () => window.clearTimeout(id);
  }, [recolours, wanted, tint]);
  // his thread was lost after it had played: he is mounted again on a new one, his still picture up meanwhile
  const [round, setRound] = useState(0);
  const failCb = useRef(onFail);
  failCb.current = onFail;

  // A file or runtime that has not loaded in time: the screen goes on with its fallback.
  useEffect(() => {
    if (disabled || drawn || !timeoutMs || status !== 'loading') return;
    const id = window.setTimeout(() => { setStatus('failed'); failCb.current?.('rive not ready in time'); }, timeoutMs);
    return () => window.clearTimeout(id);
  }, [disabled, drawn, timeoutMs, status, url]);

  useEffect(() => {
    if (disabled || drawn || threaded) return;
    // told at once, so a win screen goes on with its fallback
    if (onlyStill(name, src)) { setStatus('failed'); onFail?.('his own thread failed'); return; }
    let alive = true;
    setStatus('loading');
    setBuffer(null);
    loadRiv(url).then((buf) => {
      if (!alive) return;
      if (buf) {
        setBuffer(buf);
      } else {
        setStatus('failed');
        onFail?.('missing or not a .riv: ' + url);
      }
    });
    return () => {
      alive = false;
    };
    // onFail is a notification only; re-running the fetch for a new callback identity is wasteful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, disabled, drawn, threaded]);

  const fail = (reason: string) => {
    setStatus('failed');
    onFail?.(reason);
  };

  // The app's own drawn art: the same scene and handle, nothing to load, no splash.
  if (drawn && !disabled) {
    return <DrawnAsset ref={ref} name={DRAWN_OF[name]} numbers={numbers} bools={bools} className={className} style={style} ariaLabel={ariaLabel} calm={calm} onPlaying={onPlaying} skin={skin} />;
  }
  if (disabled || status === 'failed' || (!threaded && onlyStill(name, src))) return <>{fallback}</>;

  // One wrapper for loading and playing: the box is reserved, so nothing shifts when the canvas appears.
  const waiting = placeholder === undefined ? fallback : placeholder;
  // his own canvas comes in the colour already; the picture that waits for him still takes the filter
  const plain = threaded && tint ? { ...style, filter: undefined } : style;
  const box = (child: ReactNode) => (
    <div className={className} style={{ position: 'relative', ...plain }} data-rive={status} data-rive-name={name}>
      {status === 'loading' && waiting != null && <div style={{ position: 'absolute', inset: 0, filter: threaded && tint ? style?.filter : undefined }}>{waiting}</div>}
      {child}
    </div>
  );
  if (threaded) {
    return box(
      <WorkerPlayer
        key={round}
        ref={ref}
        src={url}
        tint={tint}
        stateMachine={stateMachine ?? RIVE_STATE_MACHINE[name]}
        numbers={numbers}
        bools={bools}
        ariaLabel={ariaLabel}
        alignBottom={alignBottom}
        restUnseen={restUnseen}
        paused={paused}
        style={{ width: '100%', height: '100%', opacity: status === 'playing' ? 1 : 0 }}
        onReady={() => onReady?.()}
        onPlaying={() => {
          setStatus('playing');
          onPlaying?.();
        }}
        onFail={(reason) => {
          if (reason === THREAD_LOST) { console.warn('Fitty starts again: his thread was lost'); setStatus('loading'); setRound((n) => n + 1); return; }
          if (riveThreadOnly()) { console.warn('Fitty stays a picture:', reason); fail(reason); return; }
          console.warn('Fitty on this thread instead:', reason); setStatus('loading'); setThreaded(false);
        }}
      />,
    );
  }
  if (!buffer) return box(null);

  return (
    <RiveBoundary fallback={fallback} onError={fail}>
      <Suspense fallback={box(null)}>
        {box(
          <Player
            ref={ref}
            buffer={buffer}
            stateMachine={stateMachine ?? RIVE_STATE_MACHINE[name]}
            numbers={numbers}
            bools={bools}
            ariaLabel={ariaLabel}
            alignBottom={alignBottom}
            splash={src === undefined ? RIVE_SPLASH[name] : true}
            style={{ width: '100%', height: '100%', opacity: status === 'loading' ? 0 : 1 }}
            onReady={() => {
              setStatus((st) => (st === 'loading' ? 'splash' : st));
              onReady?.();
            }}
            onPlaying={() => {
              setStatus('playing');
              onPlaying?.();
            }}
            onFail={fail}
          />,
        )}
      </Suspense>
    </RiveBoundary>
  );
};

export const RiveAsset = forwardRef<RiveAssetHandle, RiveAssetProps>(RiveAssetImpl);

export default RiveAsset;
