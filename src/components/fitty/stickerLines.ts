// What Fitty says in each sticker pop-up (owner-approved wording). A line is
// only offered when it is true, and never twice in a row for the same sticker.

import { t } from '../../i18n/i18n';
import type { StickerContext } from './stickerBus';
import type { StickerKind } from './stickerMeta';

interface Facts extends StickerContext {
  hour: number;
  streak: number;
}

/** [true right now?, the line]. Order is stable: the last one said is stored by position. */
const linesFor = (kind: StickerKind, f: Facts): ReadonlyArray<readonly [boolean, string]> => {
  switch (kind) {
    case 'peek': return [
      [true, t('Psst… I saved your spot.')],
      [true, t('There you are!')],
      [true, t('Just five minutes today?')],
    ];
    case 'thumbs': return [
      [true, t('Logged. Nice one!')],
      [true, t('That counts.')],
      [true, t('Clean work, buddy.')],
    ];
    case 'point': return [
      [f.missionsLeft === 1, t("One mission left. You've got it.")],
      [f.workoutPending === true, t('Next up: your workout.')],
      [true, t("That XP won't collect itself.")],
    ];
    case 'wave': return [
      [f.hour < 12, t('Morning! Ready?')],
      [true, t('Hey buddy, good to see you.')],
      [true, t('New day, fresh XP.')],
    ];
    case 'bottle': return [
      [true, t('Sip check!')],
      [true, t('Water first, then crush it.')],
      [true, t('Your muscles are thirsty.')],
    ];
    case 'flex': return [
      [true, t('Look at you go!')],
      [true, t('Stronger than yesterday.')],
      [f.streak >= 3, t("That's a beast streak.")],
    ];
  }
};

const lastKey = (kind: StickerKind) => `ff_sticker_last_${kind}`;

/** One line to say, or null when the only true one was said last time. */
export const pickStickerLine = (kind: StickerKind, facts: Facts): string | null => {
  let last = -1;
  try { last = Number(localStorage.getItem(lastKey(kind)) ?? -1); } catch { /* private mode */ }
  const open = linesFor(kind, facts)
    .map(([ok, text], index) => ({ ok, text, index }))
    .filter((l) => l.ok && l.index !== last);
  if (!open.length) return null;
  const chosen = open[Math.floor(Math.random() * open.length)];
  try { localStorage.setItem(lastKey(kind), String(chosen.index)); } catch { /* private mode */ }
  return chosen.text;
};
