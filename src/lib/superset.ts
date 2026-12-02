/**
 * Supersets: two or more exercises done back to back, one set of each in turn
 * (A1, B1, A1, B1 ...), resting only after the round. Pure functions (no
 * React, no Firebase): npm run proof:superset.
 *
 * An exercise joins a superset by carrying the same non-empty `superset` id as
 * its neighbours. Only ADJACENT exercises with the same id form a group, so a
 * reordered list can never produce a broken, split group.
 */
import type { SetEntry } from './setLog';

/** Anything that may carry a `superset` id (stack items, plan exercises, builder cards). */
export interface Linkable { superset?: string }

const gid = (e: Linkable | undefined): string =>
  typeof e?.superset === 'string' && e.superset ? e.superset : '';

/** Indexes of the contiguous group containing `i` (just `[i]` when it is not linked). */
export const groupAt = (stack: Linkable[], i: number): number[] => {
  const id = gid(stack[i]);
  if (!id) return [i];
  let a = i, b = i;
  while (a > 0 && gid(stack[a - 1]) === id) a--;
  while (b < stack.length - 1 && gid(stack[b + 1]) === id) b++;
  return Array.from({ length: b - a + 1 }, (_, k) => a + k);
};

/** "A1", "A2", "B1" ...: the group's letter (in list order) and the position inside it. */
export const supersetLabel = (stack: Linkable[], i: number): string => {
  const g = groupAt(stack, i);
  if (g.length < 2) return '';
  let letter = 0;
  for (let k = 0; k < g[0]; k++) {
    const gg = groupAt(stack, k);
    if (gg.length > 1 && gg[0] === k) { letter++; k = gg[gg.length - 1]; }
  }
  return `${String.fromCharCode(65 + letter)}${i - g[0] + 1}`;
};

/**
 * After set `i` of group member `member` was ticked: is the round finished?
 * Every other member must have its own set `i` done (or have no such set).
 */
export const roundComplete = (groupRows: SetEntry[][], member: number, i: number): boolean =>
  groupRows.every((rows, m) => m === member || !rows[i] || rows[i].done);

/**
 * Start the rest timer? Only when the round is complete, and only while there
 * is still something left to lift (any undone set in the group, or a next exercise).
 */
export const shouldRest = (
  groupRows: SetEntry[][], member: number, i: number, hasNextExercise: boolean,
): boolean => {
  if (!roundComplete(groupRows, member, i)) return false;
  const moreHere = groupRows.some((rows, m) => rows.some((r, j) => !(m === member && j === i) && !r.done));
  return moreHere || hasNextExercise;
};

/** Drop ids that no longer join two or more neighbours. */
export const normalise = <T extends Linkable>(list: T[]): T[] =>
  list.map((e, i) => {
    if (!('superset' in e)) return e;
    if (gid(e) && groupAt(list, i).length >= 2) return e;
    // Remove the key (Firestore refuses `undefined` values).
    const { superset: _drop, ...rest } = e;
    return rest as T;
  });

const freshId = (list: Linkable[]): string => {
  const used = new Set(list.map(gid).filter(Boolean));
  let n = 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
};

/** Is item `i` linked to item `i + 1`? */
export const isLinkedToNext = (list: Linkable[], i: number): boolean =>
  i + 1 < list.length && !!gid(list[i]) && gid(list[i]) === gid(list[i + 1]);

/** Toggle the link between items `i` and `i + 1` (superset on / off). */
export const toggleLink = <T extends Linkable>(list: T[], i: number): T[] => {
  if (i < 0 || i + 1 >= list.length) return list;
  const next = list.map((e) => ({ ...e }));
  if (isLinkedToNext(next, i)) {
    // Split: everything after the break gets its own id.
    const id = gid(next[i]);
    const end = groupAt(next, i)[groupAt(next, i).length - 1];
    const split = freshId(next);
    for (let k = i + 1; k <= end; k++) if (gid(next[k]) === id) next[k].superset = split;
  } else {
    const a = gid(next[i]), b = gid(next[i + 1]);
    const id = a || b || freshId(next);
    // Merge the neighbour's whole group, if it had one, into this id.
    for (const k of groupAt(next, i + 1)) next[k].superset = id;
    next[i].superset = id;
    if (a) for (const k of groupAt(next, i)) next[k].superset = id;
  }
  return normalise(next);
};
