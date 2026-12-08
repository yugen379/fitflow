// Plays one artboard of the reward .riv. The runtime and its wasm are bundled (no
// CDN), loaded only when a reward screen needs them. With no file, reduced motion
// or a failed load, the fallback is shown instead.
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import wasmUrl from '@rive-app/canvas/rive.wasm?url';
import fallbackWasmUrl from '@rive-app/canvas/rive_fallback.wasm?url';

// The file is written by `rive --publish` (see fitty-rive/make_chest.py).
const files = import.meta.glob('../../assets/fitty/rive/*.riv', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const REWARD_RIV: string | null = Object.values(files)[0] ?? null;

const reduced = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface RiveHandle { fire: (input: string) => void }

interface Props { artboard: string; className?: string; fallback?: React.ReactNode }

export const RiveScene = forwardRef<RiveHandle, Props>(({ artboard, className, fallback = null }, ref) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const play = useRef<((input: string) => void) | null>(null);
  const waiting = useRef<string | null>(null); // a tap that arrived before the file did
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const wanted = !!REWARD_RIV && !reduced() && !failed;

  useImperativeHandle(ref, () => ({
    fire: (input) => { if (play.current) play.current(input); else waiting.current = input; },
  }), []);

  useEffect(() => {
    if (!wanted || !REWARD_RIV) return;
    let live = true;
    let cleanup = () => {};
    import('@rive-app/canvas').then(({ Rive, RuntimeLoader, Layout, Fit }) => {
      if (!live || !canvas.current) return;
      RuntimeLoader.setWasmUrl(wasmUrl);
      RuntimeLoader.setWasmFallbackUrl(fallbackWasmUrl);
      const rive = new Rive({
        src: REWARD_RIV,
        canvas: canvas.current,
        artboard,
        stateMachines: artboard,
        autoplay: true,
        layout: new Layout({ fit: Fit.Contain }),
        onLoad: () => {
          if (!live) return;
          rive.resizeDrawingSurfaceToCanvas();
          const inputs = rive.stateMachineInputs(artboard) ?? [];
          play.current = (name) => inputs.find((i) => i.name === name)?.fire();
          if (waiting.current) play.current(waiting.current);
          setReady(true);
        },
        onLoadError: () => { if (live) setFailed(true); },
      });
      cleanup = () => rive.cleanup();
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; play.current = null; cleanup(); };
  }, [artboard, wanted]);

  return (
    <div className={className}>
      {wanted && <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />}
      {(!wanted || !ready) && fallback}
    </div>
  );
});
RiveScene.displayName = 'RiveScene';
