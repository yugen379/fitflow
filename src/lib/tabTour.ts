import { isIosApp } from './platform';

/**
 * Fuel and You are opened once behind the splash (2027-01-02). The first opening of a page makes the phone's graphics driver prepare a
 * program for every new kind of shape, 8-40 ms each, in the middle of the opening: 7 on Fuel (160 ms in all), 5 on You (owner's phone).
 * Copies of the finished page (lib/drawAhead.ts) missed most of Fuel's: they belong to its bars and glasses on the way to their place.
 * So the real pages are shown, over the splash at 0.4% (nobody sees it), while the splash waits for Fitty's preparation anyway. The first
 * tap is then a return.
 *
 * Not on the iPhone: the programs are an Android driver's problem, and since the tour came (1.6.47) the simulator's Home was silent for
 * 21 and 49 s in two of three walks, against 2.5-5.9 s in the five before it.
 *
 * Only pages that do nothing but read when they open. NOT Train (asks the AI for a plan, takes up a left workout) and NOT Coach (its
 * orb's WebGL canvas does not survive being hidden again).
 */
export const TOUR: ReadonlyArray<string> = ['/track', '/profile'];

/** The splash waits this long for them; they stay until it leaves. One second each was too short: Fuel's meals came after it. */
const HOLD_MS = 2600;
const NONE: ReadonlyArray<string> = [];

let show: ((paths: ReadonlyArray<string>) => void) | null = null;
let ended = false;

/** DockTabs takes part while it is on screen. */
export const onTour = (fn: (paths: ReadonlyArray<string>) => void): (() => void) => {
  show = fn;
  return () => { if (show === fn) show = null; };
};

/** The splash leaves: whatever is being shown is hidden again, and nothing more is. */
export const endTour = (): void => { ended = true; show?.(NONE); };

export const tourTabs = async (current: string): Promise<void> => {
  if (ended || !show || isIosApp()) return;
  performance.mark('ff-tour');
  show(TOUR.filter((p) => p !== current));
  await new Promise<void>((done) => { setTimeout(done, HOLD_MS); });
};
