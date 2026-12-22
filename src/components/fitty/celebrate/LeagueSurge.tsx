// Grand Screen 4 (owner spec, 2026-12-13): the weekly league surge.
// The league table slides in with 5 rows around the user. The XP the server just
// paid (the Grand Chest plus the Trifecta bonus) lands at once; the user's row
// lifts off the list with a shadow, slides up past the people it overtook and
// locks into its new rank, with a chime if it crosses into the promotion zone.
// Real league data only (league_status + league_groups, read like the League page).
// The rank beat (review 2026-12-13: "no visible promotion ceremony"), in three parts:
//   count   the user's Energy rolls up to the new weekly total (~0.8 s)
//   rise    the row lifts and glides up to its new rank (~0.9 s), the passed rows step down
//   settle  it locks in (~0.6 s) with the result in large type: "Up N places to #R!" when the
//           rank really improved, "Holding #R" when it did not. Mid-week nobody is promoted yet
//           (that is decided when the week ends), so the screen never says "Promoted": crossing
//           into the promotion zone gets the zone's ring and chime instead.
// CONTINUE waits for this beat to land (onLanded); a tap anywhere settles it at once.
// One unit on this screen (phone review, 2026-12-13: "+200 XP" beside "League XP is the
// Energy you earn" read as two currencies). The league counts the same points the chests
// just paid as Energy (functions/src/leagues.ts adds every xp_awards entry of the week, the
// trifecta one included), so the gain, the rows and the note all say Energy.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { physOut, popT, revealBeats, sfxOr, SPRING, springAt, STAGGER, safeStart } from './motionKit';
import { Odometer } from './Odometer';
import { t } from '../../../i18n/i18n';
import { haptic } from '../../../lib/haptics';
import { safeUnsubscribe } from '../../../lib/firestore';
import { PROMOTE_COUNT, leagueWeekKey, rankRows, type LeagueRow } from '../../../lib/leagueUtils';
import { watchLeagueGroup, watchLeagueStatus } from '../../../services/leagueService';
import { sfx } from '../winSfx';
import { TIER_ACCENT, tierForStreak } from '../fittyTier';
import { EnergyIcon } from '../EnergyOrb';
import { Gleam, IDLE_CYCLE_S, IDLE_PHASE_S } from './IdleFx';

// avoid-ai-design-ignore: M1 M4 (the lifted, climbing row is the owner's brief)

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.6)';
const HAIR = 'rgba(255,255,255,0.08)';
const WINDOW = 5;
/**
 * How long the screen waits for the league to show the Energy the server just paid, when it has
 * not seen it land already. Codex r8 (2026-12-14): "Loading your league…" within 300-500 ms. It
 * used to wait 5 s, and nearly always for nothing: the claim is paid seconds before this screen
 * shows, so the first table read here already held the Energy and never "moved". The finale now
 * watches the league from its first frame (useLeagueBoard), so the board is ready when the
 * screen opens; this is only the cap for a league that is slow to answer.
 */
const SETTLE_MS = 400;
/** The headline's "+N Energy" starts its count this long after the screen shows. */
const GAIN_AT = 100;
/**
 * The 2026-12-15 tightening (owner: CONTINUE usable by 2000 ms): each total counts in LEAGUE_COUNT_MS and is
 * held LEAGUE_HOLD_MS, still one at a time, so the whole climb has landed by LEAGUE_LANDED_MS (< 2000 ms).
 */
const LEAGUE_COUNT_MS = 450;
const LEAGUE_HOLD_MS = 80;
/** The rise: the row glides up past the rows it overtakes, and its rank number rolls down with it. */
const RISE_MS = 480;
/**
 * The user's row starts to count once the headline's "+N Energy" has counted (COUNT_MS) and been held
 * (COUNT_HOLD_MS): one total changes at a time (Codex r10; the two used to count together from 450 ms).
 */
const COUNT_AT = GAIN_AT + LEAGUE_COUNT_MS + LEAGUE_HOLD_MS;
/** The count has finished (COUNT_MS) and its final value has been held (COUNT_HOLD_MS, Codex r9): the row lifts and rises. */
const CLIMB_AT = COUNT_AT + LEAGUE_COUNT_MS + LEAGUE_HOLD_MS;
/** The rise (~0.9 s) is over: the row locks in and the result shows. */
const LOCK_AT = CLIMB_AT + RISE_MS;
/** fitty_launch.mp3 (the climb's whoosh, less the frame the row takes to move) and league_surge.mp3 peak this far into their files: each starts that much early (proof:sfxsync). */
const LAUNCH_HIT_MS = 20;
/** The row leaves its place about a frame after the climb is set (the reorder, then its glide): its tap waits for that. */
const CLIMB_TAP_MS = 25;
/** The lock squash shows a frame or two after it is started: its tap waits for it. */
const LOCK_TAP_MS = 30;
const SURGE_HIT_MS = 60;
/** The settle (~0.6 s) is over: the beat has landed. */
export const LEAGUE_LANDED_MS = LOCK_AT + 60;
/** The rise itself: a slow, damped glide (about 0.9 s to rest). */
const RISE = { type: 'tween', duration: RISE_MS / 1000, ease: [0.45, 0, 0.15, 1] } as const;
/** The overtaken rows step down one after another, each as the user's row passes it (bottom row first). */
const PASS = { type: 'tween', duration: 0.22, ease: [0.3, 0, 0.2, 1] } as const;

