// What Fitty says in each sticker pop-up (owner-approved wording). A line is
// only offered when it is true, and never twice in a row for the same sticker.

import { t } from '../../i18n/i18n';
import type { StickerContext } from './stickerBus';
import type { StickerKind } from './stickerMeta';
import type { ColourTier, TierPose } from './tierStickers';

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

/** Owner-approved lines for the colour stickers (2026-12-09), by tier then pose. */
const tierLinesFor = (tier: ColourTier, pose: TierPose, f: Facts): ReadonlyArray<readonly [boolean, string]> => {
  const one = f.missionsLeft === 1;
  const workout = f.workoutPending === true;
  if (tier === 'blaze') switch (pose) {
    case 'thumbs': return [[true, t('A full week. Respect.')], [true, t('That counts. Keep it hot.')], [true, t("Logged. You're glowing.")]];
    case 'wave': return [[true, t('Hey! Still on fire?')], [true, t('Good to see you, buddy.')], [true, t('New day, new heat.')]];
    case 'flex': return [[true, t('Look at you go!')], [true, t('Seven days of strong.')], [true, t('Stronger than last week.')]];
    case 'punch': return [[true, t("Knock out today's mission.")], [true, t('Hit it hard.')], [workout, t('One punch: start your workout.')]];
    case 'point': return [[workout, t("Your workout's waiting.")], [one, t("One mission left. You've got it.")], [true, t("That XP won't collect itself.")]];
    case 'think': return [[true, t('Hmm… just five minutes?')], [true, t("What's the move today?")], [true, t('Easy day or strong day?')]];
  }
  if (tier === 'frost') switch (pose) {
    case 'thumbs': return [[true, t('Two weeks. Smooth work.')], [true, t('Clean. That counts.')], [true, t('Logged. Cool and steady.')]];
    case 'wave': return [[true, t('Hey, good to see you.')], [true, t('Calm start, strong day.')], [true, t('New day, same flow.')]];
    case 'flex': return [[true, t('Two weeks of strong.')], [true, t('Steady beats fast.')], [true, t('Stronger than yesterday.')]];
    case 'punch': return [[true, t('Break through today.')], [true, t('Pick one goal, hit it.')], [true, t("Quick round? Let's go.")]];
    case 'point': return [[workout, t('Next up: your workout.')], [one, t('One mission left.')], [true, t('Your streak says go.')]];
    case 'think': return [[true, t("Quiet minute. What's next?")], [true, t('Rest or rise today?')], [true, t('Plan it, then flow.')]];
  }
  switch (pose) {
    case 'thumbs': return [[true, t('Thirty days. Apex.')], [true, t("That's legend work.")], [true, t('Logged. Gold standard.')]];
    case 'wave': return [[true, t('Welcome back, legend.')], [true, t('Apex mode: on.')], [true, t('Hey champ, ready?')]];
    case 'flex': return [[true, t('Thirty days of power.')], [true, t('You built this.')], [true, t('Stronger than ever.')]];
    case 'punch': return [[true, t('Crush it, champ.')], [true, t('Apex move: start now.')], [true, t('Make today count.')]];
    case 'point': return [[true, t("The crown's waiting.")], [workout, t('Next up: your workout.')], [true, t('One more mission.')]];
    case 'think': return [[true, t('Legends plan ahead.')], [true, t("What's today's power move?")], [true, t('Recovery is strength too.')]];
  }
};

/** The colour-sticker version of pickStickerLine: one true line, never the same twice in a row. */
export const pickTierStickerLine = (tier: ColourTier, pose: TierPose, facts: Facts): string | null => {
  const key = `ff_sticker_last_${tier}_${pose}`;
  let last = -1;
  try { last = Number(localStorage.getItem(key) ?? -1); } catch { /* private mode */ }
  const open = tierLinesFor(tier, pose, facts)
    .map(([ok, text], index) => ({ ok, text, index }))
    .filter((l) => l.ok && l.index !== last);
  if (!open.length) return null;
  const chosen = open[Math.floor(Math.random() * open.length)];
  try { localStorage.setItem(key, String(chosen.index)); } catch { /* private mode */ }
  return chosen.text;
};
