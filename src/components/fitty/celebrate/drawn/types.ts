// The data the drawn celebration art plays from. Written by scripts/rive-to-drawn.mjs
// from the Rive scenes (rive/<name>/scene.rml): the same shapes, order and keyframes.

/** [frame, value] linear; [frame, value, 0] hold; [frame, value, x1, y1, x2, y2] cubic ease to the next key. */
export type DrawnKey = number[];
/** [object index, property index (x, y, rotation, scaleX, scaleY, opacity), keys]. */
export type DrawnTrack = [number, number, DrawnKey[]];
export interface DrawnAnim { dur: number; loop: boolean; tracks: DrawnTrack[] }

/** A static SVG leaf: `s` is its markup, `b` its box [x, y, width, height] in the parent's space. */
export interface DrawnLeaf { s: string; b: number[] }
/** A layer: rest pose `t` = [x, y, rotation, scaleX, scaleY, opacity]; `o` when an animation moves it. */
export interface DrawnLayer {
  n: string;
  t: number[];
  o?: number;
  /** SVG path the children are clipped to, in this layer's space. */
  clip?: string;
  blend?: string;
  /** Image file under src/assets. */
  img?: string;
  c?: DrawnItem[];
}
export type DrawnItem = DrawnLeaf | DrawnLayer;

export interface DrawnScene {
  name: string;
  w: number;
  h: number;
  /** Rest pose of every animated object, by index. */
  objs: number[][];
  /** Paint order: the first item is at the bottom. */
  tree: DrawnItem[];
  anims: Record<string, DrawnAnim>;
}

// ── state machines (the same graph as the Rive file's) ──
export interface DrawnTransition {
  to: string;
  /** Blend time in ms (0 = cut). */
  ms?: number;
  trigger?: string;
  bool?: [string, boolean];
  /** Only once the state's animation has played to its end. */
  atEnd?: boolean;
}
export interface DrawnState {
  anim?: string;
  /** A 1D blend of poses, by a number input (already mapped onto the stops' axis). */
  blend?: { input: string; scale: number; stops: [number, string][] };
  to?: DrawnTransition[];
}
export interface DrawnMachineLayer { entry: string; any?: DrawnTransition[]; states: Record<string, DrawnState> }
export interface DrawnMachine { layers: DrawnMachineLayer[]; numbers?: Record<string, number>; bools?: Record<string, boolean> }
