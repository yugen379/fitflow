import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Snowflake } from 'lucide-react';
import { BoltIcon, FlameIcon, MuscleIcon, PlateIcon, SneakerIcon, TargetCheckIcon } from './celebrate/AnimatedIcons';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { useUnits } from '../../hooks/useUnits';
import { taskCounts, type Mission } from '../../services/missionUtils';
import type { WeekDay } from './winData';
import type { WinStats } from './winStats';
import { TIER_ACCENT, TIER_VISUALS, tierForStreak, tierRigFilterSteps, tierVars } from './fittyTier';
import { AURA_BURST_MS, CELEBRATION_RIG, FittyLensFilter, FittyRigFigure, FittyRigStill, lensFilterId, rigLook, type FittyRigReaction } from './FittyRigLook';
import { FittyAura, type AuraHandle } from './FittyAura';
import { sfx } from './winSfx';
import { sayMoment } from './voice/voicePlayer';
import { VOICE_AFTER_HIT_MS } from './voice/voiceCues';
import { TIER_CHECK, TIER_INK, TIER_LABEL, TIER_SPARK } from './tierArt';
import { Embers } from './TierFx';
import { IGNITE_AT, IgnitionEmblem } from './StreakFx';
import { OdometerRoll, ROLL_LAND, ROLL_MS } from './StreakFxRoll';
import { ChestArt } from './ChestArt';
import { XpBurst } from './ChestFx';
import { earnPerfectHalo, isPerfectWeek, MERGE_MS, MERGE_STAGGER_MS, PerfectWeekBar, perfectHaloActive, POP_GAP_MS, type WeekPhase } from './PerfectWeekBar';
import { ambient, physOut, popT, sfxOr, SPRING, springAt, STAGGER, useCalm, useSkip } from './celebrate/motionKit';
import { tierSuitFilter } from './fittyTier';
import { fireConfetti } from './celebrate/confettiWorker';
import { setFittyStreak, RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { COUNT_HOLD_MS, COUNT_MS, Odometer } from './celebrate/Odometer';
import { LOOK_CAP_X, LOOK_CAP_Y } from './fittyLook';

// avoid-ai-design-ignore: I3 M1 M4 (the app's own icon set; the spring bounce and
// staggered entrances are the owner's brief: Duolingo-grade reward motion)
// The reward screens after a win: flat, black, one idea each. Motion, sound and
// a tap of vibration carry the moment instead of boxes.

/** The streak's colour (owner, 2026-12-22), set on the screen's root by tierVars; lime where nothing sets it. */
const ACCENT = 'var(--slab, #CCFF00)';
const ACCENT_TEXT = 'var(--slab-text, #CCFF00)';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';
// the slanted cut of the emblems' blades, used by the quest bars
const BAR = 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)';
/** Every two-state move here is the one owner spring (motionKit). */
const POP = SPRING;

