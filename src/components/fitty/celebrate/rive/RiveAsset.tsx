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

export type RiveAssetName = 'mascot_celebrate' | 'badge_crest' | 'reward_chest';

/** The state machine each file plays, as authored in rive/<name>/scene.rml. */
export const RIVE_STATE_MACHINE: Record<RiveAssetName, string> = {
  mascot_celebrate: 'MascotSM',
  badge_crest: 'BadgeSM',
  reward_chest: 'ChestSM',
};

/**
 * The view-model properties each file exposes (exact names):
 * - mascot_celebrate (MascotVM): trigger `celebrate`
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
}

export interface RiveAssetProps {
  name: RiveAssetName;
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
  /** True: nothing is loaded and `fallback` is rendered as it is (reduced motion). */
  disabled?: boolean;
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
  onReady: () => void;
  onPlaying: () => void;
  onFail: (reason: string) => void;
}

// Once the player chunk is in (warmRive), a mount renders it directly: React.lazy would
// still suspend once and hold the canvas back ~300 ms behind its Suspense fallback.
let playerNow: (typeof import('./RivePlayer'))['default'] | null = null;
const loadPlayer = () => import('./RivePlayer').then((m) => { playerNow = m.default; return m; });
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

const urlOf = (name: RiveAssetName): string => `${import.meta.env.BASE_URL}animations/${name}.riv`;

/**
 * Fetches the three .riv files, the player chunk and the Rive wasm before the first
 * celebration, so its first frame does not wait on the network. Safe to call often:
 * every part is fetched once per session.
 */
export const warmRive = (): void => {
  (Object.keys(RIVE_STATE_MACHINE) as RiveAssetName[]).forEach((n) => { void loadRiv(urlOf(n)); });
  void loadPlayer().then((m) => m.warmRuntime()).catch(() => {});
};

/**
 * Which celebration screens use their Rive art. Set one to false and that screen plays
 * with its drawn / clip art again, exactly as before (one line per screen, so the owner
 * can judge each against the free-plan splash it brings).
 */
export const RIVE_SCREENS = {
  /** Screen 1, the summary: Fitty (mascot_celebrate.riv). */
  summary: true,
  /** Screen 3, the badge: the big crest (badge_crest.riv). */
  badge: true,
  /** Screen 4, the quest chests (reward_chest.riv). */
  questChest: true,
  /** Grand Screen 2, the Grand Chest (reward_chest.riv, legendary). */
  grandChest: true,
};

export type RiveArtMode = 'wait' | 'rive' | 'fallback';
/** How long a screen waits for the Rive file to load before it plays with its fallback art instead. */
export const RIVE_WAIT_MS = 1500;

/**
 * Which art a screen has, decided once per mount: 'wait' until the Rive artwork is on
 * screen ('rive') or cannot be ('fallback': a load failure, the file not loaded within
 * RIVE_WAIT_MS, or reduced motion, which keeps the still fallback art). Screens start
 * their beats when the mode leaves 'wait'. Spread `props` on the RiveAsset.
 */
export const useRiveArt = (off = false): { mode: RiveArtMode; props: Pick<RiveAssetProps, 'disabled' | 'timeoutMs' | 'onPlaying' | 'onFail'> } => {
  const [disabled] = useState(() => off || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [mode, setMode] = useState<RiveArtMode>(disabled ? 'fallback' : 'wait');
  const onPlaying = useCallback(() => setMode('rive'), []);
  const onFail = useCallback(() => setMode('fallback'), []);
  return { mode, props: { disabled, timeoutMs: RIVE_WAIT_MS, onPlaying, onFail } };
};

type Status = 'loading' | 'splash' | 'playing' | 'failed';

const RiveAssetImpl = (
  { name, fallback, placeholder, stateMachine, src, numbers, bools, className, style, ariaLabel, disabled = false, timeoutMs, onReady, onPlaying, onFail }: RiveAssetProps,
  ref: React.ForwardedRef<RiveAssetHandle>,
) => {
  const url = src ?? urlOf(name);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  // chosen once per mount: swapping the component type later would remount the canvas
  const [Player] = useState(() => playerNow ?? RivePlayer);
  const failCb = useRef(onFail);
  failCb.current = onFail;

  // A file or runtime that has not loaded in time: the screen goes on with its fallback.
  useEffect(() => {
    if (disabled || !timeoutMs || status !== 'loading') return;
    const id = window.setTimeout(() => { setStatus('failed'); failCb.current?.('rive not ready in time'); }, timeoutMs);
    return () => window.clearTimeout(id);
  }, [disabled, timeoutMs, status, url]);

  useEffect(() => {
    if (disabled) return;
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
  }, [url, disabled]);

  const fail = (reason: string) => {
    setStatus('failed');
    onFail?.(reason);
  };

  if (disabled || status === 'failed') return <>{fallback}</>;

  // One wrapper for loading and playing: the box is reserved, so nothing shifts when the canvas appears.
  const waiting = placeholder === undefined ? fallback : placeholder;
  const box = (child: ReactNode) => (
    <div className={className} style={{ position: 'relative', ...style }} data-rive={status} data-rive-name={name}>
      {status === 'loading' && waiting != null && <div style={{ position: 'absolute', inset: 0 }}>{waiting}</div>}
      {child}
    </div>
  );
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
