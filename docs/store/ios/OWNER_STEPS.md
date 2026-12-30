# FitFlow on the App Store: your steps

Written 2026-12-31. The slowest part is Apple's account check, so do step 1 first.

## 1. Today: join the Apple Developer Program
1. Turn on two-factor sign-in for your Apple Account.
2. Go to https://developer.apple.com/programs/enroll/ and choose **Individual**.
3. Type your legal name exactly as on your ID or passport. No nickname, no app name. This name is shown on the App Store.
4. Pay 99 USD a year. Apple gives no fixed time for the check. Developers report anything from days to weeks.

## 2. When Apple says yes
1. https://appstoreconnect.apple.com > Business: accept every open agreement. FitFlow is free, so no bank details are needed.
2. Trader status (EU law): answer it, or leave the EU countries out under Availability.
3. https://developer.apple.com/account > Identifiers > + > App IDs > App. Bundle ID: `com.fitflow.fitness`. Tick no extra capabilities.
4. App Store Connect > Apps > + > New App. Platform iOS, the name from LISTING.md, language English (U.S.), bundle ID `com.fitflow.fitness`, SKU `fitflow-ios-1`. If the name is taken, use the second one in LISTING.md.
5. Users and Access > Integrations > App Store Connect API > + . Role: **Admin**. Download the `.p8` file (possible only once).

## 3. Give the build its four keys
GitHub > repository > Settings > Secrets and variables > Actions. Never paste these in a chat.

| Secret | Value |
|---|---|
| `APPSTORE_KEY_ID` | the Key ID next to the key |
| `APPSTORE_ISSUER_ID` | the Issuer ID above the list |
| `APPSTORE_KEY_P8` | the whole text of the `.p8` file |
| `APPLE_TEAM_ID` | developer.apple.com/account > Membership |

Run the iOS build again. It then uploads to TestFlight by itself.

## 4. Test on a real iPhone (do not skip)
Install Apple's TestFlight app and open FitFlow. Check each one:
- [ ] Create an account, sign out, sign in
- [ ] Log a meal by typing, by photo and by barcode
- [ ] Tap Coach, answer the AI question with "Not now", then with "Allow"
- [ ] Tap the mic in Coach and speak
- [ ] Walk with FitFlow open: steps go up
- [ ] Record a short walk with the screen on
- [ ] Finish a workout: Fitty moves and sound plays
- [ ] Open the 3D Form Lab: you see the figure move
- [ ] Report a post, block a person
- [ ] Settings > Delete account, with a spare account

## 5. Fill in the page and send it
Pictures: on the iPhone in TestFlight, take 5 (Home, Fuel, Train, Coach, Steps) with the side button and volume up, and send them to me. I resize them to 1320 x 2868. A 6.9-inch or 6.5-inch iPhone is best.

Copy everything from LISTING.md. Create the review account first and log a few days of meals and workouts in it. Choose **Automatically release** if you want it live as soon as it is approved.

Do not change the server or switch off the review account while Apple is looking.

## If Apple says no
Reply in App Store Connect and send me the exact message. Most refusals are one small fix, and a reply is often enough.
