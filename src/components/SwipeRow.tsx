import React, { useRef } from 'react';
import { motion, useMotionValue, useTransform } from 'motion/react';
import { Trash2 } from 'lucide-react';
import { haptic } from '../lib/haptics';

interface Props {
  /** Called when the row is dragged far enough left (or flicked), or Delete is pressed on it. */
  onSwipeDelete: () => void;
  /** A plain tap or Enter / Space. */
  onOpen: () => void;
  ariaLabel: string;
  className?: string;
  /** Entry animation delay, for staggered lists. */
  delay?: number;
  children: React.ReactNode;
}

const THRESHOLD = 110;

/**
 * A list row that opens on tap and deletes on a left swipe. The red trash reveal follows the finger, a
 * haptic ticks when the swipe is far enough to count, and letting go early springs the row back. The
 * caller owns the delete (and its Undo); this only decides when to ask for it.
 */
export const SwipeRow: React.FC<Props> = ({ onSwipeDelete, onOpen, ariaLabel, className = '', delay = 0, children }) => {
  const x = useMotionValue(0);
  const reveal = useTransform(x, [-THRESHOLD, -24, 0], [1, 0.45, 0]);
  const armed = useRef(false);
  // A finger that moved is a swipe, not a tap. Without this the tap handler fires on release, so a delete
  // swipe also opened the edit sheet for the meal it had just removed.
  const dragged = useRef(false);

  return (
    <motion.div
      className="relative border-b border-white/[0.08] last:border-b-0"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
    >
      <motion.div
        style={{ opacity: reveal }}
        className="absolute inset-0 bg-accent-2/20 flex items-center justify-end pr-6 text-accent-2"
        aria-hidden="true"
      >
        <Trash2 size={20} />
      </motion.div>
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.7, right: 0 }}
        style={{ x }}
        onDragStart={() => { dragged.current = true; }}
        onDrag={(_, info) => {
          const past = info.offset.x < -THRESHOLD;
          if (past && !armed.current) { armed.current = true; void haptic('medium'); }
          if (!past) armed.current = false;
        }}
        onDragEnd={(_, info) => {
          armed.current = false;
          // Cleared after the release's tap event has been delivered.
          setTimeout(() => { dragged.current = false; }, 60);
          if (info.offset.x < -THRESHOLD || info.velocity.x < -800) onSwipeDelete();
        }}
        onTap={() => { if (!dragged.current) onOpen(); }}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
          else if (e.key === 'Delete') { e.preventDefault(); onSwipeDelete(); }
        }}
        className={`relative touch-pan-y ${className}`}
      >
        {children}
      </motion.div>
    </motion.div>
  );
};
