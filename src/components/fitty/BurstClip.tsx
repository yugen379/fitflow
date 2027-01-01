// A one-shot energy explosion, rendered with Remotion on pure black. Screen
// blending drops the black out, so it only ever adds light. Muted: the screens
// that use it already play their own sounds.
import React, { useEffect, useRef, useState } from 'react';
import burstSrc from '../../assets/fitty/video/win-burst.mp4';
import { useClip } from '../../lib/clipStore';
import { CLEAR_POSTER } from '../../lib/clearPoster';

const FADE = 'radial-gradient(closest-side, #000 66%, transparent)';

// Mount it early with play={false} so it is decoded and starts on the beat.
// `dim` (0-1) holds its light back where Fitty stands in the middle of it (Codex r8: the burst hid his pose).
// `onShow`: called on the frame the burst is first shown (it is bright from its first frame), for the cue that lands on it.
export const BurstClip: React.FC<{ left: number | string; top: number | string; size: number | string; play?: boolean; filter?: string; dim?: number; onShow?: () => void }> = ({ left, top, size, play = true, filter, dim = 1, onShow }) => {
  const [gone, setGone] = useState(false);
  const clip = useClip(burstSrc);
  const video = useRef<HTMLVideoElement | null>(null);
  const shown = useRef(onShow);
  shown.current = onShow;
  // The cue goes with the first frame presented (requestVideoFrameCallback). It is asked for as the element is
  // created when the burst plays from its mount: asked for later (in the effect, after the first paint) it came
  // with a later frame, 20-55 ms after the first one (proof:sfxsync).
  const told = useRef(false);
  const armed = useRef(false);
  // not after it is gone (a skip within its first frame)
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const tell = () => { if (!told.current && alive.current) { told.current = true; shown.current?.(); } };
  const arm = (v: HTMLVideoElement | null) => {
    if (!v || armed.current || !('requestVideoFrameCallback' in v)) return;
    armed.current = true;
    (v as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(tell);
  };
  const playNow = useRef(play);
  playNow.current = play;
  const setVideo = (v: HTMLVideoElement | null) => { video.current = v; if (playNow.current) arm(v); };
  useEffect(() => {
    if (!play) return;
    const v = video.current;
    arm(v);
    // its 'playing' event where requestVideoFrameCallback is missing
    const onPlaying = () => { if (!armed.current) tell(); };
    v?.addEventListener('playing', onPlaying);
    v?.play().catch(() => { setGone(true); tell(); });
    return () => { v?.removeEventListener('playing', onPlaying); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);
  if (gone) return null;
  return (
    <video ref={setVideo} src={clip} poster={CLEAR_POSTER} muted playsInline preload="auto" disablePictureInPicture aria-hidden="true"
      data-testid="win-burst" onEnded={() => setGone(true)} onError={() => setGone(true)}
      className="pointer-events-none absolute max-w-none -translate-x-1/2 -translate-y-1/2"
      style={{ left, top, opacity: play ? dim : 0, width: size, aspectRatio: '1 / 1', mixBlendMode: 'screen', filter, maskImage: FADE, WebkitMaskImage: FADE }} />
  );
};
