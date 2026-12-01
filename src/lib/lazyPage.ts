/**
 * A route page that loads on demand, but opens INSTANTLY once its code is in
 * memory.
 *
 * React.lazy always suspends on a component's first render, even when its
 * chunk is already downloaded, and React then holds the real page back for up
 * to 300 ms (its fallback throttle) so the skeleton does not flicker. That was
 * the whole of the delay opening Settings and Achievements: ~350-390 ms that
 * did not shrink with a faster CPU, while every other tap took 20-120 ms.
 *
 * Here, if prefetch (lib/prefetch.ts, which warms these on idle) already
 * loaded the module, the page renders directly: no Suspense, no throttle.
 * Otherwise it falls back to React.lazy exactly as before.
 */
import React, { createElement, lazy, useState } from 'react';
import { loadRoute, loadedRoute, type RouteKey } from './prefetch';

type Pick<P> = (module: any) => React.ComponentType<P>;

export function lazyPage<P extends object>(route: RouteKey, pick: Pick<P>): React.FC<P> {
  const Lazy = lazy(() => loadRoute(route).then((m) => ({ default: pick(m) })));
  const Page: React.FC<P> = (props) => {
    // Decided once per mount: switching from <Lazy> to the real component on a
    // later render would change the element type and remount the page,
    // throwing away its state.
    const [Ready] = useState(() => {
      const m = loadedRoute(route);
      return m ? pick(m) : null;
    });
    return Ready ? createElement(Ready, props) : createElement(Lazy, props);
  };
  Page.displayName = `lazyPage(${route})`;
  return Page;
}
