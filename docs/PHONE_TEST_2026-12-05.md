# Phone test, 2026-12-05 (OPPO CPH2743, release APK 1.6.16, sideloaded)

## Result by item

| Item | Result |
|---|---|
| Photo button | PASS. Opens the system picker, a banana photo became "banana, 118 g, 105 kcal" (matches the standard medium banana). Gram stepper works (118 to 128 g, 105 to 114 kcal). Log works. It took about 40 s to read the photo. |
| Manual log | PASS. Saved after a long delay (see App Check below). |
| Swipe delete + Undo | PASS. Delete shows "Removed ... Undo". |
| Toast over the "+" button | PASS on the new build. Toast now sits above the button, Undo and close both visible. (The earlier "fix" looked broken because the first install had silently failed and the old build was still running.) |
| Meal plan | PASS. Week summary, macro ring, day card, line icons per meal type, row expands to time, macros, ingredients. |
| Scanner | Opens, camera light turns on. Preview was black: the phone was lying flat, so this is probably the camera facing the desk. Not proven. No real barcode scanned. White squares at the four corners of the frame are the scanning library's own marks. CSS added to hide them. NOT checked on the device. |
| Scroll drift after a tab switch | NOT reproduced. Position held for 7 s. Fuel was short at the time, so this is weak evidence. |
| Back arrow on Meal plan | BUG FOUND AND FIXED IN CODE. It always went Home, even from Fuel. Now goes back one step. NOT checked on the device. |
| Sign-in | See below. |

## Follow-up fixes (same day, verified on the phone)

Back arrow on Meal plan now returns to Fuel; the scanner's white corner squares are gone (both seen on the device).

**Cold-start login flash and slow data: found and fixed.** With a debuggable one-off build (not committed) the boot was traced over adb:
- Auth restore (accounts:lookup) did not even start until 8-20 s after launch, because Auth, Firestore and Functions all waited for a native Play Integrity attestation that fails slowly on a sideloaded build (log: , 403).
- The app gives up on auth after 12 s and shows the login page, so a user who was still signed in saw the login screen and sometimes never got back to the app.
- App Check enforcement is UNENFORCED for Firestore and Auth (checked with the App Check admin API), so nothing needs the token at boot.

Fixes:  hands back a cached token or starts attestation in the background and lets the request go out without waiting (one flag, , restores waiting if enforcement is ever switched on). : a user who was signed in last time gets 30 s instead of 12 s before the login page can appear (, a hint only, cleared when auth reports no user).
Result on the phone: cold start to Home in about 5-7 s in 5 of 6 traced runs and 3 of 3 clean-build runs (before: 9-25 s, login page on 4 of 6). One run on a slow network response (7 s lookup) still flashed the login page for 2 s before the 30 s change; the clean build has not been through a slow-network run.
No debug token was registered in Firebase.

## Not tested
Active workout, Coach chat, Community, Library, You screens beyond a glance, Settings, notifications, Health Connect, steps. Pro/billing.
