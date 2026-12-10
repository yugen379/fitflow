/**
 * Friend streaks on the Community page: flat hairline rows, no cards.
 *
 * Hero anchor: none of its own (the page header stays the anchor); this is an
 * editorial data section. Primary action per row: Accept on an incoming invite.
 * Data rows: avatar, name, today's state line; flame + shared count on the right,
 * tabular numerals. Missed days never shame: a paused pair reads "Paused" with
 * the days left, never "lost" or "broken".
 */
import React, { useEffect, useState } from 'react';
import { Flame, Loader2, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import { haptic } from '../lib/haptics';
import { useToast } from '../hooks/useToast';
import { t } from '../i18n/i18n';
import {
  FriendStreak, acceptFriendStreak, declineFriendStreak, endFriendStreak, friendStreakErrorMessage,
} from '../services/friendStreakService';
import { FRIEND_STREAK_MAX, friendStreakView } from '../lib/friendStreakUtils';
import { dayKey } from '../services/retentionUtils';

const todayLine = (s: FriendStreak): string => {
  const name = s.partner.name;
  if (s.view.today === 'both') return t('You both showed up today');
  if (s.view.paused) {
    return s.view.daysLeft === 1
      ? t('Paused. Both show up today to keep it')
      : t('Paused. Both show up within {n} days to keep it', { n: s.view.daysLeft });
  }
  if (s.view.today === 'waitingPartner') return t('Waiting for {name}', { name });
  if (s.view.today === 'waitingMe') return t('{name} showed up. Your turn', { name });
  return s.view.count > 0 ? t('Log anything today to keep it going') : t('Both log something today to start');
};

export const FriendStreaksSection: React.FC<{ uid: string; streaks: FriendStreak[] | null }> = ({ uid, streaks: raw }) => {
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  // "Today" is computed at render, not when the snapshot arrived: Community is
  // a kept-alive tab, and a view frozen at 23:59 would still say "You both
  // showed up today" the next morning. Coming back to the app re-renders.
  const [, setWake] = useState(0);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') setWake((n) => n + 1); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const today = dayKey(new Date());
  const streaks = raw === null ? null : raw.map((s) => ({ ...s, view: friendStreakView(s.state, uid, today) }));

  const run = async (id: string, fn: () => Promise<unknown>, ok?: string) => {
    if (busy) return;
    setBusy(id);
    try {
      await fn();
      if (ok) showToast(ok, 'success');
    } catch (e) {
      showToast(friendStreakErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (streaks === null) return null;
  const active = streaks.filter((s) => s.state.status === 'active');
  const incoming = streaks.filter((s) => s.state.status === 'pending' && s.invitedBy !== uid);
  const outgoing = streaks.filter((s) => s.state.status === 'pending' && s.invitedBy === uid);

  return (
    <section className="px-4 mb-5" aria-label={t('Friend streaks')}>
      <div className="flex items-baseline justify-between pb-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] text-white">{t('Friend streaks')}</h2>
        <span className="num text-xs text-text-dim tabular-nums">{active.length}/{FRIEND_STREAK_MAX}</span>
      </div>

      {streaks.length === 0 && (
        <p className="py-3 text-[13px] text-text-dim border-t border-white/[0.08]">
          {t('Follow a friend and have them follow you back, then start a streak from their row in Leaderboard.')}
        </p>
      )}

      {incoming.map((s) => (
        <div key={s.id} className="flex items-center gap-3 py-3 border-t border-white/[0.08]">
          <Avatar src={s.partner.photoURL} name={s.partner.name} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate">{s.partner.name}</p>
            <p className="text-xs text-text-dim mt-0.5">{t('Wants to start a friend streak')}</p>
          </div>
          <button
            onClick={() => { haptic('light'); void run(s.id, () => declineFriendStreak(s.id)); }}
            disabled={busy === s.id}
            className="h-11 px-3 text-sm font-semibold text-text-dim hover:text-white disabled:opacity-50"
          >
            {t('Decline')}
          </button>
          <button
            onClick={() => { haptic('medium'); void run(s.id, () => acceptFriendStreak(s.id), t('Friend streak started with {name}', { name: s.partner.name })); }}
            disabled={busy === s.id}
            className="h-11 px-4 rounded-full bg-accent text-bg text-sm font-semibold flex items-center gap-1.5 disabled:opacity-60"
          >
            {busy === s.id && <Loader2 size={14} className="animate-spin" />}
            {t('Accept')}
          </button>
        </div>
      ))}

      {active.map((s) => (
        <div key={s.id} className="flex items-center gap-3 py-3 border-t border-white/[0.08]">
          <Avatar src={s.partner.photoURL} name={s.partner.name} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate">{s.partner.name}</p>
            <p className={cn('text-xs mt-0.5', s.view.today === 'both' ? 'text-accent' : 'text-text-dim')}>{todayLine(s)}</p>
          </div>
          <div
            className={cn('flex items-center gap-1', s.view.paused || s.view.count === 0 ? 'opacity-50' : '')}
            aria-label={t('{n} day friend streak', { n: s.view.count })}
          >
            <Flame size={18} className={s.view.count > 0 ? 'text-accent' : 'text-text-dim'} aria-hidden="true" />
            <span className="num font-display text-xl font-bold text-white tabular-nums leading-none">{s.view.count}</span>
          </div>
          <button
            onClick={() => {
              if (!window.confirm(t('End your friend streak with {name}? The shared count goes away for both of you.', { name: s.partner.name }))) return;
              haptic('medium');
              void run(s.id, () => endFriendStreak(s.id), t('Friend streak ended'));
            }}
            disabled={busy === s.id}
            className="w-11 h-11 -mr-2 flex items-center justify-center text-text-mute hover:text-white disabled:opacity-50"
            aria-label={t('End friend streak with {name}', { name: s.partner.name })}
          >
            <X size={16} />
          </button>
        </div>
      ))}

      {outgoing.map((s) => (
        <div key={s.id} className="flex items-center gap-3 py-3 border-t border-white/[0.08]">
          <Avatar src={s.partner.photoURL} name={s.partner.name} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate">{s.partner.name}</p>
            <p className="text-xs text-text-dim mt-0.5">{t('Invite sent. Waiting for {name}', { name: s.partner.name })}</p>
          </div>
          <button
            onClick={() => { haptic('light'); void run(s.id, () => declineFriendStreak(s.id)); }}
            disabled={busy === s.id}
            className="h-11 px-3 text-sm font-semibold text-text-dim hover:text-white disabled:opacity-50"
          >
            {t('Cancel')}
          </button>
        </div>
      ))}
      {streaks.length > 0 && <div className="border-t border-white/[0.08]" />}
    </section>
  );
};
