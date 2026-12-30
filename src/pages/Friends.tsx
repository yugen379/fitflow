/**
 * Friends: add by code or invite link, follow / unfollow, and each friend's
 * streak and today's mission (only what they share).
 *
 * Hero anchor: the number of friends, big and tabular, no box.
 * Primary action: share my friend code (one elevated surface).
 * Data rows: flat hairline rows: Friends (streak + today's 3-step mission),
 * Follows you (Follow back), Following (waiting for a follow back), then the
 * one privacy switch. Friend actions open a bottom sheet (Back closes it).
 *
 * Built on the existing follow graph (followService) and friend streaks
 * (friendStreakService); a friend is a mutual follow, exactly as friend
 * streaks define it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { ChevronLeft, Copy, Flame, Loader2, Share2, UserMinus, UserPlus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { db, safeUnsubscribe } from '../lib/firestore';
import { cn } from '../lib/utils';
import { haptic } from '../lib/haptics';
import { t } from '../i18n/i18n';
import { maskBadWords } from '../lib/cleanWords';
import { useBackHandler } from '../lib/backButton';
import { Avatar } from '../components/Avatar';
import { FollowGraph, followUser, unfollowUser, watchFollowGraph } from '../services/followService';
import {
  FriendStreak, friendStreakErrorMessage, inviteFriendStreak, watchFriendStreaks,
} from '../services/friendStreakService';
import {
  PublicCard, ensureMyFriendCode, getPublicCard, lastPublishedMission, resolveFriendCode, setShareStreak, watchFriendStatus,
} from '../services/friendsService';
import { FriendStatus, friendLine, inviteLinkFor, normalizeFriendCode, sortFriends, splitGraph } from '../lib/friendsUtils';
import { dayKey } from '../services/retentionUtils';

const WEB_ORIGIN = 'https://gen-lang-client-0893216108.web.app';
/** Inside the Android app the origin is the WebView's; a shared link must open the web app. */
const shareOrigin = (): string => {
  const o = typeof window !== 'undefined' ? window.location.origin : '';
  return /^https:\/\//.test(o) && !/localhost/.test(o) ? o : WEB_ORIGIN;
};

/** Three short segments: today's mission, one per task. */
const MissionTicks: React.FC<{ done: number; total: number }> = ({ done, total }) => (
  <span className="inline-flex items-center gap-1 align-middle" aria-hidden="true">
    {Array.from({ length: total }, (_, i) => (
      <span key={i} className={cn('h-1.5 w-4 rounded-full', i < done ? 'bg-accent' : 'bg-white/[0.12]')} />
    ))}
  </span>
);

