// Where flying XP lands: put XP_ANCHOR on the counter, and measure it at the
// moment of flight (screens move, so never cache the position).
export const XP_ANCHOR = { 'data-xp-anchor': true } as const;
export const xpAnchorRect = (): DOMRect | null => document.querySelector('[data-xp-anchor]')?.getBoundingClientRect() ?? null;
