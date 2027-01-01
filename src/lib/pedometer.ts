/**
 * Offline-first background pedometer.
 *
 * On native builds FitFlow reads Health Connect, where the OS has already
 * counted steps at the kernel level and nothing here is needed. This is the
 * web/PWA path: an actual step detector over `devicemotion`, so a PWA installed
 * on a phone counts steps with no wearable, no account and no network.
 *
 * ## How the detection works
 *
 * Raw accelerometer magnitude during walking is a noisy ~2 Hz wave. Naively
 * counting threshold crossings double-counts badly, so this does three things:
 *
 *   1. **High-pass filter.** Subtract a slow-moving mean to remove gravity
 *      (~9.81 m/s²) and any constant tilt, leaving only the dynamic component.
 *   2. **Peak detection with hysteresis.** A step is registered when the signal
 *      rises above an upper threshold *after* having dropped below a lower one.
 *      One band would fire repeatedly while the signal jitters around it.
 *   3. **Refractory period.** Human cadence tops out around 240 steps/min even
 *      when running, so any peak within 250 ms of the last is the same step.
 *
 * A rolling sample buffer adapts the threshold to the device, because raw
 * magnitudes differ by an order of magnitude between phones.
 *
 * ## Persistence
 *
 * Counts are written to IndexedDB (via idb-keyval, already a dependency) keyed
 * by local date, debounced to once every few seconds. That survives reloads,
 * backgrounding and being offline. Days roll over on their own; nothing is ever
 * silently merged across a date boundary.
 *
 * ## Honest limits
 *
 * A browser cannot count steps while its tab is fully suspended. `devicemotion`
 * stops firing when the page is backgrounded on both iOS and Android. So this is
 * "offline-first", not "background" in the OS sense — the Service Worker cannot
 * subscribe to motion sensors. On native, Health Connect is the real answer and
 * takes priority; this fills the gap for PWA users, and it is upfront about the
 * difference rather than pretending to a capability the platform lacks.
 */

import { delMany, get, keys, set } from 'idb-keyval';

import { StepPipeline } from './stepDetection';
import { NOBODY, onStepOwner, ownsLegacyDays, setStepOwner, stepOwner } from './stepOwner';

import {
  KCAL_PER_STEP,
  KM_PER_STEP,
  caloriesFor,
  distanceKmFor,
  isPlausibleDailySteps,
  MAX_TYPED_DAY_STEPS,
  kmToMiles,
  speedKmhFor,
  walkingMinutesFor,
} from './stepFormulas';
import type { StepBody } from './stepFormulas';

// Re-exported so the dozens of existing call sites that import these from
// `pedometer` keep working; `stepFormulas` is now the single definition.
export { KCAL_PER_STEP, KM_PER_STEP, kmToMiles };
export type { StepBody };

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/**
 * Peak-to-step decision lives in `stepDetection.ts` — pure, and provable by the
 * harness, which cannot load this module because of its IndexedDB use.
 */

/** Gap after which walking is considered to have stopped, for active-time. */
const CADENCE_GAP_MS = 6000;

const STORAGE_PREFIX = 'ff-pedometer:';

/** One stored day of one account. Without an owner: the key every version up to 1.6.41 used. */
const dayKey = (owner: string | null, date: string): string => STORAGE_PREFIX + (owner ? `${owner}:` : '') + date;

