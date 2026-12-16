/**
 * Street map behind GPS routes — ON by default (owner, 2026-12-17)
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
    if (q === 'basic') { localStorage.setItem(KEY, '0'); return false; }
    // Owner, 2026-12-17: "add everything to the app ... route": ON by default; '0' (?map=basic) turns it off.
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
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
