// Grand Screen 4 (owner spec, 2026-12-13): the weekly league surge.
// The league table slides in with 5 rows around the user. The XP the server just
// paid (the Grand Chest plus the Trifecta bonus) lands at once; the user's row
// lifts off the list with a shadow, slides up past the people it overtook and
// locks into its new rank, with a chime if it crosses into the promotion zone.
// Real league data only (league_status + league_groups, read like the League page).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { t } from '../../../i18n/i18n';
import { haptic } from '../../../lib/haptics';
import { safeUnsubscribe } from '../../../lib/firestore';
import { PROMOTE_COUNT, leagueWeekKey, rankRows, type LeagueRow } from '../../../lib/leagueUtils';
import { watchLeagueGroup, watchLeagueStatus } from '../../../services/leagueService';
import { AnimatedNumber } from '../../AnimatedNumber';
import { sfx } from '../winSfx';

// avoid-ai-design-ignore: M1 M4 (the lifted, climbing row is the owner's brief)

const LIME = '#CCFF00';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.6)';
const HAIR = 'rgba(255,255,255,0.08)';
const WINDOW = 5;
/** How long to wait for the league to show the XP the server just paid. */
const SETTLE_MS = 5000;
const CLIMB_AT = 900;

interface Shown { uid: string; name: string; points: number; me: boolean; rank: number }

