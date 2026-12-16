// Per-type notification switches for Settings > Notifications (owner,
// 2026-12-17). Each writes users/{uid}.notifPrefs.<key>; the server push jobs
// skip a type that is false. A missing key means on. Rendered as flat rows
// inside the Settings section, under the master "Push notifications" switch.
import React from 'react';
import { Flame, Utensils, RotateCcw, Users, type LucideIcon } from 'lucide-react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { msg, t, tDyn } from '../i18n/i18n';
import { useToast } from '../hooks/useToast';
import { cn } from '../lib/utils';
import type { NotifPrefKey, UserProfile } from '../types';

const ROWS: { key: NotifPrefKey; icon: LucideIcon; label: string; sub: string }[] = [
  { key: 'streak', icon: Flame, label: msg('Streak reminders'), sub: msg('One nudge before your streak is at risk') },
  { key: 'meals', icon: Utensils, label: msg('Meal reminders'), sub: msg('A reminder to log what you ate') },
  { key: 'comeback', icon: RotateCcw, label: msg('Comeback quests'), sub: msg('A way back after a missed day') },
  { key: 'social', icon: Users, label: msg('Friends and squads'), sub: msg('When friends cheer you on or your squad moves') },
];

export const NotificationPrefsRows: React.FC<{
  uid?: string;
  prefs?: UserProfile['notifPrefs'];
  /** The master switch; the rows stay editable but read as secondary while it is off. */
  masterOn: boolean;
}> = ({ uid, prefs, masterOn }) => {
  const { showToast } = useToast();
  // Optimistic: the switch moves at once; the live profile snapshot then agrees.
  const [local, setLocal] = React.useState<Partial<Record<NotifPrefKey, boolean>>>({});
  React.useEffect(() => { setLocal({}); }, [prefs?.streak, prefs?.meals, prefs?.comeback, prefs?.social]);

  const toggle = async (key: NotifPrefKey, current: boolean) => {
    if (!uid) return;
    const next = !current;
    setLocal((l) => ({ ...l, [key]: next }));
    try {
      await updateDoc(doc(db, 'users', uid), { [`notifPrefs.${key}`]: next, updatedAt: serverTimestamp() });
    } catch {
      setLocal((l) => ({ ...l, [key]: current }));
      showToast(t('Failed to save'), 'error');
    }
  };

  return (
    <>
      {ROWS.map(({ key, icon: Icon, label, sub }) => {
        const on = local[key] ?? prefs?.[key] ?? true;
        return (
          <button
            key={key}
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={tDyn(label)}
            data-testid={`notif-pref-${key}`}
            onClick={() => void toggle(key, on)}
            className={cn('w-full min-h-[56px] text-left flex items-center justify-between gap-3 px-4 py-3', !masterOn && 'opacity-60')}
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-white/[0.04] text-white/80">
                <Icon size={16} />
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-sm text-white">{tDyn(label)}</span>
                <span className="block text-xs text-text-dim">{tDyn(sub)}</span>
              </span>
            </span>
            <span className={cn('w-11 h-6 rounded-full p-0.5 transition-colors shrink-0', on ? 'bg-accent' : 'bg-white/[0.1]')}>
              <span className={cn('block w-5 h-5 rounded-full bg-white shadow-sm transition-transform', on ? 'translate-x-5' : 'translate-x-0')} />
            </span>
          </button>
        );
      })}
      {!masterOn && (
        <p className="px-4 py-3 text-xs text-text-dim">{t('Turn on push notifications above to get these.')}</p>
      )}
    </>
  );
};
