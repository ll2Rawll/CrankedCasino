# Chaos Cum — implementation and release notes

Implemented December 5, 2026. Route: `#/chaos`. The [research and design specification](chaos-cum-plan.md) remains the evidence record; the rules and calibration below describe this release.

## What ships

A complete 120 Hz deterministic survival shooter with Practice, asynchronous same-course 1v1, Blitz, and three-round Streak. Drag anywhere inside the arena to move; A/D and arrow keys work on desktop. Firing continues without repeated taps. Phone input captures one pointer, prevents browser gestures in the arena, and resets on cancellation, blur, resize, and exit. Desktop uses the full window while retaining identical competitive world bounds.

Original Blender models provide the lavender silicone cannon, metal chassis, wind-up key, translucent latex targets, rolled rims, and specular highlights. The moonlit terrace includes textured stone, palms, pool lights, water, and distant buildings. Cached rendering adds moving reflections, bounded ripples, power-up lighting, subtle parallax, recoil, latex squash, damage creases, split-shell holds, air rings, curls, and death fragments. The wind-up key, bumper eyes, small signage, and score callouts supply the joke.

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