/** Runs each beat at its time, once, and cancels them if the screen closes. */
const useBeats = (beats: ReadonlyArray<readonly [number, () => void]>): void => {
  const saved = useRef(beats);
  useEffect(() => {
    const ids = saved.current.map(([at, run]) => window.setTimeout(run, at));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, []);
};

const Title: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = WHITE }) => (
  <motion.h2
    initial={useCalm() ? false : { opacity: 0, y: 16, scale: 0.9 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={POP}
    className="font-display text-3xl font-bold text-center"
    style={{ color }}
  >
    {children}
  </motion.h2>
);

/** Arrives flat and wide, springs tall, settles. The pop lands 100ms after `delay`. */
const squash = (calm: boolean, delay: number) => (calm
  ? { initial: false as const, animate: { opacity: 1, scaleX: 1, scaleY: 1 } }
  : {
    initial: { opacity: 0, scaleX: 1.35, scaleY: 0.3 },
    animate: { opacity: [0, 1, 1, 1, 1], scaleX: [1.35, 1.3, 0.86, 1.05, 1], scaleY: [0.3, 0.5, 1.18, 0.95, 1] },
    transition: { duration: 0.46, times: [0, 0.2, 0.5, 0.75, 1], ease: physOut, delay },
  });

// ── Result ─────────────────────────────────────────────────────────────────
interface Stat { label: string; value: number | null; color: string; decimals?: number; prefix?: string }

export const StatsScreen: React.FC<{ title: string; line: string; stats: WinStats; streak: number; cheer?: boolean; reaction?: FittyRigReaction }> = ({ title, line, stats, streak, cheer = false, reaction }) => {
  // His shout as the punch lands (about 1.1s into the clip).
  useEffect(() => (cheer ? sayMoment('workout', { delayMs: 1050, fallback: 'champ' }) : undefined), [cheer]);
  const [xp, setXp] = useState<number | null>(null);
  const [xpNote, setXpNote] = useState('');
  const calm = useCalm();
  useEffect(() => {
    let live = true;
    stats.xp?.then((r) => {
      if (!live) return;
      if (!r) setXpNote(t('XP syncs when you are online'));
      else if (r.capped && !r.awarded) setXpNote(t('Daily XP limit reached'));
      setXp(r?.awarded ?? null);
      if (r?.awarded) { sfx.chime(); void haptic('medium'); }
    });
    return () => { live = false; };
  }, [stats]);

  const units = useUnits();
  const rows: Stat[] = [];
  if (stats.xp) rows.push({ label: t('XP earned'), value: xp, color: GOLD, prefix: '+' });
  if (stats.minutes !== undefined) rows.push({ label: t('Minutes'), value: stats.minutes, color: ACCENT });
  if (stats.sets) rows.push({ label: t('Sets'), value: stats.sets, color: ACCENT });
  if (stats.steps !== undefined) rows.push({ label: t('Steps'), value: stats.steps, color: ACCENT });
  if (stats.km !== undefined) { const d = units.distanceParts(stats.km); rows.push({ label: d.unit, value: Number(d.value.replace(/,/g, '')) || 0, color: WHITE, decimals: 1 }); }
  if (stats.kcal !== undefined) rows.push({ label: units.energyUnit, value: Math.round(units.energyValue(stats.kcal)), color: WHITE });
  const shown = rows.slice(0, 4);
  useBeats(calm ? [] : shown.map((_, i) => [450 + i * STAGGER * 1000, () => { sfxOr('cardPop', () => sfx.pop(i), i); void haptic('light'); }] as const));
  const [hero, ...rest] = shown;
  const value = (row: Stat, delay: number) => (row.value === null ? '…' : (
    <Odometer value={row.value} decimals={row.decimals} prefix={row.prefix} delay={delay} calm={calm} total={`stats:${row.label}`} />
  ));

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-end pb-6" data-testid="win-stats">
      {cheer && (
        <motion.p initial={{ opacity: 0, scale: 0.4, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ ...POP, delay: calm ? 0 : 1.05 }} data-testid="win-shout"
          className="relative z-10 mt-14 self-center rounded-[12px] px-4 py-2.5 text-lg font-bold" style={{ background: '#F4F7EC', color: '#06070A' }}>
          {t('That was legendary!')}
          <span aria-hidden="true" className="absolute -bottom-[6px] left-1/2 h-[13px] w-[13px] -translate-x-1/2 rotate-45" style={{ background: '#F4F7EC' }} />
        </motion.p>
      )}
      <motion.div className="mx-auto min-h-0 flex-1 flex items-center justify-center" style={{ originY: 0.9 }} {...squash(calm, 0)}>
        {/* the ONE Fitty (the rig), jumping as the screen opens; his box is the rig's canvas shape, as tall as the room allows */}
        <div className="relative h-full" style={{ maxHeight: 'min(52dvh, 440px)', minHeight: 200, aspectRatio: '480 / 780' }}>
          <FittyRigFigure tier={tierForStreak(streak)} reaction={reaction} testId="win-stats-fitty" />
        </div>
      </motion.div>
      <motion.h2 {...squash(calm, 0.14)}
        className="font-display text-4xl font-bold leading-none" style={{ color: WHITE, originX: 0, originY: 1 }}>{title}</motion.h2>
      <p className="mt-2 text-sm" style={{ color: DIM }}>{line}</p>
      <motion.div initial={calm ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={springAt(0.25)}
        className="mt-4 h-1 origin-left" style={{ background: ACCENT, clipPath: 'polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)' }} />
      {hero && (
        <div className="mt-4 flex items-end justify-between gap-5">
          <motion.div {...squash(calm, 0.35)} className="relative" style={{ originX: 0, originY: 1 }}>
            {hero.value !== null && stats.xp && !calm && (
              <XpBurst color={TIER_ACCENT[tierForStreak(streak)].accent} className="pointer-events-none absolute left-1/2 top-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2" />
            )}
            <p className="font-display font-bold leading-none tabular-nums" style={{ color: hero.color, fontSize: 76 }}>{value(hero, 0.4)}</p>
            <p className="mt-1 text-sm font-semibold" style={{ color: DIM }}>{hero.label}</p>
          </motion.div>
          <dl className="min-w-0 flex-1 max-w-[160px]">
            {rest.map((row, i) => (
              <motion.div key={row.label} {...squash(calm, 0.45 + (i + 1) * STAGGER)}
                className="flex items-baseline justify-between gap-3 py-1.5" style={{ originY: 1, borderTop: i ? `1px solid ${LINE}` : undefined }}>
                <dt className="text-xs" style={{ color: DIM }}>{row.label}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums" style={{ color: row.color }}>{value(row, 0.5 + (i + 1) * STAGGER)}</dd>
              </motion.div>
            ))}
          </dl>
        </div>
      )}
      {xpNote && <p className="mt-3 text-xs" style={{ color: DIM }}>{xpNote}</p>}
    </div>
  );
};

// ── Streak ─────────────────────────────────────────────────────────────────
// Beats after ignition (ms): the label, the week, today's stamp, the full week. Duolingo's order (benchmark
// 6.2): grey flame bursts into colour, the number bounces in, then the label, the week filling with checks,
// the message, in turn. Audit item 46: days 60 ms apart, today's check lands by 1.9 s (its stamp bottoms
// out ~45 ms after STAMP_AT), so the checks are in before a user is likely to tap the early button.
const LABEL_AT = 1100;
const WEEK_AT = 1250;
const FILL_AT = 1350;
const FILL_GAP = 60;
const STAMP_AT = 1800;
const STAMP_HIT_MS = 42;
/** Fitty's streak line on this screen (said by the stage, which a skip does not remount): just after today's stamp. */
export const STREAK_VOICE_MS = STAMP_AT + STAMP_HIT_MS + VOICE_AFTER_HIT_MS;
const PERFECT_AT = 2200;
// A perfect week: the discs merge (PERFECT_AT), the bar is whole (BAR_AT), its ticks
// pop one by one, then the Perfect Week line lands (LINE_AT).
const BAR_AT = PERFECT_AT + MERGE_MS + 6 * MERGE_STAGGER_MS;
const LINE_AT = BAR_AT + 7 * POP_GAP_MS + 80;
/** The emblem shrinks to fit short screens (never below this), so text never runs under the buttons. */
const EMBLEM = 250;
const EMBLEM_MIN = 120;

/** "You reached a Perfect Week!" with the two words in the tier colour. */
const PerfectLine: React.FC<{ reward: boolean; ink: string }> = ({ reward, ink }) => {
  const [before, after = ''] = (reward ? t('You reached a {perfect}! Here’s your reward…') : t('You reached a {perfect}!')).split('{perfect}');
  return (
    <>
      {before}
      {/* 20px bold is large text: ruby #C4122F (3.47:1 on black) passes the 3:1 large-text bar */}
      <span className="font-bold" style={{ color: ink }}>{t('Perfect Week')}</span>
      {after}
    </>
  );
};

// Fitty on the streak screen (audit item 2): the rig, small, beside the flame. He sets himself (determined
// eyes), and his `celebrate` launch (he leaves the floor MASCOT_JUMP_MS after the trigger) IS the ignite: he
// throws himself up into the flame as it bursts into colour. In the air his own choreographed eyes play
// (happy), he lands, hops and hits his hero pose with its two fist pumps (~1.8 s, beside today's stamp),
// then keeps a happy look. Existing rig triggers and moods only (scene.rml is not changed here).
/** fitty_rig `celebrate` leaves the floor at f23 (~380 ms after its trigger; MASCOT_JUMP_MS below). */
const STREAK_FITTY_LIFTOFF_MS = 380;
const STREAK_FITTY_FIRE_MS = IGNITE_AT - STREAK_FITTY_LIFTOFF_MS;
/** A rig that starts drawing later than this misses the jump: the ignite never waits for him; he hypes instead. */
const STREAK_FITTY_LATE_MS = 120;
const MOOD_DETERMINED = 6;
/** His standing height as a share of the flame's box (250 px flame: 180 px Fitty). */
const STREAK_FITTY_BODY = 0.72;
/** Where he stands across the flame's box (0 left, 1 right): in front of its lower right. */
const STREAK_FITTY_X = 0.8;
/** His soles stand this far above the flame box's bottom edge, so 24 px or more stay clear above the number. */
const STREAK_FITTY_FLOOR = 26;
// Codex r15 (Duo hugs the flame): his follow-through. He comes down from the leap BESIDE the flame, his body
// against its lower right, leans into it, gives it one squeeze and stays leaning while the screen waits. All
// of it is a transform on his wrapper (the rig's own clip plays inside, unchanged).
/** The leap's length (ms, from his trigger): carried into the flame, held, down beside it. */
const STREAK_LEAP_MS = 1015;
/** From his trigger to the end of the squeeze and settle. */
const STREAK_HUG_MS = 1500;
/** Where he settles, as a share of the flame's box left of where he stood. */
const STREAK_HUG_X = 0.095;
/** His lean into the flame (degrees, toward it). */
const STREAK_HUG_LEAN = 8;
const StreakFitty: React.FC<{ tier: ReturnType<typeof tierForStreak>; calm: boolean; emblem: number; onHug?: () => void }> = ({ tier, calm, emblem, onHug }) => {
  const look = rigLook(tier);
  const [leap, setLeap] = useState(false);
  // too late for the leap (or no rig): he still goes over to the flame and hugs it
  const [hug, setHug] = useState(false);
  const hugged = useRef(onHug);
  hugged.current = onHug;
  const art = useRiveArt(false, false);
  const rig = useRef<RiveAssetHandle | null>(null);
  const born = useRef(performance.now());
  const [mood, setMood] = useState(calm ? 2 : MOOD_DETERMINED);
  const numbers = useMemo(() => ({ mood, lens: look.keyed ? 1 : 0, ribbon: 0 }), [mood, look.keyed]);
  const ids = useRef<number[]>([]);
  useEffect(() => () => ids.current.forEach((id) => window.clearTimeout(id)), []);
  const onPlaying = useCallback(() => {
    art.props.onPlaying?.();
    if (calm) return;
    const at = (ms: number, run: () => void) => ids.current.push(window.setTimeout(run, Math.max(0, ms)));
    const late = performance.now() - born.current - STREAK_FITTY_FIRE_MS;
    if (late <= STREAK_FITTY_LATE_MS) {
      at(-late, () => { rig.current?.fire('celebrate'); setMood(0); setLeap(true); });
      // he comes down against the flame: the flash goes with that contact
      at(-late + STREAK_LEAP_MS, () => hugged.current?.());
      // after his hero hold he keeps a happy look while the screen waits
      at(-late + RIG_BEATS.hero + RIG_BEATS.hold, () => setMood(MOOD_HAPPY));
    } else {
      // too late for the jump: he reacts to the lit flame instead (hype: a jolt, two flex pumps, happy eyes)
      rig.current?.fire('hype');
      setMood(MOOD_HAPPY);
      setHug(true);
      at(300, () => hugged.current?.());
    }
    // the stable art callback is enough here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calm]);
  // the drawn still (no rig on this device): he goes over and hugs the lit flame all the same
  const fallback = art.mode === 'fallback';
  useEffect(() => {
    if (calm || !fallback) return;
    const id = window.setTimeout(() => { setHug(true); hugged.current?.(); }, IGNITE_AT + 300);
    return () => window.clearTimeout(id);
  }, [calm, fallback]);
  const still = <FittyRigStill tier={tier} testId="streak-fitty-still" />;
  // the aura bursts once, with the first move of his celebration (the leap, or the walk over to hug the flame)
  const aura = useRef<AuraHandle | null>(null);
  const burst = leap || hug;
  useEffect(() => {
    if (!burst || calm) return undefined;
    const id = window.setTimeout(() => aura.current?.burst(), AURA_BURST_MS);
    return () => window.clearTimeout(id);
  }, [burst, calm]);
  // His place: standing in FRONT of the flame's lower right (the ring partly behind him), feet on an implied
  // floor STREAK_FITTY_FLOOR px above the number. `emblem` is the flame's box; his canvas is 480 x 780 with
  // the floor 40 units up, and standing he is 440 of its 780 units tall (STREAK_FITTY_BODY of the flame).
  const canvasH = (emblem * STREAK_FITTY_BODY * 780) / 440;
  const canvasW = (canvasH * 480) / 780;
  // the leap: as he leaves the floor (the ignite) he is carried into the flame's heart, and back for the landing
  const dx = -emblem * (STREAK_FITTY_X - 0.5) * 0.85;
  const hx = -emblem * STREAK_HUG_X;
  const lean = -STREAK_HUG_LEAN;
  // ms from his trigger -> share of the whole move
  const k = (ms: number) => ms / STREAK_HUG_MS;
  const HUGGED = { x: hx, scaleX: 1, scaleY: 1, rotate: lean };
  const pose = calm ? HUGGED
    : leap ? {
      // stand, launch, in the flame's heart, held, down against it, squeeze, settle
      x: [0, 0, dx, dx, hx, hx, hx],
      scaleX: [1, 1, 0.92, 0.92, 1, 1.05, 1],
      scaleY: [1, 1, 0.92, 0.92, 1, 0.95, 1],
      rotate: [0, 0, 0, 0, lean - 3, lean - 5, lean],
    }
      : hug ? { x: [0, hx * 1.08, hx], scaleX: [1, 1.05, 1], scaleY: [1, 0.95, 1], rotate: [0, lean - 5, lean] }
        : { x: 0, scaleX: 1, scaleY: 1, rotate: 0 };
  const move = calm ? { duration: 0 }
    : leap ? { duration: STREAK_HUG_MS / 1000, times: [0, k(365), k(609), k(792), k(STREAK_LEAP_MS), k(1180), 1], ease: 'easeInOut' as const }
      : hug ? { duration: 0.5, times: [0, 0.55, 1], ease: 'easeOut' as const }
        : { duration: 0 };
  return (
    <motion.div className="pointer-events-none absolute z-10" data-testid="streak-fitty" data-art={art.mode} data-mood={mood} data-leap={leap} data-hug={calm || leap || hug}
      style={{ height: canvasH, width: canvasW, left: emblem * STREAK_FITTY_X - canvasW / 2, bottom: STREAK_FITTY_FLOOR - (canvasH * 40) / 780, originX: 0.5, originY: 1 - 40 / 780 }}
      initial={false}
      animate={pose}
      transition={move}>
      {/* where his eyes are in the 480 x 780 canvas (an empty box: the evidence harness checks nothing covers it) */}
      <span aria-hidden="true" data-testid="streak-fitty-eyes" className="pointer-events-none absolute" style={{ left: '30%', width: '40%', top: '44%', height: '12%' }} />
      {/* the sparkle aura around him (owner-approved 2026-12-17), bursting as he leaps or goes over to hug the flame */}
      <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
        {calm || art.mode === 'fallback' ? still : (
          <>
            {look.keyed && <FittyLensFilter tier={tier} />}
            <RiveAsset ref={rig} name={CELEBRATION_RIG} fallback={still} placeholder={null} {...art.props} alignBottom numbers={numbers}
              onPlaying={onPlaying}
              className="pointer-events-none absolute left-1/2"
              style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
          </>
        )}
      </FittyAura>
    </motion.div>
  );
};

/** The number's odometer turns this long after the ignite: the flame is lit first, then the number rolls (Codex r15). */
const ROLL_AFTER_IGNITE_MS = 220;
const ROLL_AT = IGNITE_AT + ROLL_AFTER_IGNITE_MS;
/** His hug's flash: a short wash of the tier's own colour behind him and the flame (transform/opacity only). */
const HUG_FLASH_S = 0.3;

export const StreakScreen: React.FC<{ streak: number; week: WeekDay[]; revived?: boolean; reward?: boolean }> = ({ streak, week, revived = false, reward = false }) => {
  const calm = useCalm();
  const [lit, setLit] = useState(calm);
  const [rolled, setRolled] = useState(calm);
  const [flash, setFlash] = useState(0);
  const onHug = useCallback(() => setFlash((f) => f + 1), []);
  const yesterday = Math.max(0, streak - 1);
  // Crossing 7, 14 or 30: the old emblem shows first, then evolves on the beat.
  const from = tierForStreak(yesterday);
  const to = tierForStreak(streak);
  const tier = lit ? to : from;
  const perfect = isPerfectWeek(week);
  // a Perfect Week earned this week keeps its halo on the flame (persisted; see perfectWeekHalo)
  const [halo] = useState(() => perfectHaloActive(week));
  useEffect(() => { if (perfect) earnPerfectHalo(); }, [perfect]);
  // The ignite's sound and tap go with the render that lights the flame (as on the activity streak), not with
  // the timer that asks for it. A medium tap on every ignite; heavy only when the flame crosses into a new tier.
  const ignited = useRef(false);
  useEffect(() => {
    if (!lit || ignited.current) return;
    ignited.current = true;
    sfx.ignite();
    void haptic(from !== to ? 'heavy' : 'medium');
  }, [lit, from, to]);
  // Owner (2026-12-12): a perfect week's seven discs become one bar (Duolingo's Perfect
  // Week). Reduced motion shows the bar at once.
  const [phase, setPhase] = useState<WeekPhase>(perfect && calm ? 'bar' : 'circles');
  const today = week.length - 1;
  // Owner (2026-12-11): the row counts the streak's own days (Day 1, Day 2...),
  // not weekday names. Days before the streak began show a dash.
  const dayLabel = (i: number): string => {
    const n = streak - (today - i);
    return n >= 1 ? t('Day {n}', { n }) : '–';
  };
  const ignite = () => setLit(true);
  const celebrate = () => { sfxOr('perfectDay', () => sfx.open()); void haptic('success'); };
  useBeats(calm
    ? [[0, () => { ignite(); if (perfect) celebrate(); }]]
    : [
      [IGNITE_AT, ignite],
      [ROLL_AT, () => setRolled(true)],
      [IGNITE_AT + 380, () => { if (from !== to) sfx.open(); }],
      // today's pop lands where its stamp bottoms out (2.4 -> 0.82, 45% into 360 ms from STAMP_AT - 120: STAMP_AT + 42)
      ...week.map((d, i) => [i === today ? STAMP_AT + STAMP_HIT_MS : FILL_AT + i * FILL_GAP, () => {
        if (d.state !== 'missed') { sfx.pop(i); void haptic(i === today ? 'medium' : 'light'); }
      }] as const),
      ...(perfect ? [
        [PERFECT_AT, () => { setPhase('merging'); void haptic('medium'); }] as const,
        [BAR_AT, () => setPhase('bar')] as const,
        ...week.map((_, i) => [BAR_AT + i * POP_GAP_MS, () => { sfx.pop(i); void haptic('light'); }] as const),
        [BAR_AT + 7 * POP_GAP_MS, celebrate] as const,
      ] : []),
    ]);

  // Fit the emblem to the room left over: on a short screen the old fixed 250px emblem
  // pushed the week and its text down under the buttons.
  const root = useRef<HTMLDivElement | null>(null);
  const column = useRef<HTMLDivElement | null>(null);
  const [emblem, setEmblem] = useState(EMBLEM);
  useLayoutEffect(() => {
    const box = root.current;
    const col = column.current;
    if (!box || !col) return;
    const fit = () => setEmblem((e) => {
      // + 16: the last line keeps a gap above the button on a short screen (it sat on it at 622 px tall)
      const rest = col.offsetHeight - e + 16;
      const next = Math.max(EMBLEM_MIN, Math.min(EMBLEM, Math.floor(box.clientHeight - rest)));
      return Math.abs(next - e) < 1 ? e : next;
    });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    ro.observe(col);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={root} className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-streak" data-tier={tier} data-perfect={perfect} style={{ overflowX: 'clip' }}>
      <motion.div className="pointer-events-none absolute inset-x-0 top-0 h-[48%]" initial={false} animate={{ opacity: lit ? 1 : 0 }} transition={SPRING}>
        <Embers colors={TIER_SPARK[to]} count={30} />
      </motion.div>
      {/* Fitty's hug lands with a short flash of the tier's own colour (lime on Days 1-6, ruby 7-13, teal 14-29,
          gold 30+), painted once and faded by opacity alone, behind the flame and him (never over his eyes) */}
      {flash > 0 && !calm && (
        <motion.div key={flash} aria-hidden="true" data-testid="streak-flash" className="pointer-events-none absolute inset-0"
          style={{ background: `radial-gradient(circle at 50% 30%, ${TIER_INK[to]} 0%, ${TIER_INK[to]}00 62%)`, willChange: 'opacity' }}
          initial={{ opacity: 0 }} animate={{ opacity: [0, 0.5, 0] }} transition={{ duration: HUG_FLASH_S, times: [0, 0.3, 1], ease: 'easeOut' }} />
      )}
      <div ref={column} className="relative flex w-full flex-col items-center">
        {revived && <Title color={TIER_INK[to]}>{t('Streak back!')}</Title>}
        <div className="relative shrink-0" style={{ width: emblem, height: emblem }} data-testid="win-streak-emblem">
          <div className="absolute left-1/2 top-0" style={{ width: EMBLEM, height: EMBLEM, transform: `translateX(-50%) scale(${emblem / EMBLEM})`, transformOrigin: '50% 0' }}>
            <IgnitionEmblem from={from} to={to} lit={lit} calm={calm} halo={halo} />
          </div>
          <StreakFitty tier={to} calm={calm} emblem={emblem} onHug={onHug} />
        </div>
        <motion.p
          initial={calm ? false : { opacity: 0, scale: 0.8 }}
          // the new number bounces as its drum clunks home: 1 -> 1.12 -> 1 (audit item 45: 8-15% overshoot)
          animate={{ opacity: 1, scale: !calm && rolled ? [1, 1.12, 1] : 1 }}
          transition={!calm && rolled ? popT((ROLL_MS * ROLL_LAND) / 1000 - 0.04, 0.32) : springAt(0.2)}
          className="relative font-display font-bold tabular-nums leading-none" style={{ fontSize: 92 }} data-testid="streak-number">
          <OdometerRoll value={streak} rolled={rolled} ink={TIER_INK[to]} calm={calm} />
        </motion.p>
        <motion.p {...squash(calm, LABEL_AT / 1000)} className="relative mt-1 font-display text-2xl font-bold" style={{ color: TIER_INK[to] }}>
          {t('day streak')}
        </motion.p>
        {phase === 'circles' ? (
          <div className="relative mt-7 flex w-full max-w-sm gap-1 px-1" data-testid="week-row">
            {week.map((d, i) => (
              <motion.div key={d.key} className="flex min-w-0 flex-1 flex-col items-center gap-2"
                initial={calm ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
                transition={{ ...POP, delay: WEEK_AT / 1000 + i * STAGGER }}>
                <span className="relative mx-auto flex h-10 w-10" data-testid="week-circle">
                  <span className="absolute inset-0 rounded-full" style={{ background: LINE }} />
                  {/* a missed day has its own quiet glyph: a dim dash, never red, never a cross (no shame, CLAUDE.md s5) */}
                  {d.state === 'missed' && (
                    <span aria-hidden="true" data-testid="week-missed" className="absolute left-1/2 top-1/2 h-[3px] w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
                      style={{ background: 'rgba(255,255,255,0.28)' }} />
                  )}
                  {d.state !== 'missed' && (
                    <motion.span
                      {...(calm ? { initial: false as const }
                        : i === today
                          ? {
                            initial: { scale: 2.4, opacity: 0 },
                            animate: { scale: [2.4, 0.82, 1.14, 1], opacity: [0, 1, 1, 1] },
                            transition: { duration: 0.36, times: [0, 0.45, 0.72, 1], ease: physOut, delay: STAMP_AT / 1000 - 0.12 },
                          }
                          : {
                            initial: { scale: 0 },
                            animate: { scale: 1 },
                            transition: { ...POP, delay: (FILL_AT + i * FILL_GAP) / 1000 },
                          })}
                      className="absolute inset-0 flex items-center justify-center rounded-full"
                      style={{ background: d.state === 'done' ? TIER_INK[to] : '#2B6CB0' }}
                    >
                      {d.state === 'done' ? <Check size={18} strokeWidth={3.5} color={TIER_CHECK[to]} /> : <Snowflake size={16} color={WHITE} />}
                    </motion.span>
                  )}
                  {i === today && d.state !== 'missed' && !calm && (
                    <motion.span className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 rounded-full"
                      style={{ border: `3px solid ${TIER_INK[to]}`, x: '-50%', y: '-50%' }}
                      initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: [0.5, 1.9], opacity: [1, 0] }}
                      transition={{ duration: 0.5, delay: STAMP_AT / 1000, ease: physOut }} />
                  )}
                </span>
                <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums" style={{ color: i === today ? TIER_LABEL[tier] : DIM }}>{dayLabel(i)}</span>
              </motion.div>
            ))}
          </div>
        ) : (
          <PerfectWeekBar labels={week.map((_, i) => dayLabel(i))} today={today} tier={to} labelColor={TIER_LABEL[tier]} phase={phase} calm={calm} />
        )}
        {perfect && (
          <motion.p {...squash(calm, LINE_AT / 1000)} data-testid="perfect-week-line"
            className="relative mt-5 max-w-sm px-2 text-center font-semibold leading-snug" style={{ color: 'rgba(255,255,255,0.86)', fontSize: 20 }}>
            <PerfectLine reward={reward} ink={TIER_INK[to]} />
          </motion.p>
        )}
      </div>
    </div>
  );
};

// ── Quests ─────────────────────────────────────────────────────────────────
const FILL_MS = 480;
const OVER = '#FF3366';
/** The meal quest (task id 'calories') counts as done from 85%; the other two at 100%. */
const wasDone = (id: string, pct: number): boolean => pct >= (id === 'calories' ? 85 : 100);

export const QuestScreen: React.FC<{ mission: Mission; before: Record<string, number> }> = ({ mission, before }) => {
  const calm = useCalm();
  const moved = mission.tasks.filter((task) => task.pct > (before[task.id] ?? 0));
  // Finished since this screen was last shown today: only these get the flash.
  // 'over' counts as finished too (taskCounts), so doneShown matches the ticks.
  const fresh = moved.filter((task) => taskCounts(task.state) && !wasDone(task.id, before[task.id] ?? 0)).map((task) => task.id);
  const [filled, setFilled] = useState<string[]>(() => (calm ? moved.map((task) => task.id) : []));
  const [flashed, setFlashed] = useState<string[]>(() => (calm ? fresh : []));
  const [finished, setFinished] = useState(false);

  // One bar at a time: fill, flash if it completed, then the next.
  const beats: Array<readonly [number, () => void]> = [];
  let at = 600;
  moved.forEach((task) => {
    beats.push([at, () => { setFilled((ids) => [...ids, task.id]); sfx.fill(); }]);
    at += FILL_MS;
    const nth = fresh.indexOf(task.id);
    if (nth >= 0) {
      beats.push([at, () => { setFlashed((ids) => [...ids, task.id]); sfx.pop(nth + 2); void haptic('success'); }]);
      at += 340;
    } else at += 100;
  });
  beats.push([at + 120, () => { setFinished(true); if (fresh.length) sfx.chime(); }]);
  useBeats(calm ? [[0, () => { if (fresh.length) { sfx.chime(); void haptic('success'); } }]] : beats);

  const doneShown = mission.done - fresh.length + flashed.length;

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-center" data-testid="win-quests">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <motion.h2 {...squash(calm, 0)}
            className="font-display text-3xl font-bold leading-tight" style={{ color: WHITE, originX: 0, originY: 1 }}>{t('Today’s quests')}</motion.h2>
          <p className="mt-1 flex items-baseline gap-3 font-display text-5xl font-bold leading-none tabular-nums" style={{ color: ACCENT }}>
            <motion.span key={doneShown} className="inline-block" initial={calm || !flashed.length ? false : { scale: 1.5 }} animate={{ scale: 1 }} transition={POP}>
              {doneShown}<span className="text-2xl" style={{ color: DIM }}> / {mission.total}</span>
            </motion.span>
            {flashed.length > 0 && (
              <motion.span key={`plus${flashed.length}`} className="inline-block text-2xl" style={{ color: GOLD }}
                initial={calm ? false : { scaleY: 0.3, y: 12, opacity: 0 }} animate={{ scaleY: 1, y: 0, opacity: 1 }} transition={POP}>
                +{flashed.length}
              </motion.span>
            )}
          </p>
        </div>
        {/* the one real chest: it hops as each quest lands, and shakes when all are done */}
        <motion.div key={flashed.length} className="shrink-0"
          animate={calm ? { scale: 1 }
            : finished && mission.complete ? { rotate: [0, -7, 7, -4, 0], scale: [1, 1.12, 1] }
              : flashed.length ? { scale: [1, 1.14, 0.96, 1] } : { scale: 1 }}
          transition={{ duration: 0.5, ease: physOut }}>
          <ChestArt size={104} open={false} muted={!(mission.complete && doneShown === mission.total)} />
        </motion.div>
      </div>
      <ul className="mt-7 w-full">
        {mission.tasks.map((task, i) => {
          const isFresh = fresh.includes(task.id);
          const flash = flashed.includes(task.id);
          const done = taskCounts(task.state) && (!isFresh || flash);
          const moving = moved.some((m) => m.id === task.id);
          const pct = !moving || filled.includes(task.id) ? task.pct : Math.min(task.pct, before[task.id] ?? 0);
          return (
            <motion.li
              key={task.id}
              initial={calm ? false : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ ...POP, delay: 0.1 + i * STAGGER }}
              className="relative py-3.5"
              style={i ? { borderTop: `1px solid ${LINE}` } : undefined}
            >
              {flash && !calm && (
                <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                  <motion.span className="absolute inset-0" style={{ background: GOLD }}
                    initial={{ opacity: 0 }} animate={{ opacity: [0, 0.16, 0.16, 0] }} transition={{ duration: 0.9, times: [0, 0.2, 0.6, 1], ease: physOut }} />
                  <motion.span className="absolute inset-y-0 left-0 w-2/5" style={{ background: GOLD, opacity: 0.34, skewX: -20 }}
                    initial={{ x: '-140%' }} animate={{ x: '330%' }} transition={{ ...SPRING, stiffness: 180 }} />
                </span>
              )}
              <div className="relative flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 flex items-center gap-2 text-base font-bold" style={{ color: task.state === 'over' ? OVER : done ? ACCENT_TEXT : WHITE }}>
                      {task.label}
                      {/* Eating past the band still finishes the quest (tick, counted),
                          but the row stays coral and says it is over target. */}
                      {task.state === 'over' && <span className="text-xs font-semibold">{t('Over target')}</span>}
                      {done && (
                        <motion.span initial={calm || !isFresh ? false : { scale: 0 }} animate={{ scale: 1 }} transition={POP} className="inline-flex">
                          <Check size={18} strokeWidth={3.5} aria-hidden="true" />
                        </motion.span>
                      )}
                    </p>
                    <p className="shrink-0 text-xs tabular-nums" style={{ color: DIM }}>
                      {Math.round(task.current).toLocaleString()} / {task.target.toLocaleString()}
                    </p>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden" style={{ background: LINE, clipPath: BAR }}>
                    <motion.div className="h-full w-full"
                      style={{ background: task.state === 'over' ? OVER : done ? ACCENT : WHITE, clipPath: BAR }}
                      initial={{ x: `${(calm ? task.pct : Math.min(task.pct, before[task.id] ?? 0)) - 100}%` }}
                      animate={{ x: `${pct - 100}%` }}
                      transition={calm ? { duration: 0 } : { ...SPRING, stiffness: 200, damping: 26 }} />
                  </div>
                </div>
              </div>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
};

// ── Owner spec (2026-12-13): the per-activity summary and quest card ───────────
type CatKind = 'workout' | 'meal' | 'steps';
const CARD = '#12161B';
/** When the first stat card lands (s); the others follow 90 ms apart. */
const CARD_AT = 0.55;

// fitty_rig, `celebrate` (171 frames at 60 fps, rive/fitty_rig/scene.rml): he crouches, leaves the
// ground at frame 23 (~0.38 s) and lands at frame 61 (~1.02 s). Since the retime of 2026-12-14
// (Codex r8: "the squash and the rebound blur together") the impact squash stays on the floor for
// 200 ms (f61-73), the rebound hop takes 400 ms (f73-97), and he lands in his hero pose at frame 97
// (~1.62 s) and holds it, with his two pumps, for 800 ms (to f145).
// His eyes play a mood through every one of those beats (Codex r10: "the visor eyes are tiny ... not a
// strong emotional signal"; they are now two big lenses, 25 px high on a 360 x 790 phone): wide on the
// take, determined in the crouch, happy in the air, wide on the fall, a blink on the impact, happy
// through the hop and the hero landing, the WINK inside the hero hold (shut f120-133, 2.0-2.2 s) and
// proud to the end. Those are keyed in the rig, frame-locked to his body; the app only sets `mood`
// for what comes after the clip (MOOD_*).
// The confetti goes up with him; each landing gets a thud and a tap.
const MASCOT_JUMP_MS = 380;
/** fitty_launch.mp3 peaks this far into the file; fitty_land.mp3 hits about this far in. */
const LAUNCH_HIT_MS = 50;
const LAND_HIT_MS = 15;
const MASCOT_LAND_MS = 1015;
/** The summary's line: just after his landing thud (his clock starts two frames after the screen, so ~150 ms after it). */
export const SUMMARY_VOICE_MS = MASCOT_LAND_MS + VOICE_AFTER_HIT_MS;
interface MascotBeats { hop: number; hero: number; hold: number }
/** The rig: the hop leaves the floor at f73, the hero landing is f97, the hero pose is held to f145 and his wink (f145-158) plays out. */
const RIG_BEATS: MascotBeats = { hop: 1215, hero: 1615, hold: 1040 };
/**
 * The app-drawn mascot (mascot_celebrate: reduced motion, or the rig's file was late) still has
 * its own, older beats: hop at f66, hero landing at f82. Its sounds stay on those frames; it then
 * holds its hero pose as long as the rig does, so the summary never cuts it before ~2.4 s.
 */
const DRAWN_BEATS: MascotBeats = { hop: 1100, hero: 1365, hold: 1290 };
/**
 * The summary's "camera" (Codex r8: "Fitty reads small"). His canvas is sized so the top of his
 * jump just fits the screen, which left him standing at 32% of a 360 x 790 screen. The camera is
 * pushed in, about his feet, while he is on the ground (the crouch, the landing squash, the hop
 * and the hero pose), and eases back out to the full canvas for the jump. How far in depends on
 * the screen: it stands him at MASCOT_STAND of the screen's height, never more than MASCOT_CAM_MAX
 * and never less than MASCOT_CAM_MIN: since his head grew for the bigger eyes (r10) he is 440 units
 * tall, which a tall phone would show at 40%, so there the camera sits a little further out instead
 * (360 x 790: 37%; 412 x 915: 37%). Codex's band was 32-38%, his breathing included.
 * Owner (2026-12-14): "make him bigger, he is too small". He is the hero of the screen now, as the mascot is on
 * Duolingo's lesson-complete screen (a large character over the title, three stat cards and one CONTINUE): standing,
 * he fills 47% of the screen's height (band 45-50%, proof:eyes), still pushed in about his feet, so the title and the
 * cards below him do not move, and the camera still eases out to the full canvas for the jump.
 */
const MASCOT_STAND = 0.47;
const MASCOT_CAM_MAX = 1.5;
const MASCOT_CAM_MIN = 0.8;
/** His soles stand this far (CSS px) above the bottom of his box, so 24 px or more stay clear between them and the title (proof:eyes). */
const MASCOT_LIFT = 30;
/** His standing height as a share of his canvas's height (440 of the 780 units it shows). */
const MASCOT_BODY = 440 / 780;
/**
 * The floor the layout is built on, in canvas units up from its bottom (780 a canvas): the rig's Root stands at y 680 of its 720
 * artboard, 40 units up, and the old rig's soles stood on it. The camera pivots there and MASCOT_LIFT clears the title from there.
 */
const MASCOT_FLOOR = 40 / 780;
/**
 * Where the soles of the rig the summary plays (CELEBRATION_RIG, fitty_live.riv since the owner's 2026-12-16 switch) really are:
 * its boots reach about 10 units under Root. proof:eyes, 360 x 790, same camera (1.348): standing soles at 482 CSS px against the
 * old rig's 473, i.e. 6.2-6.7 px on a 500 px canvas, which left 20-25 px to the title (512) through his hero hold (the rule is 24).
 * The canvas is lifted by the difference, so his soles stand on MASCOT_FLOOR again: 2026-12-18, standing 474, hero hold 479-484,
 * hero landing 490 (it was 498). Measured on fitty_live.riv: a new celebration rig needs this measured again (proof:eyes).
 * Measured again on the merged rig b33c0e6 (fitty_live.riv SHA256 544AAE5F...1AAA40F, 2026-12-18): the same standing floor (477), so the same values.
 */
const MASCOT_SOLE = 30 / 780;
/**
 * The rig's eye moods (view model number `mood`, rive/fitty_rig/scene.rml): 0 hands the eyes to the
 * rig's own timelines (the celebrate choreography, the idle blinks and glances).
 */
const MOOD_AUTO = 0;
const MOOD_HAPPY = 2;
/** After the clip he stays happy this long (the counters finish inside it), then goes back to blinking and glancing. Until
 *  2026-12-22 he went proud (half lids), which read as bored at your own result (judges' note). */
const MOOD_HAPPY_MS = 2400;
/** A meal has its own, calmer move (judges, 2026-12-23: the meal and workout screens were twins): react-foryou, his hands meet at his
 *  waist (f23), then open to you (f46 to f58) and stay open. No jump and no close-up. `end` is the move's length (f144). */
const MEAL_MOVE = { rig: 'react-foryou', open: (46 / 60) * 1000, hero: (58 / 60) * 1000, end: 2400 } as const;
/** hero_sparkle's hit, into its file: it starts that much early, so it lands as his hands are open. */
const SPARKLE_HIT_MS = 15;
/** The face beat (2026-12-22, judges: "his happy face plays at 16% of the screen's width"): this long after the hero landing the camera
 *  moves in on his head and stays there. Camera only: his head is not bigger. */
const FACE_AT_MS = 130;
const FACE_SCALE = 1.85;
/** His head's centre then sits this far down his box, and stands this far up his body. */
const FACE_Y = 0.3;
const HEAD_UP = 0.9;
/** 300 ms (owner, 2026-12-23, on the phone: "I want like 300 ms, fast, not hanging"; it was 750). */
const FACE_IN = { duration: 0.3, ease: 'cubic-bezier(0.45, 0, 0.2, 1)' };
/** A CSS transition, not a motion value: the phone's compositor runs it alone, so a busy frame of the page (his rig, his glow, the cards)
 *  cannot hold the move up. */
const faceMove = (prop: string, still: boolean): string => (still ? 'none' : `${prop} ${FACE_IN.duration}s ${FACE_IN.ease}`);
/** No number counts while that camera moves (none starts that would still run when it does): each step of a count redraws its card, and on
 *  the owner's phone that made the move stick (2026-12-22: 2-6 slow frames a move with the cards, 0-2 without). They count on his close-up. */
const QUIET_BEFORE_MS = COUNT_MS + 40;
const QUIET_AFTER_MS = FACE_IN.duration * 1000 + 20;
/** The camera starts out this long before his feet leave the floor, and is fully out before the top of the jump. */
const MASCOT_CAM_LEAD_MS = 60;
const CAM_OUT = { duration: 0.26, ease: [0.3, 0, 0.3, 1] as const };
const CAM_IN = { duration: 0.5, ease: [0.3, 0, 0.2, 1] as const };
/** The confetti's two cannons (screen fractions; 90 is straight up, so each leans away from him). */
const CONFETTI_SIDES = [{ x: 0.2, angle: 112 }, { x: 0.8, angle: 68 }] as const;
/** Confetti frames: 60 at 60 fps is 1 s from the jump (380 ms), so the last piece is gone before the hero landing (1615 ms). */
const CONFETTI_TICKS = 60;
/** ...and, on the wall clock, every piece is gone by this long after the clip starts however slowly the device draws
 *  (lead, 2026-12-19: frame-counted pieces drifted to 1818 ms on a slow clock; the wink is at 2000 ms and must be clear
 *  by 200 ms). At full speed the pieces die near 1380 ms, so this end is never seen there. */
const CONFETTI_GONE_MS = 1750;
/** The summary may move on this long after it started at the earliest: the hero pose is never cut short. */
export const MASCOT_HERO_SEEN_MS = RIG_BEATS.hero + RIG_BEATS.hold;

/**
 * Fitty on the summary: the bendable rig (fitty_rig.riv: bones and skinned meshes over his
 * own sliced layers, the mask sealed) plays `celebrate` once as it appears, with one small
 * confetti burst. He wears the streak tier colour like every other Fitty. With
 * RIVE_SCREENS.summary off, under reduced motion, or when the file cannot load in time,
 * the app-drawn mascot (the mascot_celebrate scene, same beats) plays instead.
 * Reduced motion shows him standing still.
 */
// While the rig loads (a first open, before the idle warm-up), an energy glow charges where he
// will stand, so the screen never shows a black loading gap (CLAUDE.md s5: bridge, never blank).
const SUMMARY_CHARGE = (
  <motion.div aria-hidden="true" className="absolute left-1/2" style={{ bottom: '16%', width: '62%', aspectRatio: '1', x: '-50%', borderRadius: '50%',
    // 30% dimmer than it was (Codex r8: less bloom where he stands)
    background: 'radial-gradient(circle, color-mix(in srgb, var(--slab, #CCFF00) 21%, transparent) 0%, color-mix(in srgb, var(--slab, #CCFF00) 7%, transparent) 38%, transparent 68%)' }}
    initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0.7], scale: [0.6, 1.05, 0.95] }} transition={{ duration: 0.5, ease: 'easeOut' }} />
);
/** What the cards tell him: number `i` of `of` starts to count, or has landed (`last`: none is left). A ref, not state: no render while the camera moves. */
type CardCue = { at: 'count' | 'landed'; i: number; of: number; last?: boolean };
type CueRef = React.MutableRefObject<((c: CardCue) => void) | null>;
/** His look at a card (the rig's lookX / lookY, -1..1): the cards stand under him, left to right. */
const CARD_LOOK_X = LOOK_CAP_X;
const CARD_LOOK_Y = LOOK_CAP_Y;
/** How fast his look travels (ms to cover 63% of the way), as on Home (fittyLook). */
const CARD_LOOK_TAU_MS = 95;
/** His answer to the last number, and how long he looks back at you before it. */
const COUNTED_MOVE: Record<CatKind, string> = { workout: MEAL_MOVE.rig, meal: 'hype', steps: MEAL_MOVE.rig };
const COUNTED_AFTER_MS = 170;
/** The clips he plays on arrival own his body this long (rig time): the answer never cuts into them. */
const ARRIVAL_MS = { celebrate: 2880, meal: 2430 } as const;

const SummaryMascot: React.FC<{ kind: CatKind; streak: number; onLanded?: () => void; onQuiet: (quiet: boolean) => void; cue: CueRef }> = ({ kind, streak, onLanded, onQuiet, cue }) => {
  const calm = useCalm();
  const skipped = useSkip();
  // Timing hook for the stage (the summary is a self-playing beat): he is back on his feet,
  // in his hero pose. Reported once; at once when he only stands (a skip, reduced motion).
  const landed = useRef(onLanded);
  landed.current = onLanded;
  const told = useRef(false);
  // After the hero landing he keeps breathing (a slow chest rise on the wrapper, transform only,
  // on top of the rig's own idle), so he is never a frozen pose while the summary waits for its button.
  const [rested, setRested] = useState(false);
  // His eyes after the clip: he stays happy while the summary counts up, then the app hands the eyes
  // back (idle blinks). A skipped screen never played the clip: he just smiles.
  const [mood, setMood] = useState(MOOD_AUTO);
  const moodTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(moodTimer.current), []);
  const tell = useCallback((handBack = true) => {
    if (told.current) return;
    told.current = true;
    setRested(true);
    setMood(MOOD_HAPPY);
    window.clearTimeout(moodTimer.current);
    if (handBack) moodTimer.current = window.setTimeout(() => setMood(MOOD_AUTO), MOOD_HAPPY_MS);
    landed.current?.();
  }, []);
  // the camera: in on him while he is on the ground, out for the jump
  const [airborne, setAirborne] = useState(false);
  // no app-drawn stand-in (its layers are the old ribbon character): reduced motion and a failed load show the rig's still
  const art = useRiveArt(!RIVE_SCREENS.summary, false);
  const box = useRef<HTMLDivElement | null>(null);
  const [cam, setCam] = useState(1);
  const [feet, setFeet] = useState(0.955);
  // the face beat: the point that stays put while the camera moves in (share of his box), and whether it is in
  const [faceY, setFaceY] = useState(0.34);
  const [near, setNear] = useState(false);
  // The camera eases only for the jump (out) and from then on (the landing, back in). A re-fit before it (his box shrinks as the
  // title and the cards arrive) is applied at once: eased, it showed him 2-3 points too tall for half a second.
  const [jumped, setJumped] = useState(false);
  useLayoutEffect(() => {
    const fit = () => {
      const h = box.current?.clientHeight ?? 0;
      if (!h) return;
      // his canvas, as the style below sizes it
      const canvas = Math.min(h * 1.03 - 12 - MASCOT_LIFT, window.innerWidth * 1.6);
      // the camera pushes in about his soles (on MASCOT_FLOOR: the canvas is lifted so they stand there), so they stay put
      const soles = Math.min(0.99, (h * 1.03 - MASCOT_LIFT - canvas * MASCOT_FLOOR) / h);
      const zoom = Math.max(MASCOT_CAM_MIN, Math.min(MASCOT_CAM_MAX, (window.innerHeight * MASCOT_STAND) / (canvas * MASCOT_BODY)));
      setFeet(soles);
      setCam(zoom);
      const head = soles - (HEAD_UP * canvas * MASCOT_BODY * zoom) / h;
      setFaceY((FACE_SCALE * head - FACE_Y) / (FACE_SCALE - 1));
    };
    fit();
    // his box changes height as the header and the cards below it take their places
    const seen = typeof ResizeObserver === 'undefined' || !box.current ? null : new ResizeObserver(fit);
    if (seen && box.current) seen.observe(box.current);
    window.addEventListener('resize', fit);
    return () => { seen?.disconnect(); window.removeEventListener('resize', fit); };
  }, [art.mode]);
  const fitty = useRef<RiveAssetHandle | null>(null);
  const aura = useRef<AuraHandle | null>(null);
  // until when (performance clock) his arrival clip owns his body
  const busyUntil = useRef(Infinity);
  // he follows his own numbers: down to the card that counts, back up to you when it has landed
  useEffect(() => {
    if (skipped || calm || art.mode !== 'rive') return;
    const G = { x: 0, y: 0, tx: 0, ty: 0, last: 0, raf: 0 };
    let answer = 0, mooder = 0;
    const frame = (now: number) => {
      const k = 1 - Math.exp(-Math.min(64, now - G.last) / CARD_LOOK_TAU_MS);
      G.last = now;
      G.x += (G.tx - G.x) * k; G.y += (G.ty - G.y) * k;
      const there = Math.abs(G.tx - G.x) + Math.abs(G.ty - G.y) < 0.004;
      if (there) { G.x = G.tx; G.y = G.ty; }
      fitty.current?.setNumber('lookX', G.x); fitty.current?.setNumber('lookY', G.y);
      if (box.current) box.current.dataset.look = `${G.x.toFixed(3)},${G.y.toFixed(3)}`;
      G.raf = there ? 0 : requestAnimationFrame(frame);
    };
    const look = (x: number, y: number) => { G.tx = x; G.ty = y; if (!G.raf) { G.last = performance.now(); G.raf = requestAnimationFrame(frame); } };
    cue.current = (c) => {
      const wait = Math.max(0, busyUntil.current - performance.now());
      if (c.at === 'count') {
        // his eyes open to read it; the smile comes back with the landing
        window.clearTimeout(mooder);
        mooder = window.setTimeout(() => { window.clearTimeout(moodTimer.current); setMood(MOOD_AUTO); }, wait);
        look(c.of > 1 ? CARD_LOOK_X * ((2 * c.i) / (c.of - 1) - 1) : 0, CARD_LOOK_Y);
        return;
      }
      if (!c.last) return;
      window.clearTimeout(answer);
      answer = window.setTimeout(() => {
        look(0, 0);
        window.clearTimeout(mooder);
        setMood(MOOD_HAPPY);
        answer = window.setTimeout(() => {
          fitty.current?.fire(COUNTED_MOVE[kind]);
          aura.current?.burst();
          if (box.current) box.current.dataset.answered = String(performance.now());
          moodTimer.current = window.setTimeout(() => setMood(MOOD_AUTO), MOOD_HAPPY_MS);
        }, COUNTED_AFTER_MS);
      }, wait);
    };
    return () => { cue.current = null; cancelAnimationFrame(G.raf); window.clearTimeout(answer); window.clearTimeout(mooder); fitty.current?.setNumber('lookX', 0); fitty.current?.setNumber('lookY', 0); };
  }, [art.mode, calm, cue, kind, skipped]);
  // his hero pose is held: the aura dims to about 40% (judges' note, 2026-12-17)
  const [heroHold, setHeroHold] = useState(false);
  setFittyStreak(streak);
  const tier = tierForStreak(streak);
  // the streak of the day arrives while this screen is up: on Day 7, 14 or 30 his colour changes under the celebration, which must not start over
  const tierNow = useRef(tier);
  tierNow.current = tier;
  // the rig's art is the Day 1-6 lime and has its own tier filters; the app-drawn stand-in keeps the suit's
  // (the rig's tint is FittyLensFilter, which also keeps his lenses white; Day 1-6 has no tint, so no filter: the rig's own white lenses)
  const keyed = art.kind !== 'drawn' && tierRigFilterSteps(tier).length > 0;
  const look = art.kind === 'drawn' ? tierSuitFilter(tier, 'full', 'dark') : keyed ? `url(#${lensFilterId(tier)})` : 'none';
  // ribbon 0: no ribbon at his hands on the summary (owner, 2026-12-14); the rig's own default, said out loud here.
  // fx 1: the summary's impact light, lifted from the victory video (lift-off sparks, apex burst, landing shockwave), keyed in the rig on his beats
  const rigNumbers = useMemo(() => ({ mood, lens: keyed ? 1 : 0, ribbon: 0, fx: 1 }), [mood, keyed]);
  useEffect(() => {
    // a skipped screen is already settled: he just stands there
    if (skipped || calm) { setAirborne(false); setHeroHold(false); tell(false); return; }
    // the app-drawn mascot plays the same beats on its own clock
    if (art.mode === 'fallback') { const id = window.setTimeout(() => tell(), MASCOT_HERO_SEEN_MS); return () => window.clearTimeout(id); }
    if (art.mode !== 'rive') return;
    const beats = art.kind === 'drawn' ? DRAWN_BEATS : RIG_BEATS;
    // Start him and his cues on the same frame, one frame after the screen's first paint: a slow
    // first frame would otherwise hold his clock back while the timers ran on, and the thud
    // would come before his feet.
    let ids: number[] = [];
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const gentle = kind === 'meal' && art.kind !== 'drawn' && !!fitty.current?.fire(MEAL_MOVE.rig);
        if (!gentle) fitty.current?.fire('celebrate');
        // the clock the proofs read his beats against (scripts/fitty-eyes-proof.mjs)
        const celebrateAt = performance.now();
        busyUntil.current = celebrateAt + (gentle ? ARRIVAL_MS.meal : ARRIVAL_MS.celebrate);
        if (box.current) box.current.dataset.celebrateAt = String(celebrateAt);
        if (gentle) {
          ids = [
            window.setTimeout(() => aura.current?.burst(), MEAL_MOVE.open),
            window.setTimeout(() => sfx.heroPose(), MEAL_MOVE.hero - SPARKLE_HIT_MS),
            window.setTimeout(() => { void haptic('light'); setHeroHold(true); }, MEAL_MOVE.hero),
            window.setTimeout(() => { setHeroHold(false); tell(); }, MEAL_MOVE.end),
          ];
          return;
        }
        // the confetti's end, counted from the clip start (not from its own, possibly late, timer)
        const confettiEnd = celebrateAt + CONFETTI_GONE_MS;
        ids = [
          window.setTimeout(() => aura.current?.burst(), AURA_BURST_MS),
          // The confetti goes up beside him, never across his face (Codex r10: the eye region stays clear of
          // particles): two cannons either side of his shoulders, each firing up and away from him, and
          // gone (CONFETTI_TICKS) before he lands in his hero pose.
          window.setTimeout(() => CONFETTI_SIDES.forEach(({ x, angle }) => fireConfetti({ particleCount: 18, angle, spread: 44, startVelocity: 30, gravity: 1.1, ticks: CONFETTI_TICKS, decay: 0.9,
            colors: [TIER_VISUALS[tierNow.current].energyDark, WHITE], origin: { x, y: 0.4 }, scalar: 0.8, disableForReducedMotion: true }, confettiEnd)), MASCOT_JUMP_MS),
          // the whoosh peaks ~50 ms into its file: it starts that much before the feet leave the floor (proof:sfxsync)
          window.setTimeout(() => sfxOr('launch', () => {}), MASCOT_JUMP_MS - LAUNCH_HIT_MS),
          window.setTimeout(() => { setJumped(true); setAirborne(true); }, MASCOT_JUMP_MS - MASCOT_CAM_LEAD_MS),
          window.setTimeout(() => sfx.land(), MASCOT_LAND_MS - LAND_HIT_MS),
          window.setTimeout(() => { void haptic('medium'); setAirborne(false); }, MASCOT_LAND_MS),
          window.setTimeout(() => sfxOr('hop', () => {}), beats.hop),
          window.setTimeout(() => sfx.land(true), beats.hero - LAND_HIT_MS),
          window.setTimeout(() => { void haptic('light'); setHeroHold(true); }, beats.hero),
          window.setTimeout(() => setHeroHold(false), beats.hero + beats.hold),
          // in on his happy face, once he stands (only the rig: the stand-in has no close-up art)
          ...(art.kind === 'drawn' ? [] : [
            window.setTimeout(() => onQuiet(true), beats.hero + FACE_AT_MS - QUIET_BEFORE_MS),
            window.setTimeout(() => setNear(true), beats.hero + FACE_AT_MS),
            window.setTimeout(() => onQuiet(false), beats.hero + FACE_AT_MS + QUIET_AFTER_MS),
          ]),
          // his hero pose, the two pumps included, has been seen: the summary may move on
          window.setTimeout(() => tell(), beats.hero + beats.hold),
        ];
      });
    });
    return () => { cancelAnimationFrame(frame); ids.forEach((id) => window.clearTimeout(id)); onQuiet(false); };
  }, [art.mode, art.kind, kind, skipped, calm, tell, onQuiet]);

  if (art.mode === 'fallback') {
    return (
      <motion.div className="mx-auto min-h-0 flex-1 flex items-center justify-center" style={{ originY: 0.9 }} {...squash(calm, 0)}>
        <div className="relative h-full" style={{ maxHeight: 'min(60dvh, 520px)', aspectRatio: '480 / 780' }} data-testid="win-summary-fitty" data-art="fallback" data-kind={kind}>
          {/* the same aura as the live rig gets (one still frame under reduced motion) */}
          <FittyAura color={TIER_VISUALS[tier].energyDark} className="pointer-events-none" style={{ position: 'absolute', inset: 0 }}>
            <FittyRigStill tier={tier} testId="win-summary-fitty-still" />
          </FittyAura>
        </div>
      </motion.div>
    );
  }
  return (
    // He is the hero: the 480 x 720 artboard runs from the very top of the screen down to just
    // under the header's top edge (the strip below his feet is empty but for his shadow, so
    // the header sits over it), which stands him at about 40-45% of the screen's height on a
    // phone and a tablet alike. The cap keeps the artboard inside the screen's width.
    <motion.div ref={box} className="relative mx-auto min-h-0 w-full flex-1" data-testid="win-summary-fitty" data-cam={cam.toFixed(3)} data-art={art.mode} data-art-kind={art.kind} data-breathing={rested && !calm && !skipped} data-mood={mood}
      style={{ originY: 1 }} animate={rested && !calm && !skipped ? { scaleY: [1, 1.014, 1], scaleX: [1, 0.994, 1] } : { scaleX: 1, scaleY: 1 }}
      transition={rested && !calm && !skipped ? ambient(2.2) : { duration: 0 }}>
      {keyed && <FittyLensFilter tier={tier} />}
      {/* the face beat's own layer: in on his head, his legs clipped at the box's bottom so they never run under the title */}
      <div className="pointer-events-none absolute inset-0" style={near ? { clipPath: 'inset(-100% -100% 0 -100%)' } : undefined}>
      <div className="ff-win-cam absolute inset-0" data-testid="win-summary-face" data-near={near}
        style={{ transformOrigin: `50% ${(faceY * 100).toFixed(2)}%`, transform: `scale(${near ? FACE_SCALE : 1})`, transition: faceMove('transform', calm || skipped) }}>
      {/* the camera has its own layer (transform only), under the breathing one */}
      <motion.div className="ff-win-cam pointer-events-none absolute inset-0" data-testid="win-summary-camera" data-airborne={airborne}
        style={{ originX: 0.5, originY: feet }} initial={false} animate={{ scale: airborne ? Math.min(1, cam) : cam }} transition={calm || skipped ? { duration: 0 } : airborne ? CAM_OUT : jumped ? CAM_IN : { duration: 0 }}>
        {/* the sparkle aura around him (owner-approved 2026-12-17): its box is his canvas (same place and size as before),
            bursting as he jumps and dimmed to about 40% while he holds his hero pose */}
        <FittyAura ref={aura} color={TIER_VISUALS[tier].energyDark} dim={heroHold} className="pointer-events-none absolute left-1/2"
          style={{ position: 'absolute', bottom: `calc(-3% + ${MASCOT_LIFT}px + min(calc(103% - ${12 + MASCOT_LIFT}px), 160vw) * ${(MASCOT_FLOOR - MASCOT_SOLE).toFixed(5)})`, height: `min(calc(103% - ${12 + MASCOT_LIFT}px), 160vw)`, aspectRatio: '480 / 780', transform: 'translateX(-50%)' }}>
          <RiveAsset ref={fitty} name={RIVE_SCREENS.summary ? CELEBRATION_RIG : 'mascot_celebrate'} fallback={null} placeholder={SUMMARY_CHARGE} {...art.props}
            numbers={rigNumbers}
            className="pointer-events-none absolute inset-0" alignBottom
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', filter: look === 'none' ? undefined : look }} />
        </FittyAura>
      </motion.div>
      </div>
      <div aria-hidden="true" className="absolute bottom-0"
        style={{ left: '-50vw', right: '-50vw', height: '30%', background: 'linear-gradient(to top, #000 12%, rgba(0,0,0,0))', opacity: near ? 1 : 0, willChange: 'opacity', transition: faceMove('opacity', calm || skipped) }} />
      </div>
    </motion.div>
  );
};

