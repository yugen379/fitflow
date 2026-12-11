import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';

type Props = Omit<React.ComponentProps<typeof motion.button>, 'ref'> & {
  /** 'primary' is the ONE main action of a session state (Hick's law); it carries data-primary-cta. */
  tone?: 'primary' | 'quiet';
};

/**
 * Duolingo-style chunky button: a solid ledge under the face, and a springy
 * press that pushes the face down into it. Primary buttons are 52px tall
 * (CLAUDE.md s3: 48-52px CTAs); the ledge itself is CSS (.btn-chunky).
 */
export const ChunkyButton: React.FC<Props> = ({ tone = 'primary', className, children, disabled, ...rest }) => {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      {...(tone === 'primary' ? { 'data-primary-cta': true } : {})}
      disabled={disabled}
      whileTap={disabled || reduce ? undefined : { y: tone === 'primary' ? 5 : 4, scale: 0.99 }}
      transition={{ type: 'spring', stiffness: 700, damping: 30 }}
      className={cn(tone === 'primary' ? 'btn-chunky h-[52px]' : 'btn-chunky-quiet h-12', 'w-full px-5', className)}
      {...rest}
    >
      {children}
    </motion.button>
  );
};
