// The inline Basic chest for a small log (owner, 2026-12-12, proposal B): a
// meal, water or check-in earns a little chest right where the finger was, in
// about 1.1 s, never a full-screen modal (CLAUDE.md section 5: small logs get a
// 0.5-1.2 s micro-reaction). It drops, squashes, pops its lid, and the "+N"
// (with the streak combo the server paid) flies to the XP counter.
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { buzz } from '../../lib/haptics';
import { sfx } from './winSfx';
import { ChestArt } from './ChestArt';
import { sfxOr } from './celebrate/motionKit';

const LIME = '#CCFF00';
const GOLD = '#FFB800';
// The timeline, in ms. Motion and vibration share it.
const LAND = 220;     // the chest lands (squash)
const LID = 470;      // the lid pops, a white flick
const CHIP = 560;     // "+N XP" leaves the chest
const STAMP = 760;    // the combo tag snaps onto the chip
export const MINI_CHEST_MS = 1150; // all clear

export const MiniChest: React.FC<{
  x: number; y: number; base: number; multiplier: number;
  /** Where the chip flies, relative to (x, y). */
  flyTo: { x: number; y: number };
  onDone: () => void;
}> = ({ x, y, base, multiplier, flyTo, onDone }) => {
  const [lid, setLid] = useState(false);
  const [chip, setChip] = useState(false);
  const [stamp, setStamp] = useState(false);
  const combo = multiplier > 1;
  // The parent's callback may change every render; the timeline must not restart.
  const finish = useRef(onDone);
  finish.current = onDone;
  useEffect(() => {
    const at = (ms: number, f: () => void) => window.setTimeout(f, ms);
    const ids = [
      at(LAND, () => sfx.pop(1)),
      at(LID, () => { setLid(true); sfx.open(); }),
      at(CHIP, () => setChip(true)),
      ...(combo ? [at(STAMP, () => { setStamp(true); sfxOr('comboStamp', () => sfx.chime(), multiplier >= 10 ? 2 : 1); })] : []),
      at(MINI_CHEST_MS, () => finish.current()),
    ];
    const stop = buzz([
      [LAND, 'light'],
      [LID, 'medium'],
      ...(combo ? [[STAMP, multiplier >= 10 ? 'heavy' : 'medium'] as const] : []),
      [MINI_CHEST_MS - 60, 'selection'], // the chip reaches the counter
    ]);
    return () => { ids.forEach((id) => window.clearTimeout(id)); stop(); };
  }, [combo, multiplier]);

  return (
    <div className="pointer-events-none fixed z-[150] flex items-center justify-center" aria-hidden="true"
      data-testid="mini-chest" style={{ left: x - 50, top: y - 50, width: 100, height: 100 }}>
      {/* the steel Basic chest is drawn for the slate chest screen; on pure black it needs lifting */}
      <motion.div style={{ originY: 1, filter: 'brightness(1.7) saturate(1.1)' }}
        initial={{ y: -70, scaleX: 0.8, scaleY: 1.2, opacity: 0 }}
        animate={{ y: [-70, 0, 0, 0], scaleX: [0.8, 1.25, 0.95, 1], scaleY: [1.2, 0.72, 1.06, 1], opacity: [0, 1, 1, chip ? 0 : 1] }}
        transition={{ duration: LAND / 1000 + 0.25, times: [0, 0.45, 0.75, 1], ease: 'easeOut' }}>
        <ChestArt size={64} open={lid} tier={0} fling still={false} />
      </motion.div>
      {lid && (
        <motion.span className="absolute block rounded-full" style={{ width: 44, height: 44, background: '#fff' }}
          initial={{ scale: 0.3, opacity: 0.9 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }} />
      )}
      {chip && (
        <motion.div className="absolute flex items-center gap-1 whitespace-nowrap"
          initial={{ x: 0, y: -10, scale: 0.6, opacity: 0 }}
          animate={{ x: [0, 0, flyTo.x], y: [-10, -46, flyTo.y], scale: [0.6, 1.15, 0.7], opacity: [0, 1, 1] }}
          transition={{ duration: (MINI_CHEST_MS - CHIP) / 1000, times: [0, 0.4, 1], ease: [0.5, 0, 0.75, 0] }}>
          <span className="font-display text-xl font-extrabold tabular-nums" style={{ color: LIME, textShadow: '0 1px 0 #000' }}>
            +{stamp ? base * multiplier : base}
          </span>
          {stamp && (
            <motion.span className="rounded-md px-1.5 font-display text-sm font-extrabold tabular-nums" style={{ background: multiplier >= 10 ? GOLD : LIME, color: '#000' }}
              initial={{ scale: 2.4, rotate: -12 }} animate={{ scale: 1, rotate: -6 }} transition={{ type: 'spring', stiffness: 700, damping: 20 }}>
              ×{multiplier}
            </motion.span>
          )}
        </motion.div>
      )}
    </div>
  );
};
