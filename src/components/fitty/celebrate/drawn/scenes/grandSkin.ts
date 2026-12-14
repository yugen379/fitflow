// The Grand Prize chest (owner 2026-12-14: "edit the common chest, add a unique colour and some
// touch-ups like decorations so it looks like a grand prize"). Hand-written, not generated.
//
// It is the reward_chest scene itself (same silhouette, same layers, same keyframes: every beat the
// Grand Finale and proof:sfxsync time against is untouched), re-dressed:
//   - colour: black lacquer (the app canvas, CLAUDE.md s5) with Apex gold #FFD700 trim (the top
//     streak tier's gold; DESIGN.md: gold = reward and rank) and a lime #CCFF00 heart (the brand).
//     No other chest is black: the common one is wood and steel with an emerald glow, the
//     legendary one wood and gold.
//   - decorations, drawn into the layers that already move (so they ride the lid, the lock and the
//     body): gold corner caps with rivets, studs beside the lock, a gold rim that keeps the black silhouette
//     off the black screen, filigree scrolls and a small crown on the lid, a laurel crest round a
//     cut lime gem on the lock plate, a gold rim on the inside of the open lid.
//   - motion: a slow light sweep across the lid trim, a glint on the gem (both SVG animations,
//     dropped under reduced motion), and a light shaft and a wider flash that live in the
//     FrontRays and Flash layers, so they come in on the `open` timeline's own keys.
// avoid-ai-design-ignore-file: SD8 (the palette is CLAUDE.md s5's: canvas black, lime, Apex gold)
import type { DrawnItem, DrawnLayer, DrawnLeaf, DrawnScene } from '../types';

const GOLD = '#FFD700';
const GOLD_HI = '#FFF1B0';
const GOLD_LO = '#8E5A0B';
const LIME = '#CCFF00';
const LIME_HI = '#F4FFB8';
const LIME_LO = '#5C7300';

/** The wood, the steel and the emerald of the common chest, and what the Grand Prize wears instead. */
const RECOLOUR: Record<string, string> = {
  // body planks and base: black lacquer, lit along each plank's top edge
  '#2E1608': '#050706', '#A9632C': '#2C332F', '#7E431B': '#121614', '#55290E': '#060807',
  '#E19A55': GOLD, '#1E0C04': '#000000', '#3B1B08': '#000000',
  // closed lid
  '#B56C33': '#323935', '#83461C': '#141816', '#5C2D10': '#060807', '#F0B070': GOLD_HI,
  // open lid (its inside) and the cavity
  '#4A260F': '#060807', '#7A4019': '#141816', '#9A5524': '#232A26', '#1A0B05': '#000000', '#140903': '#000000',
  // steel straps -> gold
  '#D3DCE2': GOLD_HI, '#8A96A0': GOLD, '#2F373E': GOLD_LO, '#6F7B85': GOLD_LO, '#C9D3DA': GOLD_HI, '#3A434A': '#5A3A06',
  // the gold itself: the Apex gold in the middle of the ramp
  '#F2BE3A': GOLD, '#E4A830': GOLD,
  // the emerald light -> lime
  '#34D399': LIME, '#10B981': LIME, '#A7F3D0': LIME_HI, '#D1FAE5': LIME_HI, '#6EE7B7': LIME,
  '#ECFDF5': '#FBFFE6', '#F4FFF9': '#FBFFE6', '#E9FFF5': LIME_HI, '#3CF0A8': LIME, '#0C8A5C': LIME_LO, '#04140E': '#000000',
};

