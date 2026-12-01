# CrankedCasino

![CrankedCasino](assets/img/og.jpg)

A free fake-money casino with a neon "after hours" look. Every player picks a username, and their chips live on the casino server, so they follow the player to any browser and can't be reset by clearing history. The site runs on GitHub Pages; the server is a free Supabase project.

## Games

| Game | What happens | Return to player |
| --- | --- | --- |
| **Case Battles** | Two players open the same three selected cases. Players choose their own bets, which may differ. The higher item score wins the combined pot; ties return each player’s own wager. Public rooms, invite-only rooms, bot battles, and free practice. | 100% of the combined player entries |
| **Blackjack** | Six-deck shoe with a cut card. Hit, stand, double, split and insurance. The dealer stands on all 17s and blackjack pays 3:2. | ≈99.5% (basic strategy) |
| **Roulette** | Single-zero European wheel with a rolling ball that lands in the winning pocket. Straight up 35:1, dozens and columns 2:1, even-money bets. | 97.3% |
| **Slots** | Five reels, ten lines, wilds, and bonus stars that trigger free spins at ×2 (with retriggers). | ≈97.5% |
| **Crash** | A rocket climbs a live multiplier curve until it explodes. Cash out in time, or set an auto cash-out. | 99% |
| **Plinko** | Drop balls through 8–16 rows of pegs, three risk levels, up to 1,000×. | ≈99% |
| **Mines** | Flip tiles on a 5×5 grid, collect gems, dodge 1–24 bombs, cash out whenever you like. | 99% |
| **Night Flight** *(new)* | Tap to flap a kingfisher through the harbour's gates, one point a gate, with medals at 10, 20, 30 and 40. The flight follows the classic tap-to-flap arcade rules frame for frame. Free flights chase your best score. Bet flights pick a number of gates and pay the moment you clear them: 5 gates 1.5×, 10 gates 2.5×, 25 gates 8×, 50 gates 30×. | Depends on how well you play |
| **Pulse Cut** | Swipe through timed formations, earn time for precise cuts, and challenge another player on the same course. | Skill game |
| **Road Rooster** *(new)* | Hop across roads, rail lines and rivers (ride logs, land on lily pads) ahead of a red line. Score runs are free: hold the egg to bank your rows, and your best stays in this browser. Bet runs pick a row to reach and pay the moment you get there: row 25 1.2×, row 50 1.5×, row 100 2.5×, row 200 9×. Hops are safe in the air: only the tile you land on counts. The course is nine columns wide with a stone wall along each edge, and about a third of the rows are grass, so roads come in short runs. Each game has its own quiet background music (Menu → Music). | Depends on how well you play |

The server decides every card, spin, bounce and crash with a cryptographic random number generator; the browser only animates the result. Road Rooster and Night Flight are skill games. Free runs and flights play locally. For a bet, the server hands out a seed that lays out the course, and before it pays it replays your hops (or your flaps, frame by frame) on that same course. The target multipliers were set with simulated players: a good player about breaks even, an average one loses slowly, and real skill wins.

**Blitz & Streak** are solo chip modes in Pulse Cut, Hoop Shoot, Night Flight and Road Rooster. Blitz earns a score-based return up to 3×. Streak uses one bet for three consecutive targets and pays 3× after all three pass. Offers show the full targets and returns before entry, stay locked after entry, and unfinished Streak progress follows the account. [Rules, research and verification](docs/blitz-streak.md).

Existing deployments: apply [`supabase/solo-modes.sql`](supabase/solo-modes.sql) and deploy the updated `pulse-score` Edge Function. Fresh installations include the SQL in `schema.sql`.

**Also included**

- **Accounts:** a username and password. They are remembered on each device, so players only log in again on a new browser.
- **Cashier:** watch an ad for +1,000 chips (two minutes apart, 20 a day), and **promo codes** that work once per account. There's no daily bonus or refill, and new players start with 1,000 chips.
- **Live leaderboard** and a profile with per-game stats.
- **Look and feel:** original synthesized and sampled sound effects, a daylight theme and reduced-motion support. It also installs to your phone's home screen.

