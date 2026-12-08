// The mission chest, drawn to match Fitty: graphite armour plates, gold edges and
// a lime chevron crest. The lid is hinged at the back, so opening it stands it up
// behind the body and shows what is inside.
import React, { useId } from 'react';
import { motion } from 'motion/react';

const SWING = { type: 'spring', stiffness: 300, damping: 16, mass: 0.9 } as const;

export const ChestArt: React.FC<{ size: number; open: boolean; muted?: boolean }> = ({ size, open, muted }) => {
  const id = useId().replace(/:/g, '');
  const url = (name: string) => `url(#${name}${id})`;
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true"
      style={{ overflow: 'visible', filter: muted ? 'grayscale(1) brightness(0.55)' : undefined }}>
      <defs>
        <linearGradient id={`plate${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4A5260" /><stop offset="0.45" stopColor="#252B35" /><stop offset="1" stopColor="#10141B" />
        </linearGradient>
        <linearGradient id={`gold${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFF1B8" /><stop offset="0.4" stopColor="#FFB800" /><stop offset="1" stopColor="#8A5A00" />
        </linearGradient>
        <linearGradient id={`light${id}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#F4FFC2" /><stop offset="0.35" stopColor="#CCFF00" stopOpacity="0.55" /><stop offset="1" stopColor="#CCFF00" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="180" rx="78" ry="9" fill="#000" opacity="0.7" />

      {open && (
        <>
          {/* the lid, standing up on its back hinge: we see its inside */}
          <motion.g initial={{ scaleY: 0.1 }} animate={{ scaleY: 1 }} transition={SWING} style={{ originX: 0.5, originY: 1 }}>
            <path d="M36 98 L28 44 L54 24 H146 L172 44 L164 98 Z" fill="#0C1016" stroke={url('gold')} strokeWidth="6" strokeLinejoin="round" />
            <path d="M50 90 L44 50 L62 36 H138 L156 50 L150 90 Z" fill="#171D27" />
            <path d="M82 52 L100 68 L118 52" fill="none" stroke="#CCFF00" strokeOpacity="0.5" strokeWidth="5" />
          </motion.g>
          <motion.path d="M38 104 L12 6 H188 L162 104 Z" fill={url('light')}
            initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 0.75] }} transition={{ duration: 0.7, delay: 0.08 }} />
          <path d="M30 100 L44 90 H156 L170 100 L162 110 H38 Z" fill="#F4FFC2" />
        </>
      )}

      {/* body */}
      <path d="M28 102 H172 L164 166 L150 178 H50 L36 166 Z" fill={url('plate')} />
      <path d="M28 102 H172 L170 114 H30 Z" fill={url('gold')} />
      <path d="M44 114 H60 L66 178 H52 Z M156 114 H140 L134 178 H148 Z" fill={url('gold')} />
      <path d="M28 102 L36 166 L50 178 H150 L164 166 L172 102" fill="none" stroke="#6B7484" strokeWidth="1.5" />

      {!open && (
        <g>
          <path d="M26 102 V70 L52 44 H148 L174 70 V102 Z" fill={url('plate')} />
          <path d="M26 70 L52 44 H148 L174 70 L164 72 L144 54 H56 L36 72 Z" fill={url('gold')} />
          <path d="M26 92 H174 V104 H26 Z" fill={url('gold')} />
          <path d="M44 54 L58 50 L62 92 H46 Z M156 54 L142 50 L138 92 H154 Z" fill={url('gold')} />
          <path d="M52 44 H148 M36 72 L56 54 H144 L164 72" fill="none" stroke="#8B94A5" strokeWidth="1.2" />
        </g>
      )}

      {/* crest lock */}
      <path d="M78 92 H122 L118 128 L100 142 L82 128 Z" fill="#0C1016" stroke={url('gold')} strokeWidth="4" strokeLinejoin="round" />
      <path d="M87 104 L100 120 L113 104" fill="none" stroke="#CCFF00" strokeWidth="6" />
      <path d="M92 100 L100 109 L108 100" fill="none" stroke="#F4FFC2" strokeWidth="3" />
    </svg>
  );
};
