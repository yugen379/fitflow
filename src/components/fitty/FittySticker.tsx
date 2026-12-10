// Fitty leans in from a side of the screen, says one line and leaves.
//
// The owner drew where: a band across the middle of the screen. Each time he
// picks a height and a side inside it, and neither he nor his bubble crosses it.
// The art has a flat side and a flat bottom: the side stays BLEED px past the
// screen edge, and the bottom fades out so it never reads as a pasted picture.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { buzz } from '../../lib/haptics';
import { useBackHandler } from '../../lib/backButton';
import { sfx, soundWanted } from './winSfx';
import goodJobVoice from '../../assets/fitty/voice/goodjob.mp3';
import { TIER_VISUALS, tierForStreak, tierSuitFilter } from './fittyTier';
import { STICKERS, type StickerKind } from './stickerMeta';
import type { StickerArt } from './tierStickers';

const PAPER = '#F4F7EC';
const INK = '#06070A';

export interface FittyStickerProps {
  kind: StickerKind;
  /** Already translated. */
  line: string;
  streak: number;
  /** Called once it has left the screen. */
  onDone: () => void;
  /** The owner's colour sticker for an evolved tier: already in its colours, so no tint. */
  art?: StickerArt;
  /** His recorded voice says the line. Lines without a recording are shown word by word, silently. */
  voice?: 'goodjob';
  /** Shown over a sheet (the water picker), so it sits above it. */
  above?: boolean;
  /** For tests and the phone check: which screen asked for him. */
  scene?: string;
}

/** Loudness of goodjob.mp3, 20 steps a second (measured with ffmpeg from the clip). */
const GOODJOB_LEVELS = [0.23, 0.32, 0.44, 0.3, 0.36, 0.64, 0.63, 0.47, 0.3, 0.44, 0.76, 0.94, 1, 0.97, 0.67, 0.36, 0.43, 0.51, 0.53, 0.45, 0.47, 0.47, 0.27, 0.35, 0.26, 0.25, 0.33, 0.27, 0.25, 0.23, 0.26, 0.25, 0.25];
const WORD_S = 0.2;
/** When each word of the line is said, in seconds after he starts talking. */
const wordTimes = (words: number, voice?: 'goodjob'): number[] =>
  Array.from({ length: words }, (_, i) => (voice ? (i * (GOODJOB_LEVELS.length / 20) * 0.8) / Math.max(1, words) : i * WORD_S));

const BLEED = 18;
/** The owner's band, as shares of the screen height. */
export const BAND_TOP = 0.23;
export const BAND_BOTTOM = 0.70;
/** Room kept above his head for a two-line bubble. */
const BUBBLE_ROOM = 86;
const FADE = 'linear-gradient(#000 68%, transparent 97%)';
const STAY_MS = 4500;
const LEAVE_MS = 260;
/** Seconds after mounting at which he reaches the edge. */
const LAND = 0.34;