> Chips are pretend. Nothing can be bought, won or withdrawn.

## Connect the server (Supabase)

The live casino is connected to the **CrankedCasinov2** Supabase project. Public rooms, private invites, accounts and balances are shared across browsers. Only the publishable client key is in `js/config.js`; privileged keys are never shipped. Previous device-only accounts remain in browser storage and are separate from online accounts.

For another deployment, configure a Supabase project as follows. Leaving the URL/key empty enables device-only accounts and bot battles:

1. **Create a project** at [supabase.com/dashboard](https://supabase.com/dashboard). Any name and region; note the database password somewhere safe.
2. **Install the casino.** Open **SQL Editor** → **New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), and press **Run**. It's safe to run again later, for example after an update; it never deletes players.
3. **Connect the site.** In **Project Settings** → **API** (or **API Keys**), copy the **Project URL** and the **anon** / **publishable** key into [`js/config.js`](js/config.js):

   ```js
   supabaseUrl: 'https://abcdefghijklmnop.supabase.co',
   supabaseKey: 'sb_publishable_…', // or the older "anon" key starting with eyJ…
   ```

   Commit and push, and GitHub Pages redeploys in a minute.

Both values are meant to be public. All the tables sit in a private `cc` schema that the API can't reach; visitors can only call the `cc_*` functions, and those check the player's session on every call.

Free Supabase projects pause after a week without any visits. If that happens, open the dashboard and press **Restore**.

### Case Battles

Open `#/cases` to choose three cases, inspect each item’s probability, and create a battle. After Hours, Neon Vault, and High Roller have different distributions. Item points determine the winner. The winner receives the sum of both wagers. Each player chooses an independent amount from 0.01 chips in whole cents, within their balance and the shared 1-trillion-chip limit. The same chip rack, half/double and Max controls used by other games are available. Rook matches the player’s amount in bot battles; ties refund each player’s actual wager. Larger bets do not improve item odds or scores.

The collection contains six cases. Alongside the three original finishes, Dragonheart is a chained molten egg, Starfall is an unfolding celestial engine, and Leviathan is an opening pearl shell. Each mythic case has six original items, its own opening animation and a short fire, star or water particle ritual. They reuse the High Roller, Neon Vault and After Hours probability profiles respectively; item scores and odds stay the same. Saved pulls remain six-slot indexes, so existing battles remain compatible.

Peek inside to see and audition the possible items without entering a battle. All 24 items have individual procedural sound signatures, and all six cases have opening cues. Sound previews are rate limited; the shared mute control silences active audio. The item inspector also includes a sound-preview button. `node tools/test-cases-audio.mjs` checks every cue for audible output, headroom, bounded tails and mute.

Tap a round or the Mythic cases button to open the visual case picker, or shuffle all three. The lineup is saved on this browser; an unresolved entry request keeps its original lineup locked until retry. The same case art appears during battles. `node tools/test-cases-lobby.mjs` checks the picker, saved settings, rapid preview cancellation, free previews, sound controls, responsive layouts and practice. Use `BROWSER=webkit` for Safari-engine coverage. `SHOWROOM_ONLY=1 node tools/render-cases-art.mjs` rebuilds all six cases and their opening atlases. `MYTHIC_ONLY=1` rebuilds only the three mythic cases and their 18 items.

With Supabase connected, public rooms appear in the lobby and private rooms are shared by invite link. The server reserves the entry, starts both players on one clock, hides future rounds, and records each payout once using the two persisted wagers. Custom bets survive reloads and ambiguous network retries; old 50-chip battles retain their original amounts. A host can cancel an unjoined room for a refund. Waiting rooms expire after ten minutes, and their refunds are reconciled on the host’s next account or battle request. Started battles survive leaving the page and reloading.

## Multiplayer

