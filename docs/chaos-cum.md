# Chaos Cum — implementation and release notes

Implemented December 5, 2026. Route: `#/chaos`. The [research and design specification](chaos-cum-plan.md) remains the evidence record; the rules and calibration below describe this release.

## What ships

A complete 120 Hz deterministic survival shooter with Practice, asynchronous same-course 1v1, Blitz, and three-round Streak. Drag anywhere inside the arena to move; A/D and arrow keys work on desktop. Firing continues without repeated taps. Phone input captures one pointer, prevents browser gestures in the arena, and resets on cancellation, blur, resize, and exit. Desktop uses the full window while retaining identical competitive world bounds.

Original Blender models provide the lavender silicone cannon, metal chassis, wind-up key, translucent latex targets, rolled rims, and specular highlights. The moonlit terrace includes textured stone, palms, pool lights, water, and distant buildings. Cached rendering adds moving reflections, bounded ripples, power-up lighting, subtle parallax, recoil, latex squash, damage creases, split-shell holds, air rings, curled latex fragments, and a buckling collision reaction. The wind-up key, small signage, and score callouts supply the joke.

Menus, wager panels, and results use the same mint/peach glass treatment. High-contrast target labels, reduced motion, 44-pixel primary controls, keyboard focus, accessible rules, and readable power timers are included. Practice records also appear in the profile.

Original 48 kHz audio includes 18 cue groups, variations for repeated impacts, distinct tier pops and power-ups, a looped laser hum, and an optional 82 BPM poolside instrumental. Separate sound/music controls, bounded voices, gain ramps, limiting, suspension recovery, and an optional-audio failure path are implemented. The complete compressed game asset directory is about 4 MiB. Game models and audio have reproducible source scripts; no reference-video imagery is shipped.

## Authoritative rules

The browser and Edge verifier use `supabase/functions/chaos-score/rules.js`. Positions and velocities are quantized to four decimal places; input is quantized to hundredths of a world unit and at most one command per tick. Swept collisions, stable event ordering, bounded replay bodies, and version checks make replay results independent of rendering.

A run lasts up to 180 seconds. The cannon fires every six ticks (20 Hz). Damage scores actual health removed; overkill does not score. Large targets split into two medium targets, then two small targets per medium, with child health equal to half the parent's maximum health rounded up. A reservation budget of 24 terminal descendants preserves split capacity instead of silently dropping children. Ground pickups persist. Shield lasts 11 seconds, Triple 7, Laser 5, and Freeze ammunition 6; frost hits hold targets for 2 seconds. These remain the disclosed Cranked defaults where the supplied recording does not establish Triumph's private constants.

Practice can pause. Leaving/hiding a wagered run submits the recorded score. Pending entries and replays remain attached to the original account. Client-generated admission IDs and database locks make retries idempotent. A lost response after a successful transaction does not cause another debit or payout. The verifier derives scores and rejects direct client totals; this is replay validation, not a claim to prevent automated input.

## Calibration revision

The draft's provisional 1,500-point reference was replaced with **200** before release. Forty seeds under each of four scripted strategies produced these results:

| Strategy | Median score | Maximum score |
| --- | ---: | ---: |
| Stationary | 25 | 138 |
| Stay in a corner | 31 | 115 |
| Repeated sweep | 23 | 82 |
| Hazard-aware pilot | 87 | 408 |

At the initial reference, Blitz milestones are **70 / 130 / 200 / 270**, returning 0.5× / 1× / 2× / 3× the stake, with linear interpolation and cent rounding. Streak targets are **120 / 150 / 180**, returning 3× only after all three wins. Existing verified-history adjustment, immutable accepted offers, submission deadlines, and refunds are preserved. Valid pilot replays passed all three production Streak targets through the real Edge handler and database. Scripted checks establish attainability; they do not replace human difficulty testing.

## Verification performed

