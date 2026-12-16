# Play Data safety: the GPS street map (OpenFreeMap)

Branch `feat/gps-map`, written 2026-12-16. Nobody has logged into Play Console for this. These are the
answers for the owner to enter by hand.

## When to change the form

Change it **in the same release that lets Play users turn the street map on**, and not before.

- On this branch the street map is behind a flag that is **off by default**. You turn it on with
  `?map=street` in the URL, which writes `localStorage` key `fitflow.streetMap`.
- The Android app has no URL bar, so a Play user cannot turn the flag on in a build from this branch.
- While the flag stays off, the app never contacts OpenFreeMap and today's answers stay correct.
- The privacy policy section (`src/pages/Privacy.tsx`, section 4, "Street map for walks, runs and rides")
  can go out early. It is written as "when the street map is on".

## What the change actually sends

This was measured, not assumed. Two checks:

- `zz-preview/gpsmap-privacy-check.mjs` on the demo.
- The signed-in real-app check in `scripts/csp-proof.mjs`: "the tile host gets only plain GETs: no cookie,
  auth, tracing header, query string, body or page path".

When a GPS route is shown on the street map (live recording, the finished summary, or a past activity
in history), the device sends plain HTTPS `GET`s **directly** to `https://tiles.openfreemap.org`. Our
servers are not in between. The requests are:

| Request | Example path | What it reveals |
|---|---|---|
| TileJSON | `/planet` | nothing location-specific |
| Vector tiles | `/planet/<version>/{z}/{x}/{y}.pbf`, `z` at most **14** | the map squares being shown, i.e. the area around the route or the current position |
| Font glyphs | `/fonts/Noto Sans Regular/0-255.pbf` | nothing location-specific |

The requests also carry what every request carries:

- the **IP address**
- `User-Agent` and client hints (browser or WebView type, OS)
- `Origin`, and a `Referer` that holds the **origin only**, never the page path (`strict-origin-when-cross-origin`)

They carry **no**:

- query string or body
- cookie or `Authorization` header
- Firebase or App Check header
- Sentry `sentry-trace` or `baggage` header
- account ID, email or name
- GPS coordinates or track

The route line and position dot are drawn on the device.

### How big is a tile?

The finest tile is z14. MapLibre over-zooms z14 tiles up to map zoom 18, so it never asks for anything
finer. A z14 tile is 2.446 km × cos(latitude) on a side:

| Place | Latitude | z14 tile area |
|---|---|---|
| Kuala Lumpur | 3° | 5.97 km² |
| Sydney | 34° | 4.11 km² |
| Paris | 49° | 2.57 km² |
| London | 51.5° | 2.32 km² |
| Stockholm | 59° | 1.59 km² |

Google's line between the two location types:

- **Approximate location:** "an area greater than or equal to 3 square kilometers".
- **Precise location:** "within an area less than 3 square kilometers".

So for every user above about **45° latitude** (UK, most of Europe, Canada, northern US), one tile
request pins the user to **less than 3 km²**, which is Precise by Google's definition. In live follow
mode the map is centred on the user, and a sequence of requests traces the areas they move through.

### What OpenFreeMap says it does with requests

From https://openfreemap.org/privacy/ (fetched 2026-12-16):

- Access logs are anonymised and contain no IP addresses by default.
- Error logs may hold the IP address and requested URL.
- IP logging may be turned on for up to 30 days during a security incident.
- Logs are deleted after 7 days.
- No cookies or tracking.
- Hosting is Hetzner (Germany, Finland). Cloudflare may be used as the CDN.
- The controller is Hyperknot Software Kft., Hungary.

Its terms are at https://openfreemap.org/tos/. We have **no contract or data processing agreement**
with OpenFreeMap; only its public terms apply.

## Google's definitions that decide this

Quoted from https://support.google.com/googleplay/android-developer/answer/10787469 (fetched 2026-12-16).

- **Sharing:** "transferring user data collected from your app to a third party". This explicitly
  includes "Transferring data collected from your app off a user's device directly to a third party".
- **Exceptions:**
  - **Service provider:** "an entity that processes user data on behalf of the developer".
  - **User-initiated action:** "based on a specific user-initiated action, where the user reasonably
    expects the data to be shared".
- **Inferred location:** "Approximate location that is inferred, such as via IP address ... must be
  disclosed here". The same sentence appears for Precise. On IP addresses: "where developers use IP
  addresses as a means to determine location, then that data type should be declared."
- **Ephemeral:** "accessing and using it while the data is only stored in memory ... retained for no
  longer than necessary to service the specific request in real-time."

## THE ANSWERS (recommended: conservative)

Only the **Location** rows change. Everything else in the form stays exactly as it is today.

### Gate questions: unchanged

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** (unchanged) |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (unchanged; tiles are HTTPS only, and the CSP `connect-src` allows `https://tiles.openfreemap.org` only) |
| Do you provide a way for users to request that their data is deleted? | **Yes** (unchanged) |