export const FittySticker: React.FC<FittyStickerProps> = ({ kind, line, streak, onDone, art: colourArt, voice, above, scene }) => {
  const art: StickerArt = colourArt ?? STICKERS[kind];
  const still = useReducedMotion() === true;
  const tier = tierForStreak(streak);
  // Decided once per appearance. The art is mirrored when he takes the other side.
  const [spot] = useState(() => {
    const side: 'left' | 'right' = Math.random() < 0.5 ? 'left' : 'right';
    const top = window.innerHeight * BAND_TOP;
    const room = window.innerHeight * BAND_BOTTOM - top - BUBBLE_ROOM;
    const width = Math.round(Math.min(200, window.innerWidth * 0.52, (room * art.width) / art.height));
    const height = Math.round((width * art.height) / art.width);
    return { side, width, height, y: Math.round(top + BUBBLE_ROOM + Math.random() * Math.max(0, room - height)) };
  });
  const { side, width, height } = spot;
  const left = side === 'left';
  const whole = art.whole === true;
  // Whole stickers are never mirrored: their pictures (logos, writing) must read the right way.
  const mirrored = !whole && side !== art.side;
  const out = left ? -1 : 1; // the x direction that leaves the screen
  const edge = whole ? -10 : art.cutInset * width + BLEED;
  const pivot = whole ? '50% 92%' : `${(left ? art.cutInset : 1 - art.cutInset) * 100}% 90%`;

  // He talks: the body pulses on each word (or with the loudness of his recording)
  // and each word of the bubble appears as it is said.
  const words = line.split(' ');
  const TALK = LAND + 0.12;
  const times = wordTimes(words.length, voice);
  const talkSeconds = voice ? GOODJOB_LEVELS.length / 20 : times[times.length - 1] + WORD_S;
  const stayMs = Math.max(STAY_MS, (TALK + talkSeconds) * 1000 + 2200);
  // With his recording, talking starts when the audio really starts playing, so
  // a slow first play on the phone cannot put the mouth ahead of the voice.
  const [talkFrom, setTalkFrom] = useState<number | null>(voice ? null : TALK);

  const [leaving, setLeaving] = useState(false);
  const leave = useCallback(() => setLeaving(true), []);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const hello = window.setTimeout(() => sfx.stickerIn(), 60);
    const land = still ? 0 : LAND * 1000;
    const stop = buzz(!still && kind === 'flex'
      ? [[land, 'light'], [775, 'medium'], [1125, 'medium']]
      : [[land, 'light']]);
    const bye = window.setTimeout(leave, stayMs);
    let audio: HTMLAudioElement | null = null;
    let cue = 0;
    if (voice) {
      const silent = () => setTalkFrom((v) => v ?? 0); // no sound: talk anyway
      if (soundWanted()) {
        audio = new Audio(goodJobVoice);
        audio.preload = 'auto';
        audio.addEventListener('playing', () => setTalkFrom((v) => v ?? 0), { once: true });
        cue = window.setTimeout(() => { audio?.play().catch(silent); }, TALK * 1000);
      } else cue = window.setTimeout(silent, TALK * 1000);
    }
    return () => { window.clearTimeout(hello); window.clearTimeout(bye); window.clearTimeout(cue); stop(); audio?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per appearance
  }, [kind, still, leave]);

  useEffect(() => {
    if (!leaving) return;
    sfx.stickerOut();
    const id = window.setTimeout(() => done.current(), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [leaving]);

  // Back sends him away, and stops being ours the moment he starts to go.
  useBackHandler(!leaving, () => { leave(); return true; });

  const slide = still
    ? { initial: { opacity: 0 }, animate: { opacity: leaving ? 0 : 1 }, transition: { duration: 0.22 } }
    : {
      initial: { x: out * (width + 30) },
      animate: { x: leaving ? out * (width + 30) : [out * (width + 30), -out * 8, out * 2, 0] },
      transition: leaving
        ? { duration: LEAVE_MS / 1000, ease: 'easeIn' as const }
        : { duration: 0.58, times: [0, 0.6, 0.82, 1], ease: 'easeOut' as const },
    };

  // Wave rocks like a waving arm; the others give one small nod.
  const lean = -out;
  const tilt = still ? undefined : kind === 'wave'
    ? { rotate: [0, 3, -2.5, 2.5, -2, 0].map((d) => d * lean) }
    : { rotate: [0, 2.5, -1, 0].map((d) => d * lean) };
  const tiltTiming = kind === 'wave'
    ? { delay: 0.6, duration: 1.3, repeat: 1, repeatDelay: 0.7 }
    : { delay: 0.56, duration: 0.55 };

  // His own idle, by pose. Sideways moves stay inside BLEED.
  const idle = still ? undefined
    : kind === 'flex' ? { scale: [1, 1.07, 1, 1.07, 1] }
      : kind === 'point' ? { x: [0, -out * 7, 0, -out * 7, 0] }
        : kind === 'peek' ? { x: [0, out * 16, out * 16, 0] }
          : { scaleY: [1, 1.016, 1] };
  const idleTiming = kind === 'flex' ? { delay: 0.6, duration: 0.7 }
    : kind === 'point' ? { delay: 1.1, duration: 0.8, repeat: 1, repeatDelay: 0.8 }
      : kind === 'peek' ? { delay: 1.4, duration: 1.1, times: [0, 0.3, 0.6, 1] }
        : { delay: 0.8, duration: 2.6, repeat: Infinity, ease: 'easeInOut' as const };

  const touch = leaving ? 'none' : 'auto';

  const talking = talkFrom !== null;
  const talk = still || !talking ? undefined : voice
    ? { scaleY: GOODJOB_LEVELS.map((v) => 1 + 0.06 * Math.max(0, (v - 0.25) / 0.75)), scaleX: GOODJOB_LEVELS.map((v) => 1 - 0.02 * Math.max(0, (v - 0.25) / 0.75)) }
    : { scaleY: [1, ...times.flatMap(() => [1.045, 1]), 1] };
  const talkTiming = voice
    ? { delay: talkFrom ?? 0, duration: talkSeconds, ease: 'linear' as const }
    : {
      delay: talkFrom ?? TALK, duration: talkSeconds,
      times: [0, ...times.flatMap((at) => [(at + 0.06) / talkSeconds, Math.min(1, (at + WORD_S * 0.8) / talkSeconds)]), 1],
    };

  return (
    <div className={`pointer-events-none fixed inset-0 ${above ? 'z-[120]' : 'z-[65]'} overflow-hidden`} data-testid="fitty-sticker" data-kind={kind} data-side={side} data-art={colourArt ? tier : 'green'} data-scene={scene} data-voice={voice ?? 'blips'}>
      <motion.div
        className="absolute"
        style={{ width, height, top: spot.y, [side]: -edge }}
        drag={leaving ? false : 'x'}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: left ? 0.9 : 0, right: left ? 0 : 0.9 }}
        onDragEnd={(_e, info) => { if (info.offset.x * out > 30 || info.velocity.x * out > 300) leave(); }}
      >
        <motion.div className="absolute inset-0" {...slide} style={whole ? undefined : { maskImage: FADE, WebkitMaskImage: FADE }}>
          <motion.div
            className="h-full w-full"
            style={{ transformOrigin: pivot }}
            animate={still ? undefined : { scaleX: [1, 1.06, 0.975, 1], scaleY: [1, 0.93, 1.035, 1] }}
            transition={{ delay: LAND, duration: 0.42 }}
          >
            <motion.div className="h-full w-full" style={{ transformOrigin: pivot }} animate={tilt} transition={tiltTiming}>
              <motion.div className="h-full w-full" style={{ transformOrigin: pivot }} animate={talk} transition={talkTiming}>
              <div className="h-full w-full" style={mirrored ? { transform: 'scaleX(-1)' } : undefined}>
              <motion.img
                src={art.src}
                alt=""
                draggable={false}
                onClick={leave}
                className="h-full w-full select-none"
                style={{ transformOrigin: pivot, filter: colourArt && !colourArt.tint ? undefined : tierSuitFilter(tier, 'full', 'dark'), pointerEvents: touch }}
                animate={idle}
                transition={idleTiming}
              />
              </div>
              </motion.div>
            </motion.div>
          </motion.div>
        </motion.div>

        {!still && !leaving && <StickerFx kind={kind} color={TIER_VISUALS[tier].energyDark} left={left} />}

        <motion.button
          type="button"
          onClick={leave}
          className="absolute min-h-[44px] rounded-[12px] px-4 py-3 text-base font-bold leading-snug"
          style={{
            // a solid light bubble reads over any screen, in either theme
            background: PAPER, color: INK,
            bottom: height + 2, [side]: edge + 12, width: 'max-content', maxWidth: Math.min(232, window.innerWidth - 32),
            textAlign: left ? 'left' : 'right', transformOrigin: left ? 'left bottom' : 'right bottom', pointerEvents: touch,
          }}
          initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.6, y: 8 }}
          animate={leaving ? { opacity: 0, scale: still ? 1 : 0.85 } : { opacity: 1, scale: 1, y: 0 }}
          transition={leaving ? { duration: 0.16 } : { type: 'spring', stiffness: 420, damping: 22, delay: still ? 0 : LAND + 0.08 }}
        >
          <span role="status" aria-label={line}>
            {words.map((word, i) => (
              <motion.span key={i} aria-hidden="true"
                initial={still ? false : { opacity: 0 }} animate={{ opacity: talking || still ? 1 : 0 }}
                transition={{ delay: (talkFrom ?? 0) + times[i], duration: 0.08 }}>
                {i ? ' ' : ''}{word}
              </motion.span>
            ))}
          </span>
          <span aria-hidden="true" className="absolute -bottom-[6px] h-[13px] w-[13px] rotate-45" style={{ background: PAPER, [side]: 24 }} />
        </motion.button>
      </motion.div>
    </div>
  );
};

