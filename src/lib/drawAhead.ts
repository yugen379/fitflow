/**
 * The dock screens, drawn once behind the splash (2026-12-29). The first time the phone draws a kind of shape (a soft shadow, a gradient, a
 * clipped corner) its graphics driver prepares a program, about 9 ms each, and nothing on the screen moves meanwhile. The driver of the
 * owner's phone keeps none of them between starts: Home needed about 70 (a 450 ms freeze), the first opening of Fuel, Coach and You 11 to 40 each
 * (200-256 ms). During the splash the graphics chip has nothing to do, so the same shapes are drawn there.
 *
 * What is drawn is each screen's own last look: its elements with their classes and styles, every letter and digit replaced and every
 * label, link and outside picture taken out, so nothing personal is kept. An old look does no harm, it only prepares a little less.
 */
import { TOUR } from './tabTour';

declare const __APP_VERSION__: string;
const KEY = 'ff_draw_ahead';
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
const MAX_CHARS = 400_000;

/** By screen: the app version it was kept in, and its look. After an update the old one serves until the new one is kept. */
type Looks = Record<string, { v: string; html: string }>;

const read = (): Looks => {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '') as Looks;
    if (l && typeof l === 'object') return l;
  } catch { /* none yet */ }
  return {};
};

const GONE = 'script,style,link,video,audio,iframe,object,embed,input[type="file"]';
/** Attributes that say how something looks. The rest (labels, links, test ids, values) stays behind. */
const LOOK = /^(class|style|id|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|fx|fy|width|height|points|transform|viewBox|preserveAspectRatio|offset|fill.*|stroke.*|stop-.*|clip-.*|clipPathUnits|mask.*|filter.*|gradient.*|spreadMethod|opacity|std.*|in|in2|result|mode|operator|type|values|dx|dy|k\d|radius|xmlns)$/i;
const OUTSIDE = /url\((?!["']?#)[^)]*\)/g;

const look = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll(GONE).forEach((n) => n.remove());
  [copy, ...copy.querySelectorAll('*')].forEach((n) => {
    if ((n as HTMLElement).style?.display === 'none') { n.remove(); return; }
    for (const a of [...n.attributes]) {
      if ((a.name === 'src' && /^\/(?!\/)/.test(a.value)) || (a.name === 'href' && a.value.startsWith('#'))) continue;
      if (!LOOK.test(a.name)) n.removeAttribute(a.name);
      else if (a.value.includes('url(')) n.setAttribute(a.name, a.value.replace(OUTSIDE, 'none'));
    }
  });
  const words = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) words.currentNode.nodeValue = (words.currentNode.nodeValue ?? '').replace(/\p{L}/gu, 'a').replace(/\p{N}/gu, '0');
  return copy.outerHTML;
};

/** Keeps the look of a dock screen for the next start, once per app version. Call it when the screen is at rest. */
export const keepLook = (name: string, els: ReadonlyArray<Element | null>): void => {
  try {
    // a small mark per screen: reading the kept screens themselves (up to 400,000 characters each) stalled a tap 6 s into every visit
    if (localStorage.getItem(`${KEY}:${name}`) === String(VERSION)) return;
    const looks = read();
    if (looks[name]?.v === VERSION) { localStorage.setItem(`${KEY}:${name}`, String(VERSION)); return; }
    const html = els.map((el) => (el ? look(el) : '')).join('');
    if (!html || html.length > MAX_CHARS) return;
    looks[name] = { v: VERSION, html };
    localStorage.setItem(KEY, JSON.stringify(looks));
    localStorage.setItem(`${KEY}:${name}`, String(VERSION));
  } catch { /* storage full or blocked: the next start is as before */ }
};

/** Signed out: the next person's start draws nothing of this one's screens. */
export const forgetLooks = (): void => { try { Object.keys(localStorage).filter((k) => k.startsWith(KEY)).forEach((k) => localStorage.removeItem(k)); } catch { /* blocked */ } };

const frame = (): Promise<void> => new Promise((done) => { requestAnimationFrame(() => done()); });
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
/** How long each screen stays: long enough for its shapes to be prepared before the next one. */
const EACH_MS = 300;

/** Draws the kept screens one after the other during the splash, `first` before the others, until all are drawn or `over()` says the real one is there. */
export const drawAhead = async (first: string, over: () => boolean): Promise<void> => {
  const screens = read();
  // then those the splash does not open for real (lib/tabTour.ts): there is rarely time for all
  const rank = (n: string): number => (n === first ? 0 : TOUR.includes(n) ? 2 : 1);
  const names = Object.keys(screens).sort((a, b) => rank(a) - rank(b));
  if (!names.length) return;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  // Over the splash (z-index 9999) at 0.4%: one brightness step of 255, so nobody sees it, but the phone puts its layers together for real.
  // Under the splash that last step is skipped, and Coach's glows still cost 105 ms on its first opening.
  host.style.cssText = 'position:fixed;inset:0;z-index:10000;opacity:0.004;overflow:hidden;pointer-events:none;background:#06070a;contain:strict';
  // a tree of its own: the copies' ids and classes are never found by the app
  const tree = host.attachShadow({ mode: 'open' });
  const sheets = [...document.querySelectorAll('link[rel="stylesheet"],head style')].map((s) => s.cloneNode(true) as HTMLElement);
  const styled = Promise.all(sheets.map((s) => (s.tagName === 'LINK' ? new Promise<void>((done) => { s.onload = s.onerror = () => done(); }) : null)));
  const room = document.createElement('div');
  room.className = 'min-h-dvh bg-bg text-text font-sans max-w-md mx-auto relative overflow-x-hidden';
  tree.append(...sheets, room);
  try {
    document.body.appendChild(host);
    await Promise.race([styled, wait(400)]);
    for (const name of names) {
      if (over()) return;
      performance.mark(`ff-ahead ${name}`);
      room.innerHTML = screens[name].html;
      await frame();
      await wait(EACH_MS);
    }
  } finally {
    host.remove();
  }
};
