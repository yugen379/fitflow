// A one-shot energy explosion, rendered with Remotion on pure black. Screen
// blending drops the black out, so it only ever adds light. Muted: the screens
// that use it already play their own sounds.
import React, { useEffect, useRef, useState } from 'react';
import burstSrc from '../../assets/fitty/video/win-burst.mp4';

const FADE = 'radial-gradient(closest-side, #000 66%, transparent)';

// Mount it early with play={false} so it is decoded and starts on the beat.
// `dim` (0-1) holds its light back where Fitty stands in the middle of it (Codex r8: the burst hid his pose).
export const BurstClip: React.FC<{ left: number | string; top: number | string; size: number | string; play?: boolean; filter?: string; dim?: number }> = ({ left, top, size, play = true, filter, dim = 1 }) => {
  const [gone, setGone] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (play) video.current?.play().catch(() => setGone(true));
  }, [play]);
  if (gone) return null;
  return (
    <video ref={video} src={burstSrc} muted playsInline preload="auto" disablePictureInPicture aria-hidden="true"
      data-testid="win-burst" onEnded={() => setGone(true)} onError={() => setGone(true)}
      className="pointer-events-none absolute max-w-none -translate-x-1/2 -translate-y-1/2"
      style={{ left, top, opacity: play ? dim : 0, width: size, aspectRatio: '1 / 1', mixBlendMode: 'screen', filter, maskImage: FADE, WebkitMaskImage: FADE }} />
  );
};
