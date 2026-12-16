/**
 * Street map behind GPS routes — OFF by default until the owner approves it
 * (CLAUDE.md §5, demo first).
 *
 *   ?map=street   turns it on for this device (kept in localStorage)
 *   ?map=basic    turns it off again (the inline SVG route)
 *
 * Even when on, the SVG stays the fallback: no WebGL, the map library failing
 * to load, or no tile arriving (offline) all show the SVG route instead.
 */
const KEY = 'fitflow.streetMap';

export function streetMapEnabled(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('map');
    if (q === 'street') { localStorage.setItem(KEY, '1'); return true; }
    if (q === 'basic') { localStorage.removeItem(KEY); return false; }
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let webgl: boolean | null = null;
/** MapLibre needs WebGL; some old WebViews and headless browsers have none. */
export function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webgl = false;
  }
  return webgl;
}