/** A stored day; the days from before owners existed are only shown to the account that took them over. */
const readStored = async (owner: string | null, date: string): Promise<StoredDay | undefined> => {
  const own = (await get(dayKey(owner, date))) as StoredDay | undefined;
  if (own || owner === null || !ownsLegacyDays(owner)) return own;
  return (await get(dayKey(null, date))) as StoredDay | undefined;
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StepSnapshot {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** The day's whole number: what the phone counted plus `manual`. */
  steps: number;
  /** The part of `steps` the person typed in (from a watch). */
  manual: number;
  /** Kilometres. */
  distanceKm: number;
  /** Active kilocalories. */
  calories: number;
  /** Milliseconds spent actually walking. */
  activeMs: number;
  /** Steps per minute over the last few seconds; 0 when stopped. */
  cadence: number;
  /** Km/h derived from cadence and stride. */
  speedKmh: number;
}

export type PedometerStatus =
  | 'idle'
  | 'unsupported'
  | 'permission-required'
  | 'denied'
  | 'running';

type Listener = (snapshot: StepSnapshot, status: PedometerStatus) => void;

interface StoredDay {
  /** What the phone counted, without the typed-in part. */
  steps: number;
  activeMs: number;
  manual?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const localDateKey = (date: Date = new Date()): string => {
  // Local, not UTC: a day boundary the user does not recognise is a bug.
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * Build a snapshot. `body` personalises distance (height) and calories
 * (weight); omitting it falls back to the documented population defaults, which
 * is what every pre-existing call site does.
 */
export const snapshotFrom = (
  date: string,
  steps: number,
  activeMs: number,
  cadence = 0,
  body: StepBody = {},
  manual = 0,
): StepSnapshot => ({
  date,
  steps,
  manual,
  distanceKm: distanceKmFor(steps, body.heightCm),
  calories: caloriesFor(steps, body.weightKg),
  // The phone's own counter reports steps, never time: without this "Active" stayed at 0 after a 10,000-step day.
  activeMs: Math.max(activeMs, Math.round(walkingMinutesFor(steps) * 60_000)),
  cadence,
  speedKmh: speedKmhFor(cadence, body.heightCm),
});

/** "1h 18m" / "18m" / "0m" */
export const formatActiveTime = (ms: number): string => {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
};


const isNativeShell = (): boolean =>
  typeof window !== 'undefined' &&
  !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

class Pedometer {
  private status: PedometerStatus = 'idle';
  private listeners = new Set<Listener>();
  /** Height/weight for the formulas. Set once the profile loads. */
  private body: StepBody = {};
  /** Called on every flush so a day can be mirrored to Firestore. */
  private syncHandler: ((snapshot: StepSnapshot) => void) | null = null;

  private date = localDateKey();
  /** Whose steps these are (lib/stepOwner.ts). */
  private owner = stepOwner();
  /** Goes up when another account takes over: whatever was still under way for the last one is dropped. */
  private turn = 0;
  private steps = 0;
  /**
   * Steps typed in from a watch (owner, 2027-01-01). Kept apart from the counted ones: on Android the
   * phone's own counter overwrites `steps` with every reading, and would wipe them.
   */
  private manual = 0;
  private activeMs = 0;

  // Detection state
  private lastStepAt = 0;
  private lastSampleAt = 0;
  /** Timestamps of recent steps, for cadence. */
  private recent: number[] = [];
  /** Signal -> steps. All thresholds and the rhythm gate live in stepDetection. */
  private pipeline = new StepPipeline();

  // Diagnostics only — never used by the counting logic itself.
  private sampleCount = 0;
  private peakCount = 0;
  /** Timestamps of the last few samples, for a live sample-rate readout. */
  private sampleTimes: number[] = [];

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The one load of today's stored count; every caller waits for the same one. */
  private hydration: Promise<void> | null = null;
  /** True once that load has finished. Nothing is written over the stored day before. */
  private loaded = false;
  /** iOS: the user gave the motion grant in this session. */
  private motionGranted = false;
  private handler: ((event: DeviceMotionEvent) => void) | null = null;

  constructor() {
    onStepOwner((next, before) => this.changeOwner(next, before));
  }

  /** Another account signed in: put this one's day away and start from the new one's own. */
  private changeOwner(next: string, before: string | null): void {
    if (before === null) {
      // The first account on this phone keeps what was counted before it signed in.
      this.owner = next;
      if (this.loaded) this.scheduleSave();
      return;
    }
    if (this.loaded) this.save();
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    this.turn += 1;
    this.owner = next;
    this.syncHandler = null;
    this.lastSyncError = null;
    this.date = localDateKey();
    this.resetDay();
    this.body = {};
    this.hydration = null;
    this.loaded = false;
    this.emit();
    void this.hydrate();
  }

  // -------------------------------------------------------------------------
  // Public surface
  // -------------------------------------------------------------------------

  /**
   * What the sensor is actually doing, for the on-screen diagnostic.
   *
   * "It isn't counting" has at least four distinct causes that look identical
   * from the outside: the listener was never attached, the browser is not
   * delivering `devicemotion` at all, events arrive but never clear the
   * detection threshold, or peaks are detected but rejected as non-rhythmic.
   * Guessing between them from a bug report is hopeless; showing the numbers
   * makes it a ten-second answer.
   */
  getDiagnostics(): {
    status: PedometerStatus;
    listening: boolean;
    syncing: boolean;
    syncError: string | null;
    samples: number;
    hz: number;
    lastSampleAgoMs: number | null;
    peaks: number;
    steps: number;
    visible: boolean;
  } {
    const now = Date.now();
    const recentWindow = this.sampleTimes.filter((t) => now - t <= 3000);
    return {
      status: this.status,
      listening: this.handler !== null,
      syncing: this.syncHandler !== null,
      syncError: this.lastSyncError,
      samples: this.sampleCount,
      hz: recentWindow.length > 1 ? Math.round(recentWindow.length / 3) : 0,
      lastSampleAgoMs: this.lastSampleAt > 0 ? now - this.lastSampleAt : null,
      peaks: this.peakCount,
      steps: this.steps,
      visible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
    };
  }

  getStatus(): PedometerStatus {
    return this.status;
  }

  getSnapshot(): StepSnapshot {
    return snapshotFrom(this.date, this.steps + this.manual, this.activeMs, this.currentCadence(), this.body, this.manual);
  }

  /**
   * Personalise the formulas. Re-emits, because the distance and calories on
   * screen were computed with the old body and are now stale by a real margin
   * (a 55 kg user was being shown a 70 kg user's calories until this landed).
   */
  setBody(body: StepBody): void {
    const next = { weightKg: body?.weightKg ?? null, heightCm: body?.heightCm ?? null };
    if (next.weightKg === this.body.weightKg && next.heightCm === this.body.heightCm) return;
    this.body = next;
    this.emit();
  }

  /**
   * Register the Firestore mirror.
   *
   * Clearing is IDENTITY-CHECKED. Two screens use `useSteps` (Home and /steps),
   * and during a route transition both are briefly mounted — so the outgoing
   * screen's cleanup could run after the incoming one had already registered,
   * nulling a handler it did not own and silently switching off step syncing for
   * the rest of the session. `step_days` had zero documents on the server.
   */
  setSyncHandler(handler: ((snapshot: StepSnapshot) => void) | null): void {
    if (handler === null) return;
    this.syncHandler = handler;
  }

  /** Deregister a specific handler, ignoring a stale one from an unmounted screen. */
  clearSyncHandler(handler: (snapshot: StepSnapshot) => void): void {
    if (this.syncHandler === handler) this.syncHandler = null;
  }

  /** Last error the Firestore mirror reported, for the on-screen diagnostic. */
  private lastSyncError: string | null = null;

  noteSyncError(message: string | null): void {
    this.lastSyncError = message;
  }

  getSyncError(): string | null {
    return this.lastSyncError;
  }

  /**
   * Fold in a delta from the native hardware counter (tier 2).
   *
   * Deltas, not totals: `@capgo/capacitor-pedometer` restarts its own count
   * from zero on every `startMeasurementUpdates()`, so a total would reset the
   * user's day on every app resume. See `lib/nativePedometer.ts`.
   */
  addSteps(delta: number): void {
    const n = Number(delta);
    if (!Number.isFinite(n) || n <= 0) return;
    void this.hydrate();
    this.rollDateIfNeeded();
    this.steps += Math.round(n);
    const now = Date.now();
    this.lastStepAt = now;
    this.recent.push(now);
    if (this.recent.length > 240) this.recent.shift();
    this.emit();
    this.scheduleSave();
  }

  /**
   * Put steps the phone did not see on top of today (a watch, a walk without the phone).
   * Saved at once. False when the number is not a real one or the day would pass the daily limit.
   */
  async addManualSteps(count: number): Promise<boolean> {
    const n = Math.round(Number(count));
    if (!Number.isFinite(n) || n <= 0) return false;
    const turn = this.turn;
    await this.hydrate();
    if (turn !== this.turn) return false; // another account took over meanwhile
    this.rollDateIfNeeded();
    if (this.steps + this.manual + n > MAX_TYPED_DAY_STEPS) return false;
    this.manual += n;
    this.emit();
    this.flush();
    return true;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot(), this.status);
    return () => this.listeners.delete(listener);
  }

  /** True when the platform can report motion at all. */
  static isSupported(): boolean {
    return typeof window !== 'undefined' && typeof DeviceMotionEvent !== 'undefined';
  }

  /**
   * iOS 13+ gates motion behind a user-gesture permission prompt. Returns the
   * resulting status so callers can render an explicit "enable" affordance
   * rather than silently counting nothing.
   */
  async requestPermission(): Promise<PedometerStatus> {
    if (!Pedometer.isSupported()) {
      this.setStatus('unsupported');
      return this.status;
    }
    const anyEvent = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof anyEvent.requestPermission === 'function') {
      try {
        const result = await anyEvent.requestPermission();
        if (result !== 'granted') {
          this.setStatus('denied');
          return this.status;
        }
        this.motionGranted = true;
      } catch {
        this.setStatus('denied');
        return this.status;
      }
    }
    return this.start();
  }

  /** Begin counting. Safe to call repeatedly. */
  async start(): Promise<PedometerStatus> {
    if (!Pedometer.isSupported()) {
      this.setStatus('unsupported');
      return this.status;
    }
    await this.hydrate();
    // Never on a native phone, whoever asks (this file's own listener below did,
    // on every return to the app): it counts a shaken phone as steps.
    if (isNativeShell()) return this.status;
    if (this.handler) {
      this.setStatus('running');
      return this.status;
    }

    // iOS needs an explicit grant that only a user gesture can request.
    const anyEvent = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof anyEvent.requestPermission === 'function' && !this.motionGranted) {
      this.setStatus('permission-required');
      return this.status;
    }

    this.handler = (event: DeviceMotionEvent) => this.onMotion(event);
    window.addEventListener('devicemotion', this.handler);
    this.setStatus('running');
    return this.status;
  }

  stop(): void {
    if (this.handler) {
      window.removeEventListener('devicemotion', this.handler);
      this.handler = null;
    }
    this.flush();
    if (this.status === 'running') this.setStatus('idle');
  }

  /**
   * Fold in an authoritative count from the OS (Health Connect). The device's
   * own counter always wins over our estimate — this exists so the UI can show
   * one number rather than two competing ones.
   */
  /**
   * The native background counter is the source of truth on Android. Unlike
   * adoptDeviceCount (a max), this can bring the number DOWN, so one bad
   * reading from another tier or the cloud can't stick for the rest of the day.
   */
  async setAuthoritativeCount(steps: number): Promise<void> {
    const turn = this.turn;
    await this.hydrate();
    if (turn !== this.turn) return; // the last account's count
    this.rollDateIfNeeded();
    if (!isPlausibleDailySteps(steps) && steps !== 0) return;
    const next = Math.max(0, Math.round(steps));
    if (next !== this.steps) {
      this.steps = next;
      this.emit();
      this.scheduleSave();
    }
  }

  /**
   * The day as the account's cloud copy has it. That is a WHOLE number, typed-in steps included, so
   * it is held against the whole number here: held against the counted part alone, the typed-in
   * steps would come back on top of themselves at every start.
   */
  async adoptCloudTotal(total: number): Promise<void> {
    const turn = this.turn;
    await this.hydrate();
    if (turn !== this.turn || !isPlausibleDailySteps(total)) return;
    await this.adoptDeviceCount(Math.max(0, total - this.manual));
  }

  async adoptDeviceCount(steps: number): Promise<void> {
    const turn = this.turn;
    await this.hydrate();
    if (turn !== this.turn) return; // the last account's count
    this.rollDateIfNeeded();
    // A device tier that hands us a cumulative since-boot counter instead of a
    // daily one produces six-figure "days". Because this adopt is a monotonic
    // max, ONE such reading used to stick permanently — it outranked every
    // later honest reading, and the Firestore mirror re-seeded it on the next
    // launch. Refusing the implausible value is what stops that ratchet.
    if (!isPlausibleDailySteps(steps)) {
      console.warn(`Ignoring implausible step count: ${steps}`);
      return;
    }
    if (steps > this.steps) {
      this.steps = Math.round(steps);
      this.emit();
      this.scheduleSave();
    }
  }

  /** Read a stored day without starting the sensor. */
  static async readDay(date: string, body: StepBody = {}): Promise<StepSnapshot> {
    try {
      const stored = await readStored(stepOwner(), date);
      return snapshotFrom(date, (stored?.steps ?? 0) + (stored?.manual ?? 0), stored?.activeMs ?? 0, 0, body, stored?.manual ?? 0);
    } catch {
      return snapshotFrom(date, 0, 0, 0, body);
    }
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private setStatus(status: PedometerStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot, this.status);
      } catch {
        // A broken subscriber must not stop the sensor.
      }
    }
  }

  private currentCadence(): number {
    const now = Date.now();
    // Steps in the last 10 seconds, scaled to a per-minute rate.
    const cutoff = now - 10000;
    const recent = this.recent.filter((t) => t >= cutoff);
    if (recent.length < 2) return 0;
    return Math.round((recent.length / 10) * 60);
  }

  private hydrate(): Promise<void> {
    this.hydration ??= this.load();
    return this.hydration;
  }

  private async load(): Promise<void> {
    this.rollDateIfNeeded();
    const day = this.date;
    const turn = this.turn;
    try {
      const stored = await readStored(this.owner, day);
      if (turn !== this.turn) return; // another account signed in meanwhile and loads its own
      // Past midnight while loading: that count belongs to yesterday.
      if (stored && day === this.date) {
        // SELF-HEAL. A day already poisoned by a cumulative reading is stored
        // on disk, so guarding only the write path would leave the bad number
        // on screen forever. Anything impossible is dropped on load and the day
        // restarts from the honest tiers.
        const persisted = stored.steps ?? 0;
        if (isPlausibleDailySteps(persisted)) {
          // Steps counted while this was loading come on top of the stored day.
          this.steps += persisted;
          this.activeMs += stored.activeMs ?? 0;
          this.manual += stored.manual ?? 0;
        } else {
          console.warn(`Discarding corrupt stored day (${persisted} steps) for ${this.date}`);
          this.scheduleSave();
        }
      }
    } catch {
      // No IndexedDB (private mode, old webview): count for this session only.
    }
    if (turn !== this.turn) return;
    this.loaded = true;
    this.emit();
  }

  private rollDateIfNeeded(): void {
    const today = localDateKey();
    if (today === this.date) return;
    // Persist the finished day before resetting; never merge across midnight.
    this.flush();
    this.date = today;
    this.resetDay();
    // Without this the card kept yesterday's total until the first step of the new day.
    this.emit();
  }

  private resetDay(): void {
    this.steps = 0;
    this.manual = 0;
    this.activeMs = 0;
    this.recent = [];
    this.pipeline.reset();
  }

  private onMotion(event: DeviceMotionEvent): void {
    const acceleration = event.accelerationIncludingGravity ?? event.acceleration;
    if (!acceleration) return;
    const { x, y, z } = acceleration;
    if (x == null || y == null || z == null) return;

    const now = Date.now();
    this.rollDateIfNeeded();

    // Accumulate active time only while steps are actually happening.
    if (this.lastSampleAt > 0 && this.lastStepAt > 0 && now - this.lastStepAt < CADENCE_GAP_MS) {
      this.activeMs += Math.min(now - this.lastSampleAt, 1000);
    }
    this.lastSampleAt = now;

    this.sampleCount += 1;
    this.sampleTimes.push(now);
    if (this.sampleTimes.length > 200) this.sampleTimes.shift();

    const magnitude = Math.sqrt(x * x + y * y + z * z);

    // Everything from here — high-pass, adaptive threshold, hysteresis and the
    // rhythm gate — lives in stepDetection.ts so it can be driven with
    // synthetic gait by the proof harness.
    const credited = this.pipeline.push(magnitude, now);
    if (credited > 0) {
      this.peakCount += credited;
      this.creditSteps(credited, now);
    }
  }

  private creditSteps(count: number, now: number): void {
    this.steps += count;
    this.lastStepAt = now;
    for (let i = 0; i < count; i++) this.recent.push(now);
    while (this.recent.length > 240) this.recent.shift();
    this.emit();
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    // Debounced: IndexedDB writes on every step would be thousands a day.
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 4000);
  }

  private flush(): void {
    if (!this.loaded) {
      // The stored day is not known yet; writing now would replace it with less.
      const turn = this.turn;
      if (this.steps + this.manual > 0) void this.hydrate().then(() => { if (turn === this.turn) this.flush(); });
      return;
    }
    this.save();
    if (this.syncHandler && this.steps + this.manual > 0) {
      try {
        this.syncHandler(this.getSnapshot());
      } catch {
        // A failing mirror must never break local persistence.
      }
    }
  }

  /** On this phone only. */
  private save(): void {
    const payload: StoredDay = { steps: this.steps, activeMs: this.activeMs, ...(this.manual > 0 ? { manual: this.manual } : {}) };
    void set(dayKey(this.owner, this.date), payload).catch(() => {
      // Storage unavailable — the in-memory count still drives the UI.
    });
  }
}

export const pedometer = new Pedometer();
export const isPedometerSupported = Pedometer.isSupported;
export const readStoredDay = Pedometer.readDay;

/** The account was deleted: erase its days from this phone, and hand none of them to the next one. */
export const forgetStoredDays = async (uid: string): Promise<void> => {
  const legacy = ownsLegacyDays(uid);
  if (stepOwner() === uid) setStepOwner(NOBODY);
  try {
    const mine = (await keys()).filter((k): k is string => typeof k === 'string' && (
      k.startsWith(`${STORAGE_PREFIX}${uid}:`) || (legacy && /^ff-pedometer:[0-9-]{10}$/.test(k))));
    await delMany(mine);
  } catch {
    // No IndexedDB: nothing was stored.
  }
};

// Persist on the way out, so a backgrounded or closed tab does not lose the
// last few seconds of counting.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => pedometer.stop());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pedometer.stop();
    else void pedometer.start();
  });
}
