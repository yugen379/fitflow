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

## Blocker found: App Check on a sideloaded build

`adb logcat` shows `FirebaseAppCheck: Get App Check token failed ... 403 App attestation failed`. The Play Integrity provider only attests apps installed from Google Play.
Seen on this phone: signed out after every force-stop, Google sign-in slow or failing on the first try, today's meals empty after sign-in, writes taking about 1.5 minutes. The four test meals logged earlier today were gone after the first sign-out, so they were probably only in the local cache.
Not proven: whether Play-installed users are affected. Probably not. To test sideloaded builds properly, a debug token must be registered in the Firebase console (App Check, Manage debug tokens) and set as `VITE_APPCHECK_DEBUG_TOKEN`. Not done: it adds a lasting bypass credential to the production project.

## Not tested
Active workout, Coach chat, Community, Library, You screens beyond a glance, Settings, notifications, Health Connect, steps. Pro/billing.
