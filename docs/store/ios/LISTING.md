# App Store page: copy and paste

Lengths checked: name and subtitle 30, keywords 100, promo 170, description 4000. No other phone system is named (rule 2.3.10).

- **Name:** FitFlow: Fitness & Food Coach
- **Name if that is taken:** FitFlow Calorie & Workout Log
- **Subtitle:** Calories, steps and workouts
- **Category:** Health & Fitness. Second: Food & Drink
- **Price:** Free, with in-app purchases (FitFlow Pro, monthly and yearly, 2 weeks free)
- **Keywords:** calorie,counter,macro,tracker,steps,meal,protein,barcode,running,gym,streak,habit,weight,diet,log
- **Promotional text:** Type a meal the way you say it, and FitFlow does the calorie math. Try FitFlow Pro free for 2 weeks.
- **Support URL:** https://gen-lang-client-0893216108.web.app/support.html
- **Privacy Policy URL:** https://gen-lang-client-0893216108.web.app/privacy
- **Pictures:** 6.9-inch iPhone, 1320 x 2868. Taken from the iPhone build only

## Description

FitFlow is a fitness and food tracker with a coach built in. Log what you eat, count your steps, record your walks, runs and rides, and get a daily calorie target that adjusts to what your body actually does.

LOG FOOD IN SECONDS
• Type a meal the way you'd say it, like "turkey sandwich and an apple." FitFlow's AI splits it into ingredients with gram amounts, then the app does the math from nutrition data. You see every ingredient and can change any amount.
• Nutrition data from USDA FoodData Central, plus a food catalog that grows as people log.
• Scan a barcode. If a product isn't in any database yet, snap its Nutrition Facts label and FitFlow reads the numbers for you.
• Take a photo of your plate for a quick AI estimate.
• Re-log the meals you eat all the time with one tap.

A CALORIE TARGET THAT LEARNS
Once you have about two weeks of weigh-ins and logged meals, Smart Target works out how many calories you really burn and suggests a new daily target. Your target only changes when you tap to accept it.

STEPS, WALKS, RUNS AND RIDES
• Count your steps with your iPhone's own motion sensor while FitFlow is open.
• Record GPS walks, runs and bike rides with the app open: distance, time, pace or speed, and the shape of your route, in miles or kilometers.

TRAIN SMARTER
• Guided workouts with set logging, timers and personal records.
• AI form check: point your camera at your set and get coaching cues.
• 3D Form Lab: watch lifts on a 3D body from any angle, step through each phase and see which muscles are working.

A COACH THAT CHECKS IN
• A daily briefing on your Home screen that looks at your day so far and suggests the next useful step.
• Today's Mission: three simple goals for the day — a workout, your calories and your steps.
• Coach chat: ask about training, food or recovery. The coach can see what you've logged today.

STAY CONSISTENT, TOGETHER
• Streaks with streak freezes, so one off day doesn't wipe out your progress.
• Badges, XP and levels.
• Squads: private groups of 2 to 10 friends with a weekly challenge and leaderboard.

YOUR UNITS
Pick US (lb, feet and inches, miles), UK (stones) or metric. FitFlow converts everything for you.

FITFLOW PRO
Food logging, steps, workouts, form check and 3 coach questions a day are free. FitFlow Pro adds more coach chat, your full history, the 3D Form Lab, exact macro grams, training-day targets, more AI requests a day and unlimited streak freezes.
• Monthly or yearly. New subscribers get 2 weeks free.
• After the free weeks, Apple charges your account the price shown in the app. It renews by itself until you cancel.
• Cancel in your Apple account settings at least one day before it renews.

Terms of Use: https://gen-lang-client-0893216108.web.app/terms
Privacy Policy: https://gen-lang-client-0893216108.web.app/privacy

YOUR DATA
FitFlow doesn't sell your data. AI features send what you type or photograph to Google Gemini, and only after you allow it. You can delete your account and your data any time from Settings.

FitFlow is a fitness and nutrition tracker, not a medical device. AI estimates can be wrong, so check them, and talk to a health professional before making big changes to your diet or training.

