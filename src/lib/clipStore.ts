import { useState } from 'react';

/**
 * The app's clips, held in memory (2026-12-30). A player given a clip from here starts without reading the file; one that asks
 * before the clip is in gets the file itself, as before. No hidden <video> is kept: a phone has only a few video decoders.
 */
const held = new Map<string, string>();
const asked = new Map<string, Promise<void>>();

/** Where to play this clip from now: memory, or its file. */
export const clipUrl = (src: string): string => held.get(src) ?? src;

/** The same, chosen once when the player appears: a source that changes under a playing video starts it again. */
export const useClip = (src: string): string => useState(() => clipUrl(src))[0];

const loadClip = (src: string): Promise<void> => {
  let p = asked.get(src);
  if (!p) {
    p = fetch(src)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status} ${src}`))))
      .then((b) => { held.set(src, URL.createObjectURL(b)); });
    asked.set(src, p);
    p.catch(() => { asked.delete(src); });
  }
  return p;
};

/** Loads them all; `part` after each. Rejects when any failed, once all have settled: that one plays from its file. */
export const loadClips = async (srcs: readonly string[], part: (fraction: number) => void): Promise<void> => {
  let inMemory = 0;
  const all = await Promise.allSettled(srcs.map((s) => loadClip(s).then(() => { inMemory += 1; part(inMemory / srcs.length); })));
  const failed = all.find((r) => r.status === 'rejected');
  if (failed) throw (failed as PromiseRejectedResult).reason;
};
