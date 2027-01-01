/**
 * useNavigate for the dock's five pages, without its cost. react-router's own hook listens to the address, so EVERY page change drew all
 * the kept pages again, whole, in the same moment as the one being opened (2027-01-01). This one never redraws anything by itself.
 * A tap that leads to a dock tab is shown at once, as the dock's own taps are (AppRouter swapNow). Absolute paths only.
 */
import { useCallback, useContext } from 'react';
import { UNSAFE_NavigationContext as NavigationContext, type NavigateOptions } from 'react-router-dom';
import { swapNow } from './AppRouter';

const DOCK: ReadonlySet<string> = new Set(['/', '/track', '/workout', '/coach', '/profile']);

export type Nav = (to: string | number, options?: NavigateOptions) => void;

export const useNav = (): Nav => {
  const { navigator } = useContext(NavigationContext);
  return useCallback((to, options = {}) => {
    if (typeof to === 'number') { navigator.go(to); return; }
    const go = () => { if (options.replace) navigator.replace(to, options.state, options); else navigator.push(to, options.state, options); };
    // not inside the click itself: React would then run every listener of the page again before it draws
    if (!options.replace && DOCK.has(to)) requestAnimationFrame(() => { window.setTimeout(() => swapNow(go), 0); });
    else go();
  }, [navigator]);
};
