// A dev-only window on the celebration particles drawn on canvases (Codex r10 evidence harness,
// scripts/celebrate-evidence.mjs). A canvas ball cannot be found in the DOM, so the draw sites
// report what they paint (centre and drawn radius, glow included, in viewport CSS px) to
// window.__fxProbe, which only the harness installs. In a production build `import.meta.env.DEV`
// is false and every call below is removed with its body: the app never pays for it.

export interface FxPoint { src: string; x: number; y: number; r: number; a: number }
type Probe = (p: FxPoint) => void;

/** The harness's collector, when it is listening (dev builds only). */
export const fxProbe = (): Probe | null => {
  if (!import.meta.env.DEV) return null;
  const p = (window as unknown as { __fxProbe?: Probe }).__fxProbe;
  return typeof p === 'function' ? p : null;
};

