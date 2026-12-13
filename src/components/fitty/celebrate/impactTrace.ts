// Dev-only timing probe for the sound-sync proof (scripts/sfx-sync-proof.mjs).
// The art players report what they actually drew (the drawn scenes' posed values each frame,
// the moment a Rive trigger is really applied), so the proof can find each visual impact
// (a chest touching down, a lid snapping open, Fitty's feet landing) on the picture's own
// clock, never on the timer that plays its sound. It does nothing unless the harness has set
// window.__impactTrace, and nothing at all in a production build (import.meta.env.DEV is
// false there, so the body is dropped).
type Tracer = (kind: string, name: string, data?: unknown) => void;

export const traceImpact = (kind: string, name: string, data?: unknown): void => {
  if (!import.meta.env.DEV) return;
  const f = (globalThis as { __impactTrace?: Tracer }).__impactTrace;
  if (typeof f !== 'function') return;
  try { f(kind, name, data); } catch { /* a probe never breaks the screen */ }
  // one User Timing mark per event (not per drawn frame: those are a stream)
  if (kind !== 'drawn') { try { performance.mark(`impact:${kind}:${name}`); } catch { /* no User Timing */ } }
};