export const Friends: React.FC = () => {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const me = profile?.uid;
  const share = profile?.shareStreak !== false;

  // ── Graph, blocks, friend streaks (live) ──────────────────────────────────
  const [graph, setGraph] = useState<FollowGraph | null>(null);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [pairs, setPairs] = useState<FriendStreak[]>([]);
  useEffect(() => {
    if (!me) return;
    const a = watchFollowGraph(me, setGraph, () => setGraph({ following: new Set(), followers: new Set() }));
    const b = onSnapshot(collection(db, `users/${me}/blocks`), (s) => setBlocked(new Set(s.docs.map((d) => d.id))), () => {});
    const c = watchFriendStreaks(me, setPairs, () => setPairs([]));
    return () => { safeUnsubscribe(a); safeUnsubscribe(b); safeUnsubscribe(c); };
  }, [me]);

  const lists = useMemo(
    () => (me && graph ? splitGraph(me, graph.following, graph.followers, blocked) : { friends: [], following: [], followers: [] }),
    [me, graph, blocked],
  );

  // ── Names and photos (public mirror), fetched once per person ─────────────
  const [cards, setCards] = useState<Record<string, PublicCard>>({});
  const people = useMemo(() => [...lists.friends, ...lists.followers, ...lists.following], [lists]);
  useEffect(() => {
    // Forty at a time; the next lot follows when these are in.
    const missing = people.filter((u) => !cards[u]).slice(0, 40);
    if (!missing.length) return;
    let cancelled = false;
    void Promise.all(missing.map(getPublicCard)).then((got) => {
      if (cancelled) return;
      setCards((prev) => ({ ...prev, ...Object.fromEntries(got.map((c) => [c.uid, c])) }));
    });
    return () => { cancelled = true; };
  }, [people, cards]);
  const nameOf = (uid: string) => cards[uid]?.name || t('Athlete');

  // ── Each friend's shared status (live; null = private or not readable) ────
  const [statuses, setStatuses] = useState<Record<string, FriendStatus | null>>({});
  const friendKey = lists.friends.join(',');
  useEffect(() => {
    if (!lists.friends.length) return;
    const subs = lists.friends.slice(0, 50).map((uid) => watchFriendStatus(uid, (s) => setStatuses((p) => ({ ...p, [uid]: s }))));
    return () => subs.forEach((u) => safeUnsubscribe(u));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friendKey]);
  const friendsSorted = sortFriends(lists.friends, statuses);
  const today = dayKey(new Date());

  // ── My code ───────────────────────────────────────────────────────────────
  const myNumbers = () => ({ streak: profile?.streak || 0, day: today, ...(me ? lastPublishedMission(me, today) : null) });
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    ensureMyFriendCode(me, share, myNumbers())
      .then((c) => { if (!cancelled) setCode(c); })
      .catch(() => { if (!cancelled) setCode(''); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  const shareCode = async () => {
    if (!code) return;
    haptic('light');
    const link = inviteLinkFor(shareOrigin(), code);
    const text = t('Add me on FitFlow with my friend code {code}', { code });
    try {
      if (navigator.share) { await navigator.share({ title: t('FitFlow friends'), text, url: link }); return; }
    } catch { /* cancelled: fall through to copy */ }
    try { await navigator.clipboard.writeText(`${text}\n${link}`); showToast(t('Invite link copied'), 'success'); }
    catch { showToast(t('Your code is {code}', { code }), 'info'); }
  };
  const copyCode = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); showToast(t('Code copied'), 'success'); }
    catch { showToast(t('Your code is {code}', { code }), 'info'); }
  };

  // ── Add by code / link ────────────────────────────────────────────────────
  const [input, setInput] = useState('');
  const [found, setFound] = useState<PublicCard | null | 'none'>(null);
  const [finding, setFinding] = useState(false);
  const find = async (raw: string) => {
    if (!normalizeFriendCode(raw) || finding) { setFound('none'); return; }
    setFinding(true);
    try { setFound((await resolveFriendCode(raw)) ?? 'none'); }
    catch { setFound('none'); }
    finally { setFinding(false); }
  };
  // An invite link lands here as /friends?add=CODE: fill it in and look it up.
  // Nothing is followed until the person taps Follow.
  const addParam = params.get('add');
  useEffect(() => {
    if (!me || !addParam) return;
    setInput(addParam);
    void find(addParam);
    const next = new URLSearchParams(params); next.delete('add');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, addParam]);

  // ── Follow / unfollow ─────────────────────────────────────────────────────
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (uid: string, fn: () => Promise<unknown>, ok?: string) => {
    if (busy) return;
    setBusy(uid);
    try { await fn(); if (ok) showToast(ok, 'success'); }
    catch (e) { showToast(friendStreakErrorMessage(e), 'error'); }
    finally { setBusy(null); }
  };
  const follow = (uid: string, name: string) => {
    if (!me) return;
    haptic('light');
    void run(uid, () => followUser(me, uid), t('Following {name}', { name }));
  };
  const unfollow = (uid: string, name: string) => {
    if (!me || !window.confirm(t('Unfollow {name}?', { name }))) return;
    haptic('medium');
    void run(uid, () => unfollowUser(me, uid));
  };

  // ── Friend sheet ──────────────────────────────────────────────────────────
  const [sheet, setSheet] = useState<string | null>(null);
  useBackHandler(!!sheet, () => { setSheet(null); return true; });
  const paired = (uid: string) => pairs.some((p) => p.partnerUid === uid);

  // ── Privacy ───────────────────────────────────────────────────────────────
  const [savingShare, setSavingShare] = useState(false);
  const toggleShare = async () => {
    if (!me || savingShare) return;
    haptic('light');
    setSavingShare(true);
    try {
      await setShareStreak(me, !share, myNumbers());
      showToast(!share ? t('Friends can see your streak') : t('Your streak is now private'), 'success');
    } catch { showToast(t('Failed to save'), 'error'); }
    finally { setSavingShare(false); }
  };

  const foundRel = found && found !== 'none'
    ? found.uid === me ? 'self' : lists.friends.includes(found.uid) ? 'friend' : graph?.following.has(found.uid) ? 'following' : 'none'
    : null;

  return (
    <div className="pb-24 pt-4 bg-bg min-h-screen" data-testid="friends-page">
      <header className="px-4 pt-2 flex items-start gap-3">
        <button onClick={() => navigate('/community')} className="w-10 h-10 shrink-0 rounded-[10px] bg-surface border border-white/[0.06] flex items-center justify-center text-text-dim hover:text-white" aria-label={t('Back')}>
          <ChevronLeft size={18} />
        </button>
        <div>
          <p className="text-eyebrow text-accent">{t('Community')}</p>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight leading-tight mt-1">{t('Friends')}</h1>
        </div>
      </header>

      {/* Hero: the friend count, typography only. */}
      <section className="px-4 mt-6 mb-6" aria-label={t('Friends')}>
        <p className="num font-display text-[40px] font-bold text-white leading-none tabular-nums" data-testid="friend-count">{lists.friends.length}</p>
        <p className="text-[13px] text-text-dim mt-2">
          {t("Friends follow each other. You see their streak and today's mission when they share it.")}
        </p>
      </section>

      {/* Primary action: my code, one elevated surface. */}
      <section className="mx-4 mb-8 rounded-xl bg-surface border border-white/[0.06] p-4" aria-label={t('Your friend code')}>
        <p className="text-sm font-semibold text-text-dim">{t('Your friend code')}</p>
        <div className="flex items-center justify-between gap-3 mt-2">
          {code === null ? (
            <Loader2 size={18} className="animate-spin text-text-dim" aria-label={t('Loading')} />
          ) : code ? (
            <button onClick={() => void copyCode()} className="font-mono text-2xl font-bold tracking-[0.2em] text-white flex items-center gap-2" data-testid="friend-code" aria-label={t('Copy code')}>
              {code}<Copy size={14} className="text-text-mute" aria-hidden="true" />
            </button>
          ) : (
            <p className="text-sm text-text-dim">{t("Can't reach FitFlow right now. Try again.")}</p>
          )}
          <button onClick={() => void shareCode()} disabled={!code}
            className="h-12 px-5 shrink-0 rounded-full bg-accent text-bg text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
            aria-label={t('Share invite link')}>
            <Share2 size={16} /> {t('Invite')}
          </button>
        </div>
      </section>

      {/* Add a friend */}
      <section className="px-4 mb-8" aria-label={t('Add a friend')}>
        <h2 className="text-sm font-semibold text-white pb-2">{t('Add a friend')}</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(input); }}>
          <input value={input} onChange={(e) => { setInput(e.target.value); setFound(null); }}
            placeholder={t('Friend code or invite link')} aria-label={t('Friend code or invite link')}
            autoCapitalize="characters" autoComplete="off" spellCheck={false}
            className="flex-1 min-w-0 h-12 px-4 rounded-[10px] bg-surface border border-white/[0.08] text-white font-mono tracking-wider placeholder:font-sans placeholder:tracking-normal placeholder:text-text-mute"
            data-testid="friend-add-input" />
          <button type="submit" disabled={!input.trim() || finding}
            className="h-12 px-5 rounded-full border border-white/[0.12] text-sm font-semibold text-white flex items-center gap-2 disabled:opacity-50"
            data-testid="friend-add-find">
            {finding && <Loader2 size={14} className="animate-spin" />}{t('Find')}
          </button>
        </form>
        {found === 'none' && <p className="text-[13px] text-text-dim mt-3" role="status">{t('No one has that code. Check it and try again.')}</p>}
        {found && found !== 'none' && (
          <div className="flex items-center gap-3 py-3 mt-2 border-t border-b border-white/[0.08]" data-testid="friend-add-result">
            <Avatar src={found.photoURL} name={found.name || t('Athlete')} size={36} />
            <p className="flex-1 min-w-0 text-sm font-semibold text-white truncate">{maskBadWords(found.name) || t('Athlete')}</p>
            {foundRel === 'self' ? (
              <span className="text-xs text-text-dim">{t("That's your code")}</span>
            ) : foundRel === 'none' ? (
              <button onClick={() => follow(found.uid, found.name || t('Athlete'))} disabled={busy === found.uid}
                className="h-11 px-4 rounded-full bg-accent text-bg text-sm font-semibold flex items-center gap-1.5 disabled:opacity-60"
                data-testid="friend-add-follow">
                {busy === found.uid ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}{t('Follow')}
              </button>
            ) : (
              <span className="text-xs font-semibold text-accent">{foundRel === 'friend' ? t('Friends') : t('Following')}</span>
            )}
          </div>
        )}
      </section>

      {/* Friends */}
      <section className="px-4 mb-8" aria-label={t('Friends')} data-testid="friends-list">
        <div className="flex items-baseline justify-between pb-2">
          <h2 className="text-sm font-semibold text-white">{t('Friends')}</h2>
          <span className="num text-xs text-text-dim tabular-nums">{t('Streak')}</span>
        </div>
        {graph === null ? (
          <div className="py-4 border-t border-white/[0.08]"><Loader2 size={16} className="animate-spin text-text-dim" /></div>
        ) : friendsSorted.length === 0 ? (
          <p className="py-3 text-[13px] text-text-dim border-t border-white/[0.08]">
            {t('No friends yet. Share your code, or follow someone back below.')}
          </p>
        ) : friendsSorted.map((uid) => {
          const s = statuses[uid];
          const line = friendLine(s, today);
          const streak = s && s.share && typeof s.streak === 'number' ? s.streak : null;
          return (
            <button key={uid} onClick={() => setSheet(uid)} className="w-full flex items-center gap-3 py-3 border-t border-white/[0.08] text-left"
              data-testid={`friend-row-${uid}`} aria-label={t('Options for {name}', { name: nameOf(uid) })}>
              <Avatar src={cards[uid]?.photoURL} name={nameOf(uid)} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white truncate">{nameOf(uid)}</span>
                <span className="block text-xs text-text-dim mt-1">
                  {line.kind === 'today' ? (
                    <span className="flex items-center gap-2"><MissionTicks done={line.done} total={line.total} />
                      <span className={cn('tabular-nums', line.done >= line.total ? 'text-accent' : '')} data-testid="friend-mission">
                        {line.done >= line.total ? t('Mission done today') : t('{done}/{total} today', { done: line.done, total: line.total })}
                      </span></span>
                  ) : line.kind === 'idle' ? (
                    line.daysAgo === 0 ? t('Active today') : line.daysAgo === 1 ? t('Last active yesterday') : t('Last active {n} days ago', { n: line.daysAgo })
                  ) : line.kind === 'loading' ? '' : t('Keeps their streak private')}
                </span>
              </span>
              <span className={cn('flex items-center gap-1', streak ? '' : 'opacity-50')} data-testid="friend-streak"
                aria-label={streak === null ? t('Streak hidden') : t('{n} day streak', { n: streak })}>
                <Flame size={18} className={streak ? 'text-accent' : 'text-text-dim'} aria-hidden="true" />
                <span className="num font-display text-xl font-bold text-white tabular-nums leading-none">{streak === null ? '–' : streak}</span>
              </span>
            </button>
          );
        })}
        {friendsSorted.length > 0 && <div className="border-t border-white/[0.08]" />}
      </section>

      {/* Follows you: one tap makes them a friend. */}
      {lists.followers.length > 0 && (
        <section className="px-4 mb-8" aria-label={t('Follows you')}>
          <h2 className="text-sm font-semibold text-white pb-2">{t('Follows you')}</h2>
          {lists.followers.map((uid) => (
            <div key={uid} className="flex items-center gap-3 py-3 border-t border-white/[0.08]">
              <Avatar src={cards[uid]?.photoURL} name={nameOf(uid)} size={36} />
              <p className="min-w-0 flex-1 text-sm font-semibold text-white truncate">{nameOf(uid)}</p>
              <button onClick={() => follow(uid, nameOf(uid))} disabled={busy === uid}
                className="h-11 px-4 rounded-full bg-accent text-bg text-sm font-semibold flex items-center gap-1.5 disabled:opacity-60"
                data-testid={`follow-back-${uid}`}>
                {busy === uid ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}{t('Follow back')}
              </button>
            </div>
          ))}
          <div className="border-t border-white/[0.08]" />
        </section>
      )}

      {/* Following, waiting for a follow back. */}
      {lists.following.length > 0 && (
        <section className="px-4 mb-8" aria-label={t('Following')}>
          <h2 className="text-sm font-semibold text-white pb-2">{t('Following')}</h2>
          {lists.following.map((uid) => (
            <div key={uid} className="flex items-center gap-3 py-3 border-t border-white/[0.08]" data-testid={`following-row-${uid}`}>
              <Avatar src={cards[uid]?.photoURL} name={nameOf(uid)} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white truncate">{nameOf(uid)}</span>
                <span className="block text-xs text-text-dim mt-0.5">{t('Waiting for {name} to follow back', { name: nameOf(uid) })}</span>
              </span>
              <button onClick={() => unfollow(uid, nameOf(uid))} disabled={busy === uid}
                className="h-11 px-3 text-sm font-semibold text-text-dim hover:text-white disabled:opacity-50"
                aria-label={t('Unfollow {name}', { name: nameOf(uid) })}>
                {t('Unfollow')}
              </button>
            </div>
          ))}
          <div className="border-t border-white/[0.08]" />
        </section>
      )}

      {/* Privacy: the one setting. */}
      <section className="px-4" aria-label={t('Privacy')}>
        <h2 className="text-sm font-semibold text-white pb-2">{t('Privacy')}</h2>
        <button onClick={() => void toggleShare()} disabled={savingShare} role="switch" aria-checked={share}
          className="w-full flex items-center gap-3 py-3 border-t border-b border-white/[0.08] text-left disabled:opacity-60"
          data-testid="share-streak-toggle">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-white">{t('Show my streak to friends')}</span>
            <span className="block text-xs text-text-dim mt-0.5">{t("Friends see your streak and today's mission. Off also hides your streak on the leaderboard.")}</span>
          </span>
          <span className={cn('w-11 h-6 shrink-0 rounded-full p-0.5 transition-colors', share ? 'bg-accent' : 'bg-white/[0.1]')}>
            <span className={cn('block w-5 h-5 rounded-full bg-white transition-transform', share ? 'translate-x-5' : 'translate-x-0')} />
          </span>
        </button>
      </section>

      {/* Friend sheet */}
      {sheet && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-end justify-center" role="dialog" aria-modal="true"
          aria-label={nameOf(sheet)} onClick={() => setSheet(null)}>
          <div className="w-full max-w-md bg-surface border-t border-white/[0.08] rounded-t-xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 pb-3">
              <Avatar src={cards[sheet]?.photoURL} name={nameOf(sheet)} size={40} />
              <p className="text-base font-semibold text-white truncate">{nameOf(sheet)}</p>
            </div>
            {!paired(sheet) && (
              <button onClick={() => {
                const uid = sheet; setSheet(null); haptic('medium');
                void run(uid, () => inviteFriendStreak(uid), t('Friend streak invite sent to {name}', { name: nameOf(uid) }));
              }} className="w-full h-12 flex items-center gap-3 border-t border-white/[0.08] text-sm font-semibold text-white">
                <Flame size={16} className="text-accent" aria-hidden="true" />{t('Start a friend streak')}
              </button>
            )}
            <button onClick={() => { const uid = sheet; setSheet(null); unfollow(uid, nameOf(uid)); }}
              className="w-full h-12 flex items-center gap-3 border-t border-white/[0.08] text-sm font-semibold text-white"
              data-testid="friend-unfollow">
              <UserMinus size={16} className="text-text-dim" aria-hidden="true" />{t('Unfollow {name}', { name: nameOf(sheet) })}
            </button>
            <button onClick={() => setSheet(null)} className="w-full h-12 border-t border-white/[0.08] text-sm font-semibold text-text-dim">
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
