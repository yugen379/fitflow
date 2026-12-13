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

/** BadgeSM: a Tier layer that poses the medal from tierColorIndex (0-4), and the Motion layer (idle, `evolve`). */
export const BADGE_SM: DrawnMachine = {
  numbers: { tierColorIndex: 0 },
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
