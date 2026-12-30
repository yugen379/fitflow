# iOS build

The Xcode project **is committed** (`ios/App/App.xcodeproj`). It was generated with
`npx cap add ios` on Windows — Capacitor 8 uses **Swift Package Manager**, not
CocoaPods, so there is no `Podfile` and no macOS-only step in generating it.

No Mac is needed. `.github/workflows/ios.yml` builds on a GitHub Mac when a branch named
`ios/**` is pushed: it sets the version from `package.json`, adds the privacy file and the
Firebase file to the app, opens the app on a simulated iPhone twice and fails if it stops,
and uploads to TestFlight once the five App Store and RevenueCat secrets exist.

- What the owner has to do: `docs/store/ios/OWNER_STEPS.md`
- Page text, reviewer notes, privacy and age answers: `docs/store/ios/LISTING.md`
- Tests: `npm run proof:ios` (rules and wording) and `npm run proof:iosscreens` (every page, in WebKit)

Version 1 on purpose: sign-in with email, Apple and Google (Google needs Apple beside it, rule 4.8),
Pro sold only through Apple with 2 weeks free (rules 3.1.1, 3.1.2), no notifications, steps and
GPS only while the app is open, no HealthKit, iPhone only.

## Optional: HealthKit

Not required to ship. Steps already work on iOS through
`@capgo/capacitor-pedometer` (Core Motion), which is why
`NSMotionUsageDescription` is set. Adding HealthKit means a new entitlement and
extra App Review scrutiny, so it is deliberately left out. To add it later:

```bash
npm install --save @perfood/capacitor-healthkit --legacy-peer-deps
npx cap sync ios
```

Add the HealthKit capability, the `NSHealthShareUsageDescription` /
`NSHealthUpdateUsageDescription` strings, and an iOS branch in
`getNativePlugin()` in `src/services/healthService.ts` — the abstraction already
has the seam, but the plugin's API shape differs from `capacitor-health-connect`,
so it needs an adapter rather than a straight import.
