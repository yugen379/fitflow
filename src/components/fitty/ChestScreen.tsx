import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { ArrowUp } from 'lucide-react';
import { buzz, haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx, THUMP_LEAD_MS } from './winSfx';
import { ChestArt } from './ChestArt';
import { TIER_ACCENT, tierForStreak, tierSuitFilter } from './fittyTier';
import { ChestTwinkles, XP_FLIGHTS, XpFountain } from './ChestFx';
import { EnergyIcon, EnergyOrb } from './EnergyOrb';
import { XP_ANCHOR } from './xpAnchor';
import { ambient, energyLanded, physOut, reducedMotion, sfxOr, SPRING, springAt, useCalmNow } from './celebrate/motionKit';
import { COUNT_HOLD_MS, COUNT_MS, Odometer } from './celebrate/Odometer';
import { Gleam, IDLE_CYCLE_S, IDLE_PHASE_S } from './celebrate/IdleFx';
import { Hero, ParticleCanvas, Rays, useRig, useStage, World } from './celebrate/stage/Stage';
import { bindChestParts, chestBurst, chestHop, chestLand, chestRattle, chestWindup, type ChestSpot } from './celebrate/stage/chestBeats';
import { RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';

// avoid-ai-design-ignore: M1 M4 (the spring bounce and staggered entrances are the
// owner's brief: Duolingo-grade reward motion)

const WHITE = '#FFFFFF';
const POP = SPRING;
const SLAM = { type: 'spring', stiffness: 700, damping: 22, mass: 0.7 } as const;


// ── Rarity (owner, 2026-12-12; replaces 1 task Basic / 2 Good Day / all Epic) ──
//   Basic     any log today
//   Good Day  today's calories on target
// No Epic chest any more: the full day is the x10 combo instead.
export type ChestLevel = 0 | 1;
export type Combo = 1 | 5 | 10;
export type ChestTier = 'bronze' | 'silver' | 'gold' | 'grand';
const TIER_ART: Record<ChestTier, 0 | 1 | 2> = { bronze: 0, silver: 1, gold: 2, grand: 2 };
const RARITY = ['common', 'rare'] as const;
/** Flat backdrops for each rarity, and the colour of its name. */
const BACKDROP = ['#000000', '#000000'];
/** One soft light behind the chest, in the rarity colour (no flat colour wash). */
const GLOW = ['rgba(201,209,221,0.10)', 'rgba(92,242,192,0.16)'];
const INK = ['#C9D1DD', '#5CF2C0'];
/** A quest chest's name in its own metal. */
const METAL = { bronze: '#CD7F32', silver: '#C9D1DD', gold: '#FFB800', grand: '#FFB800' } as const;
const QUEST_WASH: Record<ChestTier, string> = { bronze: 'rgba(205,127,50,0.20)', silver: 'rgba(201,209,221,0.18)', gold: 'rgba(255,184,0,0.20)', grand: 'rgba(255,215,0,0.22)' };
/** The x10 combo stamp is chest gold; x5 wears the streak tier's accent. */
const STAMP_X10 = '#FFB800';

// ── Chest ──────────────────────────────────────────────────────────────────
/** Taps it takes to open: the first powers it up, the second bursts it. */
export const CHEST_TAPS = 2;
// Milliseconds after the opening tap. The motion AND the vibration read these,
// so every buzz lands on the frame it belongs to.
const LID_MS = 150;       // after the shake; the parent plays the opening sound here
const REWARD_MS = 560;    // the screen is all white: swap the scene behind it
const AMOUNT_MS = 1450;   // "+N" pops over the energy orb
const X5_MS = AMOUNT_MS + 450;  // the x5 stamp slams onto "+N" while the orbs hover
const X10_MS = X5_MS + 500;     // "Full day!" cracks it to x10
export const SETTLED_MS = 3900;  // the counter is right even if no frames were drawn
/** A tap on an opened chest leaves only once its reveal (x10 stamp and roll included) has played. */
export const CHEST_CLOSE_MS = 3400;

// ── The quest chest's Rive art (reward_chest.riv, ChestSM) ────────────────────
// What the file does, in ms from each trigger (60 fps frames in rive/reward_chest/scene.rml):
//   on its first frame it drops in and touches down at frame 16
//   `shake`  a 500 ms rattle; it only starts from idle, and a trigger that arrives while the
//            state machine is blending in or out of it (the first ~80 ms, and 500-600 ms) is lost
//   `open`   squash, then the lid snaps up at frame 9: LID_MS after the trigger, as before
/** The Rive chest touches down this long after its first frame. */
const RIVE_LAND_MS = 267;
/** The rattle before the lid: the parent sets `rattle`, then `open` this much later (inside the Rive shake, so `open` is never lost). */
export const QUEST_RATTLE_MS = 320;
/** The `open` animation is 60 frames; after it the chest is held on its open pose, so the Energy and its flight get every frame. */
const RIVE_OPEN_DONE_MS = 1600;
/** G: a quest chest's back light is built this long after the chest (before its touchdown flares it), its wash and twinkles after the touchdown. */
const QUEST_LIGHT_MS = 120;
const QUEST_AIR_MS = 340;
/** The drawn chest is asked to open a second time this long after the first (see the open effect). */
const OPEN_AGAIN_MS = 120;
/** After the chest is on screen (`onArt`), it settles this long before the rattle. */
export const QUEST_SETTLE_MS = 300;
// A quest chest is one beat of a self-playing flow (review 2026-12-13: 1.5-2 s for the chest):
// its scene swaps and its "+N" lands sooner than the daily chest's, which also plays combo stamps.
const QUEST_REWARD_MS = 380;
/** "+N" pops over the Energy this long after a quest chest's lid. */
export const QUEST_AMOUNT_MS = 700;
/** Seconds between two of a quest chest's balls leaving for the pill. */
const QUEST_BALL_GAP_S = 0.045;
// The chest body is 41% of the artboard's width and sits 65.6% down it.
const RIVE_BODY_X = 0.41;
const RIVE_BODY_Y = 0.656;
/** Width of the chest body on screen, like the drawn chest it replaces. */
const RIVE_BODY_PX = 190;
/** The open chest the Energy bursts out of is this much smaller (the drawn one is 112 px). */
const RIVE_SMALL = 0.5;
/** The scene's ground line and the chest's mouth, as shares of the artboard's height (460). */
const RIVE_GROUND_Y = 390 / 460;
const RIVE_MOUTH_Y = 212 / 460;
/** The particle canvases reach this far past the chest box (px), so a coin is not cut at its edge. */
const STAGE_BLEED = 14;
/** The light of an impact (pale gold: a saturated colour at low alpha on black reads as brown). */
const RAY_LIGHT = '#FFF3C4';
/** The numbers gleam this often once they have settled (s): one quiet sweep, nothing else moves on them. */
const GLEAM_EVERY_S = IDLE_CYCLE_S * 2;
/** The chest box starts 8 px under the chest's name: its art is cut off 16 px down it (24 px clear of the name). */
// A clip, not a mask: a clip is free on the compositor, a mask re-rasters the whole chest on every frame it moves.
const ART_CLIP = 'inset(16px -100vmax -100vmax -100vmax)';

const ChestScreenImpl: React.FC<{
  /** XP paid today, the combo included: exactly what the counter gains. */
  xpToday: number; total?: number; taps: number; open: boolean; onTap?: () => void;
  streak?: number; earned?: ChestLevel;
  /** The multiplier the server paid today. */
  combo?: Combo;
  /** A quest chest (owner spec 2026-12-13): the Energy this chest itself paid, shown as "+N". */
  reward?: number;
  /** A quest chest: its metal, which also names it. */
  tier?: ChestTier;
  /** Given: the balls hover after the lid until this turns true, then fly to the counter. */
  flyNow?: boolean;
  /** Every ball has reached the counter (after flyNow). */
  onFlown?: () => void;
  /** A quest chest: it rattles now (the parent's shake sound and tap are on this frame); `open` follows QUEST_RATTLE_MS later. */
  rattle?: boolean;
  /** The chest art is on screen (after Rive's splash, or at once with the drawn chest). */
  onArt?: () => void;
  /** CONTINUE was pressed while the chest was still paying: the meter takes the whole amount now, with no flight. */
  rush?: boolean;
  /** Quest-only tap-to-upgrade pips; reward remains the server's fixed payout. */
  upgradeTaps?: number;
  onUpgradeTap?: () => void;
}> = ({ xpToday, total = xpToday, taps, open, onTap, streak = 0, earned = 0, combo = 1, reward: paid, tier, flyNow, onFlown, rattle = false, onArt, rush = false, upgradeTaps = 0, onUpgradeTap }) => {
  // the quest chest's own, shorter clock (see QUEST_REWARD_MS)
  const quest = paid !== undefined;
  const REWARD_AT = quest ? QUEST_REWARD_MS : REWARD_MS;
  const AMOUNT_AT = quest ? QUEST_AMOUNT_MS : AMOUNT_MS;
  // The burst and the energy orb wear the streak tier colour, like Fitty.
  const streakTier = tierForStreak(streak);
  const tierLook = tierSuitFilter(streakTier, 'full', 'dark');
  // So do the amount, the meter, the x5 stamp and the rings (owner, 2026-12-22: the colours match the day).
  const { accent, ink: onAccent } = TIER_ACCENT[streakTier];
  // ruby is 3.47:1 on black: large text only, small text stays white
  const smallInk = streakTier === 'blaze' ? WHITE : accent;
  // the opening's timers are set once: read here, a day that turns while it plays gives the new colour
  const accentNow = useRef(accent);
  accentNow.current = accent;
  // Live: a tap-to-skip settles this screen in place (it is not remounted, so the Rive chest keeps playing).
  const still = useCalmNow();
  // The quest chest's "+N" has counted and been held (COUNT_HOLD_MS): only then do its balls fly. The stage's
  // clock (flyNow) assumes the count started on time; on a busy phone it starts late, and the flight cut its
  // hold to 200 ms (Codex r10 evidence). A second past flyNow the balls go whatever the count is doing.
  const [amountHeld, setAmountHeld] = useState(false);
  const [upgradePulse, setUpgradePulse] = useState(false);
  const lastQuestTier = useRef(tier);
  useEffect(() => {
    if (!quest || !tier || tier === lastQuestTier.current) { lastQuestTier.current = tier; return; }
    lastQuestTier.current = tier;
    setUpgradePulse(true);
    const id = window.setTimeout(() => setUpgradePulse(false), 420);
    return () => window.clearTimeout(id);
  }, [quest, tier]);
  const heldTimer = useRef(0);
  const onAmountDone = useCallback(() => {
    if (heldTimer.current) return;
    heldTimer.current = window.setTimeout(() => setAmountHeld(true), COUNT_HOLD_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(heldTimer.current), []);
  const [flyLate, setFlyLate] = useState(false);
  useEffect(() => {
    if (flyNow !== true) return;
    const id = window.setTimeout(() => setFlyLate(true), 1000);
    return () => window.clearTimeout(id);
  }, [flyNow]);
  const flying = flyNow === true && (amountHeld || flyLate || rush || still);
  const hold = flyNow === false || (flyNow === true && !flying);
  // Quest chests (bronze / silver / gold) play the reward_chest scene: drawn by the app (no
  // splash), or the .riv when RIVE_SCREENS.questChest is on. The daily Basic / Good Day
  // chest keeps its own ChestArt.
  const riveArt = useRiveArt(tier === undefined || !RIVE_SCREENS.questChest, tier !== undefined);
  const riveOn = riveArt.mode !== 'fallback';
  const chest = useRef<RiveAssetHandle | null>(null);
  const artCb = useRef(onArt);
  artCb.current = onArt;
  useEffect(() => { if (riveArt.mode !== 'wait') artCb.current?.(); }, [riveArt.mode]);
  // each trigger once per chest: a second `open` would replay the burst
  const fired = useRef({ shake: false, open: false });
  useEffect(() => {
    if (riveArt.mode !== 'rive' || !rattle || open || fired.current.shake) return;
    fired.current.shake = true;
    chest.current?.fire('shake');
  }, [riveArt.mode, rattle, open]);
  useEffect(() => {
    if (riveArt.mode !== 'rive' || !open || fired.current.open) return;
    fired.current.open = true;
    chest.current?.fire('open');
    // A trigger that lands while the state machine blends in or out of a rattle is lost (a
    // tap-to-skip can open at any moment). The drawn chest is asked once more, past the
    // longest blend (80 ms): by then it is in `open` and ignores it, or it opens now.
    if (riveArt.kind === 'drawn') window.setTimeout(() => chest.current?.fire('open'), OPEN_AGAIN_MS);
    // deliberately not cleared: the hold must land even if this effect re-runs
    window.setTimeout(() => chest.current?.hold(), RIVE_OPEN_DONE_MS + (riveArt.kind === 'drawn' ? OPEN_AGAIN_MS : 0));
  }, [riveArt.mode, riveArt.kind, open]);
  // the Rive canvas: sized so the chest body matches the drawn chest, centred in the chest box
  const [stage] = useState(() => {
    const boxW = Math.min(window.innerWidth * 0.92, 360, window.innerHeight * 0.46);
    const boxH = (boxW * 7) / 6;
    const w = Math.round(Math.min(RIVE_BODY_PX / RIVE_BODY_X, window.innerWidth * 1.2));
    const h = Math.round((w * 460) / 400);
    // once the Energy is out, the chest sits where the small drawn chest did, clear of the label under it
    return { w, h, down: Math.round(boxH * 0.22) };
  });
  // The quest chest pays on Continue (flyNow): a skip settles the opening, but the payout
  // still flies its balls into the meter. Only reduced motion lands them without flight.
  const [live] = useState(() => flyNow !== undefined && !reducedMotion());
  const staticScene = still && (!live || rush);
  const final = earned;
  // The first tap may lift it to Good Day, never past what today earned.
  const level = (open ? final : Math.min(final, taps)) as ChestLevel;
  // The server pays one multiplier for the whole day, so today's XP over it is today's base.
  const base = Math.max(0, Math.round(xpToday / combo));

  // ── The stage: one clock for the cues, the springs, the camera and the particles ──
  const floor = useRef<HTMLDivElement | null>(null);
  const counter = useRef<HTMLDivElement | null>(null);
  // the text every particle stays CLEAR_PX away from: the headline, the chest's name, the "+N" and its caption
  const headline = useRef<HTMLHeadingElement | null>(null);
  const nameLine = useRef<HTMLParagraphElement | null>(null);
  const amountBox = useRef<HTMLDivElement | null>(null);
  const caption = useRef<HTMLParagraphElement | null>(null);
  const clearOf = useRef([headline, nameLine, amountBox, caption]).current;
  const stageFx = useStage(still, clearOf);
  const rig = useRig(stageFx);
  const box = useRef<HTMLDivElement | null>(null);
  const artRoot = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => { bindChestParts(rig, () => artRoot.current); }, [rig]);
  // F: the quest chest's lid and lock get their layers, and the scene's own confetti goes, before its first paint: done at 60 ms
  // the confetti had been painted for nothing and the chest was cut into layers a second time in mid-drop
  useLayoutEffect(() => { if (quest && riveArt.mode === 'rive') rig.secondary?.(0, 0); }, [quest, riveArt.mode, rig]);
  const [air, setAir] = useState(quest ? 0 : 2); // 1: the back light is built, 2: the wash and the twinkles too
  useEffect(() => {
    if (!quest || riveArt.mode === 'wait') return;
    const ids = [window.setTimeout(() => setAir((a) => Math.max(a, 1)), QUEST_LIGHT_MS), window.setTimeout(() => setAir(2), QUEST_AIR_MS)];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [quest, riveArt.mode]);
  const airy = air > 1 || open || still;
  // the lid and the lock are found (and given their own layers) as the art arrives, not in the frame it lands
  useEffect(() => { if (riveArt.mode !== 'wait') return stageFx.at(60, () => rig.prime()); }, [riveArt.mode, stageFx, rig]);
  const metal = tier ? METAL[tier] : INK[earned];
  /** Where the chest stands in the box right now (read when a beat fires, never per frame). */
  const spot = (): ChestSpot => {
    const w = box.current?.clientWidth ?? 320;
    const h = box.current?.clientHeight ?? 370;
    if (!riveOn) return { x: w / 2, mouth: h * 0.44, ground: h * 0.76 };
    return { x: w / 2, mouth: h / 2 + (RIVE_MOUTH_Y - RIVE_BODY_Y) * stage.h, ground: h / 2 + (RIVE_GROUND_Y - RIVE_BODY_Y) * stage.h };
  };
  // A camera kick on each stamp: the world shakes, the amount and the stamp it lands on do not.
  const kick = () => { stageFx.shake(0.7); rig.hit({ stretch: -2.2, tilt: 40 }); };

  // the chest lands: its pop and a tap, on the frame it touches down
  useEffect(() => {
    if (riveArt.mode === 'wait') return;
    const land = riveArt.mode === 'rive' ? RIVE_LAND_MS : 150;
    const off = stageFx.at(land, () => {
      // a bright pop with a low thump under it (proof:sfxsync: the drop's touchdown)
      sfx.pop(2);
      const at = spot();
      stageFx.particles.ground = at.ground;
      chestLand(stageFx, rig, at, metal);
    });
    // the low thump (fitty_land slowed to 0.7x) is heard THUMP_LEAD_MS into its slice: it starts that much before the touchdown
    const thump = stageFx.at(Math.max(0, land - THUMP_LEAD_MS), () => sfx.thump());
    const stop = buzz([[land, 'medium']]);
    return () => { off(); thump(); stop(); };
    // the landing is played once per chest art; spot and metal are read when it fires
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riveArt.mode]);

  // Anticipation. A quest chest winds up for its rattle (the camera pushes in, the body crouches,
  // the lid and the lock chatter on their own springs); a chest that is tapped flinches under the tap.
  useEffect(() => {
    if (!rattle || open || still) return;
    chestWindup(stageFx, rig);
    const offs = [0, 110, 220].map((ms, n) => stageFx.at(ms, () => chestRattle(stageFx, rig, n)));
    return () => offs.forEach((off) => off());
  }, [rattle, open, still, stageFx, rig]);
  useEffect(() => {
    if (open || taps <= 0 || still) return;
    stageFx.shake(0.3);
    stageFx.push(0.03);
    rig.hit({ stretch: -3, tilt: taps % 2 ? 60 : -60, lid: 200, hang: 160 });
  }, [taps, open, still, stageFx, rig]);

  // A tap that lifts the rarity hits harder than one that does not.
  const heard = useRef<number>(0);
  useEffect(() => {
    if (!open && taps > 0) {
      if (level > heard.current) { sfx.upgrade(level); void haptic('heavy'); }
      else void haptic('medium');
    }
    heard.current = level;
  }, [taps, level, open]);

  const [popped, setPopped] = useState(false);   // the lid is off
  const [reward, setReward] = useState(false);   // the clean scene with the energy
  const [amount, setAmount] = useState(false);   // "+N" is up
  const [stamp, setStamp] = useState<Combo>(1);  // the combo stamp showing
  const [rolled, setRolled] = useState(false);   // "+N" shows the multiplied amount
  const [arrived, setArrived] = useState(0);     // energy balls that reached the counter
  // "+N" has counted and been held: from here the screen waits, alive (Codex r9: no frozen tableau)
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!open) return;
    if (still) { setPopped(true); setReward(true); setAmount(true); setStamp(combo); setRolled(true); setIdle(true); if (!live || rush) setArrived(XP_FLIGHTS); return; }
    // every cue of the reveal is on the stage's timeline: the state, the sound and the motion of a beat start in one frame
    const at = (ms: number, f: () => void) => stageFx.at(ms, f);
    const ids = [
      // impact: the lid goes, the camera lets go of its push-in and shakes, the coins leave
      at(LID_MS, () => { setPopped(true); const s = spot(); stageFx.particles.ground = s.ground; chestBurst(stageFx, rig, s, metal, false, accentNow.current); }),
      // follow-through: the chest steps back and down as the Energy comes out of it; the light settles low
      at(REWARD_AT, () => {
        setReward(true);
        const w = box.current?.clientWidth ?? 320; const h = box.current?.clientHeight ?? 370;
        stageFx.burst({ kind: 'spark', n: 10, x: w / 2, y: h * 0.66, angle: -Math.PI / 2, spread: Math.PI * 1.5, speed: [260, 620], size: [2, 3], colors: [accentNow.current, metal, WHITE], life: [0.3, 0.5], gravity: 500, drag: 3.2, z: [0.7, 1.4], scatter: 24 });
        // the success tap is felt on the frame the Energy bursts out (it was on a timer 80 ms before it; proof:sfxsync)
        void haptic('success');
      }),
      // "+N" pops: its chime and its tap on the same frame as the mount (proof:sfxsync)
      at(AMOUNT_AT, () => { setAmount(true); sfx.chime(); void haptic('medium'); }),
      ...(combo >= 5 ? [at(X5_MS, () => { setStamp(5); kick(); sfxOr('comboStamp', () => sfx.upgrade(1), 1); })] : []),
      ...(combo === 10 ? [at(X10_MS, () => { setStamp(10); kick(); sfxOr('comboStamp', () => sfx.upgrade(2), 2); })] : []),
      at((combo === 10 ? X10_MS : combo === 5 ? X5_MS : AMOUNT_AT) + (combo > 1 ? 160 : 0), () => setRolled(true)),
      // the last count ("+N", or its combo roll) has finished and held: the idle life starts
      at((combo === 10 ? X10_MS : combo === 5 ? X5_MS : AMOUNT_AT) + (combo > 1 ? 160 : 0) + COUNT_MS + COUNT_HOLD_MS, () => setIdle(true)),
      ...(hold ? [] : [at(SETTLED_MS, () => setArrived(XP_FLIGHTS))]),
    ];
    // The vibration score, on the same clock as the motion above.
    const stop = buzz([
      ...(combo >= 5 ? [[X5_MS, 'heavy'] as const] : []),
      ...(combo === 10 ? [[X10_MS, 'heavy'] as const, [X10_MS + 90, 'heavy'] as const] : []),
    ]);
    return () => { ids.forEach((off) => off()); stop(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, still, combo, REWARD_AT, AMOUNT_AT, rush]);
  // a skipped or still chest: no wind-up is left held, the light is at its resting level
  useEffect(() => {
    if (!still) return;
    stageFx.camera.push(0);
    rig.crouch(0);
    stageFx.plate.snap(0);
  }, [still, open, stageFx, rig]);
  // settle: while the screen waits for its button the open chest hops a little, and lands with weight
  useEffect(() => {
    if (!idle || !reward || still) return;
    return stageFx.every(IDLE_CYCLE_S * 1000, () => chestHop(rig, 0.8), 80);
  }, [idle, reward, still, stageFx, rig]);
  // Continue pressed: the balls go now; the counter is right shortly after even with no frames.
  const flownOnce = useRef(false);
  const flown = useRef(onFlown);
  flown.current = onFlown;
  useEffect(() => {
    // rushed: the amount is in the meter already; say so at once (the flight is not waited for)
    if (open && rush && !flownOnce.current) { flownOnce.current = true; flown.current?.(); return; }
    if (!open || !flying) return;
    if (staticScene) { setArrived(XP_FLIGHTS); if (!flownOnce.current) { flownOnce.current = true; flown.current?.(); } return; }
    const id = window.setTimeout(() => setArrived(XP_FLIGHTS), 1600);
    return () => window.clearTimeout(id);
  }, [open, flying, staticScene, rush]);
  useEffect(() => {
    if (flying && arrived >= XP_FLIGHTS && !flownOnce.current) { flownOnce.current = true; flown.current?.(); }
  }, [arrived, flying]);

  const onArrive = (n: number) => {
    setArrived((a) => Math.max(a, n + 1));
    // each ball landing: its collect sound and a light tap; the last one a success
    energyLanded(n, n === XP_FLIGHTS - 1);
  };

  const gain = paid ?? xpToday;
  const before = Math.max(0, total - gain);
  const shown = arrived >= XP_FLIGHTS ? total : before + Math.round(((total - before) * arrived) / XP_FLIGHTS);
  const label = paid !== undefined ? paid : rolled ? xpToday : base;

  const names = [t('Basic chest'), t('Good Day chest')];
  const tierName: Record<ChestTier, string> = { bronze: t('Bronze Chest'), silver: t('Silver Chest'), gold: t('Gold Chest'), grand: t('Grand Chest') };
  const art = tier ? TIER_ART[tier] : level;
  const artOpen = tier ? TIER_ART[tier] : final;
  const hint = taps <= 0 ? t('Tap to power it up!') : t('One more!');

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center"
      data-testid="win-chest" data-open={open} data-rarity={RARITY[level]} data-combo={stamp} data-art={riveArt.mode} data-art-kind={riveArt.kind}>
      {/* the whole screen takes the rarity's colour, spreading out from the chest */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true"
        style={{ zIndex: -1, background: '#000' }}>
        {quest && airy && <motion.span key={tier} className="absolute inset-0" aria-hidden="true"
          style={{ background: `radial-gradient(ellipse at 50% 48%, ${QUEST_WASH[tier ?? 'bronze']} 0%, transparent 72%)` }}
          initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: still ? 0 : 0.3 }} />}
        {!reward && level >= 1 && (
          <motion.span className="absolute block rounded-full"
            style={{ left: '50%', top: '46%', width: '240vmax', height: '240vmax', marginLeft: '-120vmax', marginTop: '-120vmax', background: `radial-gradient(circle at 50% 50%, ${GLOW[1]} 0%, transparent 14%)` }}
            initial={still ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING} />
        )}
      </div>

      {/* ── UI layer: outside the World, so the camera never moves it and no particle is drawn near it ── */}
      {/* top right, left of the sound button */}
      {reward && (
        <div ref={counter} {...XP_ANCHOR} className="pointer-events-none fixed flex h-11 items-center"
          style={{ right: 68, top: 'max(0.75rem, env(safe-area-inset-top))', zIndex: 10 }}>
          {/* each ball that lands bumps the icon only: the total rolls up in place, so it reads while it counts (Codex r8) */}
          <p className="flex items-center gap-1.5 font-display text-xl font-bold tabular-nums" style={{ color: accent }}>
            <motion.span key={arrived} className="inline-flex" initial={still || !arrived ? false : { scale: 1.3 }} animate={{ scale: 1 }} transition={POP}>
              <EnergyIcon size={20} />
            </motion.span>
            <span className="flex items-center gap-1.5">
              <Odometer value={staticScene ? total : shown} from={before} pop={false} calm={still} total="meter" /> <span className="text-sm font-semibold" style={{ color: smallInk }}>{t('Energy')}</span>
            </span>
          </p>
        </div>
      )}

      <motion.h2 ref={headline} initial={still ? false : { opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={POP}
        className="text-[13px] font-semibold uppercase tracking-[0.14em] text-center" style={{ color: 'rgba(255,255,255,0.6)' }}>
        {t('Chest unlocked')}
      </motion.h2>
      <motion.p ref={nameLine} key={level} initial={still || !level ? false : { scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
        className="mt-1 font-display text-3xl font-bold leading-none text-center" style={{ color: tier ? METAL[tier] : INK[level] }}>
        {tier ? tierName[tier] : names[level]}
      </motion.p>

      <motion.div ref={box} className="relative mt-2" style={{ width: 'min(92vw, 360px, 46dvh)', aspectRatio: '6 / 7' }} onClick={open ? undefined : quest && onUpgradeTap ? onUpgradeTap : onTap}
        data-no-skip={open || (!onTap && !onUpgradeTap) ? undefined : true} whileTap={open || (!onTap && !onUpgradeTap) ? undefined : { scale: 0.96 }} transition={SPRING}>
        {/* ── The World: back light, particles behind, the chest, particles in front. The camera moves these and nothing else. ── */}
        <World stage={stageFx} origin="50% 52%" className="pointer-events-none absolute inset-0" data-testid="chest-world">
          {quest && upgradePulse && !still && <>
            <motion.span aria-hidden="true" className="absolute left-1/2 top-[43%] block h-20 w-20 rounded-full border-2 border-white"
              initial={{ x: '-50%', scale: 0.25, opacity: 0.9 }} animate={{ scale: 2.3, opacity: 0 }} transition={{ duration: 0.38, ease: physOut }} data-testid="chest-upgrade-ring" />
            {[0, 1, 2, 3, 4, 5].map((i) => <motion.i key={i} aria-hidden="true" className="absolute left-1/2 top-[43%] h-1.5 w-1.5 rounded-full bg-white"
              initial={{ x: 0, y: 0, opacity: 1, scale: 1 }} animate={{ x: Math.cos(i * Math.PI / 3) * 76, y: Math.sin(i * Math.PI / 3) * 76, opacity: 0, scale: 0 }} transition={{ duration: 0.32, ease: physOut }} />)}
          </>}
          {/* back: dark until the lid goes, then one flare of rays that falls back to nothing (the scene has its own resting glow) */}
          {(air > 0 || airy) && <Rays stage={stageFx} color={RAY_LIGHT} size="128%" style={{ left: '50%', top: reward ? '68%' : '46%' }} />}
          <ParticleCanvas stage={stageFx} depth="back" bleed={STAGE_BLEED} />
          {riveOn && (
            // One canvas from the drop to the open idle: it is moved, never remounted. Its own
            // drop, rattle, burst and breathing replace the drawn chest's.
            // From its first frame the art fades out under the chest's name (a soft edge CLEAR_PX
            // below it): the drop comes in under the name, never across it or the quest strip, and
            // nothing of the burst crosses the headline while the amount counts.
            <div className="pointer-events-none absolute inset-0" data-testid="chest-art-clip"
              style={{ clipPath: ART_CLIP }}>
              {/* follow-through of the opening: the chest steps back and down on the spring, and the Energy takes its place */}
              <motion.div className="pointer-events-none absolute left-1/2 top-1/2" data-testid="chest-rive"
                style={{ width: stage.w, height: stage.h, marginLeft: -stage.w / 2, marginTop: -stage.h * RIVE_BODY_Y, transformOrigin: `50% ${RIVE_BODY_Y * 100}%` }}
                initial={false} animate={reward ? { y: stage.down, scale: RIVE_SMALL } : { y: 0, scale: 1 }}
                transition={still ? { duration: 0 } : SPRING}>
                {/* mid: the rig squashes, stretches, tilts and hops the whole chest about the point it stands on;
                    its lid and lock trail on their own springs (chestBeats) */}
                <Hero rig={rig} origin={`50% ${RIVE_GROUND_Y * 100}%`} className="h-full w-full">
                  <div ref={artRoot} className="h-full w-full">
                    <RiveAsset ref={chest} name="reward_chest" fallback={null} placeholder={null} {...riveArt.props}
                      bools={{ isLegendary: false }} style={{ width: '100%', height: '100%' }} />
                  </div>
                </Hero>
              </motion.div>
            </div>
          )}
          {!reward && !riveOn && (
            <Hero rig={rig} origin="50% 80%" className="absolute inset-0">
              {/* idle: a little hop now and then */}
              <motion.div key={open ? 'opening' : `idle${taps}`} className="absolute inset-0" style={{ originY: 0.8 }}
                animate={open || still ? { y: 0, scaleX: 1, scaleY: 1 } : { y: [0, 0, -20, 0, 0], scaleX: [1, 1.07, 0.96, 1.05, 1], scaleY: [1, 0.92, 1.05, 0.95, 1] }}
                transition={open || still ? { duration: 0 } : { duration: 0.7, times: [0, 0.2, 0.5, 0.8, 1], delay: 0.9, repeat: Infinity, repeatDelay: 1.1 }}>
                {/* a tap: squash hard, then jump */}
                <motion.div key={popped ? 'popped' : open ? 'shaking' : rattle ? 'rattle' : taps} className="absolute inset-0 flex items-center justify-center" style={{ originY: 0.8 }}
                  initial={still ? false : popped ? { scaleX: 1.2, scaleY: 0.7 } : open || rattle ? { x: 0, scaleX: 1, scaleY: 1 } : taps ? { scaleX: 1.35, scaleY: 0.6 } : { y: -260, scaleX: 0.7, scaleY: 0.7 }}
                  animate={
                    still ? { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 }
                      : popped ? { y: [0, -26, 0], scaleX: [1.2, 1.14, 1], scaleY: [0.7, 1.14, 1] }
                        : open ? { rotate: [0, -8, 8, -8, 8, 0], scaleX: 1.08, scaleY: 0.9 }
                          : rattle ? { rotate: [0, -5, 5, -6, 6, -8, 8, 0], scaleX: 1.04, scaleY: 0.95 }
                            : taps ? { y: [0, -52, 0, 0], scaleX: [1.35, 0.86, 1.1, 1], scaleY: [0.6, 1.16, 0.9, 1], rotate: [0, 7, 0, 0] }
                              : { y: 0, scaleX: 1, scaleY: 1 }
                  }
                  transition={popped ? { duration: 0.35, ease: physOut } : open ? { duration: LID_MS / 1000, ease: physOut } : rattle ? { duration: QUEST_RATTLE_MS / 1000, ease: physOut } : taps ? { duration: quest ? 0.22 : 0.55, ease: physOut } : POP}>
                  <ChestArt size={250} open={popped} tier={art} fling={!still} still={still} />
                </motion.div>
              </motion.div>
            </Hero>
          )}
          {!open && !still && airy && <ChestTwinkles level={level} color={accent} />}
          {/* the open chest the energy bursts out of (the daily chest's own art); its mouth sits on `floor` */}
          {reward && !staticScene && !riveOn && (
            <div className="pointer-events-none absolute left-1/2 top-[74%] -translate-x-1/2 -translate-y-[52%]">
              <Hero rig={rig} origin="50% 90%"><ChestArt size={112} open tier={artOpen} still /></Hero>
            </div>
          )}
          {/* the Energy's birth: one ring from the chest mouth, once (its sparks are the stage's) */}
          {reward && !still && (
            <div className="pointer-events-none absolute left-1/2 top-[66%] h-0 w-0" aria-hidden="true">
              <motion.span className="absolute block rounded-full" style={{ left: -40, top: -40, width: 80, height: 80, border: `3px solid ${accent}` }}
                initial={{ scale: 0.3, opacity: 0.9 }} animate={{ scale: 3.2, opacity: 0 }} transition={{ duration: 0.55, ease: physOut }} />
            </div>
          )}
          {/* front: coins, foil and sparks nearer than the chest, stretched along their way */}
          <ParticleCanvas stage={stageFx} depth="front" bleed={STAGE_BLEED} />
        </World>

        {reward && (
          <>
            {/* above the full-screen energy canvas (z 20): the amount is never under a particle */}
            <div className="pointer-events-none absolute inset-x-0 top-[6%] flex flex-col items-center" style={{ zIndex: 21 }}>
              {/* its room is kept from the first frame of the reward (the balls stay clear of it before
                  it shows), and it comes in without a bounce: the number holds still while it counts */}
              <div ref={amountBox} className="flex h-12 min-w-[9rem] items-center justify-center" data-testid="chest-amount" data-flying={quest ? flying : undefined}>
              {amount && (
                <motion.p initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }}
                  transition={still ? { duration: 0 } : SPRING}
                  className="font-display text-5xl font-bold leading-none tabular-nums" style={{ color: stamp === 10 ? STAMP_X10 : accent }}>
                  {/* settled, it only gleams (a light through its own glyphs, every other cycle): the number itself never moves */}
                  <Gleam on={idle} color={stamp === 10 ? STAMP_X10 : accent} phase={IDLE_PHASE_S} every={GLEAM_EVERY_S}>
                    <Odometer value={label} prefix="+" from={paid !== undefined ? 0 : base} calm={still} total="chest:amount" onDone={quest ? onAmountDone : undefined} />
                  </Gleam>
                </motion.p>
              )}
              </div>
              {/* the combo stamp: drops from above, slams, the camera kicks */}
              {stamp > 1 && (
                <motion.div key={stamp} className="mt-2 flex items-center gap-2" data-testid="chest-combo"
                  initial={still ? false : { scale: 3.2, opacity: 0, rotate: -14, y: -40 }}
                  animate={{ scale: 1, opacity: 1, rotate: -6, y: 0 }} transition={SLAM}>
                  <span className="rounded-[10px] px-3 py-1 font-display text-3xl font-extrabold leading-none tabular-nums"
                    style={{ background: stamp === 10 ? STAMP_X10 : accent, color: stamp === 10 ? '#000' : onAccent }}>
                    ×{stamp}
                  </span>
                  <span className="font-display text-sm font-bold uppercase tracking-wide" style={{ color: WHITE }}>
                    {stamp === 10 ? t('Full day!') : t('{n}-day combo', { n: Math.max(5, streak) })}
                  </span>
                </motion.div>
              )}
              {/* a ring snaps out of the stamp as it lands */}
              {stamp > 1 && !still && (
                <motion.span key={`ring${stamp}`} aria-hidden="true" className="pointer-events-none absolute block rounded-full"
                  style={{ top: 70, width: 60, height: 60, border: `5px solid ${stamp === 10 ? STAMP_X10 : accent}` }}
                  initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: 5, opacity: 0 }} transition={{ duration: 0.5, ease: physOut }} />
              )}
            </div>
            {staticScene && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[16%] top-[28%] flex flex-col items-center justify-center">
                <EnergyOrb size={180} filter={tierLook} />
                {/* the quest chest's own art is already on screen, open, under the orb */}
                {!riveOn && <div className="-mt-9"><ChestArt size={130} open tier={artOpen} still /></div>}
              </div>
            )}
            <div ref={floor} className="absolute left-1/2 top-[74%] h-0 w-0" aria-hidden="true" />
            <motion.p initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={springAt((AMOUNT_AT - REWARD_AT) / 1000)}
              ref={caption} className="pointer-events-none absolute inset-x-0 top-[90%] text-center text-sm font-bold" style={{ color: WHITE, zIndex: 21 }} data-testid="chest-caption">
              {/* a quest chest pays on top of the log's own Energy (the summary card): say so */}
              {paid !== undefined ? t('Chest bonus Energy') : t('Energy earned today')}
            </motion.p>
          </>
        )}
      </motion.div>

      {/* the tap pips and the hint; their space stays after opening */}
      <div className="mt-2 flex h-7 items-center gap-4" aria-hidden="true" data-testid={quest ? 'quest-upgrade-pips' : undefined}>
        {quest && !open && Array.from({ length: 3 }, (_, n) => <motion.span key={n} className="block rounded-full"
          style={{ width: n < upgradeTaps ? 14 : 10, height: n < upgradeTaps ? 14 : 10, background: n < upgradeTaps ? METAL[tier ?? 'bronze'] : 'rgba(255,255,255,.25)' }}
          animate={n === upgradeTaps - 1 && !still ? { scale: [1, 1.3, 1] } : { scale: 1 }} transition={{ duration: 0.2 }} />)}
        {!open && !!onTap && Array.from({ length: CHEST_TAPS }, (_, n) => (
          <motion.span key={`${n}-${n === taps}`} className="flex items-center justify-center rounded-full"
            style={{
              width: n === taps ? 28 : 22, height: n === taps ? 28 : 22,
              background: n === taps ? WHITE : n < taps ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.14)',
            }}
            animate={n === taps && !still ? { y: [0, -4, 0] } : { y: 0 }}
            transition={n === taps && !still ? ambient(0.8) : { duration: 0 }}>
            {n >= taps && <ArrowUp size={n === taps ? 18 : 13} strokeWidth={3.5} color={n === taps ? BACKDROP[level] : 'rgba(255,255,255,0.55)'} />}
          </motion.span>
        ))}
      </div>
      <p className="mt-2 h-5 text-sm font-bold text-center" style={{ color: WHITE }} data-testid={quest ? 'quest-upgrade-hint' : undefined}>
        {quest && onUpgradeTap ? '' : open || !onTap ? '' : hint}
      </p>

      {/* the impact light. The drawn chest moves into its reward pose in plain sight, so its light is an
          impact frame: nothing before the lid, full on the frame it goes, gone 0.2 s later (it used to be a
          white flood that hid the lid for half a second). The daily chest still swaps its art behind the
          flood, so it keeps it. */}
      {open && !still && (riveOn ? (
        <motion.div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 30 }} aria-hidden="true" data-testid="chest-bloom"
          initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 0.8, 0] }}
          transition={{ duration: (LID_MS + 200) / 1000, times: [0, LID_MS / (LID_MS + 200), (LID_MS + 1) / (LID_MS + 200), 1], ease: physOut }}>
          <span className="absolute block"
            style={{ left: '50%', top: '44%', width: '84vmin', height: '84vmin', marginLeft: '-42vmin', marginTop: '-42vmin',
              background: 'radial-gradient(circle, rgba(255,253,240,0.95) 0%, rgba(255,246,214,0.45) 28%, transparent 58%)' }} />
        </motion.div>
      ) : (
        // a soft warm light swells from the chest, peaks for ~100ms while the scene swaps, then clears
        <motion.div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 30 }} aria-hidden="true"
          initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ duration: (REWARD_AT + 260) / 1000, times: [0, (REWARD_AT - 60) / (REWARD_AT + 260), (REWARD_AT + 40) / (REWARD_AT + 260), 1], ease: physOut }}>
          <span className="absolute block"
            style={{ left: '50%', top: '52%', width: '150vmin', height: '150vmin', marginLeft: '-75vmin', marginTop: '-75vmin',
              background: 'radial-gradient(circle, #FFFFFF 0%, rgba(255,250,225,0.96) 34%, rgba(255,240,190,0.4) 52%, transparent 70%)' }} />
        </motion.div>
      ))}
      {reward && !staticScene && <XpFountain color={accent} floor={floor} counter={counter} onArrive={onArrive} hold={hold} gap={quest ? QUEST_BALL_GAP_S : undefined} pulse={idle} clear={clearOf} />}
    </div>
  );
};

/** Memoised (Codex r10 evidence): the stage re-renders on its own clocks (the button, the beat); this screen's props do not change then. */
export const ChestScreen = React.memo(ChestScreenImpl);
