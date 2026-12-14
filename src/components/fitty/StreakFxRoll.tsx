// The streak number as a mechanical odometer (Codex r15: Duolingo's 32 grey -> flame -> 33 rolls in reads
// as distinct stages). Yesterday's number sits grey while the flame is still unlit; AFTER the ignite each
// changed digit's drum turns up one notch (units first, a carry turns the tens right after it), with a
// small back-pull before the turn and an overshoot that clunks into place.
// Codex r9 still holds (one value per frame, never two half digits stacked, no off-screen text nodes):
// AnimatePresence mode="wait" unmounts the old digit at the top of the drum window before the new digit
// enters from the bottom. Transforms, opacity and colour only: no filter, no blur.
import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { sfxOr } from './celebrate/motionKit';

/** Old digit ratchet back-pull + roll out of top (ms). */
export const ROLL_OUT_MS = 130;
/** New digit roll in from bottom + overshoot + clunk (ms). */
export const ROLL_IN_MS = 240;
/** One full drum turn, back-pull to clunk. */
export const ROLL_MS = ROLL_OUT_MS + ROLL_IN_MS;
/** A carry: the next drum to the left starts this much later (short enough that old digits never mix with new). */
export const ROLL_CARRY_MS = 22;
/** The new digit hits peak overshoot at this share of ROLL_MS. */
export const ROLL_LAND = (ROLL_OUT_MS + ROLL_IN_MS * 0.56) / ROLL_MS;

const GREY = '#A1A1A6';
const WIN_EM = '1.08em';

/** How long the whole roll takes for this change (all carries included). */
export const rollMs = (value: number, from = Math.max(0, value - 1)): number => {
  const next = String(value);
  const prev = String(from).padStart(next.length, ' ');
  const first = next.split('').findIndex((d, i) => prev[i] !== d);
  return first < 0 ? 0 : (next.length - 1 - first) * ROLL_CARRY_MS + ROLL_MS;
};

export const OdometerRoll: React.FC<{ value: number; from?: number; rolled: boolean; ink: string; calm: boolean }> = ({ value, from, rolled, ink, calm }) => {
  const next = String(value);
  const prev = String(from ?? Math.max(0, value - 1)).padStart(next.length, ' ');
  const n = next.length;
  const moving = rolled && !calm;
  const ticked = useRef(calm);

  useEffect(() => {
    if (!rolled || calm || ticked.current) return;
    ticked.current = true;
    let k = 0;
    const ids: number[] = [];
    for (let i = n - 1; i >= 0; i -= 1) {
      if (prev[i] !== next[i]) {
        const idx = k;
        ids.push(window.setTimeout(() => sfxOr('tick', () => {}, idx), idx * ROLL_CARRY_MS));
        k += 1;
      }
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [rolled, calm, n, prev, next]);

  return (
    <>
      <span className="sr-only">{rolled ? next : prev.trim()}</span>
      <span aria-hidden="true" data-testid="odometer-flip" data-streak-odometer="true" data-rolled={rolled} data-from={prev.trim()} data-to={next}
        className="flex justify-center overflow-hidden tabular-nums" style={{ height: WIN_EM, lineHeight: WIN_EM }}>
        {next.split('').map((digit, i) => {
          if (prev[i] === digit) {
            // an unchanged digit turns from grey to the tier colour as the units drum lands
            return (
              <motion.span key={i} initial={false} animate={{ color: rolled ? ink : GREY }}
                transition={moving ? { duration: 0.12, delay: (ROLL_MS * ROLL_LAND) / 1000 } : { duration: 0 }}>
                {digit}
              </motion.span>
            );
          }
          // carries turn right to left: the units drum first
          const order = n - 1 - i;
          const oldChar = prev[i].trim();
          return (
            <span key={i} data-testid="odometer-drum" className="relative inline-block overflow-hidden" style={{ height: WIN_EM }}>
              <span className="invisible">{digit}</span>
              <AnimatePresence mode="wait" initial={false}>
                {!rolled ? (
                  <motion.span key="old" data-testid={oldChar ? 'odometer-old' : 'odometer-empty'}
                    className="absolute inset-0 block text-center"
                    style={{ height: WIN_EM, color: GREY, willChange: 'transform, opacity' }}
                    initial={false}
                    animate={{ y: '0%', opacity: 1 }}
                    exit={calm ? { opacity: 0, transition: { duration: 0 } } : {
                      y: ['0%', '12%', '-95%'],
                      opacity: [1, 1, 0],
                      transition: { duration: ROLL_OUT_MS / 1000, times: [0, 0.26, 1], ease: 'easeIn', delay: (order * ROLL_CARRY_MS) / 1000 },
                    }}>
                    {oldChar}
                  </motion.span>
                ) : (
                  <motion.span key="new" data-testid="odometer-new"
                    className="absolute inset-0 block text-center"
                    style={{ height: WIN_EM, color: ink, willChange: 'transform, opacity' }}
                    initial={calm ? false : { y: '95%', opacity: 0 }}
                    animate={calm ? { y: '0%', opacity: 1 } : { y: ['95%', '-14%', '4%', '0%'], opacity: [0, 1, 1, 1] }}
                    transition={calm ? { duration: 0 } : { duration: ROLL_IN_MS / 1000, times: [0, 0.56, 0.82, 1], ease: 'easeOut' }}>
                    {digit}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          );
        })}
      </span>
    </>
  );
};
