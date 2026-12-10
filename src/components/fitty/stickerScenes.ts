// Screen-aware stickers (owner, 2026-12-11): on each screen Fitty may pop up once
// a day with a pose and a line that fit what that screen is for. Art: the owner's
// side-view Gemini stickers (stickerMeta / tierStickers).
// Kept free of React and the animation library, like stickerBus.

import { msg, tDyn } from '../../i18n/i18n';
import type { StickerKind } from './stickerMeta';

export type Scene = 'home' | 'water' | 'recovery' | 'fuel' | 'mealplan' | 'train' | 'library' | 'steps' | 'community' | 'achievements';

// Owner (2026-12-11): only the side-view stickers that lean in from the edge of
// the phone, never the full-body ones. Each screen has the poses that fit it.
const KINDS: Record<Scene, StickerKind[]> = {
  home: ['point', 'flex'],
  water: ['bottle'],
  recovery: ['peek', 'wave'],
  fuel: ['thumbs', 'point'],
  mealplan: ['thumbs', 'point'],
  train: ['flex', 'point'],
  library: ['point', 'peek'],
  steps: ['point', 'flex'],
  community: ['wave', 'thumbs'],
  achievements: ['flex', 'thumbs'],
};

const LINES: Record<Scene, string[]> = {
  home: [msg("Finish Today's Mission to light up your streak."), msg('Quest time, warrior. Pick one and go.')],
  water: [msg('Drink up, warrior. Recovery starts with water.'), msg('One glass now? Your muscles will thank you.')],
  recovery: [msg('Smart recovery beats burnout.'), msg('Rest counts too. Recharge keeps your streak safe.'), msg('Your muscles grow while you recharge.')],
  fuel: [msg('Log your meal and fuel the machine.'), msg('Clean energy for your next session.')],
  mealplan: [msg('Your fuel plan, zero guesswork.'), msg("Let's hit those macros!")],
  train: [msg("Showtime, warrior! Let's earn that Energy."), msg("Pick your move. Let's work!")],
  library: [msg('Pick your move and master the form.'), msg('Watch the form guide, then crush it.')],
  steps: [msg('Every step charges your core. Keep moving!'), msg('Quick walk? Every step counts.')],
  community: [msg('Squad energy! High-five your training circle.'), msg('Keep climbing, warrior!')],
  achievements: [msg('Every milestone levels up your Fitty.'), msg("Look how far you've come.")],
};

const ROUTES: Record<string, Scene> = {
  '/': 'home', '/track': 'fuel', '/meal-plan': 'mealplan', '/nutrition-goals': 'mealplan', '/workout': 'train',
  '/wellness': 'recovery', '/library': 'library', '/explore': 'library', '/steps': 'steps',
  '/community': 'community', '/challenges': 'community', '/achievements': 'achievements',
};

export const sceneForPath = (pathname: string): Scene | null =>
  ROUTES[pathname] ?? (pathname.startsWith('/squads') ? 'community' : null);

/** The pose for this screen, picked at random from the ones that fit it. */
export const sceneKindFor = (scene: Scene, random: () => number = Math.random): StickerKind => {
  const kinds = KINDS[scene];
  return kinds[Math.floor(random() * kinds.length)];
};

/** One line, never the same as last time on this screen: what to show, and its English (for a recording). */
export const pickSceneLine = (scene: Scene): { text: string; english: string } => {
  const lines = LINES[scene];
  const key = `ff_scene_last_${scene}`;
  let last = -1;
  try { last = Number(localStorage.getItem(key) ?? -1); } catch { /* private mode */ }
  const open = lines.map((_, i) => i).filter((i) => i !== last);
  const i = open[Math.floor(Math.random() * open.length)];
  try { localStorage.setItem(key, String(i)); } catch { /* private mode */ }
  return { text: tDyn(lines[i]), english: lines[i] };
};

// A sheet that is a "screen" of its own (the water picker) says so while it is open.
let sheetScene: Scene | null = null;
export const setSheetScene = (scene: Scene | null): void => { sheetScene = scene; };
export const currentSheetScene = (): Scene | null => sheetScene;