/**
 * Screen 1 of every activity flow: Fitty celebrates centre screen, a bold header,
 * then three stat cards pop in from left to right with a small bounce. The three
 * cards are the owner's spec (XP / Completion / kcal; XP / meal kcal / protein;
 * XP / steps / kcal); missing numbers show as a dash, never a made-up value.
 * A tap-to-skip settles the header and cards (they remount in their final pose) while
 * Fitty stays as he is: his canvas is never remounted.
 */
const SummaryScreenImpl: React.FC<{ kind: CatKind; stats: WinStats | null; streak: number; mission: Mission | null; cheer?: boolean; settle?: boolean; onLanded?: () => void; onCounted?: () => void }> = ({ onLanded, ...props }) => {
  const skipped = useSkip();
  const [quiet, setQuiet] = useState(false);
  // His line for this activity (workout, meal or steps), just after he lands from the jump. Said here, where a
  // tap-to-skip does not remount (SummaryBody does: it used to cut the line and start another).
  const { kind, cheer = false } = props;
  const cue: CueRef = useRef(null);
  useEffect(() => (cheer ? sayMoment(kind, { delayMs: SUMMARY_VOICE_MS, fallback: kind === 'workout' ? 'champ' : false }) : undefined), [cheer, kind]);
  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-end pb-7" data-testid="win-summary" data-kind={props.kind} style={tierVars(props.streak) as React.CSSProperties}>
      <SummaryMascot kind={props.kind} streak={props.streak} onLanded={onLanded} onQuiet={setQuiet} cue={cue} />
      <SummaryBody key={skipped ? 'skipped' : 'live'} {...props} quiet={quiet} cue={cue} />
    </div>
  );
};