## The two subscriptions

Subscription group: `FitFlow Pro` (use the same words for the name people see). Limits checked: name 30, description 45.

| Product ID | Display name | Description |
|---|---|---|
| `fitflow_pro_monthly` | FitFlow Pro Monthly | More coach, 3D lab, macros and full history |
| `fitflow_pro_yearly` | FitFlow Pro Yearly | A full year of every FitFlow Pro feature |

Picture for the reviewer (the same for both): a screenshot of Profile > FitFlow Pro in TestFlight, with Apple's real price on it.

## Notes for the reviewer

> FitFlow is a fitness and food log. Most of it is free. FitFlow Pro is a subscription (monthly or yearly, 2 weeks free first) bought with In-App Purchase only.
>
> Where to find it: Profile > FitFlow Pro. The page shows the length, the price, Restore purchases, Terms and Privacy Policy. The review account is on the free plan, so you can see the locked features and test a purchase.
>
> Sign in: use the account below (email and password). It already has data in it. Sign in with Apple and Google are also offered.
>
> AI: the first time you use an AI feature, for example sending a message in Coach or typing a meal under Fuel > AI log, the app asks for permission. The screen says what is sent and that Google Gemini receives it. With "Not now", nothing is sent and the app still works. It can be changed in Settings.
>
> Camera, microphone, motion and location are asked for only when a feature needs them: barcode or meal photo, the mic in Coach, Steps, and recording a walk.
>
> User content: the Community feed has a word filter, Report and Block in the menu on each post, and a contact address in Settings (fitflow2000@gmail.com).
>
> Delete account: Settings > Delete account. For people who used Sign in with Apple, the app asks them to confirm with Apple and cancels the link.
>
> Health: calorie and activity numbers are general estimates. The sources and a note to check with a doctor are on the Macro targets and Steps pages. FitFlow does not use HealthKit.

**Sign-in for the reviewer:** make the account yourself **in the iPhone app** (one made on Android or the website starts a 7-day trial, and the reviewer could not see the subscription) and type it into App Store Connect only. Do not write the password in this file: the repository is public.

## Privacy answers (App Privacy)

Tracking: **No** for everything. Linked to the person: **Yes** for everything.

| Data type | Used for |
|---|---|
| Name, Email address, User ID | App functionality |
| Health, Fitness | App functionality |
| Precise location (only while recording a route) | App functionality |
| Photos or videos (meal photos, form check) | App functionality |
| Other user content (posts, comments, coach messages) | App functionality |
| Purchase history (is a subscription active) | App functionality |
| Product interaction | App functionality, Analytics |
| Crash data, Performance data | App functionality |

These must match `ios/App/App/PrivacyInfo.xcprivacy`.

## Age rating answers

Apple's list as of 31 December 2026. Apple works out the age itself. FitFlow's own terms say 13 and older.

| Question | Answer | Why |
|---|---|---|
| Parental Controls, Age Assurance | No | The app has neither |
| Unrestricted Web Access | No | No browser in the app |
| User-Generated Content | Yes | Community posts and photos |
| Social Media | Yes | A feed with likes and comments |
| Social Media Disabled for Users Under 13 | Read Apple's explanation on the page first | The app is for 13 and older, but it does not check ages |
| Messaging and Chat | Yes | Comments and squads between people. No private messages |
| Shared Location | No | Your route is not shown to others |
| Advertising | No | No ads |
| Profanity or Crude Humor | Infrequent | People write posts; a word filter stars rude words |
| Health or Wellness Topics | Yes / frequent | Calories, dieting, exercise |
| Medical or Treatment Information | None | No diagnosis or treatment |
| Contests | Yes / frequent | Weekly leagues and challenges |
| Loot Boxes | None | Chests are earned, never sold |
| Everything else (violence, gambling, sex, drugs, horror, dating) | None | |

## Regulated medical device

App Compliance > Regulated Medical Devices > Declare: **No**. Apple asks this of Health & Fitness apps in the EU, UK and US.
