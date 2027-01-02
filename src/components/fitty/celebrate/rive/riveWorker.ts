/**
 * Fitty's own thread (2026-12-28). His file is 13.7 MB of keyframes: read, posed and drawn on the page's thread he took about half
 * of its work in the first 11 s after a start (phone profile), and every tap, scroll and screen change waited behind him. Here the
 * file is read once and every Fitty on screen is drawn on an OffscreenCanvas. The page only sends short messages (WorkerPlayer.tsx).
 * The player's rules are RivePlayer's: calls wait for the first artwork frame, zoom / pose are layout bounds, play() is a clock.
 */
import { drawInParts, readWith, stopParts, surfaceLost, takeSoftPaints, tintCanvas, whenDead } from './riveWorkerShim';
import { Alignment, EventType, Fit, Layout, Rive, RiveFile, RuntimeLoader, type ViewModelInstance } from '@rive-app/canvas';
import type { FittyTier } from '../../fittyTier';
import { makeTint, type Tint } from './riveTint';
import type { FromWorker, PlayerOp, Rehearsal, ToWorker } from './riveWorkerProtocol';

/* eslint-disable @typescript-eslint/no-explicit-any */
const scope = globalThis as any;
let dead = false;
/** Nothing is said after `dead`: the page has ended the thread, or is about to. */
const say = (m: FromWorker): void => { if (!dead) scope.postMessage(m); };
const die = (reason: string): void => { say({ type: 'dead', reason }); dead = true; };
whenDead(die);

/** The soles in a bottom-aligned Fitty box (RivePlayer SOLES_AT). */
const SOLES_AT = 1 - 0.037;

let wasmSet = false;
const useWasm = (url: string): void => {
  if (wasmSet) return;
  wasmSet = true;
  RuntimeLoader.setWasmUrl(url);
  RuntimeLoader.setWasmFallbackUrl(null);
};

const tints = new Map<FittyTier, Tint | null>();
const tintFor = (tier: FittyTier | null): Tint | null => {
  if (!tier) return null;
  if (!tints.has(tier)) tints.set(tier, makeTint(tier));
  return tints.get(tier) ?? null;
};

/** A file is read once per colour: its pictures carry it. */
const keyOf = (src: string, tint: FittyTier | null): string => `${src}#${tint ?? ''}`;
const files = new Map<string, Promise<RiveFile | null>>();
/** One read at a time: the pictures of a file are decoded in the colour of the read that is on. */
let turn: Promise<unknown> = Promise.resolve();
/** Fetched, checked ("RIVE": Hosting answers a missing file with index.html) and parsed once per file. */
const fileOf = (src: string, tint: FittyTier | null): Promise<RiveFile | null> => {
  const key = keyOf(src, tint);
  let p = files.get(key);
  if (!p) {
    p = fetch(src).then((r) => (r.ok ? r.arrayBuffer() : null)).then((buffer) => {
      if (!buffer || buffer.byteLength < 4 || new TextDecoder().decode(new Uint8Array(buffer, 0, 4)) !== 'RIVE') return null;
      performance.mark('fetched');
      const read = (): Promise<RiveFile | null> => new Promise<RiveFile | null>((done) => {
        readWith(tintFor(tint));
        scope.__ffParses = (scope.__ffParses ?? 0) + 1; // read by scripts/riveshared-proof.mjs
        const file = new RiveFile({ buffer });
        file.on(EventType.Load, () => { file.getInstance(); performance.mark('parsed'); done(file); });
        file.on(EventType.LoadError, () => done(null));
        file.init().catch(() => done(null));
      });
      const mine = turn.then(() => RuntimeLoader.awaitInstance()).then(takeSoftPaints).then(read);
      turn = mine.catch(() => null);
      return mine;
    }).catch(() => null);
    // a failed read may be a flaky network: a later mount tries again
    void p.then((f) => { if (!f) files.delete(key); say({ type: 'file', src, tint, ok: !!f }); });
    files.set(key, p);
  }
  return p;
};