const SPARKLE = 'polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%)';

/** Effects drawn over the sticker. They never take a tap. */
const StickerFx: React.FC<{ kind: StickerKind; color: string; left: boolean }> = ({ kind, color, left }) => (
  <span aria-hidden="true" className="pointer-events-none absolute inset-0">
    {/* Shards and sparkles thrown off as he lands. */}
    <span className="absolute" style={{ left: left ? '56%' : '44%', top: '32%' }}>
      {Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * Math.PI * 2 + 0.26;
        const reach = 52 + ((i * 37) % 44); // uneven, so it is not a perfect ring
        const star = i % 3 === 0;
        return (
          <motion.span
            key={i}
            className="absolute block"
            style={{ width: star ? 12 : 4, height: star ? 12 : 11, background: color, clipPath: star ? SPARKLE : undefined, borderRadius: 1 }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0, rotate: 0 }}
            animate={{
              x: Math.cos(angle) * reach, y: Math.sin(angle) * reach,
              opacity: [0, 1, 0], scale: [0, 1.1, 0.3], rotate: star ? 90 : (angle * 180) / Math.PI + 90,
            }}
            transition={{ delay: LAND - 0.04, duration: 0.65, ease: 'easeOut' }}
          />
        );
      })}
    </span>

    {kind === 'bottle' && Array.from({ length: 7 }, (_, i) => (
      <motion.span
        key={i}
        className="absolute rounded-full border-2"
        style={{ left: `${22 + ((i * 29) % 56)}%`, top: '62%', width: 6 + (i % 3) * 4, height: 6 + (i % 3) * 4, borderColor: 'var(--accent-3)' }}
        initial={{ y: 0, opacity: 0 }}
        animate={{ y: -(80 + (i % 4) * 18), x: [0, i % 2 ? 7 : -7, 0], opacity: [0, 1, 0] }}
        transition={{ delay: 0.5 + i * 0.2, duration: 1.4, repeat: 1, ease: 'easeOut' }}
      />
    ))}

    {kind === 'flex' && [0.72, 1.07].map((delay) => (
      <motion.span
        key={delay}
        className="absolute rounded-full border-2"
        style={{ left: '50%', top: '42%', width: 90, height: 90, marginLeft: -45, marginTop: -45, borderColor: color }}
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1.7, opacity: [0, 0.8, 0] }}
        transition={{ delay, duration: 0.5, ease: 'easeOut' }}
      />
    ))}
  </span>
);
