/**
 * Kudos and friend quests on the Community page, under Friend streaks.
 * Built on the friend streak pair: a friend is the other member of an ACTIVE
 * pair (no second friend system).
 *
 * Layout (CLAUDE.md s1/s3/s4):
 *   Hero anchor: none of its own; the page header stays the anchor. This is an
 *   editorial data section: flat full-width rows split by 1px hairlines, no cards.
 *   Primary action per row: Start quest / Claim on a quest row; Kudos on a
 *   friend's workout row. Chunky 44px+ controls, tabular numbers.
 *   Data rows: Friend quests (two-tone shared progress track), Friends' workouts
 *   (kudos), Kudos on your workouts (who gave).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Loader2, Target, ThumbsUp, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import { haptic } from '../lib/haptics';
import { useToast } from '../hooks/useToast';
import { useBackHandler } from '../lib/backButton';
import { safeUnsubscribe } from '../lib/firestore';
import { t } from '../i18n/i18n';
import {
  FRIEND_QUEST_XP, QUEST_GOAL_PRESETS, QuestMetric, questClaimOpen, questDaysLeft, questWeekKey,
} from '../lib/friendQuestUtils';
import {
  FriendPair, FriendQuest, Kudos, claimFriendQuest, friendSocialErrorMessage, giveKudos,
  publishQuestProgress, startFriendQuest, undoKudos, watchFriendPairs, watchKudos, watchMyQuests,
} from '../services/friendSocialService';

const HAIRLINE = 'border-t border-white/[0.08]';

const metricLine = (metric: QuestMetric, total: number, goal: number) =>
  metric === 'workouts'
    ? t('{n}/{goal} workouts together', { n: total, goal })
    : t('{n}/{goal} minutes together', { n: total, goal });

const whenLabel = (at: number): string => {
  const d = new Date(at);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('Today');
  if (d.toDateString() === y.toDateString()) return t('Yesterday');
  return d.toLocaleDateString();
};

// ── Kudos ────────────────────────────────────────────────────────────────────
const useKudos = (workoutId: string): Kudos[] | null => {
  const [k, setK] = useState<Kudos[] | null>(null);
  useEffect(() => {
    const un = watchKudos(workoutId, setK, () => setK([]));
    return () => safeUnsubscribe(un);
  }, [workoutId]);
  return k;
};

const KudosButton: React.FC<{ workoutId: string; me: string; name: string }> = ({ workoutId, me, name }) => {
  const kudos = useKudos(workoutId);
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [pop, setPop] = useState(0);
  const given = !!kudos?.some((k) => k.uid === me);
  const count = kudos?.length ?? 0;

  const toggle = async () => {
    // One write in flight at a time: a double tap gives one kudos, not a give + undo race.
    if (busy || kudos === null) return;
    setBusy(true);
    try {
      if (given) {
        haptic('light');
        await undoKudos(workoutId, me);
      } else {
        haptic('success');
        setPop((n) => n + 1);
        await giveKudos(workoutId, me);
      }
    } catch (e) {
      showToast(friendSocialErrorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      onClick={toggle}
      disabled={busy || kudos === null}
      data-testid={`kudos-${workoutId}`}
      data-given={given ? '1' : '0'}
      aria-pressed={given}
      aria-label={given ? t('Undo kudos for {name}', { name }) : t('Give {name} kudos', { name })}
      className={cn(
        'relative h-11 min-w-[64px] px-3 rounded-full flex items-center justify-center gap-1.5 text-sm font-semibold transition-colors active:scale-95',
        given ? 'bg-accent text-bg' : 'border border-accent/60 text-accent',
      )}
    >
      <motion.span
        key={pop}
        initial={pop ? { scale: 1 } : false}
        animate={pop ? { scale: [1, 1.45, 1], rotate: [0, -14, 0] } : undefined}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="flex"
      >
        <ThumbsUp size={16} className={given ? 'fill-bg' : ''} aria-hidden="true" />
      </motion.span>
      <span className="num tabular-nums" data-testid={`kudos-count-${workoutId}`}>{count}</span>
      <AnimatePresence>
        {pop > 0 && given && (
          <motion.span
            key={`plus-${pop}`}
            initial={{ opacity: 1, y: 0 }}
            animate={{ opacity: 0, y: -22 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
            className="pointer-events-none absolute -top-1 right-2 text-xs font-bold text-accent"
            aria-hidden="true"
          >
            +1
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
};

/** One of MY workouts: who gave kudos (the owner sees the names). */
const MyWorkoutKudosRow: React.FC<{ w: { id: string; type: string; minutes: number; at: number }; names: Record<string, string> }> = ({ w, names }) => {
  const kudos = useKudos(w.id);
  const givers = (kudos || []).map((k) => names[k.uid] || t('Athlete'));
  return (
    <div className={cn('flex items-center gap-3 py-3', HAIRLINE)} data-testid={`my-kudos-${w.id}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-white truncate">{w.type}</p>
        <p className={cn('text-xs mt-0.5 truncate', givers.length ? 'text-accent' : 'text-text-dim')} data-testid={`my-kudos-from-${w.id}`}>
          {givers.length ? t('Kudos from {names}', { names: givers.join(', ') }) : t('No kudos yet')}
        </p>
      </div>
      <span className="flex items-center gap-1 text-white" aria-label={t('{n} kudos', { n: givers.length })}>
        <ThumbsUp size={16} className={givers.length ? 'text-accent' : 'text-text-dim'} aria-hidden="true" />
        <span className="num font-display text-xl font-bold tabular-nums leading-none">{givers.length}</span>
      </span>
    </div>
  );
};

// ── Quest sheet ──────────────────────────────────────────────────────────────
const QuestSheet: React.FC<{
  pair: FriendPair | null;
  busy: boolean;
  onClose: () => void;
  onStart: (metric: QuestMetric, goal: number) => void;
}> = ({ pair, busy, onClose, onStart }) => {
  const [metric, setMetric] = useState<QuestMetric>('workouts');
  const [goal, setGoal] = useState<number>(QUEST_GOAL_PRESETS.workouts[1]);
  useBackHandler(!!pair, () => { if (!busy) onClose(); return true; });
  useEffect(() => { setGoal(QUEST_GOAL_PRESETS[metric][1]); }, [metric]);
  if (!pair) return null;
  return (
    <div className="fixed inset-0 z-[140] flex items-end justify-center" role="dialog" aria-label={t('Start a friend quest')}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 bg-black/80" onClick={() => { if (!busy) onClose(); }} />
      <motion.div
        initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        className="relative w-full max-w-lg bg-surface rounded-t-[12px] px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+24px)]"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[14px] font-semibold text-accent">{t('Friend quest')}</p>
            <h3 className="font-display text-2xl font-bold text-white mt-1">{t('You and {name} this week', { name: pair.partnerName })}</h3>
          </div>
          <button onClick={onClose} disabled={busy} className="w-11 h-11 -mr-2 flex items-center justify-center text-text-dim" aria-label={t('Close')}>
            <X size={18} />
          </button>
        </div>
        <p className="text-[13px] text-text-dim mt-2">
          {t('One shared goal. Every workout either of you logs counts. Hit it together and you both get +{xp} Energy.', { xp: FRIEND_QUEST_XP })}
        </p>

        <p className="text-[14px] font-semibold text-white mt-6">{t('Goal')}</p>
        <div className="flex gap-2 mt-2" role="radiogroup" aria-label={t('Goal')}>
          {(['workouts', 'minutes'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={metric === m} onClick={() => setMetric(m)}
              className={cn('flex-1 h-12 rounded-[10px] text-sm font-semibold border',
                metric === m ? 'bg-accent text-bg border-accent' : 'border-white/[0.12] text-text-dim')}>
              {m === 'workouts' ? t('Workouts') : t('Minutes')}
            </button>
          ))}
        </div>
        <div className="flex gap-2 mt-2" role="radiogroup" aria-label={t('Target')}>
          {QUEST_GOAL_PRESETS[metric].map((g) => (
            <button key={g} role="radio" aria-checked={goal === g} onClick={() => setGoal(g)} data-testid={`quest-goal-${g}`}
              className={cn('flex-1 h-12 rounded-[10px] num tabular-nums text-lg font-bold border',
                goal === g ? 'border-accent text-accent' : 'border-white/[0.12] text-white')}>
              {g}
            </button>
          ))}
        </div>
        <button
          onClick={() => onStart(metric, goal)}
          disabled={busy}
          data-testid="quest-start"
          className="w-full h-[52px] mt-6 rounded-full bg-accent text-bg text-base font-bold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          {metric === 'workouts'
            ? t('Start: {n} workouts together', { n: goal })
            : t('Start: {n} minutes together', { n: goal })}
        </button>
      </motion.div>
    </div>
  );
};

// ── Quest row ────────────────────────────────────────────────────────────────
const QuestRow: React.FC<{
  me: string; pair: FriendPair; quest: FriendQuest | undefined; now: number;
  busy: boolean; onStart: () => void; onClaim: (q: FriendQuest) => void;
}> = ({ me, pair, quest, now, busy, onStart, onClaim }) => {
  if (!quest) {
    return (
      <div className={cn('flex items-center gap-3 py-3', HAIRLINE)} data-testid={`quest-row-${pair.partnerUid}`}>
        <Avatar src={pair.partnerPhoto} name={pair.partnerName} size={36} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white truncate">{pair.partnerName}</p>
          <p className="text-xs text-text-dim mt-0.5">{t('No quest this week')}</p>
        </div>
        <button onClick={onStart} data-testid={`quest-new-${pair.partnerUid}`}
          className="h-11 px-4 rounded-full border border-accent/60 text-accent text-sm font-semibold flex items-center gap-1.5">
          <Target size={14} aria-hidden="true" /> {t('Start quest')}
        </button>
      </div>
    );
  }
  const mine = quest.progress[me] || 0;
  const theirs = quest.progress[pair.partnerUid] || 0;
  const total = mine + theirs;
  const done = total >= quest.goal;
  const claimed = quest.claimed[me];
  const pct = (v: number) => `${Math.min(100, (v / Math.max(1, quest.goal)) * 100)}%`;
  const left = questDaysLeft(quest.weekKey, now);
  return (
    <div className={cn('py-3', HAIRLINE)} data-testid={`quest-row-${pair.partnerUid}`}>
      <div className="flex items-center gap-3">
        <Avatar src={pair.partnerPhoto} name={pair.partnerName} size={36} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white truncate">{t('You + {name}', { name: pair.partnerName })}</p>
          <p className={cn('text-xs mt-0.5', done ? 'text-accent' : 'text-text-dim')} data-testid={`quest-line-${pair.partnerUid}`}>
            {metricLine(quest.metric, total, quest.goal)}
            {!done && left > 0 ? ` · ${t('{n} days left', { n: left })}` : ''}
          </p>
        </div>
        {done && !claimed && (
          <button onClick={() => onClaim(quest)} disabled={busy} data-testid={`quest-claim-${pair.partnerUid}`}
            className="h-11 px-4 rounded-full bg-accent text-bg text-sm font-bold flex items-center gap-1.5 disabled:opacity-60">
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t('Claim +{xp}', { xp: FRIEND_QUEST_XP })}
          </button>
        )}
        {claimed && (
          <span className="num text-sm font-bold text-accent tabular-nums" data-testid={`quest-claimed-${pair.partnerUid}`}>
            {t('+{xp} claimed', { xp: FRIEND_QUEST_XP })}
          </span>
        )}
      </div>
      {/* Shared track: my part solid, my friend's part after it at half strength. */}
      <div className="mt-3 h-2 rounded-full bg-white/[0.08] overflow-hidden flex" role="progressbar"
        aria-valuemin={0} aria-valuemax={quest.goal} aria-valuenow={Math.min(total, quest.goal)}
        aria-label={metricLine(quest.metric, total, quest.goal)}>
        <motion.div className="h-full bg-accent" initial={false} animate={{ width: pct(mine) }} transition={{ duration: 0.3, ease: 'easeOut' }} />
        <motion.div className="h-full bg-accent/50" initial={false} animate={{ width: pct(Math.min(theirs, Math.max(0, quest.goal - mine))) }} transition={{ duration: 0.3, ease: 'easeOut' }} />
      </div>
      <div className="flex justify-between mt-1.5 text-xs text-text-dim">
        <span>{t('You')} <span className="num tabular-nums text-white">{mine}</span></span>
        <span>{pair.partnerName} <span className="num tabular-nums text-white">{theirs}</span></span>
      </div>
    </div>
  );
};

// ── Section ──────────────────────────────────────────────────────────────────
export const FriendSocialSection: React.FC<{ uid: string }> = ({ uid }) => {
  const { showToast } = useToast();
  const [pairs, setPairs] = useState<FriendPair[] | null>(null);
  const [quests, setQuests] = useState<FriendQuest[]>([]);
  const [sheetFor, setSheetFor] = useState<FriendPair | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const a = watchFriendPairs(uid, setPairs, () => setPairs([]));
    const b = watchMyQuests(uid, setQuests, () => setQuests([]));
    const onVis = () => { if (document.visibilityState === 'visible') setNow(Date.now()); };
    document.addEventListener('visibilitychange', onVis);
    return () => { safeUnsubscribe(a); safeUnsubscribe(b); document.removeEventListener('visibilitychange', onVis); };
  }, [uid]);

  const week = questWeekKey(now);
  const pairIds = useMemo(() => new Set((pairs || []).map((p) => p.pairId)), [pairs]);
  // This week's quest per pair, or last week's finished one still waiting for my claim.
  const questFor = (pairId: string): FriendQuest | undefined => {
    const mine = quests.filter((q) => q.pairId === pairId);
    return mine.find((q) => q.weekKey === week) ||
      mine.find((q) => q.weekKey !== week && questClaimOpen(q.weekKey, now) && !q.claimed[uid] &&
        (q.progress[q.members[0]] || 0) + (q.progress[q.members[1]] || 0) >= q.goal);
  };

  // Report my own progress on this week's quests: once per quest per visit, and again when I come back.
  const published = useRef(new Set<string>());
  useEffect(() => {
    for (const q of quests) {
      if (q.weekKey !== week || !pairIds.has(q.pairId)) continue;
      const key = `${q.id}@${now}`;
      if (published.current.has(key)) continue;
      published.current.add(key);
      void publishQuestProgress(uid, q).catch(() => { /* display only; the reward recounts on the server */ });
    }
  }, [quests, week, now, uid, pairIds]);

  if (!pairs || pairs.length === 0) return null;

  const start = async (metric: QuestMetric, goal: number) => {
    if (!sheetFor || busy) return;
    const p = sheetFor;
    setBusy('start');
    try {
      await startFriendQuest(uid, p.partnerUid, metric, goal);
      haptic('success');
      setSheetFor(null);
      showToast(t('Quest started with {name}', { name: p.partnerName }), 'success');
    } catch (e) {
      showToast(friendSocialErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const claim = async (q: FriendQuest) => {
    if (busy) return;
    setBusy(q.id);
    try {
      const r = await claimFriendQuest(q.id);
      if (r.awarded > 0) {
        haptic('success');
        showToast(t('Quest complete! +{xp} Energy', { xp: r.awarded }), 'success');
      } else if (r.notDone) {
        showToast(t('Not there yet: {n}/{goal} counted', { n: r.total, goal: r.goal }), 'error');
      }
    } catch (e) {
      showToast(friendSocialErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const names: Record<string, string> = Object.fromEntries(pairs.map((p) => [p.partnerUid, p.partnerName]));
  const friendWorkouts = pairs
    .flatMap((p) => p.partnerWorkouts.map((w) => ({ w, p })))
    .sort((a, b) => b.w.at - a.w.at)
    .slice(0, 6);
  const myWorkouts = [...new Map(pairs.flatMap((p) => p.myWorkouts).map((w) => [w.id, w])).values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
  const header = (label: string) => (
    <h2 className="text-[14px] font-semibold text-white pb-2">{label}</h2>
  );

  return (
    <section className="px-4 mb-5 space-y-6" aria-label={t('Friend quests')} data-testid="friend-social">
      <div>
        {header(t('Friend quests'))}
        {pairs.map((p) => (
          <QuestRow key={p.pairId} me={uid} pair={p} quest={questFor(p.pairId)} now={now}
            busy={busy !== null} onStart={() => setSheetFor(p)} onClaim={claim} />
        ))}
        <div className={HAIRLINE} />
      </div>

      <div>
        {header(t("Friends' workouts"))}
        {friendWorkouts.length === 0 ? (
          <p className={cn('py-3 text-[13px] text-text-dim', HAIRLINE)}>{t('When a friend finishes a workout it shows here, ready for your kudos.')}</p>
        ) : friendWorkouts.map(({ w, p }) => (
          <div key={w.id} className={cn('flex items-center gap-3 py-3', HAIRLINE)}>
            <Avatar src={p.partnerPhoto} name={p.partnerName} size={36} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">{p.partnerName}</p>
              <p className="text-xs text-text-dim mt-0.5 truncate">
                {w.type} · <span className="num tabular-nums">{t('{n} min', { n: w.minutes })}</span> · {whenLabel(w.at)}
              </p>
            </div>
            <KudosButton workoutId={w.id} me={uid} name={p.partnerName} />
          </div>
        ))}
        <div className={HAIRLINE} />
      </div>

      {myWorkouts.length > 0 && (
        <div>
          {header(t('Kudos on your workouts'))}
          {myWorkouts.map((w) => <MyWorkoutKudosRow key={w.id} w={w} names={names} />)}
          <div className={HAIRLINE} />
        </div>
      )}

      <QuestSheet pair={sheetFor} busy={busy === 'start'} onClose={() => setSheetFor(null)} onStart={start} />
    </section>
  );
};