/** The rig's own clock (RivePlayer takeClock): every step passes through `step`, which returns the time to move on by and whether there is more. */
const patchClock = (r: Rive, step: (dt: number, real: (dt: number) => boolean) => boolean): boolean => {
  const inner = r as unknown as { advanceAndReportChanges?: (dt: number, frameTime?: number | null) => boolean; _needsRedraw?: boolean };
  const real = inner.advanceAndReportChanges;
  if (typeof real !== 'function') return false;
  inner.advanceAndReportChanges = (dt, frameTime) => step(dt, (d) => {
    const more = real.call(r, d, frameTime);
    if (d !== dt) inner._needsRedraw = true;
    return more;
  });
  return true;
};

/** The rehearsal: the whole `celebrate` move (2.7 s) at 8 times its speed, and the longest it may keep the first Fitty waiting. */
const REHEARSE_RATE = 8;
const REHEARSE_MS = 2700 / REHEARSE_RATE;
const REHEARSE_CAP_MS = 1200;
/** Its first frames draw him in this many parts, so the one-time work is spread over as many frames (riveWorkerShim drawInParts). */
const REHEARSE_PARTS = 8;
/** The same for the first Fitty's own canvas: its size and place ask for some 18 programs more. His still picture covers him until then. */
const FIRST_PARTS = 3;
/** The next part waits for a frame this quick (the graphics chip has kept up), but at most this many frames. */
const QUICK_MS = 25;
const PART_FRAMES = 1;
/** Steps through the parts, one per quick frame. Returns, frame by frame, whether all of him is drawn now. */
const partsInTurn = (nextPart: (next: boolean) => boolean): (() => boolean) => {
  let whole = false;
  let last = performance.now();
  let held = 0;
  return () => {
    const now = performance.now();
    held += 1;
    if (!whole) {
      const next = now - last < QUICK_MS || held >= PART_FRAMES;
      whole = nextPart(next);
      if (next) held = 0;
    }
    last = now;
    return whole;
  };
};
let firstMount = true;
/** Only right after the app's start: a first Fitty later than this may be in a celebration, and is drawn at once. */
const AT_START_MS = 12000;
const rehearsed = new Map<string, Promise<void>>();
/**
 * The one-time costs of a file (the WebGL2 renderer, its shaders, the pictures' first upload, each pose's first draw) are paid
 * here, on a canvas nobody sees, before the first Fitty shows: his still picture covers it. Once per file.
 */
