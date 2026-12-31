# FitFlow on the App Store: your steps

Written 2026-12-31. The slowest part is Apple's account check, so do step 1 first.

## 1. Today: join the Apple Developer Program
1. Turn on two-factor sign-in for your Apple Account.
2. Go to https://developer.apple.com/programs/enroll/ and choose **Individual**.
3. Type your legal name exactly as on your ID or passport. No nickname, no app name. This name is shown on the App Store.
4. Pay 99 USD a year. Apple gives no fixed time for the check. Developers report anything from days to weeks.

## 2. When Apple says yes
1. https://appstoreconnect.apple.com > Business: accept the **Paid Apps Agreement**, and fill in the bank account and tax forms. Without this, the subscription does not show and Apple refuses the app.
2. Trader status (EU law): answer it, or leave the EU countries out under Availability.
3. https://developer.apple.com/account > Identifiers > + > App IDs > App. Bundle ID: `com.fitflow.fitness`. Tick **Sign in with Apple** (nothing else).
4. App Store Connect > Apps > + > New App. Platform iOS, the name from LISTING.md, language English (U.S.), bundle ID `com.fitflow.fitness`, SKU `fitflow-ios-1`. If the name is taken, use the second one in LISTING.md.
5. Your app > App Compliance > **Regulated Medical Devices** > Declare: answer **No**. Apple asks this of every Health & Fitness app in the EU, UK and US.
6. Users and Access > Integrations > App Store Connect API > + . Role: **Admin**. Download the `.p8` file (possible only once).

## 3. The subscription
App Store Connect > your app > Subscriptions. Make one group called `FitFlow Pro` with two subscriptions:

| Product ID | Length | Price |
|---|---|---|
| `fitflow_pro_monthly` | 1 month | 4.99 USD |
| `fitflow_pro_yearly` | 1 year | the closest Apple offers to 60.10 USD |

For each: copy the English name and description from LISTING.md, add a picture of the Pro page, and an **Introductory Offer**: Free, 2 weeks, new subscribers, all countries. On the version page, add both subscriptions under In-App Purchases before you send it. The first ones must go in together with the app.

Then in RevenueCat (https://app.revenuecat.com), same project as Android:
1. Add an App Store app with bundle ID `com.fitflow.fitness`, and give it the In-App Purchase key from App Store Connect > Users and Access > Integrations > In-App Purchase.
2. Add the two products to the entitlement you already have, and to the Monthly and Annual packages of the current offering.
3. Copy the public key that starts with `appl_`. You need it in step 5.
4. In App Store Connect > App Information, paste RevenueCat's address into App Store Server Notifications.

## 4. Sign in with Apple
1. https://developer.apple.com/account > Keys > + , tick **Sign in with Apple**, choose the FitFlow App ID, download the `.p8` file (possible only once).
2. Same site > Identifiers > Services IDs > + , for example `com.fitflow.fitness.signin`.
3. https://console.firebase.google.com > FitFlow > Authentication > Sign-in method > Apple: switch it on. Fill in the Services ID, the Team ID, the Key ID and the key text. The key is needed so that deleting an account also cancels the Apple link.

## 5. Give the build its five keys
GitHub > repository > Settings > Secrets and variables > Actions. Never paste these in a chat.

| Secret | Value |
|---|---|
| `APPSTORE_KEY_ID` | the Key ID next to the key |
| `APPSTORE_ISSUER_ID` | the Issuer ID above the list |
| `APPSTORE_KEY_P8` | the whole text of the `.p8` file |
| `APPLE_TEAM_ID` | developer.apple.com/account > Membership |
| `VITE_REVENUECAT_IOS_KEY` | the `appl_` key from RevenueCat |

One more, which can be done today: `VITE_USDA_API_KEY`, the food database key. Without it, the iPhone app uses the food database's public demo key, which stops after a few searches.

Run the iOS build again. It then uploads to TestFlight by itself.

## 6. Test on a real iPhone (do not skip)
Install Apple's TestFlight app and open FitFlow. Check each one:
- [ ] Create an account, sign out, sign in
- [ ] Sign in with Apple, and with Google
- [ ] Profile > FitFlow Pro: it says 14 days free and the price. Subscribe (TestFlight does not charge you), and Pro opens
- [ ] Restore purchases, and Manage subscription
- [ ] Log a meal by typing, by photo and by barcode
- [ ] Tap Coach, answer the AI question with "Not now", then with "Allow"
- [ ] Tap the mic in Coach and speak
- [ ] Walk with FitFlow open: steps go up
- [ ] Record a short walk with the screen on
- [ ] Finish a workout: Fitty moves and sound plays
- [ ] Open the 3D Form Lab: you see the figure move
- [ ] Report a post, block a person
- [ ] Settings > Delete account, with a spare account made with Apple. Then iPhone Settings > your name > Sign in with Apple: FitFlow is gone

## 7. Fill in the page and send it
Pictures: on the iPhone in TestFlight, take 5 (Home, Fuel, Train, Coach, Steps) with the side button and volume up, and send them to me. I resize them to 1320 x 2868. A 6.9-inch or 6.5-inch iPhone is best.

Copy everything from LISTING.md. Create the review account first and log a few days of meals and workouts in it. Choose **Automatically release** if you want it live as soon as it is approved.

Do not change the server or switch off the review account while Apple is looking.

## If Apple says no
Reply in App Store Connect and send me the exact message. Most refusals are one small fix, and a reply is often enough.
