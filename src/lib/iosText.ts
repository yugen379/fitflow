/**
 * iPhone wording. App Store rule 2.3.10: no names of other phone systems or
 * stores inside the app.
 *
 * Left: the sentence as the code writes it (the i18n key). Right: what the
 * iPhone app says instead, itself a normal key with its own translations.
 * main.tsx installs this only in the iPhone app; `proof:ios` fails when a key
 * is stale, or when a new sentence names Android without a line here.
 */
import { msg } from '../i18n/i18n';

export const IOS_TEXT: Readonly<Record<string, string>> = {
  'Counting with the app closed needs the FitFlow Android app. In a browser, steps are only counted while this tab is open.': msg('On iPhone, steps are counted while FitFlow is open.'),
  'This phone has no hardware step-counter sensor, so FitFlow can only count while it is open and on screen.': msg('On iPhone, steps are counted while FitFlow is open.'),
  'Denied. Android will not ask again — turn on Physical activity for FitFlow in Settings › Apps › FitFlow › Permissions.': msg('Motion access is off, so steps are not counted. Turn on Motion & Fitness for FitFlow in iPhone Settings.'),
  'Motion access is off, so steps are not being counted. Turn on Physical activity for FitFlow in your device settings, or connect Health Connect.': msg('Motion access is off, so steps are not counted. Turn on Motion & Fitness for FitFlow in iPhone Settings.'),
  'Physical activity access is turned off, so this phone is not counting. Turn it on for FitFlow in Settings › Apps › FitFlow › Permissions, or connect Health Connect instead.': msg('Motion access is off, so steps are not counted. Turn on Motion & Fitness for FitFlow in iPhone Settings.'),
  'Android requires a visible notification while an app counts in the background. Counting still works without it — you just won’t see that it’s running.': msg('On iPhone, steps are counted while FitFlow is open.'),
  'FitFlow uses your phone’s own low-power step sensor. It does not need Health Connect, a Google account or a wearable. Steps taken between a phone restart and FitFlow starting up again are the only ones it cannot see.': msg('FitFlow uses your iPhone’s own step sensor. You do not need a wearable.'),
  'Uses your phone’s own step sensor. No wearable, no Google account, no Health Connect.': msg('FitFlow uses your iPhone’s own step sensor. You do not need a wearable.'),
  'Also pull in Health Connect': msg('Also add steps from other apps'),
  'From Health Connect': msg('From another app'),
  'Your step count itself is measured by Health Connect.': msg('Your step count comes from another app.'),
  'Install the FitFlow Android app to sync steps, heart rate, sleep, and workouts from Health Connect.': msg('FitFlow uses your iPhone’s own step sensor. You do not need a wearable.'),
  'This browser has no motion sensor. Install FitFlow to your home screen on a phone, or connect Health Connect, to count steps.': msg('This device has no step sensor, so steps cannot be counted here.'),
  'Browser mode: recording only works while this page is open and the screen stays on. For background recording with the screen off, use the FitFlow Android app.': msg('Keep FitFlow open and the screen on while you record. Recording pauses when you leave the app.'),
  'GPS recording needs the FitFlow Android app — this browser has no location access.': msg('GPS recording needs location access. Turn it on for FitFlow in iPhone Settings.'),
  'Deleting your account does not automatically cancel a Google Play subscription. Manage or cancel it in the Google Play Store → Subscriptions. See also our {privacy}.': msg('Deleting your account does not cancel a subscription bought in an app store. Cancel it in that store first. See also our {privacy}.'),
  'Your Google Play subscription keeps charging until you cancel it in Google Play. Cancel it there first.': msg('Your subscription keeps charging until you cancel it in the store where you bought it. Cancel it there first.'),
  'Subscriptions are coming to Google Play soon — your progress and data are all set for when they arrive.': msg('Your progress and data are safe in your account.'),
  'Blocked — see browser site settings': msg('Blocked. Turn it on for FitFlow in iPhone Settings.'),
  'Camera blocked — tap the site lock icon in the address bar to allow it': msg('Camera is off. Turn it on for FitFlow in iPhone Settings.'),
  'Camera blocked. Tap the lock/⋮ icon in the address bar → Permissions → set Camera to Allow → reload.': msg('Camera is off. Turn it on for FitFlow in iPhone Settings.'),
  'Camera blocked by this in-app browser. Tap ••• → "Open in Safari/Chrome", then try again — or upload a photo of the barcode below.': msg('Camera is off. Turn it on for FitFlow in iPhone Settings, or upload a photo of the barcode below.'),
  'Camera permission was blocked. Tap the lock / "AA" icon by the address bar → Camera → Allow → reload. Meanwhile, upload a photo of the barcode below.': msg('Camera is off. Turn it on for FitFlow in iPhone Settings, or upload a photo of the barcode below.'),
  'This in-app browser blocks the camera. Tap the ••• menu → "Open in browser", then scan. Or upload a photo of the barcode below.': msg('Camera is off. Turn it on for FitFlow in iPhone Settings, or upload a photo of the barcode below.'),
  "Allow location in your phone's settings (or tap the lock icon in your browser's address bar), then try again.": msg('GPS recording needs location access. Turn it on for FitFlow in iPhone Settings.'),
  'Allow everything': msg('Continue'),
  'Daily reminder': msg('Usual workout time'),
  'Unlock the full FitFlow.': msg('Use the camera in FitFlow'),
  'Allow the camera in one tap — Android will pop the prompt.': msg('Your iPhone will ask you next.'),
  'Allow camera and notifications in one go — Android will pop a prompt for each.': msg('Your iPhone will ask you next.'),
  'Allow camera and notifications in one go. Android will pop a prompt for each — tap Allow.': msg('Your iPhone will ask you next.'),
  'Location permission was denied in this browser.': msg('GPS recording needs location access. Turn it on for FitFlow in iPhone Settings.'),
  "Unlimited AI Coach chat": msg("AI Coach chat"),
  "It knows your food, training and sleep. Free accounts get 3 questions a day": msg("It knows your food, training and sleep. There is a daily limit."),
  "Every week, month and year of progress. Free shows the last 7 days": msg("Every week, month and year of progress"),
  "300 AI requests a day instead of 50, and an hour of live form check instead of 10 minutes": msg("Meal photos, workout plans and live form check, with a daily limit"),
  "Miss a day without losing your streak. Free accounts get 1 a month": msg("Miss a day without losing your streak"),
  "That's your free coach messages for today. FitFlow Pro unlocks unlimited coaching — or come back tomorrow for 3 more.": msg("That was your last coach question for today. Come back tomorrow for more."),
  "All Pro features are free during launch.": msg("Every feature is free in the iPhone app."),
  "Every Pro feature is unlocked while we’re in launch. No payment, no trial countdown. Train.": msg("No payment and nothing to buy. Train."),
  "FitFlow Pro · free during launch": msg("Every feature is free"),
  "Launch perk": msg("Included"),
  "No motion events at all. This browser is not delivering them — a phone with the screen on and this tab open is required, and a desktop browser has no motion sensor.": msg("No motion data yet. Walk a few steps with FitFlow open, and check that Motion & Fitness is on for FitFlow in iPhone Settings."),
  "AI insight": msg("Today's tip"),
  "Cortisol is likely elevated. Swap HIIT for active recovery or a long walk.": msg("You slept less than recommended. Swap HIIT for light movement or a long walk."),
  "Nervous system balanced. Your body is primed for a hard session.": msg("Your sleep and stress look fine. A hard session is OK if you feel good."),
};
