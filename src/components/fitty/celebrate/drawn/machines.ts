// The three state machines, as authored in rive/<name>/scene.rml (same states, same
// transitions, same blend times). Animation frames are 60 per second.
import type { DrawnMachine } from './types';

/** MascotSM: idle loop; `celebrate` plays once from any state, then eases back to idle. */
export const MASCOT_SM: DrawnMachine = {
  layers: [{
    entry: 'idle',
    any: [{ to: 'celebrate', trigger: 'celebrate', ms: 60 }],
    states: {
      idle: { anim: 'idle' },
      celebrate: { anim: 'celebrate', to: [{ to: 'idle', ms: 200, atEnd: true }] },
    },
  }],
};

/** BadgeSM: a Tier layer that poses the medal from tierColorIndex (0 lime, 1 Cherry Cola, 2 Teal Ocean, 3 Apex: the streak tier, owner rule 2026-12-15; 4 is unused, also Apex), the Motion layer (idle, `evolve`), and a Category layer that shows the icon for categoryIndex (0 steps, 1 workout, 2 meal). */
export const BADGE_SM: DrawnMachine = {
  numbers: { tierColorIndex: 0, categoryIndex: 0 },
  layers: [
    {
      entry: 'tier',
      states: {
        tier: { blend: { input: 'tierColorIndex', scale: 25, stops: [[0, 'tierBronze'], [25, 'tierSilver'], [50, 'tierGold'], [75, 'tierEmerald'], [100, 'tierDiamond']] } },
      },
    },
    {
      entry: 'idle',
      any: [{ to: 'evolve', trigger: 'evolve', ms: 0 }],
      states: {
        idle: { anim: 'idle' },
        evolve: { anim: 'evolve', to: [{ to: 'idle', ms: 150, atEnd: true }] },
      },
    },
    {
      entry: 'category',
      states: {
        category: { blend: { input: 'categoryIndex', scale: 50, stops: [[0, 'catSteps'], [50, 'catWorkout'], [100, 'catMeal']] } },
      },
    },
  ],
};

/** ChestSM: the Chest layer (idle, `shake` from idle only, `open` from anywhere, open idle) and the Legendary layer (which drop plays, by isLegendary). */
export const CHEST_SM: DrawnMachine = {
  bools: { isLegendary: false },
  layers: [
    {
      entry: 'idle',
      any: [{ to: 'open', trigger: 'open', ms: 40 }],
      states: {
        idle: { anim: 'idle', to: [{ to: 'shake', trigger: 'shake', ms: 60 }] },
        shake: { anim: 'shake', to: [{ to: 'idle', ms: 80, atEnd: true }] },
        open: { anim: 'open', to: [{ to: 'openIdle', ms: 200, atEnd: true }] },
        openIdle: { anim: 'openIdle' },
      },
    },
    {
      entry: 'dropNormal',
      states: {
        dropNormal: { anim: 'dropNormal', to: [{ to: 'dropLegendary', bool: ['isLegendary', true], ms: 0 }] },
        dropLegendary: { anim: 'dropLegendary', to: [{ to: 'dropNormal', bool: ['isLegendary', false], ms: 0 }] },
      },
    },
  ],
};