interface Shown { uid: string; name: string; points: number; me: boolean; rank: number }

/** The user's league table as it is read live: the group (undefined while asking, null for none), its rows, and the user's Energy on the first read (null until then). */
export interface LeagueBoard { groupId: string | null | undefined; rows: LeagueRow[] | null; base: number | null }

/**
 * Watches the user's league group (league_status + league_groups, read like the League page).
 * The Grand Finale starts it on its first frame, before the Trifecta is paid, so the league screen
 * has its board the moment it shows, and can tell that the Trifecta's Energy has been counted: the
 * user's Energy is up by at least what was paid since the first read (`base`). A smaller rise is
 * something else landing (the third mission's own Energy can reach the league after the finale opens).
 */
export const useLeagueBoard = (uid: string, off = false): LeagueBoard => {
  const [groupId, setGroupId] = useState<string | null | undefined>(undefined);
  const [rows, setRows] = useState<LeagueRow[] | null>(null);
  const [base, setBase] = useState<number | null>(null);
  const first = useRef<number | null>(null);
  useEffect(() => {
    if (off || !uid) return;
    const unsub = watchLeagueStatus(uid, (s) => {
      const week = leagueWeekKey(Date.now());
      setGroupId(s && s.week === week && s.groupId ? s.groupId : null);
    }, () => setGroupId(null));
    return () => safeUnsubscribe(unsub);
  }, [uid, off]);
  useEffect(() => {
    if (off || !groupId) return;
    const unsub = watchLeagueGroup(groupId, (next) => {
      const mine = next.find((r) => r.uid === uid)?.points ?? 0;
      if (first.current === null) { first.current = mine; setBase(mine); }
      setRows(next);
    }, () => setRows([]));
    return () => safeUnsubscribe(unsub);
  }, [groupId, uid, off]);
  return { groupId, rows, base };
};