/** gain = chest + bonus, both as the server paid them (claimTrifecta). */
export const LeagueSurge: React.FC<{ uid: string; gain: number; chest?: number; bonus?: number; still: boolean }> = ({ uid, gain, chest = 0, bonus = 0, still }) => {
  const [groupId, setGroupId] = useState<string | null | undefined>(undefined);
  const [rows, setRows] = useState<LeagueRow[] | null>(null);
  const [settled, setSettled] = useState<LeagueRow[] | null>(null);
  const first = useRef<number | null>(null);

  useEffect(() => {
    const unsub = watchLeagueStatus(uid, (s) => {
      const week = leagueWeekKey(Date.now());
      setGroupId(s && s.week === week && s.groupId ? s.groupId : null);
    }, () => setGroupId(null));
    return () => safeUnsubscribe(unsub);
  }, [uid]);
  useEffect(() => {
    if (!groupId) return;
    const unsub = watchLeagueGroup(groupId, setRows, () => setRows([]));
    return () => safeUnsubscribe(unsub);
  }, [groupId]);

  // The league is updated by the server a moment after the XP: wait for the
  // user's points to move (or for SETTLE_MS), then play the climb on that table.
  useEffect(() => {
    if (!rows || settled) return;
    const mine = rows.find((r) => r.uid === uid)?.points ?? 0;
    if (first.current === null) first.current = mine;
    if (mine > (first.current ?? 0)) { setSettled(rows); return; }
    const id = window.setTimeout(() => setSettled(rows), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [rows, settled, uid]);

  const table = useMemo(() => {
    if (!settled) return null;
    const after = rankRows(settled).filter((r) => r.active);
    const meAfter = after.find((r) => r.uid === uid);
    if (!meAfter) return null;
    const beforePoints = Math.max(0, meAfter.points - gain);
    const before = rankRows(settled.map((r) => (r.uid === uid ? { ...r, points: beforePoints } : r))).filter((r) => r.active || r.uid === uid);
    const beforeRank = before.find((r) => r.uid === uid)?.rank || after.length + 1;
    const afterRank = meAfter.rank;
    // 5 rows: one above the new rank, the user, and the people they passed
    const lo = Math.max(0, Math.min(afterRank - 2, after.length - WINDOW));
    const ids = after.slice(lo, lo + WINDOW).map((r) => r.uid);
    const afterRows: Shown[] = after.filter((r) => ids.includes(r.uid))
      .map((r) => ({ uid: r.uid, name: r.name, points: r.points, me: r.uid === uid, rank: r.rank }));
    // before: everyone the user passed sat one place higher, the user at its old
    // rank (at the bottom of the five when it came from further down)
    const beforeRows: Shown[] = afterRows
      .map((r) => (r.me ? { ...r, points: beforePoints, rank: beforeRank }
        : r.rank > afterRank && r.rank <= beforeRank ? { ...r, rank: r.rank - 1 } : r))
      .sort((a, b) => a.rank - b.rank);
    return { beforeRows, afterRows, beforeRank, afterRank };
  }, [settled, uid, gain]);

  const [climbed, setClimbed] = useState(still);
  useEffect(() => {
    if (!table || still) return;
    const id = window.setTimeout(() => {
      setClimbed(true);
      void haptic('medium');
      sfx.fill();
      if (table.beforeRank > PROMOTE_COUNT && table.afterRank <= PROMOTE_COUNT) {
        window.setTimeout(() => { sfx.chime(); void haptic('success'); }, 700);
      }
    }, CLIMB_AT);
    return () => window.clearTimeout(id);
  }, [table, still]);

  const list = table ? (climbed ? table.afterRows : table.beforeRows) : [];
  const loading = groupId === undefined || (groupId !== null && !settled);

  return (
    <div className="flex w-full flex-1 min-h-0 flex-col justify-center" data-testid="grand-league">
      <motion.p initial={still ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
        className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: DIM }}>{t('Weekly League')}</motion.p>
      <motion.h2 initial={still ? false : { opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 17 }}
        className="mt-1 font-display text-4xl font-extrabold leading-none tabular-nums" style={{ color: LIME }}>
        {t('+{n} XP', { n: gain })}
      </motion.h2>
      <p className="mt-2 text-sm" style={{ color: WHITE }}>
        {0 < chest && 0 < bonus
          ? t('Grand Chest +{a} · Trifecta Bonus +{b} land in your weekly total.', { a: chest, b: bonus })
          : t('Trifecta Bonus lands in your weekly total.')}
      </p>

      {loading && <p className="mt-8 text-sm" style={{ color: DIM }}>{t('Loading your league…')}</p>}
      {!loading && !table && (
        <p className="mt-8 text-sm" style={{ color: DIM }}>{t('Your league opens as soon as the server counts this XP.')}</p>
      )}
      {table && (
        <motion.ol className="relative mt-6" initial={still ? false : { x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
          {list.map((r, i) => {
            const rank = r.rank;
            const next = list[i + 1];
            const promoteLine = rank <= PROMOTE_COUNT && !!next && next.rank > PROMOTE_COUNT;
            return (
              <motion.li key={r.uid} layout={!still} transition={{ type: 'spring', stiffness: 170, damping: 22, mass: 1.1 }}
                className="relative" style={{ zIndex: r.me ? 2 : 1 }}>
                <motion.div className="flex h-14 items-center gap-3 rounded-[10px] px-3"
                  animate={r.me && climbed && !still ? { scale: [1, 1.05, 1.05, 1], boxShadow: ['0 0 0 rgba(0,0,0,0)', '0 12px 28px rgba(0,0,0,0.7)', '0 12px 28px rgba(0,0,0,0.7)', '0 0 0 rgba(0,0,0,0)'] } : { scale: 1 }}
                  transition={{ duration: 1.3, times: [0, 0.2, 0.75, 1] }}
                  style={{ background: r.me ? '#12161B' : 'transparent', border: r.me ? `1px solid ${LIME}` : undefined }}>
                  <span className="w-7 text-right text-sm font-bold tabular-nums" style={{ color: rank <= PROMOTE_COUNT ? LIME : DIM }}>{rank}</span>
                  <span className="min-w-0 flex-1 truncate text-base" style={{ color: r.me ? LIME : WHITE, fontWeight: r.me ? 800 : 500 }}>
                    {r.me ? t('You') : r.name}
                  </span>
                  <span className="text-sm font-bold tabular-nums" style={{ color: r.me ? WHITE : DIM }}>
                    {r.me && !still ? <AnimatedNumber value={r.points} duration={700} fromZero={false} /> : r.points.toLocaleString()} XP
                  </span>
                </motion.div>
                {!r.me && <div className="mx-3 h-px" style={{ background: HAIR }} />}
                {promoteLine && (
                  <div className="flex items-center gap-2 py-1" data-testid="grand-promotion-line">
                    <span className="text-[12px] font-bold uppercase tracking-[0.12em]" style={{ color: LIME }}>{t('▲ PROMOTION ZONE')}</span>
                    <span className="h-px flex-1" style={{ background: LIME, opacity: 0.5 }} />
                  </div>
                )}
              </motion.li>
            );
          })}
        </motion.ol>
      )}
      {table && climbed && table.afterRank < table.beforeRank && (
        <motion.p initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: still ? 0 : 0.9 }}
          className="mt-4 text-sm font-bold" style={{ color: WHITE }}>
          {t('Up {n} places to #{rank}!', { n: table.beforeRank - table.afterRank, rank: table.afterRank })}
        </motion.p>
      )}
    </div>
  );
};
