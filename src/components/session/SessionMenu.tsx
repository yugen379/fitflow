import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Camera, X } from 'lucide-react';
import { t } from '../../i18n/i18n';
import { cn } from '../../lib/utils';
import { haptic } from '../../lib/haptics';
import { useBackHandler } from '../../lib/backButton';

interface Props {
  /** Shown when the hero has no form-check button (moves the camera cannot judge). */
  showFormCheck: boolean;
  onFormCheck: () => void;
  confirmQuit: boolean;
  onQuit: () => void;
  onQuitBlur: () => void;
  onClose: () => void;
}

/**
 * Everything that is NOT the next set, behind one button (Hick's law). Flat
 * rows separated by hairlines, no cards. Android Back closes it.
 */
export const SessionMenu: React.FC<Props> = ({ showFormCheck, onFormCheck, confirmQuit, onQuit, onQuitBlur, onClose }) => {
  const reduce = useReducedMotion();
  useBackHandler(true, () => { onClose(); return true; });
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center" data-testid="session-menu">
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-label={t('Session options')}
        initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        className="relative w-full max-w-md rounded-t-xl border-t border-white/[0.08] bg-surface px-5 pb-8 pt-4"
      >
        <div className="flex items-center justify-between">
          <p className="text-eyebrow text-text-dim">{t('Session options')}</p>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-dim"
            aria-label={t('Close')}
          >
            <X size={18} />
          </button>
        </div>
        <ul className="mt-2 border-t border-white/[0.08]">
          {showFormCheck && (
            <li className="border-b border-white/[0.08]">
              <button
                type="button"
                onClick={() => { void haptic('light'); onFormCheck(); }}
                className="flex min-h-[56px] w-full items-center gap-4 py-3 text-left"
              >
                <Camera size={20} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="flex-1 text-base font-semibold text-white">{t('Form check')}</span>
              </button>
            </li>
          )}
          <li className="border-b border-white/[0.08]">
            {/* Quitting throws away every set logged in this session, so it asks
                once rather than firing on a stray tap. */}
            <button
              type="button"
              onClick={onQuit}
              onBlur={onQuitBlur}
              data-testid="session-quit"
              className={cn(
                'flex min-h-[56px] w-full items-center gap-4 py-3 text-left text-base font-semibold transition-colors',
                confirmQuit ? 'text-accent-2' : 'text-accent-2/90',
              )}
            >
              <X size={20} className="shrink-0" aria-hidden="true" />
              <span className="flex-1">{confirmQuit ? t('Tap again to discard') : t("I don't want to workout")}</span>
            </button>
          </li>
        </ul>
      </motion.div>
    </div>
  );
};