/** gain = chest + bonus, both as the server paid them (claimTrifecta). `board`: the table the finale has been watching (without it the screen watches its own). */
export const LeagueSurge: React.FC<{ uid: string; streak: number; gain: number; chest?: number; bonus?: number; still: boolean; onLanded?: () => void; board?: LeagueBoard }> = ({ uid, streak, gain, chest = 0, bonus = 0, still, onLanded, board }) => {
  const { accent } = TIER_ACCENT[tierForStreak(streak)];
  // ruby is 3.47:1 on black: large text and shapes only, small text stays white
  const smallInk = tierForStreak(streak) === 'blaze' ? WHITE : accent;
  const own = useLeagueBoard(uid, !!board);
  const { groupId, rows, base } = board ?? own;
  // the Trifecta's Energy has been counted by the league: up by at least what was paid since the first read
  const moved = !!rows && base !== null && gain > 0 && (rows.find((r) => r.uid === uid)?.points ?? 0) - base >= gain;
  const [settled, setSettled] = useState<LeagueRow[] | null>(null);

  // The league is updated by the server a moment after the Energy is paid. Once it has been
  // seen to land (`moved`), the climb plays on that table at once; otherwise the screen gives
  // it SETTLE_MS more and plays on the table as it is.
  useEffect(() => {
    if (!rows || settled) return;
    if (moved) { setSettled(rows); return; }
    const id = window.setTimeout(() => setSettled(rows), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [rows, settled, moved]);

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
  const [counted, setCounted] = useState(still);
  const [locked, setLocked] = useState(still);
  const landed = useRef(onLanded);
  landed.current = onLanded;
  const rose = !!table && table.afterRank < table.beforeRank;
  const crossed = !!table && table.beforeRank > PROMOTE_COUNT && table.afterRank <= PROMOTE_COUNT;
  // the user's row: squashes (anticipation), bursts to 1.14x as it lifts, settles while it glides up
  const meBeat = useAnimationControls();
  const [lifted, setLifted] = useState(false);
  // the rank beat has landed and CONTINUE waits: the board stays alive (Codex r9: it sat frozen for 3 s)
  const [idle, setIdle] = useState(still);
  const loading = groupId === undefined || (groupId !== null && !settled);
  useEffect(() => {
    // nothing to play: a still screen (reduced motion, a skip) or no league table has landed as it appears
    if (still || (!loading && !table)) { setIdle(true); landed.current?.(); return; }
    if (!table) return;
    const ids: number[] = [];
    const at = (ms: number, run: () => void) => { ids.push(window.setTimeout(run, ms)); };
    // count: the Energy the server paid rolls into the weekly total
    at(COUNT_AT, () => { setCounted(true); sfx.fill(); void haptic('light'); });
    // rise: anticipation squash, then the row lifts and glides up (or, with no rank gained, just pulses in place)
    at(CLIMB_AT - 160, () => { if (rose) setLifted(true); void revealBeats(meBeat, { squash: 0.9, peak: rose ? 1.14 : 1.06 }); });
    at(CLIMB_AT, () => setClimbed(true));
    at(CLIMB_AT + CLIMB_TAP_MS, () => { void haptic('medium'); });
    // the row leaves its place: a soft whoosh under the climb
    if (rose) at(CLIMB_AT - LAUNCH_HIT_MS, () => sfxOr('launch', () => {}));
    if (crossed) at(LOCK_AT - SURGE_HIT_MS, () => sfxOr('leagueSurge', () => sfx.chime()));
    // settle: it locks in, the result pops; the promotion zone chimes when it was crossed
    at(LOCK_AT, () => {
      setLifted(false); setLocked(true);
      // (the promotion zone's surge started SURGE_HIT_MS ago, so its peak lands here)
      if (!crossed) { if (rose) sfx.chime(); else sfx.pop(2); }
      if (rose) void safeStart(meBeat, { scaleX: [1, 1.05, 1], scaleY: [1, 0.94, 1], transition: { duration: 0.3, ease: physOut } });
    });
    at(LOCK_AT + LOCK_TAP_MS, () => { void haptic(rose ? 'success' : 'light'); });
    at(LEAGUE_LANDED_MS, () => { setIdle(true); landed.current?.(); });
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [table, still, loading, crossed, rose, meBeat]);

  const list = table ? (climbed ? table.afterRows : table.beforeRows) : [];
  const beforeMine = table?.beforeRows.find((x) => x.me)?.points ?? 0;
  const afterMine = table?.afterRows.find((x) => x.me)?.points ?? 0;

  return (
    <div className="flex w-full flex-1 min-h-0 flex-col justify-center" data-testid="grand-league">
      <motion.p initial={still ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={SPRING}
        className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: DIM }}>{t('Weekly League')}</motion.p>
      <motion.h2 initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={springAt(STAGGER)}
        className="mt-1 font-display text-4xl font-extrabold leading-none tabular-nums" style={{ color: accent }}>
        <Gleam on={idle} color={accent} phase={IDLE_PHASE_S}>
          {still ? t('+{n} Energy', { n: gain }) : <><Odometer value={gain} prefix="+" delay={GAIN_AT / 1000} duration={LEAGUE_COUNT_MS} pop={false} total="league:gain" /> {t('Energy')}</>}
        </Gleam>
      </motion.h2>
      <p className="mt-2 text-sm" style={{ color: WHITE }}>
        {0 < chest && 0 < bonus
          ? t('Grand Chest +{a} · Trifecta Bonus +{b} land in your weekly total.', { a: chest, b: bonus })
          : t('Trifecta Bonus lands in your weekly total.')}
      </p>
      {/* what the league ranks: the Energy of this week, nothing else */}
      <p className="mt-1 text-xs" style={{ color: DIM }} data-testid="grand-league-unit">{t('Your league rank is the Energy you earn this week.')}</p>

      {loading && <p className="mt-8 text-sm" style={{ color: DIM }} data-testid="grand-league-loading">{t('Loading your league…')}</p>}
      {!loading && !table && (
        <p className="mt-8 text-sm" style={{ color: DIM }}>{t('Your league opens as soon as the server counts this Energy.')}</p>
      )}
      {table && (
        <motion.ol className="relative mt-6" data-testid="grand-league-table" data-counted={counted} data-climbed={climbed} data-locked={locked} data-before-rank={table.beforeRank} data-after-rank={table.afterRank}>
          {list.map((r, i) => {
            const rank = r.rank;
            const next = list[i + 1];
            const promoteLine = rank <= PROMOTE_COUNT && !!next && next.rank > PROMOTE_COUNT;
            // the rows the user passes slide down one after another, the user's row glides up over them
            const passed = !r.me && climbed && table.afterRows.find((x) => x.uid === r.uid)!.rank > table.afterRank;
            return (
              <motion.li key={r.uid} layout={!still}
                initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ layout: r.me ? RISE : passed ? { ...PASS, delay: (RISE_MS / 1000) * (0.1 + 0.6 * (1 - i / Math.max(1, list.length - 1))) } : SPRING, opacity: springAt(still ? 0 : 0.08 + STAGGER * 0.6 * i), y: springAt(still ? 0 : 0.08 + STAGGER * 0.6 * i) }}
                className="relative" style={{ zIndex: r.me ? 2 : 1 }}>
                <motion.div className="relative flex h-12 items-center gap-3 rounded-[8px] px-3"
                  animate={r.me ? meBeat : undefined} data-testid={r.me ? 'grand-league-me' : undefined}
                  style={{ background: r.me ? '#101418' : 'transparent' }}>
                  {/* the lift's drop shadow: a fixed shadow faded in and out (opacity only, never an animated box-shadow) */}
                  {r.me && !still && (
                    <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[8px]"
                      style={{ boxShadow: `0 12px 28px rgba(0,0,0,0.7), 0 2px 0 ${accent}2E` }}
                      initial={{ opacity: 0 }} animate={{ opacity: lifted ? 1 : 0 }} transition={SPRING} />
                  )}
                  {r.me && <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full" style={{ background: accent }} />}
                  {/* once it waits: a light runs along the user's row each cycle (its own clipped layer, so the lift's shadow is not cut) */}
                  {r.me && idle && !still && (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[8px]">
                      <motion.span className="absolute inset-y-0 left-0 block w-2/5" style={{ background: `linear-gradient(90deg, ${accent}00 0%, ${accent}38 50%, ${accent}00 100%)` }}
                        initial={{ x: '-110%' }} animate={{ x: ['-110%', '260%'] }}
                        transition={{ duration: 0.7, ease: physOut, repeat: Infinity, repeatDelay: IDLE_CYCLE_S - 0.7 }} />
                    </span>
                  )}
                  <span className="relative w-7 text-center text-sm font-bold tabular-nums" style={{ color: rank <= PROMOTE_COUNT ? smallInk : DIM }}>
                    {r.me && !still ? <Odometer value={climbed ? table.afterRank : table.beforeRank} from={table.beforeRank} duration={RISE_MS} pop={false} total="league:rank" /> : rank}
                    {r.me && crossed && locked && !still && (
                      <motion.span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -ml-3 -mt-3 block h-6 w-6 rounded-full"
                        style={{ border: `1.5px solid ${accent}` }}
                        initial={{ scale: 0.4, opacity: 0.9 }} animate={{ scale: 1.8, opacity: 0 }} transition={{ duration: 0.6, ease: physOut }} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-base" style={{ color: r.me ? smallInk : WHITE, fontWeight: r.me ? 800 : 500 }}>
                    {r.me ? t('You') : r.name}
                  </span>
                  <span className="flex items-center gap-1 text-sm font-bold tabular-nums" style={{ color: r.me ? WHITE : DIM }}>
                    <EnergyIcon size={13} />
                    {r.me ? <Gleam on={idle} color={WHITE} phase={2 * IDLE_PHASE_S}>{still ? afterMine.toLocaleString() : <Odometer value={counted ? afterMine : beforeMine} from={beforeMine} duration={LEAGUE_COUNT_MS} total="league:me" />}</Gleam> : r.points.toLocaleString()}
                  </span>
                </motion.div>
                {!r.me && <div className="mx-3 h-px" style={{ background: HAIR }} />}
                {promoteLine && (
                  <div className="flex items-center gap-2 py-1" data-testid="grand-promotion-line">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: smallInk }}>{t('▲ PROMOTION ZONE')}</span>
                    <span className="h-px flex-1" style={{ background: accent, opacity: 0.45 }} />
                  </div>
                )}
              </motion.li>
            );
          })}
        </motion.ol>
      )}
      {/* the result, in large type, when the row has locked in; its line is kept from the start so nothing jumps */}
      {table && (
        <div className="mt-5 flex min-h-[34px] items-center" data-testid="grand-league-result" data-rose={rose}>
          {locked && (
            <motion.p initial={still ? false : { opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: still ? 1 : [0.8, 1.12, 1] }}
              transition={still ? { duration: 0 } : { scale: popT(0), opacity: SPRING }}
              className="font-display text-[26px] font-extrabold leading-tight tabular-nums" style={{ originX: 0 }}>
              {/* settled, the result only gleams: the line itself does not swell (Codex r10: moving numbers read as busy) */}
              <motion.span className="inline-block" style={{ originX: 0 }}>
                <Gleam on={idle} color={rose ? accent : WHITE} every={IDLE_CYCLE_S * 2}>
                  {rose
                    ? t('Up {n} places to #{rank}!', { n: table.beforeRank - table.afterRank, rank: table.afterRank })
                    : t('Holding #{rank}', { rank: table.afterRank })}
                </Gleam>
              </motion.span>
            </motion.p>
          )}
        </div>
      )}
    </div>
  );
};