const rehearse = (src: string, tint: FittyTier | null, riveFile: RiveFile, at: Rehearsal): Promise<void> => {
  const key = keyOf(src, tint);
  let p = rehearsed.get(key);
  if (!p) {
    p = new Promise<void>((done) => {
      const room = scope.__ffRoom | 0;
      scope.__ffRoom = Math.max(room, at.blocks);
      let r: Rive | null = null;
      let over = false;
      const canvas = new OffscreenCanvas(at.width, at.height);
      const nextPart = drawInParts(canvas, REHEARSE_PARTS);
      let whole = false;
      const step = partsInTurn(nextPart);
      const end = () => {
        if (over) return;
        over = true;
        performance.mark('rehearsed');
        clearTimeout(cap);
        stopParts(canvas);
        try { r?.cleanup(); } catch { /* already gone */ }
        if (scope.__ffRoom === at.blocks) scope.__ffRoom = room;
        done();
      };
      const cap = setTimeout(end, REHEARSE_CAP_MS);
      try {
        r = new Rive({
          riveFile, canvas: canvas as unknown as HTMLCanvasElement, stateMachines: at.stateMachine, autoplay: true, autoBind: true,
          layout: new Layout({ fit: Fit.Contain, alignment: Alignment.BottomCenter }), shouldDisableRiveListeners: true,
          onLoad: () => {
            performance.mark('rehearsal loaded');
            if (!r || over) return;
            patchClock(r, (dt, real) => real(dt * REHEARSE_RATE));
            r.viewModelInstance?.trigger('celebrate')?.trigger();
            const t0 = performance.now();
            let full = 0;
            const tick = () => {
              if (over) return;
              if (whole) full += 1; else whole = step();
              // at least two frames of all of him, once every part has been drawn
              if (full >= 2 && performance.now() - t0 >= REHEARSE_MS) end(); else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          },
          onLoadError: end,
        });
      } catch { end(); }
    });
    rehearsed.set(key, p);
  }
  return p;
};

/** While he only stands and breathes: every second frame of a 90 or 120 Hz screen, every frame of a 60 Hz one. */
const EASY_FRAME_MS = 15.5;

class Player {
  private rive: Rive | null = null;
  private vm: ViewModelInstance | null = null;
  private playing = false;
  private gone = false;
  private queued: PlayerOp[] = [];
  private zoom = { scale: 1, anchor: 1 };
  private pose = { sx: 1, sy: 1 };
  private clock = { rate: 1, left: Infinity, resumed: false };
  private clocked = false;
  private asleep = false;

  /** A move is on until then (performance.now()). */
  private busy = 0;
  /** The page scrolls until then: it needs the graphics chip more than he does. */
  private calm = 0;
  /** A move of his (not a lean) is on until then. */
  private fired = 0;
  /** Time he needs at least between two drawings, ms. 0: none (a move). Each drawing of his holds the whole screen's up by about one
   *  frame, whatever his size (owner's phone, 2027-01-02: a scroll beside him had 20-30 % late frames, 1-5 % with him not drawn). So
   *  while the page scrolls a standing Fitty is not drawn (FittyLive leans his last picture instead), and a move goes on slower. */
  get gap(): number {
    if (this.asleep) return Infinity;
    if (!this.easy || !this.playing) return 0;
    const now = performance.now(), moves = now < this.fired;
    if (now < this.calm) return moves ? 66 : Infinity;
    return now < this.busy ? 0 : EASY_FRAME_MS;
  }

  constructor(private id: number, private canvas: OffscreenCanvas, private alignBottom: boolean, tint: FittyTier | null, private easy = false) { tintCanvas(canvas, tintFor(tint)); }

  private fail(reason: string): void { if (surfaceLost()) { die('graphics surface lost'); return; } if (!this.gone) say({ type: 'fail', id: this.id, reason }); }

  async start(m: Extract<ToWorker, { type: 'mount' }>): Promise<void> {
    performance.mark(`mount ${this.id}`);
    const riveFile = await fileOf(m.src, m.tint);
    if (this.gone) return;
    if (!riveFile) { this.fail(`missing or not a .riv: ${m.src}`); return; }
    const atStart = firstMount && performance.now() < AT_START_MS;
    // Behind the splash both are drawn side by side and he in one go (WorkerPlayer workerFirstPlay).
    const covered = atStart && !!m.covered;
    const practised = rehearse(m.src, m.tint, riveFile, m.rehearsal);
    if (!covered) await practised;
    if (this.gone) return;
    const step = atStart && !covered ? partsInTurn(drawInParts(this.canvas, FIRST_PARTS)) : null;
    firstMount = false;
    const r = new Rive({
      riveFile, canvas: this.canvas as unknown as HTMLCanvasElement, stateMachines: m.stateMachine, autoplay: true, autoBind: true,
      layout: this.base(), shouldDisableRiveListeners: true,
      onLoad: () => {
        performance.mark(`loaded ${this.id}`);
        if (this.gone) return;
        this.rive = r;
        const vm = r.viewModelInstance;
        if (!vm) { this.fail(`no view model bound for ${m.stateMachine}`); return; }
        this.vm = vm;
        this.apply(m.numbers, m.bools);
        const of = (type: string) => vm.properties.filter((p) => String(p.type) === type).map((p) => p.name);
        say({ type: 'ready', id: this.id, triggers: of('trigger'), numbers: of('number'), bools: of('boolean') });
        this.layOut();
        if (this.asleep) r.stopRendering();
        // two frames on, the first artwork frame is on the page's canvas (the first Fitty: once every part of him is drawn)
        const drawn = (then: () => void): void => { if (step && !this.gone && !step()) requestAnimationFrame(() => drawn(then)); else requestAnimationFrame(() => requestAnimationFrame(then)); };
        drawn(() => {
          if (this.gone) return;
          // Reading one pixel back waits for the chip: his first picture alone keeps it 0.3-0.4 s. Once only, later ones would slow him down.
          if (covered) { try { (this.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null)?.getImageData(0, 0, 1, 1); } catch { /* then without */ } }
          this.playing = true;
          performance.mark(`playing ${this.id}`);
          const q = this.queued;
          this.queued = [];
          q.forEach((op) => this.run(op));
          say({ type: 'playing', id: this.id });
        });
      },
      onLoadError: (e) => this.fail(`rive runtime could not load the file: ${String(e?.data ?? '')}`),
    });
  }

  private base(): Layout {
    return new Layout({ fit: Fit.Contain, alignment: this.alignBottom ? Alignment.BottomCenter : Alignment.Center });
  }

  private apply(numbers: Record<string, number>, bools: Record<string, boolean>): void {
    if (!this.vm) return;
    for (const [k, v] of Object.entries(numbers)) { const p = this.vm.number(k); if (p) p.value = v; }
    for (const [k, v] of Object.entries(bools)) { const p = this.vm.boolean(k); if (p) p.value = v; }
  }

  /** The artboard in the drawing surface: camera (zoom) and squash (pose) are layout bounds only. RivePlayer applyZoom, same sums. */
  private layOut(): void {
    const { rive, canvas } = this;
    if (!rive || !canvas.width || !canvas.height) return;
    const W = canvas.width, H = canvas.height;
    const { scale, anchor } = this.zoom;
    const { sx, sy } = this.pose;
    if (sx !== 1 || sy !== 1) {
      const b = rive.bounds, floor = anchor * H;
      const aw = b ? b.maxX - b.minX : W, ah = b ? b.maxY - b.minY : H, fitTo = Math.min(W / aw, H / ah);
      const w = aw * fitTo * scale * sx, h0 = ah * fitTo, top = this.alignBottom ? H - h0 : (H - h0) / 2, k = scale * sy;
      rive.layout = new Layout({ fit: Fit.Fill, alignment: Alignment.Center, minX: (W - w) / 2, maxX: (W + w) / 2, minY: floor - (floor - top) * k, maxY: floor + (top + h0 - floor) * k });
      return;
    }
    if (scale >= 0.999) { rive.layout = this.base().copyWith({ minX: 0, minY: 0, maxX: W, maxY: H }); return; }
    const maxY = anchor * H + (1 - anchor) * H * scale;
    const minX = (W * (1 - scale)) / 2;
    rive.layout = this.base().copyWith({ minX, maxX: W - minX, minY: maxY - H * scale, maxY });
  }

  /** The rig's own clock (RivePlayer takeClock): put in on the first play() only. */
  private takeClock(r: Rive): boolean {
    if (this.clocked) return true;
    this.clocked = patchClock(r, (dt, real) => {
      const c = this.clock;
      if (c.resumed && dt > 0) { c.resumed = false; dt = Math.min(dt, 1 / 60); }
      if (c.rate === 1 && c.left === Infinity) return real(dt);
      const step = Math.min(c.left, dt * c.rate);
      if (c.left !== Infinity) c.left -= step;
      const more = real(step);
      if (c.left <= 0) queueMicrotask(() => { if (this.clock.left <= 0 && !this.gone) r.stopRendering(); });
      return more || c.left > 0;
    });
    return this.clocked;
  }

  run(op: PlayerOp): void {
    const r = this.rive;
    // a move, a squash or a change of his clock is drawn at the full rate
    if (op.op === 'fire') this.fired = this.busy = performance.now() + (op.name === 'react-poke' || op.name === 'hype' ? 1600 : 5600);
    else if (op.op === 'play' || (op.op === 'pose' && (op.sx !== this.pose.sx || op.sy !== this.pose.sy))) this.busy = Math.max(this.busy, performance.now() + 400);
    switch (op.op) {
      case 'fire': case 'number': case 'bool':
        if (!this.playing || !this.vm) { this.queued.push(op); return; }
        if (op.op === 'fire') { this.vm.trigger(op.name)?.trigger(); say({ type: 'fired', id: this.id, name: op.name }); }
        else if (op.op === 'number') { const p = this.vm.number(op.name); if (p) p.value = op.value; }
        else { const p = this.vm.boolean(op.name); if (p) p.value = op.value; }
        return;
      case 'apply': this.apply(op.numbers, op.bools); return;
      case 'calm':
        this.calm = performance.now() + op.ms;
        // after the hold he goes on from the same pose: the time he was not drawn is not played in one jump
        if (this.gap === Infinity && r && this.takeClock(r)) this.clock.resumed = true;
        return;
      case 'hold': if (this.playing) r?.pause(); return;
      case 'zoom': this.zoom = { scale: op.scale, anchor: op.anchor }; this.layOut(); return;
      case 'pose': {
        const held = this.clock.left <= 0;
        if (!held && this.pose.sx === op.sx && this.pose.sy === op.sy) return;
        this.pose = { sx: op.sx, sy: op.sy };
        if (this.zoom.anchor === 1) this.zoom = { ...this.zoom, anchor: SOLES_AT };
        this.layOut();
        if (held && !this.asleep) r?.drawFrame();
        return;
      }
      case 'play': {
        if (!r || !this.takeClock(r)) return;
        const held = this.clock.left <= 0;
        this.clock = { rate: op.rate, left: op.stopAfter, resumed: held || this.clock.resumed };
        if (held && !this.asleep) r.startRendering();
        return;
      }
      case 'sleep': this.asleep = true; r?.stopRendering(); return;
      case 'wake':
        if (!this.asleep) return;
        this.asleep = false;
        if (r && this.clock.left > 0) { if (this.takeClock(r)) this.clock.resumed = true; r.startRendering(); }
        else r?.drawFrame(); // his clock stands still (a nap): the pose he was given meanwhile
        return;
      case 'size':
        if (this.canvas.width === op.width && this.canvas.height === op.height) return;
        this.canvas.width = op.width;
        this.canvas.height = op.height;
        this.layOut();
        r?.drawFrame();
        return;
      case 'end':
        this.gone = true;
        players.delete(this.id);
        try { r?.cleanup(); } catch { /* already gone */ }
        return;
      default:
    }
  }
}

const players = new Map<number, Player>();
// 2027-01-01: at 90 drawings a second a standing Fitty kept the owner's phone hot, and a hot phone drops frames everywhere
scope.__ffGap = (): number => (players.size ? Math.min(...[...players.values()].map((p) => p.gap)) : 0);

scope.onmessage = (e: MessageEvent<ToWorker>) => {
  if (dead) return;
  const m = e.data;
  if (m.type === 'room') { scope.__ffRoom = m.blocks; return; }
  if (m.type === 'warm') { useWasm(m.wasm); void fileOf(m.src, m.tint).then(async (f) => { if (f) await rehearse(m.src, m.tint, f, m.rehearsal); say({ type: 'warm', src: m.src, ok: !!f }); }); return; }
  if (m.type === 'mount') {
    useWasm(m.wasm);
    const p = new Player(m.id, m.canvas, m.alignBottom, m.tint, !!m.easy);
    players.set(m.id, p);
    p.start(m).catch((err) => say({ type: 'fail', id: m.id, reason: String(err) }));
    return;
  }
  players.get(m.id)?.run(m.op);
};
