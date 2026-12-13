# Figma vs app: celebration screens (2026-12-13)

**Sources**
- **Figma:** file `awz2JtbYVAf2ill85bLHQ1`, page "Celebration Flows" (`4:2`). Frames are 360×760 wireframes.
- **App:** the QA harness (`zz-preview/qa/flow.html` and `celebrate.html`) at 390×844 @2x with reduced motion, so every screen was measured in its final, settled pose.

**How to compare**
- **Horizontal:** both use 24px side margins. The Figma content width is 312px, the app's is 342px, so a full-width Figma element should be 342px wide in the app.
- **Vertical:** multiply Figma y by 844/760 ≈ 1.11 to compare.
- **Fonts:** both use Bricolage Grotesque for display text, which loads in the app. Figma "ExtraBold" is weight 800.

**Figma is a wireframe.** The hero art (Fitty, chests, crests) is a 170px placeholder circle at y 90–260. The type, spacing, CTA, colours and top-right counter are the parts meant to be matched. The art is not.

The Figma frames were also updated to the owner decisions of 2026-12-13; see the last section.

## Shared to every screen (fix once)

| # | Element | Figma | App now | Change in |
|---|---|---|---|---|
| S1 | Bottom CTA width | Full width: 312px at 24px margins, so **342px** in the app | 320px (`max-w-xs`). On summary and streak screens it's 252px plus a 56px share button | `FittyVictoryStage.tsx:508` and `celebrate/GrandFinale.tsx:255`: replace `max-w-xs` with `w-full` (keep share as a separate small control, or move it to the top bar) |
| S2 | CTA bottom gap | 28px (760−732), so **31px** in the app | 32px | OK (within 1px) |
| S3 | CTA size, radius, colour | 52px tall, radius 10, #CCFF00, label 16px / 800 / #000 | 52px, radius 10px, rgb(204,255,0), label 16px / 800 / #06070A | OK |
| S4 | Top-right Energy counter | On **every** frame: "240", 14px Bold #CCFF00, with an energy ball | On quest chest and Grand Chest only, at **20px** / 700 and labelled "485 **XP**". **Missing** on summary, streak, badge, G1, G3, G4 | `WinScreens.tsx` / `FittyVictoryStage.tsx` header: show the Energy pill on all screens at 14–16px; drop the "XP" suffix, because the Energy meter counts Energy |
| S5 | Muted label colour | #8A929C | rgba(255,255,255,0.62) ≈ #9E9E9E on black | All `DIM` constants. Optional: use #8A929C for an exact match |

## A/B/C · Screen 1: Summary (`WinScreens.tsx` SummaryScreen)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | 26px / 800 at y 290 (38%) | `text-4xl` **36px / 700**, at y 570 (68%) | `WinScreens.tsx:119/486`: 26–28px, `font-extrabold` (800) |
| Hero to title | Hero placeholder 170px; title at 38% of height | Fitty clip 312px; title at 68% | Layout choice; keep the bigger Fitty, but tighten the gap between hero and title |
| Stat cards | 99×96, r10, #12161B, 8px gap, 1px stroke (XP card #FFB800, others white 8%) | 109×106, r10, #12161B, 8px gap, **0.8px** stroke, XP #FFB800, others white 10% | Stroke: 1px, at `rgba(255,255,255,0.08)` |
| Stat value | 22px / 800 | 24px / 700 | 22px, `font-extrabold` |
| Stat label | 12px / 500 / #8A929C | 12px / 600 / white 62% | Weight 500 |
| Stat icon | 18px glyph at top-left of the card | Animated icon ~22px | OK |

## A/B/C · Screen 2: Category streak (`celebrate/CategoryStreakScreen.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | 26px / 800 | 24px / 700 | 26px / 800 |
| 7-day tracker circles | 32px, 12px gap (44px pitch), done = tier colour, todo = #1E242B, check 13px bold #000 | 40px in 44px columns at a 48px pitch; done = tier colour (Ruby at day 7); todo = white 10% | Circles 32–36px with a 12px gap. Todo #1E242B is optional |
| Tracker empty in the **demo flow** | — | The `cat-week` row renders empty in `flow.html`, because `zz-preview/qa/mockCat.ts` returns `week: []`. The real `categoryStreaks.ts` fills it | Demo-only: the mock should return 7 days |
| Flame colours | Lime placeholder | Existing tier flame (Ruby at day 7) | **Keep** (owner: flame colours unchanged) |

## A/B/C · Screen 3: Badge (`celebrate/BadgeScreen.tsx`, `BadgeCrest.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | 26px / 800, white | 24px / 800 | 26px |
| Subtitle | 14px / 400 / #8A929C | 14px / 500 / white 62% | Weight 400 |
| Tier pill track | 264×10, r5, #1E242B | ~260×10, white 10% | OK. #1E242B is an option |
| Pill caption | 12px / 500 | 12px / 600 | OK |
| Crest colour at day 7 | Now **medal gold** #FFD700 (updated) | Ruby #C4122F (the old Fitty tier palette) | `BadgeCrest.tsx`: medal tiers. The main session already owns this change |
| Next-colour text | "Gold (day 7) → Emerald at day 14" | "7 days to the next badge colour" | Fine. The pill must count to the **medal** thresholds 3/7/14/30, not to Fitty's 7/14/30 |

