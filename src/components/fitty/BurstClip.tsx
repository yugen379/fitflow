// A one-shot energy explosion, rendered with Remotion on pure black. Screen
// blending drops the black out, so it only ever adds light. Muted: the screens
// that use it already play their own sounds.
import React, { useState } from 'react';
import burstSrc from '../../assets/fitty/video/win-burst.mp4';

const FADE = 'radial-gradient(closest-side, #000 66%, transparent)';

export const BurstClip: React.FC<{ left: number | string; top: number | string; size: number | string }> = ({ left, top, size }) => {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <video src={burstSrc} autoPlay muted playsInline preload="auto" disablePictureInPicture aria-hidden="true"
      data-testid="win-burst" onEnded={() => setGone(true)} onError={() => setGone(true)}
      className="pointer-events-none absolute max-w-none -translate-x-1/2 -translate-y-1/2"
      style={{ left, top, width: size, aspectRatio: '1 / 1', mixBlendMode: 'screen', maskImage: FADE, WebkitMaskImage: FADE }} />
  );
};
