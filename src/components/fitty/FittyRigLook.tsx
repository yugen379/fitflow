import React from 'react';
import { RIG_LENS_LIGHT, tierRigFilterSteps, type FittyTier } from './fittyTier';

/**
 * The streak-tier look of the rig (fitty_rig.riv), wherever it is drawn: one SVG filter per tier.
 * (Codex r11: the lenses must be 7:1 against the visor on EVERY tier.)
 * A CSS tier filter over the whole canvas dims the eyes with the body: the red tier's starts with brightness(0.45), which
 * left white lenses at 3.8:1. So on a tinted tier the rig is told (view model number `lens` = 1) to draw its lens cores in a
 * key colour (RIG_LENS_KEY, pure blue #0000FF, rive/fitty_rig/scene.rml) and this filter does two things with the canvas:
 *   tint  the tier's own filter steps, unchanged (fittyTier RIG_FILTER): the body, the lens rims and the glow take the tier colour
 *   lens  where a pixel is far bluer than it is green (alpha = 5 x (B - G) - 3: nothing below B - G = 0.6, and only the key
 *         gets there), the lens light, laid over the tint. It is then cut to the canvas's own alpha (feComposite in), so a
 *         faint, nearly transparent pixel (whose un-premultiplied colour can be anything) never lights up as a white speck:
 *         the #8080FF key with a 8 x (B - G) - 0.8 matte lit 1 px sparks on the hands and legs (2026-12-14).
 * Colours are worked in sRGB, as CSS filter functions do, so the tint is the same as the CSS filter it replaces.
 * Day 1-6 has no tint: no filter, and the rig's own white lenses (`lens` = 0).
 */
export const lensFilterId = (tier: FittyTier): string => `fitty-lens-${tier}`;

/** Whether the tier tints the rig (then: lens = 1 and the filter below), and the CSS `filter` value for its canvas. */
export const rigLook = (tier: FittyTier): { keyed: boolean; filter: string | undefined } => {
  const keyed = tierRigFilterSteps(tier).length > 0;
  return { keyed, filter: keyed ? `url(#${lensFilterId(tier)})` : undefined };
};

export const FittyLensFilter: React.FC<{ tier: FittyTier }> = ({ tier }) => {
  const light = RIG_LENS_LIGHT[tier];
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(light.slice(i, i + 2), 16) / 255).toFixed(4));
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: 'absolute', width: 0, height: 0 }} data-testid="fitty-lens-filter" data-tier={tier}>
      <filter id={lensFilterId(tier)} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
        <feOffset in="SourceGraphic" dx="0" dy="0" result="tint" />
        {tierRigFilterSteps(tier).map((step, i) => (step.fn === 'brightness'
          ? <feComponentTransfer key={i} result="tint"><feFuncR type="linear" slope={step.value} /><feFuncG type="linear" slope={step.value} /><feFuncB type="linear" slope={step.value} /></feComponentTransfer>
          : <feColorMatrix key={i} type={step.fn === 'saturate' ? 'saturate' : 'hueRotate'} values={String(step.value)} result="tint" />))}
        <feColorMatrix in="SourceGraphic" type="matrix" values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 -5 5 0 -3`} result="matte" />
        <feComposite in="matte" in2="SourceGraphic" operator="in" result="lens" />
        <feMerge><feMergeNode in="tint" /><feMergeNode in="lens" /></feMerge>
      </filter>
    </svg>
  );
};