- `tools/test-chaos-course.mjs`: 512 seeded traces, 217,453 ordinary ticks, malformed replays, fast sweeps, split capacity, overkill, shield/contact ordering, exact expiry, freeze/resume, side entry, and a complete 21,600-tick protected stress fixture. The deliberately protected fixture is rejected as a paid replay.
- `tools/test-chaos-browser.mjs`: Chromium mobile/desktop and WebKit mobile; loading, art sizing, controls, pause, resize, no zoom/overflow, results, replay course, quit, reduced motion, navigation cleanup, remount, and Node/browser replay parity.
- `tools/test-chaos-layout.mjs`: WebKit at 320×568, 390×844, 430×932, 768×1024, 1024×768, 1920×1080, and 844×390; arena proportions, scrollable menus, contrast setting, controls, and exit cleanup.
- `tools/test-chaos-postgres.mjs`: actual Edge handler against disposable PostgreSQL; ownership, invalid runs, service-role permissions, unequal bets, ties, duplicate/concurrent requests, immutable terms, three-round Streak victory, losses, refunds, and expiry.
- `tools/test-chaos-online.mjs`: two independent browser clients through the real Edge handler and disposable database, in Chromium and WebKit; lost admission/settlement responses, no double charges, pending cleanup, and Blitz UI settlement.
- `tools/test-chaos-audio.mjs`: WebKit decoding, real gesture unlock, 24-voice saturation, effect mute with music retained, music mute, suspended context recovery, and disposal.
- `tools/test-chaos-input.mjs`: 30 rapid foreground pointer events, changed rendered position, input-to-draw measurement, cleanup, and missing optional audio. Cloud Chromium p95 event-to-draw was 0.8 ms; this does not measure physical touch-to-photon latency.
- Fresh full-schema installation and reapplication to a database already containing Chaos entries both passed. Earlier game constraints in the installation bundles now preserve Chaos records during reapplication.
- Existing shared solo tests passed for Pulse Cut, Hoop Shoot, Night Flight, and Road Rooster, including exact chip payouts, three-round progression, recovery, ownership, and concurrency. Existing Pulse 1v1 tests passed as well. A floating-point comparison in the shared test was corrected to compare cents; production money arithmetic was unchanged.

The three-minute cloud Chromium rendering stress test completed 10,800 frames and all 21,600 simulation ticks. Frame interval p50/p95 was 16.7/16.8 ms; update p95 was 0.1 ms and draw p95 0.6 ms. Peak gameplay counts were 18 targets and 30 pellets, with 79 bounded decorative effects. Audio is verified separately above. A second complete WebKit stress run, with sound active, recorded p50/p95 frame intervals of 16/23 ms, update/draw p95 of 1/1 ms, and eight concurrent voices. The WebKit frame-interval result exceeds the original 20 ms target despite low game CPU time; cloud scheduling and physical-device behavior remain distinct. These are automated cloud measurements, not physical iPhone Safari benchmarks.

## Build, backend, and maintenance

`tools/bake-chaos-art.py` builds the source models; `tools/pack-chaos-art.py` exports optimized artwork. `tools/bake-chaos-audio.py` builds original sound banks and cue metadata. `node tools/stamp-versions.mjs` updates all shared module cache tags together, preventing a new game from mixing with an old engine.

Apply `supabase/chaos.sql` after the existing multiplayer and solo schema. Fresh installations can use the complete `supabase/schema.sql`. Deploy `chaos-score` with `index.ts` and `rules.js`. Gateway JWT verification is disabled because the function explicitly authenticates the casino's existing opaque session tokens through database RPCs. Trusted finalizers are executable only by the service role. Private tables retain RLS. Supabase's generic security-definer execution advisories remain expected for the public, token-authenticating admission RPCs; no private table access is granted to browser roles.

The migration and verifier were deployed to the existing `CrankedCasinov2` project. Live capability and invalid-authentication probes returned the expected responses. No real user balances were modified by the test suites.

Development instrumentation is opt-in at `?chaosDebug=1#/chaos`; it exposes bounded timing samples and a small overlay only in that mode. It is removed when the route unmounts.

Physical iPhone touch latency, phone-speaker/headphone listening, and human three-minute survival difficulty still need on-device evaluation. The implementation does not claim identical unpublished Triumph rules, guaranteed zero latency, or perfect behavior on untested hardware.

## Material and motion refinement — December 5, 2026

The second visual pass rebuilds the cannon with satin mauve silicone, continuous molded curvature, fine surface roughness, a soft suction skirt, bead-blasted titanium, brushed brass, ceramic inserts, recessed panels, and flush fasteners. Broad warm/cool lighting matches the poolside palette. The base and flexible barrel are rendered separately with matching camera framing; their uncompressed composite differs from the beauty render by only 0.004 mean channel values out of 255.

Four newly modeled inflated latex targets use thin-film translucency, tapered reservoir tips, rolled openings, inner folds, and fine tension creases. The texture packer preserves their alpha without applying it twice. The terrace uses honed stone and limestone, ceramic waterline detail, quieter water reflections, and restrained skyline lights. An offline Open Image Denoise pass removes path-tracing speckle while retaining 12% of the source microtexture. Target sprites are anchored so their visible inflated bodies align with the existing circular collision bounds. Panels, buttons, score text, and menu artwork share this softer material treatment.