const SummaryBody: React.FC<{ kind: CatKind; stats: WinStats | null; streak: number; mission: Mission | null; cheer?: boolean; quiet: boolean; settle?: boolean; onCounted?: () => void; cue?: CueRef }> = ({ kind, stats, quiet, settle = false, onCounted, cue }) => {
  const calm = useCalm();
  const [xp, setXp] = useState<number | null>(null);
  const [xpNote, setXpNote] = useState('');
  useEffect(() => {
    let live = true;
    stats?.xp?.then((r) => {
      if (!live) return;
      if (!r) setXpNote(t('Energy syncs when you are online'));
      // a quest chest (the steps win) pays once a day: 0 is "already collected", or the server not seeing the steps yet,
      // never a daily cap
      else if (kind === 'steps' && !r.awarded && r.duplicate) setXpNote(t('Already collected today'));
      else if (kind === 'steps' && !r.awarded && r.notDone) setXpNote(t('Steps still syncing'));
      else if (r.capped && !r.awarded) setXpNote(t('Daily Energy limit reached'));
      setXp(r?.awarded ?? 0);
    }).catch(() => { if (live) setXp(0); });
    return () => { live = false; };
  }, [stats, kind]);
  const completion = stats?.completion ?? (kind === 'workout' ? 100 : undefined);
  const title = kind === 'workout'
    ? (completion === 100 ? t('Perfect Workout!') : t('Workout Complete!'))
    : kind === 'meal'
      // owner spec header: the meal flow is the day's calories reached (owner, 2027-01-01), never a macro target
      ? t('Meal Logged!')
      : t('Step Goal Smashed!');
  const n = (v: number | undefined) => (v === undefined ? null : v);
  // energy follows the unit chosen in Settings (stored in kcal)
  const units = useUnits();
  const energy = stats?.kcal === undefined ? null : Math.round(units.energyValue(stats.kcal));
  const kj = units.energyUnit === 'kJ';
  const cards: Array<{ key: string; icon: (delay: number) => React.ReactNode; value: number | null; suffix?: string; prefix?: string; label: string; gold?: boolean }> = [
    // the server's award for this log, in the one reward currency: the Energy the chest screens count up
    { key: 'xp', icon: (d) => <BoltIcon size={22} color={GOLD} delay={d} />, value: xp, prefix: '+', label: t('Energy'), gold: true },
    ...(kind === 'workout' ? [
      { key: 'done', icon: (d) => <TargetCheckIcon size={22} color={ACCENT} delay={d} />, value: n(completion), suffix: '%', label: t('Completed') },
      { key: 'kcal', icon: (d) => <FlameIcon size={22} color={ACCENT} delay={d} />, value: energy, label: kj ? t('kJ burned') : t('kcal burned') },
    ] : kind === 'meal' ? [
      { key: 'kcal', icon: (d) => <PlateIcon size={22} color={ACCENT} delay={d} />, value: energy, label: kj ? t('Meal kJ') : t('Meal kcal') },
      { key: 'protein', icon: (d) => <MuscleIcon size={22} color={ACCENT} delay={d} />, value: n(stats?.protein), suffix: 'g', label: t('Protein') },
    ] : [
      { key: 'steps', icon: (d) => <SneakerIcon size={22} color={ACCENT} delay={d} />, value: n(stats?.steps), label: t('Steps') },
      { key: 'kcal', icon: (d) => <FlameIcon size={22} color={ACCENT} delay={d} />, value: energy, label: kj ? t('kJ burned') : t('kcal burned') },
    ]),
  ];
  // Each card's pop sound and tap land on the frame it reaches its place: they are driven by the
  // card's own motion, not a timer, so a slow frame cannot leave the sound ahead of the picture (proof:sfxsync).
  const cardsIn = useRef(new Set<number>());
  const onCardMove = (i: number) => (v: Record<string, unknown>) => {
    if (calm || cardsIn.current.has(i) || !(Number.parseFloat(String(v.x)) >= -0.75)) return;
    cardsIn.current.add(i);
    sfxOr('cardPop', () => sfx.pop(i), i); void haptic('light');
  };
  // The Energy card's chime and tap land on the frame its count reaches the award (the count's last frame,
  // where its number pops; proof:sfxsync). The award arriving from the server is not seen by itself: the
  // card is still off screen then.
  const xpChimed = useRef(false);
  const xpLanded = () => { if (calm || !xp || xpChimed.current) return; xpChimed.current = true; sfx.chime(); void haptic('medium'); };

  // ONE total changes at a time (Codex r10): the cards still arrive together, 90 ms apart, but their
  // numbers take turns, left to right. A card counts (COUNT_MS), its final value is held
  // (COUNT_HOLD_MS), and only then does the next one start. A turn is handed on by the count's own
  // last frame, not a timer, so a slow frame can never put two counts on screen together. The Energy
  // card's value is the server's answer: while it is still out the other cards take their turns, and
  // it takes the next free turn when it lands (the beat never waits on the network).
  const [open, setOpen] = useState(calm);
  const [turn, setTurn] = useState<number | null>(null);
  const [done, setDone] = useState<ReadonlySet<number>>(() => new Set());
  const turnNow = useRef(turn);
  turnNow.current = turn;
  const pass = useRef(0);
  useEffect(() => () => window.clearTimeout(pass.current), []);
  const finish = (i: number) => { setDone((d) => new Set(d).add(i)); setTurn(null); };
  // a count that ended just before the camera moves is closed after the move: closing it redraws the cards
  const quietNow = useRef(quiet);
  quietNow.current = quiet;
  const waiting = useRef<number | null>(null);
  useEffect(() => { if (!quiet && waiting.current !== null) { const i = waiting.current; waiting.current = null; finish(i); } }, [quiet]);
  const handOn = (i: number) => {
    if (turnNow.current !== i) return;
    turnNow.current = null; // handed on once
    cue?.current?.({ at: 'landed', i, of: cards.length, last: !cards.some((c, k) => k !== i && c.value !== null && c.value !== 0 && !done.has(k)) });
    pass.current = window.setTimeout(() => { if (quietNow.current) waiting.current = i; else finish(i); }, COUNT_HOLD_MS);
  };
  useEffect(() => {
    if (calm) return;
    const id = window.setTimeout(() => setOpen(true), (CARD_AT + 0.2) * 1000);
    return () => window.clearTimeout(id);
  }, [calm]);
  // the next card with a value and no turn yet; a 0 has nothing to count
  const next = cards.findIndex((c, i) => c.value !== null && !done.has(i));
  useEffect(() => {
    if (calm || settle || !open || quiet || turn !== null || next < 0) return;
    if (cards[next].value === 0) finish(next); else { setTurn(next); cue?.current?.({ at: 'count', i: next, of: cards.length }); }
    // cards is rebuilt every render; next and turn say all that matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calm, settle, open, quiet, turn, next]);
  const counted = useRef(onCounted);
  counted.current = onCounted;
  const allCounted = calm || (open && turn === null && next < 0);
  useEffect(() => { if (allCounted) counted.current?.(); }, [allCounted]);
  return (
    <>
      <motion.h2 {...squash(calm, 0.14)} className="font-display text-4xl font-bold leading-none text-center" style={{ color: WHITE, originY: 1 }}>{title}</motion.h2>
      <div className="ff-win-cards relative mt-6 grid grid-cols-3 gap-2" data-testid="win-summary-cards">
        {cards.map((card, i) => (
          <motion.div key={card.key}
            initial={calm ? false : { opacity: 0, x: -24, scale: 0.8 }} animate={{ opacity: 1, x: 0, scale: calm ? 1 : [0.8, 1.12, 1] }}
            transition={calm ? { duration: 0 } : { x: springAt(CARD_AT + i * STAGGER), opacity: springAt(CARD_AT + i * STAGGER), scale: popT(CARD_AT + i * STAGGER) }}
            onUpdate={calm ? undefined : onCardMove(i)}
            className="rounded-[10px] px-3 py-3"
            style={{ background: CARD, border: `1px solid ${card.gold && xp ? GOLD : LINE}` }}>
            {/* the icon hits just after its card lands */}
            {card.icon(calm ? 0 : CARD_AT + 0.17 + i * STAGGER)}
            <p className="mt-2 font-display text-2xl font-bold leading-none tabular-nums" style={{ color: card.gold ? GOLD : WHITE }}>
              {/* until its turn it shows where it counts from; a value not known yet is a dash, as before */}
              <Odometer value={card.value === null ? null : calm || settle || turn === i || done.has(i) ? card.value : 0} prefix={card.prefix} suffix={card.suffix} calm={calm} settle={settle} total={`summary:${card.key}`}
                onDone={() => {
                  // the chime is the count's own final pop: not the "0" it shows while it waits for its turn
                  if (card.key === 'xp' && turnNow.current === i) xpLanded();
                  handOn(i);
                }} />
            </p>
            <p className="mt-1 text-xs font-semibold" style={{ color: DIM }} data-total-label={`summary:${card.key}`}>{card.label}</p>
          </motion.div>
        ))}
        {/* in the gap over the button, out of the layout: it can arrive while the camera is in on his face, and a line that took up room moved his head */}
        {xpNote && <p className="absolute inset-x-0 top-full mt-1.5 text-xs text-center" style={{ color: DIM }}>{xpNote}</p>}
      </div>
    </>
  );
};

/** Screen 4's quest card: the day's quest for this activity, its bar filling to where it now is. */
const QuestStripImpl: React.FC<{ kind: CatKind; mission: Mission | null; meals?: number; still: boolean }> = ({ kind, mission, still }) => {
  // The meal quest is the calorie row (owner, 2027-01-01): eaten today out of the day's target.
  const food = kind === 'meal';
  const units = useUnits();
  const task = mission?.tasks.find((x) => x.id === (food ? 'calories' : kind));
  const energy = (v: number) => (food ? Math.round(units.energyValue(v)) : v);
  const target = energy(task?.target ?? 1);
  const met = !!task && taskCounts(task.state);
  // calories count as reached from 85%: the number stays the true one, the bar takes its finished colour
  const current = food ? energy(task?.current ?? 0) : met ? target : Math.min(task?.current ?? 0, target);
  const pct = target ? Math.min(100, Math.round((current / target) * 100)) : 0;
  const label = kind === 'workout' ? t('Complete 1 workout') : kind === 'meal' ? t('Reach your calorie goal') : t('Walk {n} steps', { n: target.toLocaleString() });
  return (
    <div className="w-full max-w-sm pt-14" data-testid="win-quest-strip">
      <p className="text-xs font-bold uppercase tracking-wide" style={{ color: DIM }}>{t('Daily Quest')}</p>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className="font-display text-xl font-bold" style={{ color: WHITE }}>{label}</p>
        <p className="text-sm tabular-nums" style={{ color: DIM }}>{current.toLocaleString()} / {target.toLocaleString()}{food ? ` ${units.energyUnit}` : ''}</p>
      </div>
      <div className="mt-2 h-3 overflow-hidden" style={{ background: LINE, clipPath: BAR }}>
        <motion.div className="h-full w-full" style={{ background: met ? ACCENT : WHITE, clipPath: BAR }}
          initial={{ x: still ? `${pct - 100}%` : '-100%' }} animate={{ x: `${pct - 100}%` }}
          transition={still ? { duration: 0 } : { ...SPRING, stiffness: 260, damping: 26, delay: 0.05 }} />
      </div>
    </div>
  );
};

/** Memoised (Codex r10 evidence): the stage re-renders on its own clocks (the button, the beat); this screen's props do not change then. */
export const SummaryScreen = React.memo(SummaryScreenImpl);

/** Memoised (Codex r10 evidence): the stage re-renders on its own clocks (the button, the beat); this screen's props do not change then. */
export const QuestStrip = React.memo(QuestStripImpl);
