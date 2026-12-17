// Notification priming (owner, 2026-12-17: "Notifications as good as
// Duolingo's"). The app never asks for notification permission at launch. It
// asks once the user has finished their first mission, on one screen in Fitty's
// voice, after the win screen has gone. "Not now" (or Back) is remembered per
// account, and the screen is not shown again for 7 days.
import React from 'react';
import { motion } from 'motion/react';
import { Flame, Utensils, RotateCcw, type LucideIcon } from 'lucide-react';
import { t } from '../i18n/i18n';
import { useBackHandler } from '../lib/backButton';
import { getPushPermissionState, isNativeApp, requestPushPermission } from '../lib/pushPermission';
import { FITTY_VICTORY_EVENT, isVictoryOpen, setVictoryOpen, useIntroOpen, useVictoryOpen } from './fitty/fittyVictory';
import { useToast } from '../hooks/useToast';

const LIME = '#CCFF00';
export const PRIMER_COOLDOWN_MS = 7 * 86_400_000;
export const primerKey = (uid: string) => `ff_push_primer_${uid}`;
// The three mission tasks (Today's Mission: meal, workout, steps).
const MISSION_KINDS = new Set(['meal', 'workout', 'steps']);

/** When "Not now" was last chosen for this account (ms), or null. */
const declinedAt = (uid: string): number | null => {
  try {
    const v = JSON.parse(localStorage.getItem(primerKey(uid)) || 'null');
    return v && typeof v.declinedAt === 'number' ? v.declinedAt : null;
  } catch { return null; }
};
const rememberDecline = (uid: string) => {
  try { localStorage.setItem(primerKey(uid), JSON.stringify({ declinedAt: Date.now() })); } catch { /* private mode */ }
};
/** Pure: may the primer be shown now? */
export const primerCooledDown = (last: number | null, now: number): boolean =>
  last === null || now - last >= PRIMER_COOLDOWN_MS;

export const PushPrimer: React.FC<{ uid?: string; notificationsEnabled?: boolean }> = ({ uid, notificationsEnabled }) => {
  const [due, setDue] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const victory = useVictoryOpen();
  const intro = useIntroOpen();
  const { showToast } = useToast();

  // A finished mission makes the primer due; it waits for the win screen to close.
  React.useEffect(() => {
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<string>).detail;
      if (MISSION_KINDS.has(kind)) setDue(true);
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    return () => window.removeEventListener(FITTY_VICTORY_EVENT, onWin);
  }, []);

  React.useEffect(() => {
    if (!due || !uid || victory || intro || open) return;
    let live = true;
    // A beat after the celebration, never stacked on it.
    const timer = window.setTimeout(() => {
      if (!live || isVictoryOpen()) return;
      setDue(false);
      if (notificationsEnabled || !primerCooledDown(declinedAt(uid), Date.now())) return;
      void getPushPermissionState().then((s) => {
        if (live && s === 'prompt' && !isVictoryOpen()) setOpen(true);
      });
    }, 1200);
    return () => { live = false; window.clearTimeout(timer); };
  }, [due, uid, victory, intro, open, notificationsEnabled]);

  // While it is up, the other pop-ups (level-up, permissions) wait their turn.
  React.useEffect(() => {
    if (!open) return;
    setVictoryOpen(true, 'push-primer');
    return () => setVictoryOpen(false, 'push-primer');
  }, [open]);

  const notNow = React.useCallback(() => {
    if (uid) rememberDecline(uid);
    setOpen(false);
  }, [uid]);
  useBackHandler(open, () => { if (!asking) notNow(); return true; });

  const turnOn = async () => {
    if (asking || !uid) return;
    setAsking(true);
    const r = await requestPushPermission(uid);
    setAsking(false);
    if (r === 'granted') {
      showToast(t('Notifications on'), 'info');
    } else {
      // Declined at the OS prompt counts as "Not now": no asking again this week.
      rememberDecline(uid);
      showToast(
        isNativeApp()
          ? t('Blocked — allow notifications in Settings → Apps → FitFlow, then try again.')
          : t('Allow notifications in your browser settings, then try again.'),
        'info',
      );
    }
    setOpen(false);
  };

  if (!open) return null;
  const rows: { icon: LucideIcon; label: string; sub: string }[] = [
    { icon: Flame, label: t('Streak at risk'), sub: t('One nudge before your day closes') },
    { icon: Utensils, label: t('Meal reminders'), sub: t('A quick tap to log what you ate') },
    { icon: RotateCcw, label: t('Comeback quests'), sub: t('A 15-minute way back if you miss a day') },
  ];
  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25, ease: 'easeOut' }}
      className="fixed inset-0 z-[116] flex flex-col overflow-y-auto" style={{ background: '#000' }}
      role="dialog" aria-modal="true" aria-label={t('Turn on reminders')} data-testid="push-primer"
    >
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pb-6 pt-16">
        <p className="text-[13px] font-semibold uppercase tracking-[0.14em]" style={{ color: LIME }}>{t('Fitty here')}</p>
        <h2 className="mt-3 font-display text-4xl font-bold leading-[1.05] text-balance" style={{ color: '#F1F7E8' }}>
          {t('First mission done. Want me to keep your streak safe?')}
        </h2>
        <p className="mt-4 text-sm leading-relaxed" style={{ color: 'rgba(255,255,255,0.65)' }}>
          {t('I only ping when it matters. Never spam, and you pick what I send in Settings.')}
        </p>

        <div className="mt-8">
          {rows.map(({ icon: Icon, label, sub }) => (
            <div key={label} className="flex items-center gap-4 py-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <Icon size={18} style={{ color: LIME }} aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{label}</p>
                <p className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>{sub}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-auto pt-8">
          <button type="button" onClick={() => void turnOn()} disabled={asking} data-testid="push-primer-on"
            className="btn-slab h-[52px] w-full disabled:opacity-70">
            {t('Turn on reminders')}
          </button>
          <button type="button" onClick={notNow} disabled={asking} data-testid="push-primer-later"
            className="mt-2 h-12 w-full text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.55)' }}>
            {t('Not now')}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