The chassis follows input immediately. An analytic damped spring adds small cosmetic flex and suspension movement; sixteen affine strips bend the soft barrel around a continuous centerline. Bounce compression stays aligned with gravity while targets rotate. Freeze stops their rotation and adds a cached crystalline glaze. Popped targets leave shaded, curling latex fragments. Collision bends and settles the intact cannon with a slight wobble. Reduced motion removes the bend, shake, drift, and idle movement. These effects do not change authoritative positions, hitboxes, scores, wagers, or payouts.

`tools/test-chaos-motion.mjs` verifies spring equivalence at 30/60/90/120/144 Hz, rapid reversal, stalled frames, settling, and pause. `tools/test-chaos-renderer.mjs` tests immutable game state, same-frame base movement, independent barrel deformation, frozen rotation, thaw, pixel-stable pause/reduced motion, bounded effects, collision settling, and disposal in Chromium and WebKit. The seeded rules suite still passes 512 traces and its complete 21,600-tick stress fixture.

For the cleaned release textures, run `CHAOS_OIDN_BIN=/path/to/oidnDenoise CHAOS_BAKE_DIR=/path/to/bakes python tools/pack-chaos-art.py` after the Blender bake. This offline packaging option requires NumPy and Open Image Denoise (release artwork used 2.5.1); it adds no runtime dependency. Omitting the variable packs the original noisy renders. The four gameplay images, including the separate barrel/base atlas, total about 307 KiB compressed; the illustration and casino card are separate menu assets.

The refined artwork passed the complete Chromium mobile flow and the WebKit renderer fixture. The final rapid-input check recorded all 30 events with 0.6 ms p95 event-to-draw time in cloud Chromium. A three-minute Chromium stress run with audio completed 10,800 frames and 21,600 ticks: frame p50/p95 16.7/16.8 ms, update p95 0.2 ms, draw p95 0.6 ms, 18 targets, 30 pellets, 83 decorative effects, and eight simultaneous voices. The test now enforces separate 8 ms draw and 4 ms simulation/audio CPU budgets.

The corresponding three-minute WebKit run also completed 10,800 frames and all 21,600 ticks with audio active: frame p50/p95 16/19 ms, update/draw p95 1/1 ms, and the same bounded object/effect/voice counts. Both engines passed the final renderer regression after the strip-edge overlap refinement. These remain cloud browser measurements; physical iPhone Safari has not been measured for this revision.

## Gentler physics and lower cannon — revision 2

Current runs use target gravity **595 units/s²**, down 15% from 700. The floor and cannon move from 616 to **680**, and the muzzle from 508 to **572**, adding 64 world units of clearance (8.2% of the arena height). Target launch velocities, horizontal motion, fire rate, pickup gravity, payouts, and collision shapes stay consistent; the collision shapes move down with the artwork. Shots use cached white foam spheres with a short bubble wake.

The run version is now 2. Version 1 still simulates its original gravity, floor, muzzle, and collision placement. Existing duel records default to version 1; new clients explicitly request version 2. Both opponents use the room's stored version, while solo rounds use the version in accepted terms. The verifier binds each replay to that stored version. Capability-aware admission rejects stale clients before a new charge or incompatible round start. API capability version 1 remains compatible; the Edge info response additionally reports `physics: 2`.

Apply `supabase/chaos-v2.sql` after `chaos.sql`, then deploy `chaos-score` before publishing the frontend. The complete `schema.sql` includes this upgrade. Reapplying the upgrade preserves accepted rooms and series. The database migration and Edge version 3 were deployed to the existing project; read-only live probes confirmed all five new admission overloads route correctly and reject invalid sessions.

Validation: 512 current seeded traces and the full 21,600-tick simulation fixture; 12 captured legacy traces; a measured fall-distance ratio of 0.84999966; collision-clearance and replay-version checks; legacy/new PostgreSQL settlement, concurrent admission, old-client rejection without a debit, and immutable solo versions. Chromium and WebKit passed the mobile game flow and replay parity. Two Chromium clients passed unequal-stake settlement and lost-response recovery through the actual Edge handler and disposable database. The shared solo suite passed for all four earlier games. Fresh full-schema installation passed after creating the Supabase-standard `extensions` schema in the disposable PostgreSQL database. No live player balance was modified by these tests.

