import React, { useEffect, useRef, useState } from 'react';
import { haptic } from '../lib/haptics';

interface Props {
  /** Spoken label; also the visible text unless children are given. */
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  /** How long the press must be held, in ms. */
  holdMs?: number;
  className?: string;
  children?: React.ReactNode;
}

const R = 9;
const C = 2 * Math.PI * R;

/**
 * Press and hold to confirm something that cannot be undone. A ring fills while the
 * finger stays down; letting go early cancels, so a stray tap never deletes anything.
 * Space / Enter work the same way for keyboard users.
 */
export const HoldToConfirm: React.FC<Props> = ({ label, onConfirm, disabled, holdMs = 1200, className = '', children }) => {
  const [progress, setProgress] = useState(0);
  const raf = useRef<number | null>(null);
  const startedAt = useRef(0);
  const fired = useRef(false);
  const confirmRef = useRef(onConfirm);
  confirmRef.current = onConfirm;

  const stop = () => {
    if (raf.current != null) cancelAnimationFrame(raf.current);
    raf.current = null;
    fired.current = false;
    setProgress(0);
  };

  const tick = (now: number) => {
    const p = Math.min(1, (now - startedAt.current) / holdMs);
    setProgress(p);
    if (p >= 1) {
      raf.current = null;
      if (!fired.current) {
        fired.current = true;
        void haptic('heavy');
        confirmRef.current();
      }
      return;
    }
    raf.current = requestAnimationFrame(tick);
  };

  const begin = () => {
    if (disabled || raf.current != null) return;
    startedAt.current = performance.now();
    fired.current = false;
    void haptic('light');
    raf.current = requestAnimationFrame(tick);
  };

  useEffect(() => () => { if (raf.current != null) cancelAnimationFrame(raf.current); }, []);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); begin(); } }}
      onKeyUp={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative overflow-hidden select-none touch-none ${className}`}
    >
      <span className="absolute inset-y-0 left-0 bg-white/20 pointer-events-none" style={{ width: `${progress * 100}%` }} aria-hidden="true" />
      <span className="relative flex items-center justify-center gap-2">
        <svg width="22" height="22" viewBox="0 0 22 22" className="-rotate-90 shrink-0" aria-hidden="true">
          <circle cx="11" cy="11" r={R} fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
          <circle cx="11" cy="11" r={R} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - progress)} />
        </svg>
        {children ?? label}
      </span>
    </button>
  );
};
