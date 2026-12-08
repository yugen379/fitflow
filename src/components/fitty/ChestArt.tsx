// The mission chest, drawn to match Fitty: graphite armour plates, gold edges and
// a lime chevron crest. The lid is hinged at the back, so opening it stands it up
// behind the body and shows what is inside. With a `tier` it wears that rarity's
// colours; `fling` throws the lid off instead of standing it up.
import React, { useId } from 'react';
import { motion } from 'motion/react';

const SWING = { type: 'spring', stiffness: 300, damping: 16, mass: 0.9 } as const;

const PLAIN = { plate: ['#4A5260', '#252B35', '#10141B'], metal: ['#FFF1B8', '#FFB800', '#8A5A00'], edge: '#6B7484', ridge: '#8B94A5' };
/** Common (steel), Rare (deep teal-green), Epic (forest and lime with gold). */
const TIERS = [
  { plate: PLAIN.plate, metal: ['#F1F4F8', '#9AA5B5', '#4B5463'], edge: '#6B7484', ridge: '#8B94A5' },
  { plate: ['#1E8A6E', '#0F5C4A', '#06352B'], metal: ['#EFFFF8', '#8BE0C4', '#2C7F69'], edge: '#3FAF90', ridge: '#6FD6B5' },
  { plate: ['#6DAE17', '#3B7210', '#1B3D07'], metal: PLAIN.metal, edge: '#9BD62E', ridge: '#CCFF00' },
];

export const ChestArt: React.FC<{ size: number; open: boolean; muted?: boolean; tier?: 0 | 1 | 2; fling?: boolean; still?: boolean }> = ({ size, open, muted, tier, fling, still }) => {
  const id = useId().replace(/:/g, '');
  const url = (name: string) => `url(#${name}${id})`;
  const look = tier === undefined ? PLAIN : TIERS[tier];

  const lid = (
    <g>
      {tier === 1 && <path d="M86 44 L100 26 L114 44 Z" fill={url('gold')} />}
      {tier === 2 && <path d="M66 44 L72 16 L88 34 L100 8 L112 34 L128 16 L134 44 Z" fill={url('gold')} />}
      <path d="M26 102 V70 L52 44 H148 L174 70 V102 Z" fill={url('plate')} />
      <path d="M26 70 L52 44 H148 L174 70 L164 72 L144 54 H56 L36 72 Z" fill={url('gold')} />
      <path d="M26 92 H174 V104 H26 Z" fill={url('gold')} />
      <path d="M44 54 L58 50 L62 92 H46 Z M156 54 L142 50 L138 92 H154 Z" fill={url('gold')} />
      <path d="M52 44 H148 M36 72 L56 54 H144 L164 72" fill="none" stroke={look.ridge} strokeWidth="1.2" />
    </g>
  );

  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true"
      style={{ overflow: 'visible', filter: muted ? 'grayscale(1) brightness(0.55)' : undefined }}>
      <defs>
        <linearGradient id={`plate${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={look.plate[0]} /><stop offset="0.45" stopColor={look.plate[1]} /><stop offset="1" stopColor={look.plate[2]} />
        </linearGradient>
        <linearGradient id={`gold${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={look.metal[0]} /><stop offset="0.4" stopColor={look.metal[1]} /><stop offset="1" stopColor={look.metal[2]} />
        </linearGradient>
        <linearGradient id={`light${id}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#F4FFC2" /><stop offset="0.35" stopColor="#CCFF00" stopOpacity="0.55" /><stop offset="1" stopColor="#CCFF00" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="180" rx="78" ry="9" fill="#000" opacity="0.7" />

      {open && (
        <>
          {/* the lid, standing up on its back hinge: we see its inside */}
          {!fling && (
            <motion.g initial={still ? false : { scaleY: 0.1 }} animate={{ scaleY: 1 }} transition={SWING} style={{ originX: 0.5, originY: 1 }}>
              <path d="M36 98 L28 44 L54 24 H146 L172 44 L164 98 Z" fill="#0C1016" stroke={url('gold')} strokeWidth="6" strokeLinejoin="round" />
              <path d="M50 90 L44 50 L62 36 H138 L156 50 L150 90 Z" fill="#171D27" />
              <path d="M82 52 L100 68 L118 52" fill="none" stroke="#CCFF00" strokeOpacity="0.5" strokeWidth="5" />
            </motion.g>
          )}
          <motion.path d="M38 104 L12 6 H188 L162 104 Z" fill={url('light')}
            initial={still ? false : { opacity: 0 }} animate={{ opacity: still ? 0.75 : [0, 1, 0.75] }} transition={{ duration: 0.7, delay: 0.08 }} />
          <path d="M30 100 L44 90 H156 L170 100 L162 110 H38 Z" fill="#F4FFC2" />
        </>
      )}

      {/* handles from Rare up */}
      {!!tier && <path d="M30 122 H14 V148 H33 M170 122 H186 V148 H167" fill="none" stroke={url('gold')} strokeWidth="7" strokeLinejoin="round" />}

      {/* body */}
      <path d="M28 102 H172 L164 166 L150 178 H50 L36 166 Z" fill={url('plate')} />
      <path d="M28 102 H172 L170 114 H30 Z" fill={url('gold')} />
      <path d="M44 114 H60 L66 178 H52 Z M156 114 H140 L134 178 H148 Z" fill={url('gold')} />
      <path d="M28 102 L36 166 L50 178 H150 L164 166 L172 102" fill="none" stroke={look.edge} strokeWidth="1.5" />

      {!open && lid}

      {/* crest lock */}
      <path d="M78 92 H122 L118 128 L100 142 L82 128 Z" fill="#0C1016" stroke={url('gold')} strokeWidth="4" strokeLinejoin="round" />
      <path d="M87 104 L100 120 L113 104" fill="none" stroke="#CCFF00" strokeWidth="6" />
      <path d="M92 100 L100 109 L108 100" fill="none" stroke="#F4FFC2" strokeWidth="3" />

      {/* the lid blown off, in front of everything */}
      {open && fling && (
        <motion.g initial={{ y: 0, rotate: 0, opacity: 1 }} animate={{ y: -200, rotate: -34, opacity: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }} style={{ originX: 0.5, originY: 0.5 }}>
          {lid}
        </motion.g>
      )}
    </svg>
  );
};
