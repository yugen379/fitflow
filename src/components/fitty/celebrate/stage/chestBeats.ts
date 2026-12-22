// The chest's four beats, played on a stage (the quest chests and the Grand Chest share them):
//
//   land      it touches down: the world is pushed down 3 px and comes back, the body squashes
//             and rebounds, grit skips out along the floor
//   windup    anticipation: the camera pushes in, the body crouches, the light starts to show
//   burst     impact: the camera lets go and shakes, the body stretches past its height and tilts,
//             the lid flaps past open and the lock swings, coins and foil leave the mouth
//   idle      follow-through and settle are the springs' own; after that it hops a little now and
//             then, and lands with weight each time
//
// The art is the drawn reward_chest scene (celebrate/drawn). Its lid and lock are reached through
// their layer names and moved with the CSS `rotate` and `scale` properties, which the browser
// applies on top of the transform the scene's own player writes: the scene keeps its keyframes,
// the rig adds the overlap. Nothing in the scene files is changed.
// avoid-ai-design-ignore-file: M4 (`bounce` here is a coin's restitution on the floor, not an easing)
import type { HeroRig, StageEngine } from './engine';

const LIME = '#CCFF00';
const WHITE = '#FFFFFF';
const GOLD = '#FFB800';

/** A point of the chest, in the world's own px. */
export interface ChestSpot { x: number; mouth: number; ground: number }

/** The scene's own keyframed confetti: replaced by the stage's particles (which have weight, depth and clear zones). */
const SCENE_CONFETTI = ['ConfettiA', 'ConfettiB'];
/** The lock's pivot in the scene's artboard (the top of its plate). */
const LOCK_PIVOT = '200px 244px';

/**
 * Hangs the scene's lid and lock on the rig. `root` holds the drawn chest; its layers mount a
 * moment after the screen (the scene is a lazy chunk), so they are looked up when first needed.
 */
export const bindChestParts = (rig: HeroRig, root: () => HTMLElement | null): void => {
  let lidShut: HTMLElement | null = null;
  let lidOpen: HTMLElement | null = null;
  let lock: HTMLElement | null = null;
  let found = false;
  rig.secondary = (lid, hang) => {
    if (!found) {
      const r = root();
      const art = r?.querySelector<HTMLElement>('[data-n="Art"]');
      if (!r || !art) return;
      found = true;
      // each of these is a static layer whose parent sits on the hinge: turning it turns the lid about its hinge
      lidShut = r.querySelector<HTMLElement>('[data-n="LidClosed"] > [data-n="Group"]');
      lidOpen = r.querySelector<HTMLElement>('[data-n="LidSkewA"]');
      lock = r.querySelector<HTMLElement>('[data-n="Lock"]');
      if (lock) lock.style.transformOrigin = LOCK_PIVOT;
      // each on its own compositor layer: turning one never repaints the chest under it
      [lidShut, lidOpen, lock].forEach((el) => { if (el) el.style.willChange = 'transform'; });
      SCENE_CONFETTI.forEach((n) => { const el = r.querySelector<HTMLElement>(`[data-n="${n}"]`); if (el) el.style.display = 'none'; });
    }
    const rock = `${(lid * 0.3).toFixed(2)}deg`;
    if (lidShut) lidShut.style.rotate = rock;
    if (lidOpen) {
      lidOpen.style.rotate = rock;
      // the open lid flaps on its hinge: past open, back, and still
      lidOpen.style.scale = `1 ${(1 + lid * 0.011).toFixed(3)}`;
    }
    if (lock) lock.style.rotate = `${hang.toFixed(2)}deg`;
  };
};