### Location → Precise location

| Field | Today | **New answer** |
|---|---|---|
| Collected | Yes | **Yes** (unchanged; the GPS route is saved on the workout) |
| **Shared** | No | **Yes**. Tile requests sent straight from the device to OpenFreeMap reveal a sub-3 km² area for users above about 45° latitude. |
| Purpose of **sharing** | n/a | **App functionality** (drawing the street map under the route). Tick nothing else: not Analytics, Advertising, Personalisation or Fraud prevention. |
| Processed ephemerally? | No | **No** (unchanged). This question is about our collection, and we store the route. Do not use the ephemeral answer to excuse the sharing either: OpenFreeMap keeps logs for up to 7 days. |
| Required or optional? | Optional | **Optional** (unchanged). Recording a route is the user's choice, and the street map can be off. |
| Purposes of **collection** | App functionality | **App functionality** (unchanged) |

### Location → Approximate location

| Field | Today | **New answer** |
|---|---|---|
| Collected | Yes | **Yes** (unchanged) |
| **Shared** | No | **Yes**. Below about 45° latitude a tile is 3 km² or more, and the IP address reveals approximate location as well. |
| Purpose of **sharing** | n/a | **App functionality** |
| Processed ephemerally? | No | **No** (unchanged) |
| Required or optional? | Optional | **Optional** (unchanged) |
| Purposes of collection | App functionality | **App functionality** (unchanged) |

### Every other data type: no change

Name, Email, User IDs, Purchase history, Health info, Fitness info, Photos, App interactions,
Other UGC, Crash logs, Diagnostics and Device or other IDs keep their current answers:

- No account data, user ID or device ID goes to OpenFreeMap.
- The **GPS route** (Fitness info and Location) is **not** sent; only the map squares being viewed are.
- Do **not** add a separate IP-address row. Neither FitFlow nor, by its own policy, OpenFreeMap uses the
  IP to work out location. The location it could reveal is already covered by the Location rows above.

## The other reading (less conservative), and why I don't recommend it

You could keep **Shared = No** and argue one of two exceptions:

- **Service provider.** OpenFreeMap is a vendor serving FitFlow's feature, the same way the existing
  docs treat Open Food Facts and USDA. The problem: Google's exception is for entities processing data
  "on behalf of the developer". OpenFreeMap has no contract or processing agreement with us, only public
  terms. Open Food Facts and USDA only receive a food name, which is not a Play data type, so the
  comparison doesn't carry over to location.
- **User-initiated.** The user opens a map and expects it to load. But an average user does not know the
  map comes from a separate company, so "reasonably expects the data to be shared" is weak.

If the owner prefers this reading, the form stays exactly as today. The privacy policy section stays
either way.

## Lines in the existing docs that go stale once the flag ships

- `PLAY_DATA_SAFETY.md`:
  - Lines 21-25 ("Shared = No for every data type").
  - Line 37 ("For every Collected = Yes item: Shared = No").
  - Lines 40-46, the Location table and its note. The note also names `Explore.tsx`; recording is now in
    `TrackActivity.tsx`.
  - Lines 21-22 also paraphrase sharing as "for their own use". Google's current wording, quoted above,
    has no such qualifier.
- `PLAY_CONSOLE_ANSWERS.md` lines 49-50 ("Shared with third parties → No for every type").
  - Lines 36 and 38 (content rating location questions) are **unchanged**. Users still don't share
    location with each other.
- `docs/store/play-declarations.md`:
  - Lines 163-168 ("Shared = No for every type"; add OpenFreeMap as the exception).
  - Lines 182-183 (Location rows: Shared becomes Yes).

I have not edited those files on this branch, because they describe what is live today. Update them in
the release that turns the street map on.

## Open points to check before submitting

1. **Is the 3 km² reading right for your users?** If almost all users are in Malaysia or Southeast Asia,
   one tile there is 6 km², which is "Approximate". But the form is per app, not per country, so I'd
   still tick Precise as shared.
2. **Cloudflare.** OpenFreeMap says it *may* use Cloudflare as a CDN. If it does, Cloudflare also sees the
   tile requests and IP addresses, as OpenFreeMap's subprocessor. Nothing extra to declare, but it is why
   the privacy policy mentions it.
3. **Self-hosting removes all of this.** If FitFlow hosted the tiles itself, or used a paid provider
   under a processing agreement (`TILE_HOST` in `src/lib/streetMapStyle.ts` is one constant), the
   service-provider exception would clearly apply and Shared could go back to **No**.
4. **Privacy policy notice.** Section 10 of the policy promises "Material changes will be highlighted
   in the app at least 14 days before they take effect." Decide whether this new section counts as
   material. If it does, show the in-app notice 14 days before the release that turns the map on.
   `LEGAL.lastUpdated` is now 2026-12-16 on this branch.