const recolour = (s: string): string => s.replace(/#[0-9A-Fa-f]{6}\b/g, (c) => RECOLOUR[c.toUpperCase()] ?? c);

// ── the decorations (Art space unless said otherwise; ids start ID_ so each chest gets its own) ──

const goldGrad = (id: string, x1: number, y1: number, x2: number, y2: number) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${GOLD_HI}"/><stop offset="0.45" stop-color="${GOLD}"/><stop offset="1" stop-color="${GOLD_LO}"/></linearGradient>`;

const rivet = (x: number, y: number, r = 2.6) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${GOLD_LO}"/><circle cx="${x - r * 0.25}" cy="${y - r * 0.25}" r="${r * 0.7}" fill="${GOLD}"/><circle cx="${x - r * 0.4}" cy="${y - r * 0.4}" r="${r * 0.28}" fill="${GOLD_HI}"/>`;

/** A corner cap: an L of gold with a bevelled outer edge, pointing into the corner at (x, y). */
const cap = (x: number, y: number, sx: 1 | -1, sy: 1 | -1) => {
  const L = 24, T = 8;
  const p = (dx: number, dy: number) => `${x + dx * sx} ${y + dy * sy}`;
  return `<path d="M${p(0, 0)}L${p(L, 0)}L${p(L - 3, T)}L${p(T, T)}L${p(T, L - 3)}L${p(0, L)}Z" fill="url(#ID_gc)" stroke="${GOLD_LO}" stroke-width="0.8"/>`
    + rivet(x + 3.6 * sx, y + 3.6 * sy, 2.2);
};

const BODY: DrawnLeaf = {
  b: [94, 216, 212, 118],
  s: goldGrad('ID_gc', 0, 216, 0, 334)
    // the rim: keeps the black body off the black screen
    + `<path d="M101 223.5H299V327.5H101Z" fill="none" stroke="${GOLD}" stroke-width="1.4" stroke-opacity="0.85"/>`
    // corner caps under the lid band (the foot band already caps the bottom corners)
    + cap(100, 225, 1, 1) + cap(300, 225, -1, 1)
    // studs flanking the lock plate, clear of the straps
    + [252, 268, 284].map((y) => rivet(160, y, 2) + rivet(240, y, 2)).join(''),
};

/** One filigree scroll: a C-curve that ends in a curl and a bud, drawn from the crown outwards. */
const scroll = (sx: 1 | -1) => {
  const X = (v: number) => 200 + v * sx;
  return `<path d="M${X(18)} 190C${X(30)} 181 ${X(44)} 178 ${X(56)} 183C${X(64)} 186.5 ${X(63)} 195 ${X(56)} 195.5C${X(50)} 196 ${X(48)} 190 ${X(53)} 188.5" fill="none" stroke="${GOLD}" stroke-width="1.6" stroke-linecap="round"/>`
    + `<path d="M${X(34)} 182.2C${X(38)} 175.5 ${X(46)} 173.5 ${X(51)} 176" fill="none" stroke="${GOLD}" stroke-width="1.1" stroke-linecap="round" stroke-opacity="0.8"/>`
    + `<circle cx="${X(52)}" cy="176.4" r="1.6" fill="${GOLD_HI}"/>`;
};

/** The lid's front edge and its sweep of light, clipped to the dome. */
const LID_DOME = 'M102 224L102 182C102 166 110.667 157.333 128 156L272 156C289.333 157.333 298 166 298 182L298 224Z';
const LID: DrawnLeaf = {
  b: [96, 148, 208, 80],
  s: goldGrad('ID_gl', 0, 160, 0, 200)
    + `<clipPath id="ID_cl"><path d="${LID_DOME}"/></clipPath>`
    // the dome's rim
    + `<path d="M102.8 206V182.4C102.8 167 111 158.6 128 157L272 157C289 158.6 297.2 167 297.2 182.4V206" fill="none" stroke="${GOLD}" stroke-width="1.4" stroke-opacity="0.9"/>`
    // the crown: three points, a band, three set stones (the middle one lime)
    + `<g transform="translate(200 190) scale(1.45) translate(-200 -190)">` + `<path d="M187 197L185 182L191.5 188L200 177L208.5 188L215 182L213 197Z" fill="url(#ID_gl)" stroke="${GOLD_LO}" stroke-width="0.8" stroke-linejoin="round"/>`
    + `<path d="M186.5 194.5H213.5" stroke="${GOLD_LO}" stroke-width="0.9"/>`
    + `<circle cx="185" cy="181.6" r="1.6" fill="${GOLD_HI}"/><circle cx="215" cy="181.6" r="1.6" fill="${GOLD_HI}"/><circle cx="200" cy="176.4" r="1.9" fill="${GOLD_HI}"/>`
    + `<path d="M200 187.5L202.6 190.6L200 193.7L197.4 190.6Z" fill="${LIME}"/></g>`
    + scroll(1) + scroll(-1)
    // the sweep: a soft diagonal band that crosses the lid every 4.2 s, then rests
    + `<linearGradient id="ID_sw" gradientUnits="userSpaceOnUse" x1="-30" y1="0" x2="30" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.5" stop-color="#FFFBE0" stop-opacity="0.55"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`
    + `<g clip-path="url(#ID_cl)"><g class="ff-grand-motion"><path d="M-30 140L30 140L-10 240L-70 240Z" fill="url(#ID_sw)" transform="translate(40 0)">`
    + `<animateTransform attributeName="transform" type="translate" values="40 0;40 0;360 0;360 0" keyTimes="0;0.5;0.86;1" dur="4.2s" repeatCount="indefinite"/></path></g></g>`,
};

/** The lock plate: black lacquer shield in a gold rim, a laurel round a cut lime gem. */
const SHIELD = 'M-22 -28.5L22 -28.5C26.667 -28.5 29 -26.167 29 -21.5L29 1.5C29 14.167 19.333 23.167 0 28.5C-19.333 23.167 -29 14.167 -29 1.5L-29 -21.5C-29 -26.167 -26.667 -28.5 -22 -28.5Z';
const leaf = (x: number, y: number, deg: number) =>
  `<path d="M0 0C2.6 -3.4 7.4 -3.4 10 0C7.4 3.4 2.6 3.4 0 0Z" fill="${GOLD}" transform="translate(${x} ${y}) rotate(${deg})"/>`;
const laurel = (sx: 1 | -1) => {
  const pts: [number, number, number][] = [[2, 23, -25], [-8, 16, -62], [-13.5, 6, -88], [-14.5, -5, -108]];
  return `<path d="M0 25C-9 21 -15 12 -15.5 -6" fill="none" stroke="${GOLD}" stroke-width="1.4" stroke-linecap="round" transform="scale(${sx} 1)"/>`
    + `<g transform="scale(${sx} 1)">${pts.map(([x, y, d]) => leaf(x, y, d)).join('')}</g>`;
};
const LOCK: DrawnLeaf = {
  b: [166, 238, 68, 66],
  s: `<g transform="translate(200 270.5)">`
    + goldGrad('ID_gk', -29, -28, 29, 28)
    + `<linearGradient id="ID_bk" gradientUnits="userSpaceOnUse" x1="0" y1="-28" x2="0" y2="28"><stop offset="0" stop-color="#2C332F"/><stop offset="0.5" stop-color="#0B0E0C"/><stop offset="1" stop-color="#000000"/></linearGradient>`
    + `<path d="${SHIELD}" fill="url(#ID_gk)"/>`
    + `<path d="${SHIELD}" fill="url(#ID_bk)" transform="scale(0.86)"/>`
    + `<path d="${SHIELD}" fill="none" stroke="${GOLD}" stroke-width="0.9" stroke-opacity="0.7" transform="scale(0.74)"/>`
    + `<g transform="translate(0 -1.5) scale(0.8)">${laurel(1)}${laurel(-1)}</g>`
    // the gem: a cut stone, table and four facets, in a gold collet
    + `<g transform="translate(0 -4)">`
    + `<path d="M0 -11.5L9 -3L0 11.5L-9 -3Z" fill="${GOLD_LO}" transform="scale(1.16)"/>`
    + `<path d="M0 -11.5L9 -3L0 11.5L-9 -3Z" fill="${LIME}"/>`
    + `<path d="M0 -11.5L9 -3L0 -1Z" fill="${LIME_HI}"/><path d="M0 -11.5L-9 -3L0 -1Z" fill="#E6FF66"/>`
    + `<path d="M-9 -3L0 -1L0 11.5Z" fill="#B8E600"/><path d="M9 -3L0 -1L0 11.5Z" fill="#8FB300"/>`
    // the glint: a four-point star that flares on the stone's top facet now and then
    + `<g class="ff-grand-motion" transform="translate(-3 -6)"><path d="M0 -6L1 -1L6 0L1 1L0 6L-1 1L-6 0L-1 -1Z" fill="#FFFFFF" opacity="0">`
    + `<animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;0.62;0.7;0.8;1" dur="3.1s" repeatCount="indefinite"/>`
    + `<animateTransform attributeName="transform" type="scale" values="0.3;0.3;1.15;0.3;0.3" keyTimes="0;0.62;0.7;0.8;1" dur="3.1s" repeatCount="indefinite"/></path></g>`
    + `</g></g>`,
};

/** The inside of the open lid: a gold rim on its edge (local space of LidSkewB). */
const LID_OPEN: DrawnLeaf = {
  b: [-100, -96, 200, 98],
  s: `<path d="M-93 -3.5L-90.4 -77.6C-90 -84 -85 -88.6 -79 -88.6L79 -88.6C85 -88.6 90 -84 90.4 -77.6L93 -3.5" fill="none" stroke="${GOLD}" stroke-width="1.6" stroke-opacity="0.9"/>`
    + `<path d="M-12 -44H12M0 -56V-32" stroke="${GOLD}" stroke-width="1.2" stroke-opacity="0.55" stroke-linecap="round"/>`,
};

/** The shaft of light out of the open chest (FrontRays space: its origin is the mouth). */
const SHAFT: DrawnLeaf = {
  b: [-80, -330, 160, 336],
  s: `<linearGradient id="ID_sh" gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="-330"><stop offset="0" stop-color="#FBFFE6" stop-opacity="0.6"/><stop offset="0.3" stop-color="${LIME}" stop-opacity="0.22"/><stop offset="1" stop-color="${LIME}" stop-opacity="0"/></linearGradient>`
    + `<linearGradient id="ID_sc" gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="-300"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.55"/><stop offset="0.7" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`
    + `<path d="M-30 4L30 4L78 -330L-78 -330Z" fill="url(#ID_sh)"/>`
    + `<path d="M-9 4L9 4L20 -300L-20 -300Z" fill="url(#ID_sc)"/>`,
};

/** A wider, warmer flash for the lid burst (Flash space). */
const FLASH: DrawnLeaf = {
  b: [-190, -130, 380, 260],
  s: `<filter id="ID_fx" filterUnits="userSpaceOnUse" x="-190" y="-130" width="380" height="260"><feGaussianBlur stdDeviation="18"/></filter>`
    + `<ellipse cx="0" cy="-6" rx="140" ry="84" fill="${GOLD_HI}" fill-opacity="0.55" filter="url(#ID_fx)"/>`,
};

const isLayer = (n: DrawnItem): n is DrawnLayer => !('s' in n);
/** Recolours every leaf and appends the decorations to the layers named in ADD (on top of what is there). */
const ADD: Record<string, DrawnLeaf[]> = {
  // the Body's own leaf is first; BodyGold and the Lock come after it, so the caps go straight above the planks
  Group: [LID], Lock: [LOCK], LidSkewB: [LID_OPEN], FrontRays: [SHAFT], Flash: [FLASH],
};
const BODY_AFTER = 1;
const dress = (items: DrawnItem[]): DrawnItem[] => items.map((n) => {
  if (!isLayer(n)) return { ...n, s: recolour(n.s) };
  let c = n.c ? dress(n.c) : undefined;
  if (c && n.n === 'Body') c = [...c.slice(0, BODY_AFTER), BODY, ...c.slice(BODY_AFTER)];
  if (c && ADD[n.n]) c = [...c, ...ADD[n.n]];
  return { ...n, c };
});

/** Reduced motion: the sweep and the glint are left out (the art stands still). */
const unmove = (items: DrawnItem[]): DrawnItem[] => items.map((n) => (isLayer(n)
  ? { ...n, c: n.c && unmove(n.c) }
  : { ...n, s: n.s.replace(/<animate(Transform)?\s[^>]*\/>/g, '') }));

const made: { live?: DrawnScene; calm?: DrawnScene; of?: DrawnScene['objs'] } = {};
/** The Grand Prize dress of the reward_chest scene (made once per motion setting). */
export const grandSkin = (scene: DrawnScene, calm = false): DrawnScene => {
  if (made.of !== scene.objs) { made.of = scene.objs; made.live = undefined; made.calm = undefined; }
  made.live ??= { ...scene, tree: dress(scene.tree) };
  if (!calm) return made.live;
  made.calm ??= { ...made.live, tree: unmove(made.live.tree) };
  return made.calm;
};