/** Touch-down. `heavy`: the Grand Chest lands harder than a quest chest. */
export const chestLand = (stage: StageEngine, rig: HeroRig, at: ChestSpot, metal: string, heavy = false): void => {
  const k = heavy ? 1.35 : 1;
  stage.punch(0, 150 * k);
  stage.shake(0.22 * k);
  rig.hit({ stretch: -2.6 * k, lid: 150 * k, hang: 120 * k });
  stage.plate.flare(0.12);
  // grit skips out along the floor, both ways
  for (const dir of [0, Math.PI]) {
    stage.burst({ kind: 'mote', n: heavy ? 7 : 5, x: at.x + (dir ? -60 : 60), y: at.ground - 2, angle: dir ? Math.PI + 0.3 : -0.3, spread: 0.5,
      speed: [140, 340 * k], size: [1.2, 2.4], colors: [metal, WHITE], life: [0.28, 0.5], gravity: 900, drag: 3.2, z: [0.8, 1.3], bounce: 0.3, scatter: 30 });
  }
};

/** Anticipation: held until the burst. */
export const chestWindup = (stage: StageEngine, rig: HeroRig, heavy = false): void => {
  stage.push(heavy ? 0.045 : 0.035);
  rig.crouch(heavy ? 0.085 : 0.065);
};

/** A rattle tick inside the windup (n = 0, 1, 2: each one harder). */
export const chestRattle = (stage: StageEngine, rig: HeroRig, n: number): void => {
  const side = n % 2 ? -1 : 1;
  stage.shake(0.1 + n * 0.05);
  rig.hit({ tilt: side * (60 + n * 35), lid: 120 + n * 60, hang: side * (90 + n * 40) });
};

/** The lid goes. */
export const chestBurst = (stage: StageEngine, rig: HeroRig, at: ChestSpot, metal: string, heavy = false, accent: string = LIME): void => {
  const k = heavy ? 1.25 : 1;
  stage.push(0);
  stage.shake(0.62 * k);
  stage.punch(0, -170 * k);
  rig.crouch(0);
  rig.hit({ stretch: 5.2 * k, tilt: 85 * k, hop: 250 * k, lid: 420 * k, hang: -260 * k });
  // one flare of light behind it: up in a frame, back to dark on its own spring
  stage.plate.rest(heavy ? 0.3 : 0);
  stage.plate.flare(1.1 * k);
  // the Grand Chest's lid is drawn a frame or two after its cue (a state change away): its coins wait for it
  if (heavy) { stage.at(34, () => chestSpill(stage, at, metal, k, true, accent)); return; }
  chestSpill(stage, at, metal, k, false, accent);
};

/** What leaves the mouth as the lid goes; accent is the streak tier colour. */
const chestSpill = (stage: StageEngine, at: ChestSpot, metal: string, k: number, heavy: boolean, accent: string): void => {
  const mouth = { x: at.x, y: at.mouth };
  // coins leave to both sides on low arcs (the amount lands above the mouth: nothing is thrown at it), and bounce
  for (const side of [-1, 1]) {
    stage.burst({ kind: 'coin', n: heavy ? 5 : 3, ...mouth, angle: -Math.PI / 2 + side * 0.72, spread: 0.6,
      speed: [460, 760 * k], size: [5, 7], colors: [GOLD, '#FFC933'], life: [0.8, 1.15], gravity: 2300, drag: 0.5, z: [0.62, 1.4], bounce: 0.46, scatter: 60 });
    stage.burst({ kind: 'shard', n: heavy ? 7 : 5, ...mouth, angle: -Math.PI / 2 + side * 0.9, spread: 0.9,
      speed: [300, 640 * k], size: [4.5, 6.5], colors: [accent, metal, WHITE], life: [1, 1.7], gravity: 820, drag: 2.3, z: [0.6, 1.4], bounce: 0.18, scatter: 70 });
  }
  // sparks: fast, short, stretched along their way
  stage.burst({ kind: 'spark', n: heavy ? 22 : 16, ...mouth, angle: -Math.PI / 2, spread: Math.PI * 1.25,
    speed: [520, 1250 * k], size: [2, 3.2], colors: [WHITE, accent, metal], life: [0.3, 0.55], gravity: 700, drag: 3, z: [0.6, 1.45], scatter: 50 });
};

/** Its idle life while the screen waits: a small hop that lands with weight. */
export const chestHop = (rig: HeroRig, power = 1): void => {
  rig.hit({ hop: 215 * power, stretch: 1.5 * power, tilt: 14 * power });
};
