/**
 * Weekly league: your division, days left, and your group's standings.
 *
 *   Hero anchor   the division name, large, in its colour, with rank and days left
 *   Primary action last week's result (shown once) with one "Got it" button;
 *                 with no group yet, one "Earn XP" button instead
 *   Data rows     flat ranking rows on hairlines; the promotion and demotion
 *                 zones are marked by a coloured hairline and a small label
 *
 * Everything here is read-only: league data is written by the server alone.
 */
import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, Minus, Trophy } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { safeUnsubscribe } from '../lib/firestore';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';
import {
  APEX_SECOND, DIVISION_COLOR, DIVISION_NAME, Division, GROUP_SIZE, LeagueRow,
  daysLeft, leagueWeekKey, rankRows, zoneFor,
} from '../lib/leagueUtils';
import {
  LeagueResult, LeagueStatus, markResultSeen, resultSeen, watchLeagueGroup, watchLeagueStatus,
} from '../services/leagueService';
import { t, tDyn } from '../i18n/i18n';
import { maskBadWords } from '../lib/cleanWords';

const fmt = (n: number) => n.toLocaleString();
const divisionName = (d: Division) => tDyn(DIVISION_NAME[d]);

/** Last week's result, in words. */
const resultLine = (r: LeagueResult): string => {
  const to = divisionName(r.newDivision);
  if (r.outcome === 'promoted') return t('You were promoted to {division}!', { division: to });
  if (r.outcome === 'demoted') return t('You dropped to {division}. Win it back this week.', { division: to });
  if (r.outcome === 'inactive') return t('No league points last week. You stay in {division}.', { division: to });
  return t('You held your place in {division}.', { division: to });
};

const ResultBanner: React.FC<{ result: LeagueResult; onDismiss: () => void }> = ({ result, onDismiss }) => {
  const Icon = result.outcome === 'promoted' ? ArrowUp : result.outcome === 'demoted' ? ArrowDown : Minus;
  const color = result.outcome === 'promoted' ? DIVISION_COLOR[result.newDivision]
    : result.outcome === 'demoted' ? 'var(--accent-2, #FF3366)' : 'var(--text-dim, #8B95A8)';
  return (
    <section className="bg-surface-2 rounded-xl px-4 py-4 mb-6" aria-live="polite">
      <p className="text-eyebrow text-text-dim">{t('Last week')}</p>
      <div className="flex items-start gap-3 mt-2">
        <Icon size={20} style={{ color }} className="shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-base font-semibold text-white leading-snug">{resultLine(result)}</p>
          {result.rank > 0 && (
            <p className="num text-xs text-text-dim mt-1 tabular-nums">
              {t('Finished #{rank} of {n} with {points} XP in {division}', {
                rank: result.rank, n: result.groupSize, points: fmt(result.points), division: divisionName(result.division),
              })}
            </p>
          )}
        </div>
      </div>
      <button onClick={onDismiss} className="mt-4 w-full h-12 rounded-full bg-accent text-bg text-sm font-semibold active:scale-[0.98] transition-transform">
        {t('Got it')}
      </button>
    </section>
  );
};

const ZoneLabel: React.FC<{ kind: 'promote' | 'demote' | 'idle' }> = ({ kind }) => {
  const color = kind === 'promote' ? 'var(--accent, #CCFF00)' : kind === 'demote' ? 'var(--accent-2, #FF3366)' : 'rgba(255,255,255,0.08)';
  const label = kind === 'promote' ? t('Promotion zone') : kind === 'demote' ? t('Demotion zone') : t('No points yet');
  return (
    <div className="flex items-center gap-2 pt-3 pb-1" role="separator" aria-label={label}>
      <span className={cn('text-[11px] font-semibold uppercase tracking-wider shrink-0', kind === 'idle' && 'text-text-dim')}
        style={kind === 'idle' ? undefined : { color }}>
        {label}
      </span>
      <span className="h-px flex-1" style={{ background: color, opacity: kind === 'idle' ? 1 : 0.5 }} />
    </div>
  );
};

