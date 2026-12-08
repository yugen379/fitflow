// "Fitty could say something now". Screens call showSticker(); StickerHost
// decides whether and when. Kept dependency-free (like fittyVictory) so a page
// can import it without pulling in the art or the animation library. A request
// made before the lazy host has loaded simply waits here.

import type { StickerKind } from './stickerMeta';

/** What the screen knows, so the line that is said is true. */
export interface StickerContext {
  missionsLeft?: number;
  workoutPending?: boolean;
}

export interface StickerRequest {
  kind: StickerKind;
  context: StickerContext;
  /** When it was asked for: the host drops a request that has gone stale. */
  at: number;
}

const waiting = new Map<StickerKind, StickerRequest>();

export const showSticker = (kind: StickerKind, context: StickerContext = {}): void => {
  waiting.set(kind, { kind, context, at: Date.now() });
};

/** The reason for a pop-up has gone (mission done, water logged). */
export const cancelSticker = (kind: StickerKind): void => { waiting.delete(kind); };

export const waitingStickers = (): StickerRequest[] => [...waiting.values()];
