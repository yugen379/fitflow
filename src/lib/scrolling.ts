/** Whether the page is being scrolled right now: Fitty and his sparkles draw less often then, so the scroll gets the frames (2027-01-02). */
export const SCROLL_TAIL_MS = 180;
let until = -Infinity;
if (typeof window !== 'undefined') {
  window.addEventListener('scroll', () => { until = performance.now() + SCROLL_TAIL_MS; }, { passive: true, capture: true });
}
/** The same for another moment that needs every frame (a dock tab being shown). */
export const quiet = (ms: number): void => { until = Math.max(until, performance.now() + ms); };
export const isScrolling = (): boolean => performance.now() < until;
