// Reward particles keep clear of the numbers and the headline (Codex r8, 2026-12-14: the
// count-up balls crossed the "+N", the chest's name and the meter's own digits, so the amounts
// were hard to read while they counted). A flight that has text in its way goes out to a lane
// beside it, up the lane, and in to its target from that side.

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Point { x: number; y: number }

/** The room every particle leaves around a total or a headline (px, edge to edge). */
export const CLEAR_PX = 24;
/** The balls land this far left of the meter (its icon end), so none is ever drawn on its digits. */
export const METER_INSET_PX = 10;

/**
 * The box of an element's own text (a centred block is as wide as its parent; its words are not),
 * never bigger than the element itself (a rolling number's digit strips run far above and below
 * the window they show through).
 */
export const textBox = (el: Element | null | undefined): Box | null => {
  if (!el) return null;
  const own = el.getBoundingClientRect();
  if (!own.width || !own.height) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  if (!r.width || !r.height) return { left: own.left, top: own.top, right: own.right, bottom: own.bottom };
  return { left: Math.max(r.left, own.left), top: Math.max(r.top, own.top), right: Math.min(r.right, own.right), bottom: Math.min(r.bottom, own.bottom) };
};

const quad = (a: Point, c: Point, b: Point, u: number): Point => ({
  x: (1 - u) ** 2 * a.x + 2 * (1 - u) * u * c.x + u * u * b.x,
  y: (1 - u) ** 2 * a.y + 2 * (1 - u) * u * c.y + u * u * b.y,
});

/**
 * A route from `from` up to `to` that stays `pad` clear of every box between them: a curve out
 * to the lane beside the boxes (on the target's side), straight up it, and a curve in to the
 * target, arriving level (a meter's icon end is its left end: on a wide screen the right-hand lane
 * would bring the balls in across its digits). `lane` spreads a stream of balls across the lane. Returns null when
 * nothing is in the way (the caller keeps its own arc). Coordinates are the caller's own space.
 * `rail`: the lane is the screen's own edge, this far in, and runs all the way up to the
 * target's row (a screen with more text above its headline, like the quest's own title).
 */
export const clearRoute = (from: Point, to: Point, boxes: ReadonlyArray<Box>, pad: number, width: number, lane = 0, rail?: number): ((u: number) => Point) | null => {
  const inWay = boxes.filter((b) => b.bottom + pad > to.y && b.top - pad < from.y);
  if (!inWay.length) return null;
  const left = Math.min(...inWay.map((b) => b.left)) - pad;
  const right = Math.max(...inWay.map((b) => b.right)) + pad;
  const top = Math.min(...inWay.map((b) => b.top)) - pad;
  const bottom = Math.max(...inWay.map((b) => b.bottom)) + pad;
  // The lane is on the left, the side the meter's icon end faces, unless the target is itself
  // right of everything in the way; never off the screen.
  const onLeft = to.x <= right;
  const edge = Math.max(6, pad - CLEAR_PX + 2);
  const x = rail !== undefined ? (onLeft ? rail : width - rail)
    : onLeft ? Math.max(edge, Math.min(left - lane, from.x)) : Math.min(width - edge, Math.max(right + lane, from.x));
  const a: Point = { x, y: Math.min(from.y, bottom) };
  const b: Point = { x, y: rail !== undefined ? to.y : Math.max(to.y, Math.min(top, a.y)) };
  const l1 = Math.hypot(from.x - a.x, from.y - a.y);
  const l2 = Math.abs(a.y - b.y);
  const l3 = Math.hypot(to.x - b.x, to.y - b.y);
  const all = l1 + l2 + l3 || 1;
  return (u: number): Point => {
    const d = Math.max(0, Math.min(1, u)) * all;
    if (d <= l1 && l1 > 0) return quad(from, { x: a.x, y: from.y }, a, d / l1);
    if (d <= l1 + l2 && l2 > 0) return { x, y: a.y + ((b.y - a.y) * (d - l1)) / l2 };
    return l3 > 0 ? quad(b, { x: b.x, y: to.y }, to, (d - l1 - l2) / l3) : to;
    // (on a rail the last leg is a straight run along the target's own row)
  };
};
