# Celebration flows: build contract (owner, 2026-12-13)

Source of truth: the owner's written spec (in the session; Figma page "Celebration Flows",
file awz2JtbYVAf2ill85bLHQ1). Follow it EXACTLY, with one replacement: every "Gems/Coins"
is our green Energy balls (`EnergyOrb`), and Energy == server-paid XP. Owner order for
every chest: balls burst OUT and hover; the counter is untouched; only on CONTINUE /
CLAIM REWARDS do they fly to the top-right Energy counter (it rolls up), then next page.

Owner overrides recorded: one-flow-per-meal (spec gives meals the full 5 screens) and
per-category streaks next to the master streak. The master streak number stays single-sourced
(profile.streak). Badges/crests use ONLY the tier palette (fittyTier: Day 1-6 #9DFF00,
7-13 Cherry Cola + Ruby, 14-29 Teal Ocean, 30+ gold/violet). No emoji glyphs in UI: draw
icons (lucide or SVG). Pure #000 background, CTAs = existing `btn-slab` 52px, radius <= 10px,
no card-in-card. Reduced motion: every screen has a still version. Back button closes.

## Flow per activity (kind = workout | meal | steps)
1 Summary   (existing StatsScreen, extended: workout = XP / Completion % / kcal, title
            "Workout Complete!" or "Perfect Workout!"; meal = XP / meal kcal / protein g,
            "Meal Logged!" or "Macro Target Hit!"; steps = XP / steps / kcal, "Step Goal Smashed!")
2 Category streak  (first of that kind today only): grey category-flame ignites, odometer
            prev -> count, M..S bar checks today. Master flame ignites if first mission today.
3 Category badge   "WORKOUT|NUTRITION|STEPS BADGE UNLOCKED!" (first ever) / "... Powered Up!";
            crest drops over rotating rays; milestone (7/14/30) = old badge cracks -> morphs;
            else particle pulse. Subtext "{n}-Day Streak • Badge color evolved based on your streak!",
            tier progress pill. CTA "EQUIP & CONTINUE".
4 Quest + chest    quest card (workout: Complete 1 workout; meal: Log 3 meals; steps: Walk {goal}
            steps), bar fills, Bronze/Silver/Gold chest +15/+20/+25 Energy (server pays,
            claimQuestChest). Hover -> fly on CONTINUE.
5 Home      (skipped when all 3 missions now complete -> Grand Finale).

## Grand Finale (all 3 missions complete, once per day)
G1 3 badges fly in (left, bottom, right) -> Trifecta Crown; master flame Super state; confetti.
   "ALL DAILY MISSIONS COMPLETE!" / "Trifecta Lockup & Super Streak Ignited!" -> "OPEN GRAND CHEST"
G2 Grand chest drops (bounce + shake), tap or auto 1s, 3 rattles + drumroll, lid blasts:
   +100 Energy and 2x XP potion hover -> "CLAIM REWARDS" (balls fly to counter).
G3 "2x XP BOOST ACTIVATED!" + subtext -> CONTINUE
G4 League: 5 rows around user; +100 Trifecta bonus XP lands; user row lifts, climbs, crosses
   "▲ PROMOTION ZONE" (real league data only). -> CONTINUE
G5 Home: 3 mission rings ✓ with badges, Super Streak flame, footer banner
   "Perfect Trifecta Day! Come back tomorrow to keep your streak alive and evolve your badges."

## File ownership (agents edit ONLY their files)
- SERVER agent: functions/src/** (new callables claimQuestChest(kind), claimTrifecta();
  2x boost in awardXp: users/{uid}.xpBoostUntil, 30 min OR tomorrow's first session),
  src/services/xpService.ts (client wrappers + boost read), firestore.rules if needed,
  functions tests. Server is truth; client never invents amounts.
- SCREENS agent: new src/components/fitty/celebrate/categoryStreaks.ts,
  CategoryStreakScreen.tsx, BadgeScreen.tsx, BadgeCrest.tsx (workout dumbbell crest,
  nutrition leaf&bowl crest, steps winged sneaker crest, trifecta crown), CategoryFlame.tsx.
- GRAND agent: new src/components/fitty/celebrate/GrandFinale.tsx, GrandChest.tsx,
  BoostScreen.tsx, LeagueSurge.tsx, GrandFinaleHost.tsx (event 'fitty:grand-finale').
- INTEGRATION agent: FittyVictoryStage.tsx, WinScreens.tsx, ChestScreen.tsx/ChestFx.tsx
  (hover-then-fly-on-continue), LogChestHost.tsx (meal -> victory flow; water/wellness keep
  the chest), fittyVictory.ts, App.tsx mount, Home: TodayMission.tsx, FittyHomeCard.tsx
  (ring badges, Super flame, Perfect Trifecta footer).
- New t('…') strings: each agent lists them in docs/CELEBRATION_I18N.txt (one per line);
  the lead adds the locales at the end. Do not edit src/i18n/locales yourselves.

## Rules for agents
Do not run proof:* gates or emulators (shared ports); run `npx tsc --noEmit -p .` and
`npx eslint <your files>` only. Do not commit, push, deploy, or touch the phone.
Import other agents' modules by the names above; if one does not exist yet, code against
the contract and note it.

## Exact interfaces (code against these)
```ts
// celebrate/categoryStreaks.ts  (SCREENS)
export type CatKind = 'workout' | 'meal' | 'steps';
export interface CatStreak { kind: CatKind; count: number; prev: number; week: WeekDay[]; firstToday: boolean; everBadge: boolean }
export const loadCatStreak: (profile: UserProfile, kind: CatKind) => Promise<CatStreak>;
export const loadAllCatStreaks: (profile: UserProfile) => Promise<Record<CatKind, CatStreak>>;
// CategoryStreakScreen.tsx  <CategoryStreakScreen data={CatStreak} masterIgnite={boolean} />
// BadgeScreen.tsx           <BadgeScreen kind={CatKind} streak={number} unlocked={boolean} />  (unlocked = first ever)
// BadgeCrest.tsx            <BadgeCrest kind={CatKind | 'trifecta'} streak={number} size={number} state?={'idle'|'drop'|'crack'|'pulse'} />

// xpService.ts (SERVER)
export const claimQuestChest: (uid: string, kind: CatKind) => Promise<{ awarded: number; points: number } | null>; // 15/20/25, once per kind per day, only when that quest is done
export const claimTrifecta: (uid: string) => Promise<{ chest: number; bonus: number; points: number; boostUntil: number } | null>; // 100 + 100, once per day, only when mission complete
export const boostActiveUntil: (profile: UserProfile) => number; // ms epoch, 0 if none

// ChestScreen (INTEGRATION) gains props: reward?: number; tier?: 'bronze'|'silver'|'gold'|'grand';
//   flyNow?: boolean  -> balls hover after open, fly to XP_ANCHOR only when flyNow flips true.
// GrandFinaleHost (GRAND): window event 'fitty:grand-finale' (no detail). INTEGRATION dispatches it
//   when the victory stage closes and today's mission is complete and not shown today
//   (localStorage ff_grand_${uid} = dayKey).

## Owner rule 2026-12-13 (overrides meal chest above)
Only the FIRST meal logged each day opens the common chest. Later meals that day open no chest at
all. The next chest comes when the day's mission is finished (Grand Finale).
