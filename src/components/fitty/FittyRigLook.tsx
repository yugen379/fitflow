import React, { useEffect, useMemo, useRef } from 'react';
import { FittyAura, type AuraHandle } from './FittyAura';
import heroStill from '../../assets/fitty/rig/hero.webp';
import heroStillKey from '../../assets/fitty/rig/hero-key.webp';
import standStill from '../../assets/fitty/rig/stand.webp';
import standStillKey from '../../assets/fitty/rig/stand-key.webp';
import { RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { RIG_LENS_LIGHT, TIER_VISUALS, tierRigFilterSteps, type FittyTier } from './fittyTier';

/**
 * The streak-tier look of the rig (fitty_rig.riv), wherever it is drawn: one SVG filter per tier.
 * (Codex r11: the lenses must be 7:1 against the visor on EVERY tier.)
 * A CSS tier filter over the whole canvas dims the eyes with the body: the red tier's starts with brightness(0.45), which
 * left white lenses at 3.8:1. So on a tinted tier the rig is told (view model number `lens` = 1) to draw its lens cores in a
 * key colour (RIG_LENS_KEY, pure blue #0000FF, rive/fitty_rig/scene.rml) and this filter does two things with the canvas:
 *   tint  the tier's own filter steps, unchanged (fittyTier RIG_FILTER): the body, the lens rims and the glow take the tier colour
 *   lens  where a pixel is far bluer than it is green (alpha = 1.667 x (B - G) - 0.667: nothing below B - G = 0.4, and only the key
 *         gets there), the lens light, laid over the tint. It is then cut to the canvas's own alpha (feComposite in), so a
 *         faint, nearly transparent pixel (whose un-premultiplied colour can be anything) never lights up as a white speck:
 *         the #8080FF key with a 8 x (B - G) - 0.8 matte lit 1 px sparks on the hands and legs (2026-12-14). The slope was 5 until
 *         2026-12-25: so steep that it drew the eye edges in stairs on the phone; this one keeps the size and the soft edge.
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
        <feColorMatrix in="SourceGraphic" type="matrix" values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 -1.667 1.667 0 -0.667`} result="matte" />
        <feComposite in="matte" in2="SourceGraphic" operator="in" result="lens" />
        {/* a half-covered pixel on a lens edge is part key colour, and the tint turned it pink (a jagged rim round the eyes in the win
            screen's close-up, phone, 2026-12-22): black goes over any pixel bluer than it is green, under the lens light. Not a
            feBlend cap on the blue: that raised the alpha of every soft edge and drew a coloured line round his whole body */}
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 -4 4 0 -0.2" result="rimMatte" />
        <feComposite in="rimMatte" in2="SourceGraphic" operator="in" result="rim" />
        <feMerge><feMergeNode in="tint" /><feMergeNode in="rim" /><feMergeNode in="lens" /></feMerge>
      </filter>
    </svg>
  );
};

/**
 * The ONE Fitty as a picture: his hero pose rendered from the rig (scripts/fitty-rig-stills.mjs), in the tier's look.
 * Laid out in a box shaped like the rig's canvas (aspect 480 / 780, bottom-aligned), where the live rig stands: the
 * still is 487 of the canvas's 780 units high, 10 units up (the script prints both).
 */
export const FittyRigStill: React.FC<{ tier: FittyTier; testId?: string }> = ({ tier, testId = 'fitty-rig-still' }) => {
  const look = rigLook(tier);
  return (
    <>
      {look.keyed && <FittyLensFilter tier={tier} />}
      <img src={look.keyed ? heroStillKey : heroStill} alt="" data-testid={testId}
        style={{ position: 'absolute', left: '50%', bottom: '1.3%', height: '62.5%', transform: 'translateX(-50%)', filter: look.filter }} />
    </>
  );
};