## A/B/C · Screen 4: Quest + chest (`WinScreens.tsx` QuestStrip, `ChestScreen.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Quest title | "Daily Quest" 26px / 800, then the quest 16px / 700 | "DAILY QUEST" 12px / 700 eyebrow, then the quest **20px / 700** | Keep the eyebrow style. Quest name 16–18px |
| Progress bar | 200×12, r6, #CCFF00 | Full width (342), **skewed parallelogram**, lime | r6 rounded bar (the radius rule is 8–10 max; the skew reads as decoration) |
| Chest colour | Bronze #CD7F32 / Silver #C9D1DD / Gold placeholder | "Bronze Chest" title in #CD7F32, but the **chest art is steel grey with a lime emblem** | `ChestScreen.tsx` / `ChestArt`: tint the bronze chest's body and bands toward #CD7F32 |
| Reward amount | "+15" (workout), "+20" (meal), "+25" (steps): 28px / 800, lime, Energy balls around it | "+15 **XP**" at **48px** / 700 lime | Show "+15" with an Energy-ball glyph, not "XP" (this is Energy). Size 36–40px |
| Energy ball look | Radial-gradient green ball, 22px | EnergyOrb with **cyan / blue shards** and orbit ribbons | `EnergyOrb.tsx`: shard colour outside the palette; use lime or green |

## Grand G1: Trifecta (`celebrate/GrandFinale.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | 26px / 800 | **34px** / 800, 3 lines (107px tall) | `GrandFinale.tsx:127`: 28px, so it fits in 2 lines |
| Subtitle | 14px / 400 / #8A929C, plain | **Gold pill**, 14px / 700, ink text | Keep the pill (it reads as a reward), or go plain to match Figma. Owner's call |
| Energy counter | Present | Missing | See S4 |

## Grand G2: Grand Chest (`celebrate/GrandChest.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | "Tap the chest!" 26px / 800 | Eyebrow "GRAND CHEST" 12px plus "Rewards unlocked" **28px / 700** | Weight 800 |
| Reward values | "+100" lime and "2x" #FFB800, both 32px / 800; labels 13px / 500 | 36px / 700; labels 14px / 600 | 32px / 800, labels 13px / 500 |
| Reward order | Rewards above the chest | Rewards above the chest | OK |
| Counter | 14px | 20px / 700, "485" | See S4 |

## Grand G3: Boost (`celebrate/BoostScreen.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Title | 26px / 800 | 28px / 800 | OK (±2) |
| Subtext | 14px / 400 / #8A929C | **15px / 400 / white 85%** | 14px, muted |
| Potion | Updated to "lime + gold potion, one soft lime pulse" | Lime liquid, gold cap | OK |

## Grand G4: League (`celebrate/LeagueSurge.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Header | "League" 26px / 800 | Eyebrow "Weekly League" 13px, then "**+200 XP**" 36px lime, then a 14px caption | Spec text: "+100 Bonus XP". The app shows the total (chest + trifecta = 200). Fine, if the caption keeps the "+100 bonus" breakdown |
| Row pitch | 40px (16px text, 1px hairline at white 8%, 10px padding) | **56–57px** rows | `LeagueSurge.tsx`: row height 44–48px |
| Rank number | Inline with the name, same colour | 14px / 700 **lime for every promotion-zone row** | Lime only on "You"; others white 60% |
| Name | 16px / 500 white; You = 16px / 800 lime | Same | OK |
| Points | 16px / 700 #8A929C | **14px** / 700 white 60% | 16px |
| Promotion label | 12px / 700 lime | 11px / 700 lime | 12px |

## Grand G5: Perfect Day Home (`src/components/TodayMission.tsx`)

| Element | Figma | App | Change |
|---|---|---|---|
| Banner text | Updated to "Come back tomorrow to evolve your badges." | `t('Come back tomorrow to evolve your badges.')` | OK (matches the owner file) |

## Figma updates made (owner decisions only, page "Celebration Flows")

| Node | Was | Now |
|---|---|---|
| 4:148 (Meal / 4) | +15 | **+20** |
| 4:226 (Steps / 4) | +15 | **+25** |
| 4:52 / 4:130 / 4:208 | "… Crest (tier colour)" | "… Crest · medal tier" |
| 4:57 / 4:135 / 4:213 | "Day 7 → Day 14 next colour" | "Gold (day 7) → Emerald at day 14" |
| 4:51 / 4:129 / 4:207 | Badge hero ellipse in lime #9DFF00 | Medal gold #FFD700 |
| 4:60 (badge motion note) | Milestones 7/14/30 | Medal tiers 1–2 Bronze, 3–6 Silver, 7–13 Gold, 14–29 Emerald (Fitty teal), 30+ Diamond; milestones 3/7/14/30 |
| 4:125 (meal streak note) | "First meal of the day only" | Plays only at 3/3 meals; flame keeps its existing colours |
| 4:265 / 4:270 (G3) | "Energy potion, electric aura" | Lime-and-gold potion, one soft lime pulse, 30 minutes of double XP |
| 4:296 (G5) | "…keep your streak alive and evolve your badges." | "Come back tomorrow to evolve your badges." |

App screenshots used for this comparison are in `C:\Users\Yugentiran\AppData\Local\Temp\claude\s\671263973806\scratchpad\figma\`.