**1v1 challenges (Road Rooster, Night Flight).** Pick **1v1**, set any bet and post a challenge: you play straight away on a server-chosen course and your score stays hidden. Anyone can accept with their own bet and play the exact same course. The higher score wins **2× their own bet** (not the other player's), the other player loses theirs, and a tie refunds both. Road Rooster scores the furthest row reached; Night Flight scores gates cleared. The server replays every run exactly like bet runs, so a run can't claim more than it did. A run left unfinished for 30 minutes scores 0, a challenge nobody accepts within 24 hours is refunded, and a player can have five open challenges at a time. Results that land while you're away show up in **Your challenges** with a toast.

**Shared Blackjack tables.** Switch Blackjack to **Table · multiplayer** and take a seat (Quick seat, or pick a table). Up to five players share a six-deck shoe and each plays their own hand against one dealer with the solo rules and payouts (blackjack 3:2, dealer stands on all 17s and peeks, double on two cards, one split). The first bet opens a 15-second betting window that closes early once everyone is in; players act in seat order with 20 seconds per decision, and a hand that runs out of time stands. Bet and move buttons also appear on the felt so phones never scroll mid-turn. Leaving before the deal returns your bet; leaving mid-hand lets it play out and pay as usual. Insurance isn't offered at shared tables.

Both need the casino server: run the updated `supabase/schema.sql`, or `supabase/multiplayer.sql` on a casino that already has the current schema. Device mode shows a note instead.

GitHub Pages deploys the website only; it does **not** run Supabase SQL. For an existing casino, apply `supabase/multiplayer.sql` to the project configured in `js/config.js` before publishing the multiplayer screens. This additive upgrade preserves players and balances and installs the five `cc_duel_*` and six `cc_bjm_*` RPCs. A missing-RPC / `PGRST202` response means that feature's database upgrade is missing, not that the casino itself is offline. The script reloads PostgREST's schema cache after installation.

Validate the full schema and a second application of the multiplayer upgrade in a disposable PostgreSQL database, then run `python3 tools/test-multiplayer-postgres.py CONTAINER_NAME`. It covers both challenge games, concurrent acceptance, hidden scores, custom stakes, refunds, payout retries, authentication and shared Blackjack. Never run this fixture-generating test against the production database.

Existing multiplayer installs can apply `supabase/multiplayer-reliability.sql` to fix overlapping Blackjack polls/turns and simultaneous seat reservations without changing balances or rules. New installs already include these fixes in the full schema and multiplayer upgrade. `python3 tools/test-shared-blackjack-postgres.py CONTAINER_NAME` tests split, double, hit, stand, dealer payouts, mid-hand departure and a deliberately overlapping poll/turn that previously deadlocked. `MULTIPLAYER_DB=CONTAINER_NAME BROWSER=webkit node tools/test-shared-games-browser.mjs` tests two mobile clients through the real PostgreSQL APIs: Road Rooster score replay and winner payout, then Blackjack joining, betting, turns, settlement, reconnecting and refunds. The browser suite also delays a poll until after leaving to verify it cannot restore an abandoned seat. Run these suites separately against disposable databases; they create test accounts and fixtures.

The full `supabase/schema.sql` includes the battle upgrade. Run the updated schema when connecting or updating the casino. `supabase/case-battles.sql` contains the standalone battle tables and RPC functions for deployments that already have the current account functions.

In device mode, paid bot battles use the existing browser account and balance. Free practice needs no account and never changes chips or stats. Bots are labeled and draw from the same item probabilities.

Validation covers custom decimal stakes, unequal multiplayer bets, both winners, ties, invalid amounts, exact refunds and immutable retry amounts. Validation uses `node tools/test-case-battles.mjs`, `node tools/test-case-battles-browser.mjs` with Playwright Core, and `python3 tools/test-case-battles-postgres.py CONTAINER_NAME` against a disposable PostgreSQL container loaded with the schema. `BROWSER=webkit` runs the browser suite with Safari’s engine; `MYTHIC=1` selects the new collection in the paid-battle browser and effects suites. `CASES_DB=CONTAINER_NAME node tools/test-case-battles-multiplayer.mjs` exercises two browser players through the real PostgreSQL RPCs with a mythic lineup.

Decisive wins (at least a 150-point lead and 1.75× the other score) trigger a full-screen winner takeover after settlement is confirmed. Both players see the same winner name, crown, score margin, strongest collected item and actual pot. The sequence lasts 7.2 seconds, can be skipped immediately, respects reduced motion, and does not replay when the result is reopened. `node tools/test-case-victory.mjs` checks these rules and cleanup in Chromium or WebKit; `node tools/test-case-victory-perf.mjs` measures it under 4× CPU throttling.

Openings use a shared orbital arena: opposing curved item paths accelerate, sweep and brake into illuminated reveal pedestals. Case-colored rings, capture brackets, rotating item reveals, rarity bursts, collected-item displays and lead changes follow the existing server round clock. Only nearby presentation items enter the render tree; the actual pull, odds, wagers and payout are unchanged. `node tools/test-case-orbit.mjs` checks precise landings, resizing during a spin, 320/390/1280px layouts, delayed results and reduced motion in Chromium or with `BROWSER=webkit`. Collected item buttons open an inspection dialog with rotation, points, and the selected case's actual drop chance. Effects respect reduced motion and stop when the scene is destroyed.

Artwork is original, generated offline by `node tools/render-cases-art.mjs` using the bundled Three.js and Playwright Core. The game uses WebP images and short 24-frame atlases, with no runtime WebGL. Essential artwork loads first; larger inspection atlases load only for the item being inspected. `node tools/test-case-effects.mjs` checks reveal transitions and cleanup. `PERF=1` measures a real-time battle under 4× CPU throttling in Chromium. These runs require Playwright Core on Node's module path and an installed browser. Cloud WebKit coverage does not replace testing on a physical iPhone.

`node tools/test-cases-online.mjs` exercises the actual configured Supabase project using isolated QA accounts, public room cancellation, private invites, unequal wagers, reloads and conserved payouts. Set `BASE_URL` to test the deployed site and `BROWSER=webkit` for the Safari engine. This is an explicit live integration test, not a routine offline test.

The backend uses the casino's own opaque session tokens. Its private `cc` schema denies direct client access; exposed RPCs validate the token before reading accounts or moving chips. The Supabase Advisor's [SECURITY DEFINER warning](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) applies to these intentional API entry points; changing them to invoker mode would remove their access to the private tables. [RLS without policies](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) is intentional deny-all protection here. Authentication failures, private-room visibility and exact payouts are covered by integration tests. Health checks are clear; unused-index notices are expected on a fresh database.

### How it stops cheating

- **Balances live on the server.** Every bet is placed, decided and paid inside Postgres, under a row lock. Editing the page or the network traffic can't change a result.
- **Clearing history doesn't reset anything.** It only logs you out. Logging back in, from that browser or any other, brings back the same stack, stats and history.
- **Promo codes are once per account, ever.** They're tracked in `cc.promo_redemptions`.
- **Ad rewards are rate-limited by the server** (cooldown plus a daily cap), so the button can't be farmed.
- **New accounts are limited** to 4 per network per day, so you can't keep making accounts for fresh chips. Passwords are bcrypt-hashed, and 8 wrong passwords lock the account for 10 minutes.
- **Road Rooster runs and Night Flight flights are replayed** by the server before they pay. Fake runs, impossible timings, flights faster than the clock and moves that would have crashed pay nothing.

### Tuning

Change these in **Table Editor** → schema **cc** → **settings** (no redeploy needed):

| key | default | meaning |
| --- | --- | --- |
| `start_balance` | 1000 | chips for a new player |
| `ad_reward` | 1000 | chips per rewarded ad |
| `ad_cooldown_seconds` | 120 | wait between ads |
| `ad_daily_cap` | 20 | ads per player per day |
| `signups_per_ip_per_day` | 4 | new accounts per network per day |
| `login_attempts` / `lockout_minutes` | 8 / 10 | lockout after wrong passwords |

**Promo codes** live in `cc.promo_codes`. Add a row with `code` (UPPERCASE) and `chips`, or set `active` to false to retire one. The site ships with `MAXWIN` → +1,000 chips. For offline mode the same codes are listed in `PROMOS` in [`js/engine-local.js`](js/engine-local.js).

## Ads

The site has two kinds of ad placement:

- **Banners** in the lobby, under every game and on the leaderboard.
- **Rewarded ad breaks:** the "Watch an ad · +1,000 chips" button in the cashier, the drawer and the profile.

Until you add an ad account, those spots show **house ads** for the casino's own games, and the rewarded break is a 15-second house spot, so everything already works.

To earn money, use Google AdSense:

1. Sign up at [adsense.google.com](https://adsense.google.com) and add your site.
2. AdSense needs an `ads.txt` file at the root of your domain. For a GitHub Pages project site, that's the `ll2rawll.github.io` user-site repository, so a custom domain is usually simpler.
3. Once approved, create a responsive **display ad unit**. In [`js/config.js`](js/config.js), fill in `ads.adsenseClient` (`ca-pub-…`) and `ads.bannerSlot` (the unit's `data-ad-slot` number).
4. For **rewarded** ads, apply for Google's [H5 Games Ads](https://developers.google.com/ad-placement) (the Ad Placement API) on the same AdSense account. Keep `testMode: true` until Google approves it, then set it to `false`.

With real ads switched on, chips are only claimed after Google's player reports the ad as watched, and the server still applies the cooldown and daily cap. If an ad blocker stops the ad, the player is asked to allow ads instead.

Heads-up: Google treats simulated casino games as restricted content, so approval isn't guaranteed and some advertisers won't show up. You'll also need a privacy policy, and a consent banner for visitors in Europe (AdSense's own **Privacy & messaging** tool can provide one).

## Put it online with GitHub Pages

1. Open the repo on GitHub → **Settings** → **Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**. Pick the branch with this code and the **/ (root)** folder, then **Save**.
3. After a minute the casino is live at **https://ll2rawll.github.io/CrankedCasino/**.

There's no build step. The site is plain HTML, CSS and JavaScript modules, and the fonts are bundled in the repo.

## Run it locally

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

### Tests

The game checks run with Node 18+. The browser tests drive Chromium through `playwright-core` with a fake clock, against a local server or the live site:

```bash
node tools/test-rooster-course.mjs        # Road Rooster's score course: variety, fairness, every course crossable
node tools/test-flight-course.mjs         # Night Flight's physics and a proof every course is flyable
BASE=http://localhost:8080/ node tools/test-rooster-input.mjs   # touch input on a phone screen
BASE=http://localhost:8080/ node tools/test-rooster-run.mjs     # a pilot plays logs, pads, trains, banking and every way to lose
BASE=http://localhost:8080/ node tools/test-night-flight.mjs    # a full flight, crash, board and retry
node tools/stamp-versions.mjs             # after any change: one ?v= build tag on every script, content tags on the rest
```

`SHOTS=<folder>` makes `test-rooster-run.mjs` save a screenshot of each moment it checks.

## Project layout

```
index.html               app shell (header, cashier, menu, footer)
css/                     design system, lobby, game screens, felt tables
js/main.js               header, cashier, menu, theme, hash router, session start-up
js/engine.js             talks to the casino server (Supabase REST), one call at a time
js/engine-local.js       the same server, in the browser, for offline mode
js/math.js               game maths shared with the server (pay tables, skill-game hash and targets)
js/store.js              the balance and stats the player sees, synced from the server
js/account.js            sign-up / log-in sheet
js/ads.js                banners and rewarded ad breaks (AdSense, or house ads)
js/config.js             ← your Supabase URL/key and AdSense IDs go here
js/games/*.js            blackjack, roulette, slots, crash, plinko, mines, rooster (+ art)
js/pages/*.js            lobby, leaderboard, profile
supabase/schema.sql      the whole casino server: accounts, chips, games, ads, promos
tools/                   scripts that re-render the 3D card art, share image and app icons
vendor/                  three.js (art tools only)
```

## Credits

[Three.js](https://threejs.org) is MIT licensed. The fonts, [Tilt Neon](https://github.com/googlefonts/Tilt-Fonts) and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), are under the SIL Open Font License. All game art, cards, chips, symbols, vehicles and the rooster are original to this project. Hoop Shoot uses edited field recordings listed in [audio credits](assets/hoop/audio-credits.md), including a CC BY 4.0 net swish. Other sound effects are original.


## Hoop Shoot

Open `#/hoop` from the lobby. Free play needs no account; online 1v1 uses the existing casino account and custom chip stakes. Tap anywhere on the court (or Space / ↑) to lift the ball toward the active hoop. Normal baskets score 1; clean shots without rim, board or floor contact score 2. The opening warm-up is limited to 10 seconds. After the opening basket the clock starts at 20 seconds; subsequent baskets add 2 seconds, capped at 20. At zero input stops, but a ball still in play can score and restore time. Runs end on a missed final shot or after ten minutes. Desktop mouse users get a side panel with score, shot stats and shortcuts. Enter starts free play, Space / ↑ or clicking the court shoots, P / Esc pauses, M toggles sound, F toggles fullscreen and R restarts a free run. Resizing preserves the current run.

The fixed portrait court uses original artwork and a 64-orientation lit ball atlas. Physics runs at 120 Hz in integer units with two collision substeps. Rendering, sound, particles and UI cannot alter the game result. Touch gestures are locked only in the active game view; menus can scroll. Pausing/backgrounding freezes simulation. An interruption over 250 ms pauses rather than dropping simulation time or fast-forwarding the ball.

`supabase/hoop-shoot.sql` is the additive upgrade for existing projects. It adds private replay validation, the public read-only `cc_hoop_info` capability check, and Hoop Shoot to the existing authenticated challenge APIs. The full schema and multiplayer upgrade also include it. Deploy SQL before the frontend. New Hoop Shoot rooms use version 2, with 15% less horizontal push per tap and a 55-unit rim span. Older rooms retain version 1 for both players. Results awaiting confirmation are retained per account on the device and retried after reconnect/reload; settlement is idempotent.

Development checks (browser scripts use `playwright-core`, `NODE_PATH` if installed outside this checkout, `CHROMIUM` for its executable, and `BROWSER=webkit` for WebKit):

```sh
node tools/test-hoop-course.mjs
python tools/test-hoop-postgres.py DISPOSABLE_POSTGRES_CONTAINER
BASE=http://localhost:3000/ node tools/test-hoop-browser.mjs
MULTIPLAYER_DB=DISPOSABLE_POSTGRES_CONTAINER node tools/test-hoop-online.mjs
BASE=http://localhost:3000/ node tools/test-hoop-perf.mjs
BASE=http://localhost:3000/ node tools/test-hoop-audio.mjs
BASE=http://localhost:3000/ node tools/test-hoop-desktop.mjs
```

The model suite covers 10,000 collision scenarios, 1,000 seeded layouts and 100 complete replay runs. Database tests compare complete browser/server states and check authentication, hidden scores, unequal stakes, payout retries, ties and expiry. Browser tests exercise real touch flows, clean shots, pause/resume, zoom suppression, restarts and multiple viewports. The two-client suite deliberately loses a settlement response after the database commits, then verifies recovery without a duplicate payout. Performance measurements are Cloud browser measurements; physical iPhone Safari touch latency and thermal behavior still need device verification.

Artwork: `assets/hoop/court.webp` and `assets/img/card-hoop.webp` were generated for this game. `python tools/bake-hoop-ball.py` reproduces the ball atlas (Pillow and NumPy). `python tools/bake-hoop-sounds.py` downloads and masters the credited court recordings (ffmpeg, NumPy and SciPy). `node tools/stamp-versions.mjs` must run after edits to keep shared account/store modules on one version.

## Pulse Cut

Open `#/pulse` for practice or asynchronous 1v1 challenges. Drag across a target to cut it. Center cuts add half a second. The gold Pulse X grants five seconds on first contact and starts a five-second Rush on its seventh crossing. A bomb ends the run. In a challenge, leaving the arena submits the current run. Both players get the same seeded formations and choose their own fake-chip stakes.

The client and Edge Function import the same [version 1 rules](supabase/functions/pulse-score/rules.js). The [database upgrade](supabase/pulse-cut.sql) follows Hoop Shoot and is included in the full schema. For a new project, also deploy the `pulse-score` function from `supabase/functions/pulse-score/` with JWT verification disabled. It authenticates the casino's opaque session through the database and checks the player's seat before replaying their input. Only the server verifier can submit a derived score. The source artwork and audio bake scripts are under `tools/`. Sound sources are credited in [the audio notes](assets/pulse/audio-credits.md).

Run the Pulse Cut course, Edge, browser, audio and performance scripts in `tools/test-pulse-*.mjs`. The Edge and online tests use Node 24. The two-player browser test uses `MULTIPLAYER_DB` and the PostgreSQL tests take a disposable casino container name.

## Beat Bloom

Open `#/beat` for the original two-lane rhythm game. Bloom Current (128 BPM), Chrome Bounce (96 BPM, swung), and Sugar Circuit (120 BPM) have Chill, Groove, and Rush charts. Groove is the default: it follows the melodic hook and main backbeat. Chill simplifies the phrases; Rush adds kick variations and fills. Touch either half of the stage, or use D/K and the arrow keys. Long notes stay held through their tails. Paired notes use both sides; Chill has no pairs. Every chart has a maximum score of 1,000,000. Timing and holds determine score; extra taps cost accuracy. Misses never stop a song.

Free practice supports pause and a three-beat resume, including re-arming an active hold. Daily bloom chooses the same chart for everyone each UTC day. Asynchronous 1v1 matches the song, difficulty and rules version, keeps scores hidden, and uses the casino's existing independent virtual-chip stakes. Leaving or interrupting a ranked run submits the current score. Pending submissions retry idempotently after reconnecting. Expired solo tickets are retired without deleting local records or blocking new ranked runs. Completed runs save account records; Full Combo unlocks a prism trail, finishing all three songs unlocks an orbit sculpture, and All Perfect awards a diamond seal. These rewards do not alter scoring.

The tuning room includes a twelve-click calibration exercise, separate input and visual offsets, keyboard remapping, and gentle effects. The browser's audio output clock controls judgment. Rendering, frame rate, decorative animation and screen size do not advance the song clock. During play the stage captures touch gestures without allowing double-tap zoom or page scrolling. Outside the stage, menus retain normal scrolling. Desktop play fills the window with wider lanes and correctly proportioned objects; the Fullscreen button or F hides browser chrome where supported.

Implementation and reproduction:

- `supabase/functions/beat-score/score-v2.js` is the shared musical score used by both the audio composer and `charts-v2.js`; `rules-v2.js` verifies play. All 2,286 playable notes originate from performed attacks, holds follow sustained lead notes, and Groove/Rush retain over 95% of the melodic hook. Original `charts.js`, `rules.js`, and v1 audio remain available for outstanding games and cached clients. Versioned chart IDs keep old and new daily rankings and best scores separate; existing cosmetic unlocks carry forward.
- `js/games/beat-v2.js`, `beat-audio-v2.js`, `beat-renderer-v2.js`, and `css/beat.css`: controller, audio clock, renderer and responsive screens. The background uses song-colored light beams, a moving halo, sparse glints and subtle floor arcs. Its vector lighting is cached on song/viewport changes; beat and drop accents animate only composited opacity/transforms. Gentle effects keep the halo still. A sustained slow frame cadence automatically settles ambient motion for the current run while retaining all textures and gameplay effects; fast renderers keep the full ambient animation. Gameplay uses baked 3D lighting, faceted glass notes, etched metal receivers, cached particle textures, a fixed judgment plane, at most 96 particles/12 ripples and a canvas DPR cap of 2. The dynamic canvas covers only the note area; the sculpture uses composited atlas layers. Idle movement, impact recoil, bloom transitions and hit bursts never pause the music clock. Only the selected song is decoded in memory.
- `assets/beat/tracks-v2.json`: current song metadata, actual musical accents, and score/master provenance hashes. The new mixes use distinct synth leads, section variations, and quieter unpitched tap/hold feedback. Opus is the compact primary format; lossless FLAC is a timing-identical decoder fallback. [Composition and source notes](assets/beat/audio.md) explain rebuilding the music and effects.
- `tools/bake-beat-art.py` and `tools/pack-beat-art.py`: animated prop renders, mathematical color backgrounds and packed cover assets. The art does not require live 3D rendering.
- Apply `supabase/beat-bloom.sql`, then `supabase/beat-bloom-v2.sql`, after the existing schema; both are included in `schema.sql` and `multiplayer.sql`. Deploy all six files in `supabase/functions/beat-score/` (`index.ts`, `score-v2.js`, `charts-v2.js`, `rules-v2.js`, `charts.js`, and `rules.js`) as `beat-score` with JWT verification disabled because its database calls authenticate the casino's opaque token. Verified-score functions are executable only by `service_role`. Sessions, rankings and records have RLS enabled and are not readable by public roles.
- The account-reading RPCs are `VOLATILE`: `cc.auth` updates session activity, so PostgREST must not run them in a read-only transaction. Supabase's [SECURITY DEFINER advisory](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) still flags the intended public RPCs. Their token/ownership checks are tested; only the verifier may write derived results.
- Run `node tools/stamp-versions.mjs` after edits and before browser integration tests. All imports must share the same build tag, otherwise two separate account/store instances can be loaded.

Validation commands (Node 24, Playwright Core, Chromium/WebKit, and FFmpeg):

```sh
node tools/test-beat-rules.mjs
node tools/test-beat-musical.mjs
node tools/test-beat-edge.mjs
node tools/test-beat-audio.mjs
node tools/test-beat-browser.mjs
DESKTOP=1 node tools/test-beat-browser.mjs
BROWSER=webkit node tools/test-beat-browser.mjs
node tools/test-beat-recovery.mjs
node tools/test-beat-realtime.mjs
python3 tools/test-beat-postgres.py <disposable-postgres-container>
MULTIPLAYER_DB=<disposable-postgres-container> node tools/test-beat-online.mjs
```

The tests cover all 2,286 notes across the nine current charts, legacy v1 replay compatibility, score-to-music provenance, version-isolated daily rankings; Perfect/Great/Good boundaries; hold tails; 30/60/120 Hz score parity; chords and repeat suppression; complete and interrupted runs; calibration; pause with a held note; two-finger input; previews; all stages; account-isolated records; denied storage; codec fallback; asset retry; real two-account settlement; duplicate and concurrent submissions; daily rollover; server clock bounds; malformed replay data; and SQL privileges. The real-time test uses an actual AudioContext and rAF with no virtual clock; run it without other CPU-heavy tasks. Its input metric measures test-scheduler timing error, not physical finger-to-sound latency. Desktop and mobile Chromium sustained approximately 60 fps in the release measurements. Cloud WebKit passed functional tests but missed the 60 fps rendering budget on this GPU-less runner; physical iPhone Safari performance remains unverified. The live deployment check exercises the actual Supabase REST and Edge routes with temporary accounts, then removes those accounts.

Browser tests and WebKit emulation do not establish performance on a physical iPhone or its Bluetooth output. Replay validation establishes a legal input sequence and score, not that a human produced it; automated perfect input remains possible. The game uses virtual chips and the existing casino settlement rules.
