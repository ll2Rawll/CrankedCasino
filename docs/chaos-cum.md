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
