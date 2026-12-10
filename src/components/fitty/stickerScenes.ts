// Screen-aware stickers (owner, 2026-12-11): on each screen Fitty may pop up once
// a day with art and a line that fit what that screen is for. Art comes only from
// the owner's Gemini sticker pack (FitFlow_Fitty_Sticker_Pack.docx), cut out whole.
// Kept free of React and the animation library, like stickerBus.

import { msg, tDyn } from '../../i18n/i18n';
import type { FittyTier } from './fittyTier';
import quest from '../../assets/fitty/stickers/scene/quest.webp';
import jump from '../../assets/fitty/stickers/scene/jump.webp';
import bottle from '../../assets/fitty/stickers/scene/bottle.webp';
import meditate from '../../assets/fitty/stickers/scene/meditate.webp';
import pod from '../../assets/fitty/stickers/scene/pod.webp';
import bowl from '../../assets/fitty/stickers/scene/bowl.webp';
import habits from '../../assets/fitty/stickers/scene/habits.webp';
import squat from '../../assets/fitty/stickers/scene/squat.webp';
import pushup from '../../assets/fitty/stickers/scene/pushup.webp';
import curl from '../../assets/fitty/stickers/scene/curl.webp';
import sprint from '../../assets/fitty/stickers/scene/sprint.webp';
import plank from '../../assets/fitty/stickers/scene/plank.webp';
import stretch from '../../assets/fitty/stickers/scene/stretch.webp';
import run from '../../assets/fitty/stickers/scene/run.webp';
import thumbs from '../../assets/fitty/stickers/scene/thumbs.webp';
import trophy from '../../assets/fitty/stickers/scene/trophy.webp';
import blazePod from '../../assets/fitty/stickers/scene/blaze-pod.webp';
import frostStretch from '../../assets/fitty/stickers/scene/frost-stretch.webp';
import frostLibrary from '../../assets/fitty/stickers/scene/frost-library.webp';
import frostDumbbell from '../../assets/fitty/stickers/scene/frost-dumbbell.webp';
import frostMeal from '../../assets/fitty/stickers/scene/frost-meal.webp';
import legendBench from '../../assets/fitty/stickers/scene/legend-bench.webp';
import legendTrophy from '../../assets/fitty/stickers/scene/legend-trophy.webp';
import legendSalute from '../../assets/fitty/stickers/scene/legend-salute.webp';
import legendHighfive from '../../assets/fitty/stickers/scene/legend-highfive.webp';

export type Scene = 'home' | 'water' | 'recovery' | 'fuel' | 'mealplan' | 'train' | 'library' | 'steps' | 'community' | 'achievements';

interface SceneArt { src: string; tier: FittyTier }

const g = (src: string): SceneArt => ({ src, tier: 'spark' });

const ART: Record<Scene, SceneArt[]> = {
  home: [g(quest), g(jump), g(habits), { src: legendSalute, tier: 'legend' }],
  water: [g(bottle)],
  recovery: [g(meditate), g(pod), { src: blazePod, tier: 'blaze' }, { src: frostStretch, tier: 'frost' }, { src: legendBench, tier: 'legend' }],
  fuel: [g(bowl), { src: frostMeal, tier: 'frost' }],
  mealplan: [g(bowl), { src: frostMeal, tier: 'frost' }],
  train: [g(squat), g(pushup), g(curl), g(sprint), g(plank), g(stretch), { src: frostDumbbell, tier: 'frost' }],
  // The pack's YouTube-search stickers carry the YouTube logo, which the sticker rules ban (CLAUDE.md s5).
  library: [g(stretch), g(curl), { src: frostLibrary, tier: 'frost' }],
  steps: [g(run)],
  community: [g(thumbs), { src: legendHighfive, tier: 'legend' }],
  achievements: [g(trophy), { src: legendTrophy, tier: 'legend' }],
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

/**
 * Art in the user's own tier colours. When the pack has none for this screen,
 * the green art recoloured to their tier, like the green sticker set: art that
 * is already ruby, teal or gold is never recoloured.
 */
export const sceneArtFor = (scene: Scene, tier: FittyTier, random: () => number = Math.random): { src: string; tint: boolean } => {
  const own = ART[scene].filter((a) => a.tier === tier);
  const pool = own.length ? own : ART[scene].filter((a) => a.tier === 'spark');
  return { src: pool[Math.floor(random() * pool.length)].src, tint: !own.length && tier !== 'spark' };
};

/** One line, never the same as last time on this screen. */
export const pickSceneLine = (scene: Scene): string => {
  const lines = LINES[scene];
  const key = `ff_scene_last_${scene}`;
  let last = -1;
  try { last = Number(localStorage.getItem(key) ?? -1); } catch { /* private mode */ }
  const open = lines.map((_, i) => i).filter((i) => i !== last);
  const i = open[Math.floor(Math.random() * open.length)];
  try { localStorage.setItem(key, String(i)); } catch { /* private mode */ }
  return tDyn(lines[i]);
};

// A sheet that is a "screen" of its own (the water picker) says so while it is open.
let sheetScene: Scene | null = null;
export const setSheetScene = (scene: Scene | null): void => { sheetScene = scene; };
export const currentSheetScene = (): Scene | null => sheetScene;
