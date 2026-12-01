# Pulse Cut: neon hardware and effects

The presentation uses the existing deterministic course and score verifier. Target size, hit testing, scoring, run duration, gold Rush, 1v1, Blitz and Streak rules are unchanged.

## Materials

- The Blender bake adds anodized alloy, machined trim, tinted polymer, clear coat and cyan/magenta softbox reflections. `tools/pack-pulse-art.py` builds the 2560×320 target atlas, menu art and lobby card. Visible target height stays 48 world pixels, similar to the bomb.
- `pulse-materials.js` supplies 16-frame curved OLED displays, animated waveforms, battery/juice icons and rotation-dependent highlight passes. Screen indicators are decorative and stay full; they are not additional timers.
- Arbitrary swipe planes expose cached cross-section strips: insulated cells and terminals, two mesh coils, flavor-colored cotton and circuit traces. The plane is clipped to the device body and signed half; it follows diagonal and off-center cuts.
- The smoke tiles contain seeded, curled fractal density. They are generated once, then converted to ImageBitmaps where supported. Canvas images are the fallback.

## Motion and feedback

- Existing parabolic flight is extrapolated between simulation ticks without delaying input or changing the authoritative pose. Severed halves inherit flight velocity, separate along the cut normal, rotate, foreshorten and fall.
- A 26 ms local impact hold (38 ms for Perfects) freezes severed hardware only. Live targets, pointer events and the paid-run clock continue normally.
- Directional, bounded camera impulses are subtracted when mapping pointer coordinates back into the game. Plasma core width follows swipe speed; older samples taper away over 155 ms.
- Four or more targets in one combo activate visual **Pulse Mode** for 4.8 active seconds. Further qualifying combos refresh it. Purple/cyan lighting, perimeter equalizers, a progress strip and an announcement accompany it. It adds no payout or score multiplier and is independent of gold Rush.
- Score/button feedback uses a damped spring response; panels have a short settling entrance. Combo announcements take priority over overlapping per-item text.
- Pause freezes the presentation clock, including screens and vapor. Reset clears effects and Pulse Mode. Reduced motion disables camera movement, vapor, arcs, drifting motes, display animation and menu springs. Gameplay flight still functions.

## Rendering budget

Devices and UI retain up to 2× display resolution. Soft vapor is accumulated on a separate 180×360 surface and composited only inside its occupied bounds. This preserves a detailed hardware pass while avoiding repeated full-resolution translucent overdraw. Live targets are drawn above the smoke so bombs remain legible.

The renderer bounds fragments at 40, vapor at 36, sparks at 128, arcs at 40 and trail samples at 64. Fragment canvases are reused without unnecessary backing-store resets. Internal cross-sections are rasterized once per flavor. ImageBitmaps are closed when leaving the game, including an asynchronous initialization/unmount race.

## Verification

- Course and HTTP verifier tests cover deterministic seeds, score, time, combos, bombs, Rush, input bounds and retry behavior. 32,576 interpolated render poses match their next simulation tick without mutating replay state.
- The new neon test uses actual six-cut course events to verify animated Pulse/Pulse X/gold displays, Pulse Mode expiry/pause/reset, immutable state and bounded fragment allocation. It also produces gameplay and material contact sheets.
- Chromium and WebKit cover the effects, pause plus resize, reduced motion and shake-compensated aim. Full game-flow tests cover menus, input, score, pause/resume, clock and bomb endings, restart, lobby and remount. Layout tests cover five viewports from 320×568 through 1920×1080.
- The 240-frame Chromium stress test at 390×780 and 2× pixels combines Rush, 17 normal cuts and 36 additional burst cuts. After optimization: median frame 16.7 ms, 95th-percentile frame 16.8 ms, 95th-percentile CPU work 4.8 ms, maximum CPU work 10.5 ms. These are cloud-browser measurements, not physical iPhone benchmarks.
- Online tests use two independent clients, the actual Edge verifier and disposable PostgreSQL: unequal stakes and lost-response recovery. Those tests disable CSS motion because their simulation clock is deliberately frozen; animated menus are tested separately.

Rebuild artwork with `PULSE_BAKE_DIR=<directory> blender -b -P tools/bake-pulse-models.py`, then `PULSE_BAKE_DIR=<directory> python tools/pack-pulse-art.py`. Run `node tools/stamp-versions.mjs` before browser tests or publishing so modules and assets share current cache references.