## Responsive impacts and recoil — December 5, 2026

Shots now send short, pale pressure ripples across the translucent target surface, with a damped compression/rebound, slight twisting, brighter rim reflections, and a small health-label pulse. Damage reveals three fine tension folds. Rapid hits accumulate bounded impulses; simultaneous Triple hits merge rather than creating duplicate ripples. Frozen targets retain their orientation and have a much smaller compression. Target centers remain fixed to their interpolated simulation positions, and cosmetic deformation is limited to roughly three world units at the body edge.

Pops briefly deflate the shell, expand paired air rings, and throw curled fragments from the shell's perimeter. Fragments turn front-to-back with shaded flips. The cannon adds a damped launch kick and a small muzzle ring while its chassis continues following input immediately. These effects reuse the existing artwork and cached surfaces; no new downloaded textures or audio are required. Reduced motion suppresses the new deformation, sparks, surface ripples, recoil, and launch rings while retaining a restrained label outline on impact. The animation layer preserves accepted physics, collision geometry, white foam projectiles, scoring, and payouts; the subsequent gravity change is versioned separately below.

`tools/test-chaos-feedback.mjs` covers immediate feedback, rebound, rapid-fire bounds, same-frame merging, expiry, sampling at 30–144 Hz, and recoil settling/pause. The renderer fixture passes in Chromium and WebKit with exact assertions for target centers, frozen orientation, immutable game state, direct input, and paused transforms, plus visual checks for recoil, impact settling, reduced motion, and disposal. WebKit's paused-pixel assertion allows at most eight antialiased pixels to vary by eight channel values; the observed mismatch was one pixel differing by five, with identical transforms. Impact records are capped at 48 targets and eight impulses per target, and the existing particle limits remain enforced.

Both engines passed the mobile start-to-results flow, pause/resume, resize, replay, navigation cleanup, and remount checks without browser errors or missing files. The rapid-input test recorded all 30 events with 0.8 ms p95 event-to-draw time in cloud Chromium; this is not a physical touchscreen measurement.

The initial animation pass, under physics version 2, completed a three-minute Chromium stress run with audio: 10,800 frames and 21,600 simulation ticks. Frame p50/p95 was 16.7/16.7 ms, update p95 0.2 ms, and draw p95 0.8 ms. Peaks were 20 targets, 33 shots, 114 decorative effects, 17 active hit records, 47 impact impulses, and seven audio voices; stopping released every voice. This exercises the gentler version-2 physics as well as the new feedback.


## Another 20% lighter gravity — revision 3

New Practice, 1v1, Blitz, and Streak runs use gravity **476 units/s²**, exactly 20% below version 2's 595. Floor/muzzle placement, launch velocities, horizontal movement, fire rate, pickup motion, and scoring rules retain their previous values. Version 1 retains gravity 700 and the original cannon placement; version 2 retains gravity 595 and the lower cannon. Accepted duel and solo records keep their stored version when joined or resumed by the current client. Capability checks reject older clients before charging for incompatible runs.

The migration is `supabase/migrations/20261205065330_chaos_gravity_v3.sql`, created with Supabase CLI 3.5.0. Apply it after `chaos-v2.sql`; the complete `schema.sql` includes it for fresh installs. The migration expands the existing physics constraint and admission overloads without modifying accepted matches or balances. Both the fresh schema and migration reapplication passed in disposable PostgreSQL. The migration and Edge function version 4 are deployed to `CrankedCasinov2`. Live capability reports `physics: 3`, and invalid-session probes for all five version-aware admission functions return `auth`.

Validation includes 512 current seeds (228,985 ordinary ticks) and a complete protected 21,600-tick simulation; 12 captured version-1 and 12 version-2 traces; and a measured version-3/version-2 fall-distance ratio of 0.80001217 (rounding comes from the existing position quantization). PostgreSQL tests cover both version-2 and version-3 settlement, current-client compatibility with older runs, concurrent admission, no incompatible-client debit, and immutable solo versions. Chromium and WebKit passed the mobile game flow and Node/browser replay parity; Chromium also passed desktop controls and two-client unequal-stake settlement, lost-response recovery, and Blitz entry/verification. The shared four-game solo regression suite passed. These tests use disposable accounts and databases, not live player balances.

The first WebKit animation stress run recorded frame p50/p95 of 20/31 ms. Caching the clipped contact lights once, rather than clipping them every frame, reduced that to 18/27 ms in the next version-2 run while retaining the same effects. Both completed every frame/tick with update/draw p95 of 1/2 ms. Cloud scheduling and physical Safari performance remain separate; these measurements do not establish a steady 60 fps on an iPhone.