export const League: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const uid = user?.uid;
  const [status, setStatus] = useState<LeagueStatus | null | undefined>(undefined);
  const [rows, setRows] = useState<LeagueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [showResult, setShowResult] = useState(false);

  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(id); }, []);

  // Subscribe only once signed in (a listener opened before auth is restored is
  // refused and never recovers).
  useEffect(() => {
    if (!uid) return;
    setError(null);
    const unsub = watchLeagueStatus(uid, setStatus, () => setError(t("Couldn't load your league.")));
    return () => safeUnsubscribe(unsub);
  }, [uid, retry]);

  const week = leagueWeekKey(now);
  const inThisWeek = !!status && status.week === week && !!status.groupId;
  const groupId = inThisWeek ? status!.groupId : null;

  useEffect(() => {
    if (!groupId) { setRows(null); return; }
    const unsub = watchLeagueGroup(groupId, setRows, () => setError(t("Couldn't load the standings.")));
    return () => safeUnsubscribe(unsub);
  }, [groupId, retry]);

  // Last week's result: shown once. Marked seen the moment it is shown, and
  // stays on screen until dismissed.
  const result = status?.lastResult || null;
  useEffect(() => {
    if (!uid || !result) return;
    if (!resultSeen(uid, result.week)) {
      setShowResult(true);
      markResultSeen(uid, result.week);
    }
  }, [uid, result?.week]); // eslint-disable-line react-hooks/exhaustive-deps

  const ranked = useMemo(() => (rows ? rankRows(rows) : []), [rows]);
  const active = ranked.filter((r) => r.active);
  const idle = ranked.filter((r) => !r.active);
  const me = ranked.find((r) => r.uid === uid);
  const division: Division = status?.division || 'bronze';
  const left = daysLeft(now, week);

  const back = (
    <button onClick={() => navigate('/community')} className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-text-dim hover:text-white" aria-label={t('Back')}>
      <ChevronLeft size={20} />
    </button>
  );

  if (error) {
    return (
      <div className="pb-28 pt-4 px-4 bg-bg min-h-screen">
        <header className="pt-2 mb-6">{back}</header>
        <div className="py-10 text-center space-y-3">
          <p className="text-sm text-text-dim">{error}</p>
          <button onClick={() => setRetry((n) => n + 1)} className="h-12 px-6 rounded-full text-sm font-semibold text-accent">{t('Try again')}</button>
        </div>
      </div>
    );
  }

  if (status === undefined || (inThisWeek && rows === null)) {
    return (
      <div className="pb-28 pt-4 px-4 bg-bg min-h-screen" aria-label={t('Loading league')}>
        <header className="pt-2 mb-6">{back}</header>
        <div className="h-12 w-40 rounded-lg shimmer mb-8" />
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-14 border-b border-white/[0.08] shimmer opacity-40" />)}
      </div>
    );
  }

  return (
    <div className="pb-28 pt-4 px-4 bg-bg min-h-screen overflow-x-hidden">
      <header className="flex items-center gap-2 pt-2 mb-6">
        {back}
        <p className="text-eyebrow text-accent">{t('Weekly league')}</p>
      </header>

      {/* Hero: the division */}
      <section className="mb-8">
        <div className="flex items-center gap-3">
          <Trophy size={28} style={{ color: DIVISION_COLOR[division] }} aria-hidden="true" />
          <h1 className="font-display text-4xl font-bold tracking-tight leading-none"
            style={{ color: DIVISION_COLOR[division] }}>
            {t('{division} League', { division: divisionName(division) })}
          </h1>
        </div>
        {division === 'apex' && <div className="h-0.5 w-16 mt-3 rounded-full" style={{ background: APEX_SECOND }} aria-hidden="true" />}
        <p className="num text-sm text-text-dim mt-3 tabular-nums">
          {left === 1 ? t('1 day left') : t('{n} days left', { n: left })}
          {me?.active && <> · {t('#{rank} of {n}', { rank: me.rank, n: active.length })}</>}
        </p>
      </section>

      {showResult && result && (
        <ResultBanner result={result} onDismiss={() => setShowResult(false)} />
      )}

      {!inThisWeek ? (
        <section className="py-6 text-center space-y-3">
          <p className="text-base font-semibold text-white">{t('Earn XP this week to join a league')}</p>
          <p className="text-sm text-text-dim">
            {t('You will race up to {n} people in {division}. The top 7 move up on Monday.', { n: GROUP_SIZE, division: divisionName(division) })}
          </p>
          <button onClick={() => navigate('/')} className="mt-2 w-full h-12 rounded-full bg-accent text-bg text-sm font-semibold active:scale-[0.98] transition-transform">
            {t('Earn XP')}
          </button>
        </section>
      ) : (
        <section aria-label={t('Standings')}>
          {active.map((r, i) => {
            const zone = zoneFor(r.rank, active.length);
            const prevZone = i > 0 ? zoneFor(active[i - 1].rank, active.length) : null;
            const isMe = r.uid === uid;
            return (
              <Fragment key={r.uid}>
                {i === 0 && zone === 'promote' && <ZoneLabel kind="promote" />}
                {zone === 'demote' && prevZone !== 'demote' && <ZoneLabel kind="demote" />}
                {prevZone === 'promote' && zone !== 'promote' && (
                  <div className="h-px" style={{ background: 'var(--accent, #CCFF00)', opacity: 0.5 }} aria-hidden="true" />
                )}
                <div className={cn('flex items-center gap-3 h-14 px-2 -mx-2 border-b border-white/[0.08]', isMe && 'bg-accent/[0.08] rounded-lg')}
                  aria-current={isMe ? 'true' : undefined}>
                  <span className={cn('num w-7 text-right text-sm font-bold tabular-nums', zone === 'promote' ? 'text-accent' : zone === 'demote' ? 'text-accent-2' : 'text-text-dim')}>
                    {r.rank}
                  </span>
                  <Avatar src={r.photoURL} name={r.name} size={32} />
                  <span className={cn('flex-1 min-w-0 truncate text-sm', isMe ? 'font-semibold text-accent' : 'text-white')}>
                    {isMe ? t('You') : maskBadWords(r.name)}
                  </span>
                  <span className="num text-sm font-semibold text-white tabular-nums">{fmt(r.points)}</span>
                  <span className="text-xs text-text-dim w-6">{t('XP')}</span>
                </div>
              </Fragment>
            );
          })}
          {idle.length > 0 && (
            <>
              <ZoneLabel kind="idle" />
              {idle.map((r) => (
                <div key={r.uid} className="flex items-center gap-3 h-12 px-2 -mx-2 border-b border-white/[0.08] opacity-60">
                  <span className="w-7" />
                  <Avatar src={r.photoURL} name={r.name} size={28} />
                  <span className="flex-1 min-w-0 truncate text-sm text-text-dim">{r.uid === uid ? t('You') : maskBadWords(r.name)}</span>
                </div>
              ))}
            </>
          )}
          <p className="text-xs text-text-dim mt-6 leading-relaxed">
            {t('Top 7 move up a division on Monday. In groups of 10 or more, the bottom 5 move down.')}
          </p>
        </section>
      )}
    </div>
  );
};
