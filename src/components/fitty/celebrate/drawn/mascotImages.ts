// Fitty's sliced layers (the same files mascot_celebrate.riv embeds), by their path under src/assets.
const files = import.meta.glob('../../../../assets/fitty/layer-*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;

export const MASCOT_IMAGES: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.replace(/^.*\/assets\//, ''), url]),
);