The final version-3 stress tests each completed 10,800 frames and 21,600 ticks with sound active, scoring the same 7,363 points. Chromium frame p50/p95 was 16.7/16.8 ms, update p95 0.2 ms, and draw p95 0.7 ms. WebKit frame p50/p95 was 19/25 ms, with update/draw p95 of 1/1 ms. Peaks stayed within caps: 20 targets, 33 shots, at most 114 decorative effects, 23 active target reactions, 63 impulses, and eight voices. All voices stopped on disposal. The WebKit result meets the CPU budgets but does not meet the original 20 ms frame-interval target; physical iPhone testing remains outstanding. Three-round Streak wins were verified through the actual Edge handler and disposable PostgreSQL for both physics 2 and 3, including continuing older accepted series with a version-3 client.


## Lighter gravity and larger projectiles — revision 4

New runs use **404.6 units/s²** target gravity, exactly 15% below version 3's 476. Normal, Triple, and Freeze projectiles use radius **3.75** instead of 2.5: a 50% larger collision diameter. The rendered opaque sphere now exactly matches that radius; its glow and short bubble wake scale proportionally. Older runs retain the original projectile appearance and radius. This reuses the existing sprite and number of draw calls. Laser width, firing cadence, cannon placement, pickup motion, and payout rules retain their existing behavior.

Physics versions 1–3 are preserved in the browser and verifier. New client admissions advertise version 4, while joining/resuming an existing room or series still uses its stored version. Apply `supabase/migrations/20261205070934_chaos_gravity_projectiles_v4.sql` after `chaos-v2.sql` or on an existing version-3 installation. The complete schema includes the latest constraint directly so reapplying it does not temporarily reject already accepted version-4 rows. Reapplication was tested on a disposable database containing version-4 matches.

Validation: 512 seeded traces and 235,039 ordinary ticks plus the complete 21,600-tick protected simulation; 36 captured legacy traces across versions 1–3; measured fall-distance ratio 0.85001041; normal/Triple/Freeze radius checks; and a grazing-shot fixture that hits the enlarged edge only in version 4. Chromium and WebKit passed the renderer's exact visual-radius/center checks, legacy projectile sizing, pause/freeze/reduced-motion behavior, and mobile start-to-results flow. The two-client Chromium test passed unequal-stake settlement, lost-response recovery, no double charging, and Blitz verification. PostgreSQL tests passed versions 2, 3, and 4 admission/settlement and three-round Streak wins, with the newest client continuing older accepted series. These database tests use disposable accounts, not live player balances.

The migration and Edge function version 5 are deployed to the existing `CrankedCasinov2` project. Live capability reports `physics: 4`, and introspection confirms all five admission overloads and the stored-physics constraint accept versions 1–4. This incremental change was validated through simulation and browser tests; the previous release's three-minute rendering benchmarks remain historical measurements, not new measurements for version 4.


## Another 20% lower gravity — revision 5

New runs now use **323.68 units/s²**, exactly 20% below version 4's 404.6. The larger version-4 projectiles remain radius 3.75, with their matching artwork and collision bounds. All earlier physics versions retain their recorded gravity, cannon placement, and projectile radius. New Practice, 1v1, Blitz, and Streak admissions use version 5; accepted older matches and series continue under their stored version.

Apply `supabase/migrations/20261205075804_chaos_gravity_v5.sql` after `chaos-v2.sql` or on an existing version-3/4 installation. The full schema includes the latest constraint directly, and reapplication was checked against a disposable database containing a version-5 match. The migration and Edge function version 6 are deployed to `CrankedCasinov2`; live capability reports physics 5, and all five version-aware admission functions accept versions 1–5.

Checks passed: measured version-5/version-4 fall-distance ratio 0.79997666 (the small difference is position quantization); 48 captured legacy traces spanning versions 1–4; 512 current seeded runs and 249,453 ordinary ticks; the full 21,600-tick protected simulation; larger-projectile and grazing-contact regressions; mobile start-to-results and Node/browser parity in Chromium and WebKit; and two Chromium clients completing unequal-stake settlement, response-loss recovery, and Blitz verification. Disposable PostgreSQL tests cover versions 2–5 admission, immutable accepted rules, older-run continuation, settlement, and three-round Streak wins. No live balances were used for testing, and no new physical-iPhone or rendering-performance benchmark is claimed for this tuning change.