/**
 * Home's Fitty as a picture: the live file's own first standing frame on its own canvas (scripts/fitty-stand-still.mjs), so the live
 * one starts where the picture stood. `tinted`: a parent already carries the tier's filter (RiveAsset's box, while the file loads).
 * Tinted twice, the red tier came out blue for the 2-3 s after every start (phone, 2026-12-28).
 */
export const FittyStandStill: React.FC<{ tier: FittyTier; tinted?: boolean; testId?: string }> = ({ tier, tinted = false, testId }) => {
  const look = rigLook(tier);
  return (
    <>
      {look.keyed && !tinted && <FittyLensFilter tier={tier} />}
      <img src={look.keyed ? standStillKey : standStill} alt="" data-testid={testId}
        style={{ position: 'absolute', left: '50%', bottom: 0, height: '100%', aspectRatio: '480 / 780', maxWidth: 'none', transform: 'translateX(-50%)', filter: tinted ? undefined : look.filter }} />
    </>
  );
};

/**
 * The ONE Fitty, live: the rig in the tier's look, jumping (`celebrate`) once as he appears, or, given a `reaction`, playing one of
 * its two acted versions (react-<name> / react-<name>2). Owner, 2026-12-16: the new Fitty (fitty_live.riv, rig demo D) plays in the
 * celebrations; 2026-12-17 he is on Home too (FittyLive), and wears the sparkle aura (FittyAura) in both. Reduced
 * motion, or a rig that cannot load, shows FittyRigStill. Fill a box whose height sets his size (the canvas is
 * bottom-aligned, 480 / 780: standing, he is 440 / 780 of the box's height).
 */
export type FittyRigReaction = 'workout' | 'streak' | 'badge' | 'chest' | 'rank';
/** The celebrations' Fitty file: the new rig (owner, 2026-12-16). fitty_rig.riv stays on disk as the old build. */
export const CELEBRATION_RIG = 'fitty_live' as const;

/** From the rig's trigger to the aura's burst (as in the approved demo): his first beat. */
export const AURA_BURST_MS = 350;

export const FittyRigFigure: React.FC<{ tier: FittyTier; celebrate?: boolean; reaction?: FittyRigReaction; testId?: string }> = ({ tier, celebrate = true, reaction, testId = 'fitty-rig' }) => {
  const look = rigLook(tier);
  const art = useRiveArt(false, false);
  const rig = useRef<RiveAssetHandle | null>(null);
  const aura = useRef<AuraHandle | null>(null);
  const burstId = useRef(0);
  useEffect(() => () => window.clearTimeout(burstId.current), []);
  // ribbon 1: the beats outside the summary keep the arm ribbon FX (owner, 2026-12-14: only the summary loses them)
  const numbers = useMemo(() => ({ lens: look.keyed ? 1 : 0, ribbon: 1 }), [look.keyed]);
  const still = <FittyRigStill tier={tier} testId={`${testId}-still`} />;
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={testId} data-art={art.mode} data-tier={tier}>
      {/* the sparkle aura around him (owner-approved 2026-12-17), bursting as his celebration fires */}
      <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
        {art.mode === 'fallback' ? still : (
          <>
            {look.keyed && <FittyLensFilter tier={tier} />}
            <RiveAsset ref={rig} name={CELEBRATION_RIG} fallback={still} placeholder={null} {...art.props} alignBottom numbers={numbers}
              onPlaying={() => {
                art.props.onPlaying?.();
                if (reaction) rig.current?.fire(`react-${reaction}${Math.random() < 0.5 ? '2' : ''}`);
                else if (celebrate) rig.current?.fire('celebrate');
                if (reaction || celebrate) burstId.current = window.setTimeout(() => aura.current?.burst(), AURA_BURST_MS);
              }}
              className="pointer-events-none absolute left-1/2"
              style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
          </>
        )}
      </FittyAura>
    </div>
  );
};

/** Fetches the rig's stills ahead of a win (web only; warmVictoryMedia decides when). */
export const warmRigStills = (): void => { for (const src of [heroStill, heroStillKey]) void fetch(src).catch(() => {}); };
