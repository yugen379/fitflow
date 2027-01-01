// Starts a win's network work the moment the win is known (perf, 2026-12-13).
// The watcher calls prefetchWin as a win is queued, before the stage's code has even
// loaded; the stage then picks up the same requests instead of starting them on mount.
// So the quest chest's cold server call (often 1-2 s) runs while the clip and summary
// play, not while the user waits on the chest.
import { warmRive } from './celebrate/rive/RiveAsset';
import { claimQuestChest } from '../../services/xpService';
import { dayKey } from '../../services/retentionUtils';
import type { UserProfile } from '../../types';
import { loadCatStreak, warmCatStreaks, type CatKind } from './celebrate/categoryStreaks';
import type { FittyTaskKind } from './fittyVictory';

type QuestResult = Awaited<ReturnType<typeof claimQuestChest>>;
const claims = new Map<string, { at: number; p: Promise<QuestResult> }>();

/** The quest-chest claim for this win. The watcher starts it (take = false); the stage
 *  takes it (take = true), so the next win asks the server afresh (a second workout the
 *  same day gets the server's "already paid", not this win's chest again). */
export const questClaim = (uid: string, kind: CatKind, take = false): Promise<QuestResult> => {
  const key = `${uid}:${kind}:${dayKey(new Date())}`;
  const hit = claims.get(key);
  const p = hit && Date.now() - hit.at < 60_000 ? hit.p : claimQuestChest(uid, kind);
  // Taken: it stays shared for 3 s more (React's dev double-run of the stage's effect
  // must get the same answer, not the server's "already paid"), then the next win asks afresh.
  if (take) claims.set(key, { at: Date.now() - 57_000, p });
  else if (!hit || hit.p !== p) claims.set(key, { at: Date.now(), p });
  return p;
};

const CATS = new Set<FittyTaskKind>(['workout', 'meal', 'steps']);

/** Kicks off everything a win's screens will need. */
export const prefetchWin = (profile: UserProfile | null | undefined, kind: FittyTaskKind): void => {
  // a win is on its way: the files only (the one-time GPU warm runs at idle, never under a celebration)
  if (CATS.has(kind)) warmRive({ gpu: false });
  if (!profile?.uid || !CATS.has(kind)) return;
  const cat = kind as CatKind;
  void loadCatStreak(profile, cat).catch(() => {});
  void questClaim(profile.uid, cat).catch(() => {});
};

/** At idle after Home: fill the category-streak cache so no win waits for a long read. */
export const warmWins = async (profile: UserProfile | null | undefined): Promise<void> => {
  // the celebration's Rive files, player chunk and wasm: the first win does not wait on the network
  if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) warmRive();
  if (profile?.uid) await warmCatStreaks(profile);
};
