import type { FittyTier } from '../../fittyTier';

/** Messages between WorkerPlayer (the page) and riveWorker (Fitty's own thread). */
export type PlayerOp =
  | { op: 'fire'; name: string }
  | { op: 'number'; name: string; value: number }
  | { op: 'bool'; name: string; value: boolean }
  /** Declarative values: applied as soon as the file is bound, not queued until it plays. */
  | { op: 'apply'; numbers: Record<string, number>; bools: Record<string, boolean> }
  | { op: 'hold' }
  | { op: 'zoom'; scale: number; anchor: number }
  | { op: 'pose'; sx: number; sy: number }
  /** The page is being scrolled for the next `ms`: he may be drawn at the easy rate, whatever he does. */
  | { op: 'calm'; ms: number }
  | { op: 'play'; rate: number; stopAfter: number }
  | { op: 'size'; width: number; height: number }
  /** His dock tab is hidden / shown again: he stops drawing and goes on from the same pose. */
  | { op: 'sleep' }
  | { op: 'wake' }
  | { op: 'end' };

/** The biggest a win screen draws him, and the hidden canvas' room for that (WorkerPlayer): what the rehearsal is drawn at. */
export interface Rehearsal { width: number; height: number; blocks: number; stateMachine: string }

export type ToWorker =
  /** `tint`: the streak colour put into his pictures and paints (riveTint.ts); null, his own lime. */
  | { type: 'warm'; wasm: string; src: string; tint: FittyTier | null; rehearsal: Rehearsal }
  | { type: 'room'; blocks: number }
  | { type: 'mount'; id: number; /** The splash covers him: drawn beside the rehearsal, and 'playing' is said when the chip has finished him. */ covered?: boolean; /** Home's: may be drawn less often while he only stands. */ easy?: boolean; canvas: OffscreenCanvas; wasm: string; src: string; tint: FittyTier | null; stateMachine: string; alignBottom: boolean; numbers: Record<string, number>; bools: Record<string, boolean>; rehearsal: Rehearsal }
  | { type: 'op'; id: number; op: PlayerOp };

export type FromWorker =
  /** The file is in (fetched and read), or not; `src` as it was asked for. */
  | { type: 'file'; src: string; tint: FittyTier | null; ok: boolean }
  /** ... and rehearsed. */
  | { type: 'warm'; src: string; ok: boolean }
  /** Bound: the names it answers to, for fire()'s and setNumber()'s yes or no. */
  | { type: 'ready'; id: number; triggers: string[]; numbers: string[]; bools: string[] }
  /** Its first artwork frame is drawn. */
  | { type: 'playing'; id: number }
  | { type: 'fired'; id: number; name: string }
  | { type: 'fail'; id: number; reason: string }
  /** The whole thread is no use any more (the phone took its graphics surface away, or the runtime crashed): the page ends it. */
  | { type: 'dead'; reason: string };
