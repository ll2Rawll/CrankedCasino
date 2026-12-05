# Chaos Cum — gameplay, presentation, and implementation plan

Prepared December 5, 2026. Status: design specification implemented in the subsequent release; see [implementation, calibration revisions, and test evidence](chaos-cum.md).

## 1. Direction and scope

Build a polished portrait survival shooter around the gameplay observed in the user's Chaos Cannon recording: move a cannon horizontally, fire upward, chip away numbered bouncing targets, split larger targets, collect power-ups, and survive while scoring damage. The custom cannon is a comedic, stylized dildo-shaped silicone toy mounted on a compact arcade chassis. Targets are inflated, translucent condom balloons with readable health numbers. The presentation is playful adult novelty, with original models and sound effects.

The background follows the user's latest preference: **something chill, interactive, and cool**. The chosen treatment is a moonlit pool terrace: dark blue water, soft peach and lavender lights, a distant skyline, and subtle reflections that respond to play. The playfield remains visually calm even when the action becomes intense.

Deliver a complete game with Practice and the casino's existing chip-based 1v1, Blitz, and Streak flows. These modes share one versioned gameplay simulation. Existing casino balances, session handling, and settlement conventions remain the integration contract. The new game does not establish a real-money payment system.

The objective is to match the reference's observable gameplay closely. Exact proprietary constants, the entire three-minute difficulty curve, and unshown power-up behavior cannot be established from this recording or the public sources reviewed. The specification distinguishes observations, estimates, and explicit Cranked defaults. Defaults are concrete starting rules for calibration, not claims about Triumph's private implementation.

## 2. Research and evidence

### Sources

1. [User's gameplay recording](https://drive.google.com/file/d/1Ahl4V1Ivda7QweZBEc8Mt1oyWDgi_23Q/view). Downloaded successfully through its public shared-file endpoint after the Drive connector's raw download failed. File: `ScreenRecording_12-04-2026 22-12-03_1.mp4`, 65,387,949 bytes, 1284 × 2778, nominal 60 fps, 37.508 seconds overall. Download size and SHA-256 matched Drive metadata. SHA-256: `c2d09d6f2e159c3b0ea455e2777284795f703e80f3d8044a016ecf42e383a0e1`.
2. [Official Triumph Arcade App Store listing](https://apps.apple.com/us/app/triumph-arcade/id1608987929). Confirms Chaos Cannon's asteroid-shooter premise and distinguishes 1v1, Blitz, and Streak. It does not publish its physics or a complete power-up specification.
3. [Official Triumph gameplay help collection](https://intercom.help/triumph/en/collections/10254729-gameplay). The collection reviewed contains matchmaking, Blitz, asynchronous tournaments, audio, and state-exclusion articles; it does not supply a Chaos Cannon rules sheet.
4. [Community strategy discussion](https://www.reddit.com/r/triumpharcade/comments/1pv4d8q/how_do_i_get_good_at_chaos_cannon/). Players discuss corner positioning, side-entry targets, saving pickups, lasers, triples, and freezing selected targets. These are useful secondary leads; durations, stacking, and pickup persistence are not independently verified.
5. [Community power-up discussion](https://www.reddit.com/r/triumpharcade/comments/1tb5iw6/chaos_cannon/). Conflicting reports about drops and achievable scores are a reason to avoid treating community score ceilings or guaranteed-drop claims as authoritative.
6. [Triumph Blitz help](https://intercom.help/triumph/en/articles/10228244-blitz) and [Triumph terms](https://docs.triumpharcade.com/terms-of-use-triumph-arcade), together with this repository's [approved chip-mode specification](blitz-streak.md). The existing disclosed Cranked payout rules are the integration baseline; the new game does not claim to reproduce Triumph's private economic formulas.

The complete visual recording was reviewed using 75 timestamped frames covering 0–37 seconds at half-second intervals, full-size detail frames, and a denser 2.50–3.70 second sequence for damage and splitting. The video ends after the player's death and the opening of iOS Control Center. It does not show a full successful run, the result after “Tap To Continue,” or the other reported power-ups. This review did not establish an audio specification; the audio below is an original design.

### Reference timeline

| Recording time | Observation | Consequence for the plan |
| --- | --- | --- |
| 0.0 s | Start overlay; score 0; timer reads 2:59 | One-tap start and approximately three-minute run limit |
| 0.5–2.5 s | Upward stream follows the moving cannon's firing positions; bullets already fired retain their lane | Auto-fire after start; projectiles do not bend with later movement |
| Around 2.0 s | First target shows 8 HP while score becomes 1; its original HP was 9 | Damage contributes to score before destruction |
| 2.98–3.34 s | Large target decreases from 10 HP to destruction while score rises from 9 to 19 | This sequence supports one point per actual HP removed |
| 3.34–3.70 s | Destroyed 10-HP parent becomes two 5-HP children; their health then decreases | Two-child splitting is a core rule; 10 → 5 + 5 is directly observed |
| Throughout | Target numbers stay upright while target art rotates; targets have several sizes and bounce | Separate label rendering, tiered shapes, parabolic flight, side/floor response |
| About 13–14 s | Falling shield token is collected; a bubble and HUD icon appear | Implement a physical pickup and immediate shield feedback |
| About 22.5–24.5 s | Shield intermittently disappears and returns before vanishing | Clear expiry warning; measured lifetime is roughly 10–12 seconds |
| About 28.5–29 s | A target with 20 HP is visible | Early health increases; this does not establish the later formula |
| About 35 s | Cannon breaks apart at score 397, time remaining 2:25 | Collision death ends the authoritative run |
| 35–36.5 s | “Tap To Continue”; score and timer stay fixed while remaining targets animate | Result input gate, frozen scoring, cosmetic aftermath |

### Evidence limits and calibration decisions

| Detail | Current confidence | Planned treatment |
| --- | --- | --- |
| Horizontal movement, upward firing, health counters, two-child splits | Directly observed | Preserve throughout development |
| One point per HP damage | Supported by isolated early sequence | Use as the scoring rule; no added split/combo bonus |
| Approximately 180-second limit | Timer and community accounts support it | Set to exactly 180 active seconds in Cranked version 1 |
| Release-to-stop firing versus automatic firing | Finger state is not visible | Default: continuous fire after start, including when the finger lifts |
| Exact speed, gravity, firing period, collision shape | Estimated from video | Start with parameters below and compare measured trajectories |
| Child HP for odd parent values; overlapping-child bullet behavior | Not conclusively shown | Explicit deterministic defaults below; include focused comparison tests |
| Shield consumes on impact versus timed invulnerability | Collection/duration shown; impact behavior not isolated | Timed invulnerability default; no invented claim of exact equivalence |
| Laser, triple, freeze | Community reports; absent from clip | Include with clearly specified Cranked behavior and independent tuning |
| Pickup expiry and same-type stacking | Not verified | Persistent ground pickup, refresh rather than multiply duration |
| Timer-expiry result, full late-game progression | Not shown | Complete Cranked behavior below; validate difficulty through full runs |
| “Tap To Continue” | Only the prompt is shown | Continue to results; do not infer a paid revive or extra life |

Keep the source recording and extracted frames in analysis storage, outside public repository assets. Reproduce mechanics and create original presentation assets.

## 3. Player experience, start to finish

1. **Enter from the lobby.** A restrained animated game card shows the silicone cannon, a floating numbered balloon, and water reflections. Selecting it opens the game shell and loads its assets. Show useful loading progress; do not place a wager while assets are still unready.
2. **Choose a mode.** Practice is immediately understandable. 1v1, Blitz, and Streak use the existing account and custom-chip wager components. Show the accepted terms and stake before entry. Keep the custom game art visible without putting moving objects behind form text.
3. **Become ready.** The cannon is visible on its rail. The instruction reads: “Drag left or right. Firing is automatic. Pop the numbers. Dodge the bounce.” Desktop also shows A/D and arrow keys. A single deliberate start gesture unlocks audio and starts the simulation; no long intro delays play.
4. **Play.** Score sits near the top center, timer at top left, status icons at top right. Readability takes priority over decorative effects. The cannon tracks input directly and shoots upward. Health falls on contact; larger targets split; tokens fall to the floor for collection.
5. **Handle power-ups.** Each has a shape, name, timer, sound, and clear on-cannon effect. Ground pickups can be left for a better moment. Collection never requires opening a menu.
6. **End.** An unshielded collision, time limit, explicit finish, or the mode's interruption policy commits one final simulation tick and score. Death has a short elastic break-apart effect. Time expiry has a brief soft light sweep. Neither adds bonus points.
7. **Show results.** Display score, survival time, targets popped, and mode outcome. For chip modes, separate stake, total returned, and net result. A pending server response reads “Saving result…” and remains recoverable. A chip win is shown as settled only after confirmation.
8. **Continue.** Practice can retry with a fresh seed or replay the same course explicitly. Paid replay requires a new entry. A passed Streak round returns to the existing resumable progression screen. 1v1 returns to challenge status. Returning to the lobby tears down all listeners, animation frames, decoded resources, and timers owned by the game.

## 4. Gameplay specification

### Arena and controls

- Canonical arena: **360 × 780 world units**, closely matching the reference aspect ratio. All devices use the same gameplay bounds.
- Initial art placement: cannon footprint around y = 616; muzzle around y = 508. These are composition estimates, not measured collision constants. Preserve the reference's substantial foreground below the cannon.
- Fixed camera. The full arena always fits; scaling never crops incoming targets or expands competitive visibility.
- Pointer/touch: capture the active pointer anywhere in the playfield. Horizontal drag moves the cannon with a relative grab offset, avoiding a jump when the finger first touches. Vertical movement does not move the cannon. Releasing holds its current x; firing continues.
- Pointer events update the latest input immediately. Do not add an input smoothing queue, click-delay handler, or spring to the authoritative cannon position. Animation springs affect chassis tilt, recoil, UI, and reflections only.
- Desktop: drag with mouse, A/D, or left/right arrows. Keyboard movement uses the same maximum speed as touch. Do not require repeated clicking to shoot. Space/Enter starts only from a ready screen; Escape pauses Practice or opens the paid-mode finish control.
- Only the gameplay surface suppresses touch scrolling, selection, and double-tap zoom. Use `touch-action: none`, pointer capture, and scoped overscroll handling. Restore page behavior on exit. Browser-owned edge gestures cannot be guaranteed disabled.
- Ignore secondary fingers. Handle `pointercancel`, lost capture, blur, and disconnected input without a stuck direction. HUD buttons cannot also move the cannon or start a run.

### Initial calibration parameters

These are concrete prototype settings. Only the explicitly observed rules above are evidence-backed. Calibrate the estimated constants during revision 1 and freeze the chosen values under `chaos-v1` before accepting any wager.

| Parameter | Initial setting | Reason / calibration task |
| --- | --- | --- |
| Simulation frequency | 120 fixed ticks/second | Fine collision resolution; rendering remains independent |
| Maximum duration | 21,600 ticks / 180 seconds | Matches the observed timer structure |
| Fire interval | 6 ticks / 20 shots per second | Approximate early projectile stream; compare crossing intervals |
| Projectile speed | 1,100 units/second upward | Estimate from early frame-to-frame projectile travel |
| Normal damage | 1 HP per accepted hit | Supported by observed score/HP changes |
| Projectile radius | 2.5 units | Small, readable pellet with larger cosmetic glow |
| Cannon horizontal speed limit | 1,600 units/second | Allows fast lane changes without teleporting across collisions |
| Cannon artwork footprint | About 76 wide × 108 high | Reference composition estimate |
| Cannon collision body | Base capsule 62 × 36, bottom at y = 616; barrel capsule 24 × 80, top at y = 508 | Starting fit inside the visible silhouette; verify with overlay |
| Large / medium / small target radii | 52 / 35 / 23 units | Approximate size tiers; numbers remain legible |
| Gravity | 700 units/second² | Starting value for trajectory comparison |
| Root horizontal speed | Seeded 60–130 units/second, either direction | Broad starting range; measure reference arcs before finalization |
| Initial root vertical speed | Seeded −80 to +40 units/second | Side entry near the top; downward-positive coordinate system |
| Root entry height and tiers | Seeded y = 70–130; 45% large, 35% medium, 20% small | Proposed generator mix; comparison fixture separately reconstructs the clip |
| Floor-bounce speed | 650 units/second upward | Repeatable arc; independent of frame rate |
| Early root HP | 9 + floor(elapsed seconds / 4) + seeded integer 0–4 | Cranked starter curve consistent with increasing early numbers, not a recovered Triumph formula |
| Root spacing | Seeded 1.5–2.2 seconds initially | Cranked starting density; adjust against reference first 35 seconds |
| Later progression | By 120 s, root spacing reaches 0.95–1.45 s and horizontal speed reaches 1.2× initial | Proposed controlled ramp; no sudden untelegraphed phase switch |
| Active target cap | 24 | Deterministic scheduling rule, identical on all devices |

Use a dedicated comparison fixture for the observed early sequence, including the 9-HP small target and 10-HP splitting target. Do not confuse this reconstructed fixture with the unknown original random seed. Random production courses use the calibrated generator.

### Target physics and damage

- Targets enter from upper side gates, carry a stable entity ID and tier, and follow deterministic gravity and wall/floor bounces. Root bodies begin just outside the chosen side and move inward; enable their normal side-wall reflection only after the body has fully entered. This prevents boundary correction from teleporting a new target into view. Rotational speed, rim shading, and squash are cosmetic.
- Large targets split into two medium targets. Medium targets split into two small targets. Small targets disappear at zero HP. No chain can recurse indefinitely.
- Child maximum HP defaults to `ceil(parent maximum HP / 2)` for each child. Thus 10 becomes 5 + 5. Odd-value rounding is a disclosed Cranked default to be checked if more evidence becomes available.
- Children inherit a portion of the parent's motion and receive symmetric separation velocities. Their physical positions separate through simulation; visual animation must not show them somewhere different from their colliders.
- Normal pellets use swept collision against moving targets. Default: the closest valid collision consumes the pellet; ties resolve by entity ID. The clip's overlapping children do not conclusively establish whether one pellet can damage both. This is a specific calibration question, not an assumed verified rule.
- Score increases by actual HP removed, clamped to remaining HP. Overkill, zero-HP bodies, scenery, and already-destroyed targets award nothing. A split itself has no score bonus.
- Target bodies do not collide with one another in the initial rules. This keeps trajectories readable and replayable; verify against visible overlaps during comparison.
- Wall handling first projects the body back inside the legal bounds, then reflects velocity only when it is moving outward. This prevents corner vibration and repeated bounce events.
- Floor bounce uses a fixed upward impulse. A target cannot sink into the rail, get stuck below it, or repeatedly trigger impact particles every tick.
- Spawns are generated by stable seed and scheduled root IDs. Reserve capacity by remaining leaf count: large costs 4 slots, medium 2, small 1, with 24 reserved slots total. Splitting preserves this reservation, so a valid hit can always create both children without exceeding 24 live targets. Defer the next root until its reservation fits; never discard a child or cancel a hit. Root properties and drop identity are fixed from the original schedule even if its appearance is deferred. The cap is a gameplay rule, never a device-performance adaptation.
- Cosmetic fragments have no health, no collision, and no scoring. Removing effects must never change the replay.

### Power-ups

Only Shield is directly demonstrated. The other three are included because they are repeatedly described by players, with the following explicit Cranked starting behavior.

| Pickup | Effect | Initial duration | Visual and sound identity |
| --- | --- | --- | --- |
| Shield | Timed protection from target contact; targets keep their paths and are not destroyed by the shield | 11 seconds; warning during final 2 seconds | Teal bubble, hexagonal badge, soft glass bloom; clean pulse when contact is blocked |
| Triple | Three parallel upward streams at center and ±12 world units; each uses normal damage and fire cadence | 7 seconds | Three-bar icon, widened muzzle glow, fuller but loudness-limited firing layer |
| Laser | Replaces pellets with a narrow vertical beam; deals 1 HP to each intersected target every 6 ticks | 5 seconds | Violet prism icon, crisp beam core, quiet tonal hum, brief activation chord |
| Freeze | Normal or triple pellets freeze the struck target for 2 seconds while still dealing normal damage | 6 seconds of frost ammunition | Snowflake icon, cool material sheen, short glassy hit sound |

- A ground pickup persists until collected or the run ends. It falls with its own simple deterministic motion, then rests on the rail. Its icon remains distinct from target health numbers.
- Same-type collection refreshes to the full duration; it does not add unlimited time or duplicate the effect. Different effects can coexist.
- Laser takes firing priority over Triple while active; Triple's timer continues. Freeze applies to pellet hits only, not laser ticks. Shield is independent of weapons.
- Freeze stores the target's motion, suspends gravity and translation for the freeze period, then restores motion. Repeated frost hits refresh the freeze timer. Split children start unfrozen. These choices are provisional Cranked rules, not verified Triumph behavior.
- Shield begins on the collection tick. During its last two seconds, use a slow fade pulse and countdown; avoid rapid full-screen flashing. Protection expires at a precise simulation tick, independent of ring animation.
- Shield does not physically push targets or make them award damage. A target overlapping the cannon when protection expires can cause death; warn with the countdown and clear bubble fade.
- Bind each possible drop to the seeded root entity ID and a deterministically selected terminal descendant, so decorative randomness and kill-order RNG cannot reroll it. An initial fair course schedule assigns one early shield to a root scheduled between 8 and 12 seconds, then one seeded pickup opportunity per subsequent 20-second band. A capacity deferral can delay its appearance; obtaining it still requires destroying that target branch. This schedule is a proposed fairness rule; no claim is made that Triumph guarantees equivalent drops.
- Provide an accessible in-game rules panel with these durations and stacking interactions. Update it from the same configuration used by the simulator.

### Fixed simulation order

Each tick processes: validated input → effect expiry → scheduled root spawns → cannon movement → projectile emission → body motion → swept impact events ordered by time of impact → pickup/contact resolution → queued splits and removals → score/time publication → deterministic state hash.

For simultaneous events, use time-of-impact first; then a documented tie order: projectile damage, pickup collection, lethal contact, and finally entity ID. A target destroyed before its contact event cannot kill the cannon. A shield collected at the exact contact instant protects it. Children enter collision processing on the next tick. The timer boundary is absolute: no damage or points are accepted after tick 21,600. These decisions need boundary fixtures, not reliance on array iteration order.

## 5. Art direction and asset production

### The cannon

A glossy lavender or warm coral silicone novelty toy rises from a compact brushed-metal arcade chassis. Its rounded tip, exaggerated curve, molded seams, and small suction-cup base carry the joke. The chassis has rubber wheels, tiny warm indicator lamps, edge wear, and contact shadows. Keep its silhouette readable and its muzzle visibly aligned with the projectile origin.

Use an original high-resolution model and baked lighting: broad soft key light, cool reflected fill, narrow rim highlights, silicone roughness variation, and subtle manufacturing texture. The material should feel smooth and tactile, not like a flat gradient sticker. A comedic wobble follows lateral acceleration; cap the visible lean so the barrel never appears far from its real hit region.

Idle presentation has a small breathing scale and light movement. Recoil compresses the upper body slightly and relaxes with a damped spring. At 20 shots per second, accumulate bounded recoil rather than restarting a large bounce on every shot. The base stays visually planted. The projectile is a bright arcade energy pellet.

### Condom targets

Use round inflated condom balloons with translucent tinted latex, a visible rolled rim, a small tip, soft surface wrinkles, internal light transmission, and curved specular highlights. The large central balloon mass tracks the circular collider; decorative rim/tip extensions do not imply a large hidden hit region.

Provide four coordinated material variants: sea-glass teal, peach, lilac, and pearly blue. Tier size and HP determine gameplay, not color. Keep a soft dark inner backing behind the upright number so translucent art cannot make health unreadable over the skyline.

Damage changes the surface through stretched crease overlays and a restrained edge pulse. Destruction releases a quick air ring and curled latex confetti. The two smaller inflated balloons emerge with clear separation. Terminal pops use fewer fragments and a higher-pitched elastic sound. Keep all pieces recognizably part of the playful material rather than rock shards.

### Moonlit pool terrace

Composition: dark gradient sky, a few soft stars, distant low-contrast buildings, a quiet infinity-pool horizon, and a textured foreground terrace supporting the cannon. Lighting uses ink blue `#0B1621`, blue slate `#172C37`, muted teal `#507C80`, lavender `#CEB6FF`, and peach `#FFC4A1`.

Interactive details are driven by existing gameplay events:

- Horizontal movement slides a soft reflection under the cannon and produces a gentle wake in the nearest water layer.
- Target pops project a small circular ripple onto the distant pool, at a perspective-mapped x coordinate. Multiple rapid hits merge into one ripple event.
- Shield activation causes a slow teal light to travel along the pool edge.
- Laser and Triple tint a small portion of reflected light while active; the sky stays calm.
- Every 250 score points triggers one restrained ripple of terrace lights. This is presentation only and gives no score multiplier.
- In menus, pointer motion produces at most 2 world units of parallax; during play, parallax is limited to 1 unit and responds gently to cannon position. It never moves the actual arena or affects aiming.

Keep the central flight area low contrast. Background particles must be small, blurred, sparse, and visually distinct from projectiles. Decorative reflections cannot look like an extra target, pickup, or collision floor. The result should feel like a crafted animated scene rather than a large illustrative wallpaper.

### Asset inventory and budgets

| Asset | Required deliverable |
| --- | --- |
| Cannon | Original model source, beauty render, game-scale atlas, separate shadow/reflection masks, recoil/lean treatment |
| Targets | Four latex materials; shared detailed body atlas; rim/tip masks; large/medium/small rendering; damage overlays |
| Pickups | Four unmistakable silhouettes, matching HUD icons, ground shadows, collection rings |
| Environment | Sky/skyline bake, pool/reflection layers, terrace texture, light masks, bounded ripple sprites |
| Effects | Pellet core/glow, beam, frost mask, shield, air rings, curled fragments, contact spark |
| Interface | Lobby card, menu hero, mode icons, status meters, result-state marks |
| Audio | Shot variations, damage taps, tier pops, ricochets, pickup sounds, effect loops, death, expiry, UI, optional ambient music |

Aim for no more than 24 MiB of decoded game textures and about 6 MiB of compressed initial game-specific transfer. Keep menu-only hero art out of the gameplay memory set when practical. Preserve high-resolution cannon and target surfaces; spend fewer pixels on intentionally soft reflections. Detailed assets are baked once, not regenerated for each frame.

## 6. Animation and game feel

| Event | Treatment | Budget / constraint |
| --- | --- | --- |
| Start | Menu eases away and cannon settles into the rail | 180–240 ms; input and timer start at the defined ready transition |
| Movement | Direct body position; spring-based chassis lean and reflection lag | Cosmetic only; no delayed input |
| Shot | Tiny muzzle core, bounded silicone recoil, small lamp pulse | 25–45 ms flash; no camera shake per bullet |
| Damage | Local highlight and immediate HP decrement | 40–60 ms; numeric truth is immediate |
| Large split | Brief hold on destroyed shell, air ring, 8–12 curls, child bodies separating | Shell-only hold up to 24 ms; live simulation never freezes |
| Small pop | Tight air burst and 3–5 fragments | Clears quickly; no repeated large shake |
| Floor bounce | Subtle squash and contact shadow compression | About 90 ms; collider follows unchanged physical path |
| Shield pickup | Ring expands around cannon, badge springs in | About 160 ms; protection starts immediately |
| Shield expiry | Slow opacity pulse and clear remaining-time indicator | Last 2 seconds; no strobe |
| Large impact | Directional camera impulse | Maximum 1.5 world units; decays within 100 ms |
| Death | Brief presentation hold, chassis/toy pieces spring apart, floor ripple | About 400 ms; run already ended |
| Results | Score settles into a compact glass panel over the scene | About 220 ms; no blocking cinematic |
| Button press | Small compression, release spring, brief edge light | 90–140 ms; keyboard focus and touch states included |

Camera movement uses a separate render transform. Pointer mapping subtracts the same transform before converting to world coordinates. Hits remain accurate even during shake. Cosmetic easing cannot move health labels away from targets or conceal a dangerous body.

Reduced motion removes camera impulses, parallax, scenery drift, recoil wobble, and large bursts; it retains projectiles, target motion, essential status signals, and identical physics. Sound and motion settings persist separately. Avoid large high-contrast flashes; no effect requires rapid flashing to communicate its state.

## 7. Sound design

Create original layered effects with clean transients and controlled loudness. Do not rely on a single harsh oscillator for every action.

- **Shot:** short soft mechanical click plus warm energy tick, with four subtle variations. Keep repetition pleasant at the actual 20 Hz rate.
- **Damage:** light latex tap with a small tonal component. Coalesce dense simultaneous hits so loudness does not grow with every collision.
- **Pops:** small = crisp air snap; medium = elastic pop plus short puff; large = deeper rubber thump with a bright release. Pitch and body vary by tier.
- **Bounce:** quiet rubber contact, stronger only near the cannon. It helps anticipation without overpowering hits.
- **Shield:** a clear glass bloom on collection, restrained contact shimmer, and a soft three-step expiry cue.
- **Triple:** subtly broaden the firing layer, rather than tripling its volume.
- **Laser:** fast activation chirp and low sustained hum with a clean release envelope.
- **Freeze:** cool crystalline hit with a short descending tail. No brittle treble spike.
- **Death:** elastic detune, chassis clatter, then a brief musical resolve. No long punitive alarm.
- **Background:** optional slow instrumental groove with soft bass, airy keys, and restrained percussion. Movement and scoring do not force it into an aggressive soundtrack.

Master source effects at 48 kHz, edit clicks and tails, and export browser-compatible assets with a lossless source archive. Decode required short effects before ready. Use pooled voices, short gain ramps, a master limiter, and a maximum of 24 simultaneous voices. Important cues can displace decorative ambience; shots never create an unbounded voice queue. Music and effects have separate gain controls. Resume the AudioContext on a user gesture and handle interruption cleanly without replaying missed sounds.

Validate the mix on phone speakers, headphones, muted mode, iOS audio interruption, and sustained full-rate fire. Check peaks stay below the chosen output ceiling; assess perceived loudness rather than merely maximizing volume. No low-latency or audio-quality result is claimed until these tests run.

## 8. Mobile and desktop layout

**iPhone Safari:** use a stable full game shell with dynamic viewport units and safe-area insets. Keep score, timer, power-up icons, and exit reachable without overlapping the notch or home indicator. Lock page scroll only while the game view owns input; restore the previous scroll position on exit. Rotation and browser-toolbar resizing update the view transform without resetting the course or moving physics bodies.

**Desktop:** let the scene occupy the full browser viewport, with an optional user-initiated Fullscreen API action. Keep the same portrait arena centered; extend the pool terrace decoratively into the side space. Left/right side areas can contain controls, mode target/return, and run information. They cannot expose extra incoming targets or enlarge movement bounds. Keyboard focus stays visible. Escape works correctly in both browser fullscreen and the game UI.

**Small screens:** health labels remain readable at 320 × 568; controls stay at least 44 CSS pixels. Compact nonessential statistics before shrinking gameplay text. Keep the arena wholly visible and do not stretch circles into ovals.

**Accessibility:** every icon has a text label, status uses shape as well as color, high contrast is available for target numbers, and results can be read without animation or sound. Existing account, wager, and settings forms remain normal DOM controls.

## 9. Technical integration

The current repository uses vanilla JavaScript modules, Canvas rendering, shared game components, opaque casino session tokens, PostgreSQL RPCs, and Edge replay verification. Reuse that architecture.

### Planned files

| Path | Responsibility |
| --- | --- |
| `js/games/chaos.js` | Mount/unmount, ready state, input, mode integration, HUD, lifecycle |
| `js/games/chaos-course.js` | Browser re-export of shared deterministic rules |
| `supabase/functions/chaos-score/rules.js` | Seeded generator, fixed ticks, collision, effects, score, replay validation |
| `js/games/chaos-renderer.js` | Cached materials, scene, bodies, labels, bounded effects |
| `js/games/chaos-motion.js` | Cosmetic springs and event-to-effect mapping |
| `js/games/chaos-audio.js` | Asset decoding, pooled voices, event mix, interruption handling |
| `css/chaos.css` | Full game shell, modes, adaptive layout, motion preferences |
| `assets/chaos/` | Original optimized game artwork and audio |
| `assets/img/card-chaos.webp` | Casino lobby artwork |
| `supabase/functions/chaos-score/index.ts` | Authenticated replay endpoint and privileged settlement bridge |
| `supabase/chaos.sql` | Additive game registration, verifier RPCs, constraints, permissions |
| `tools/test-chaos-*.mjs` | Rules, verifier, browser flow, layout, online, and performance suites |
| `tools/bake-chaos-art.py` / `tools/pack-chaos-art.py` | Reproducible asset production and atlas packing |

### Existing integration points that must be changed

- `js/main.js`: game menu, navigation links, lazy import, immersive-game route handling, and account-prompt exemption.
- `js/pages/lobby.js`: card, game tags, and readable history names.
- `js/pages/profile.js`: title mapping and local Practice record display where appropriate.
- `index.html`: versioned game stylesheet.
- `js/engine.js`: route `chaosInfo`, `chaosFinish`, and solo Chaos finish to the new Edge Function; do not send untrusted scores through generic SQL finish.
- `js/games/duels.js`: extend verifier dispatch and provide a correct Chaos abandonment replay through the existing callback. The current fallback constructs other games' replay formats and cannot be reused unchanged.
- `js/games/solo-modes.js`: pass the new game ID, consistent replay builder, ready gate, and lifecycle callbacks. Preserve the existing recovery UI.
- `supabase/solo-modes.sql`, `supabase/multiplayer.sql`, and `supabase/schema.sql`: update game constraints, admission allowlists, calibration branch, finish routing, and installation definitions consistently. Avoid editing only an early SQL definition that is overridden later in the same file.
- `js/engine-local.js`: retain an honest offline Practice path. Online-only modes show their actual availability; do not simulate successful online settlement locally.
- Asset/version stamping and smoke tests must cover the new game route and every dynamic import.

### Replay and lifecycle design

Use one pure rules module on both client and verifier. The renderer must never mutate its state. Quantize inputs to fixed ticks and a bounded horizontal coordinate; validate version, monotonic ticks, coordinate bounds, total length, duration, and seed ownership. Record input changes rather than arbitrary browser timestamps, at most one effective command per tick. The server derives score from the replay and ignores any client-supplied total. A valid abandonment payload is a versioned zero-tick replay with no commands, not a replay borrowed from another game.

Represent world positions/velocities in a documented fixed-point format, or otherwise prove identical execution in the supported JavaScript runtimes with golden replay hashes. Avoid platform-dependent trigonometry in authoritative motion. Cosmetic spin and ripples can use floating point and independent random seeds.

Use continuous collision tests for moving cannon/targets and fast projectiles; 120 Hz alone does not prevent tunneling. Keep stable event ordering for simultaneous shots and contacts. Catch up every required simulation tick after a short rendering stall. Cosmetic frames can be skipped; gameplay time and collision steps cannot. A long suspension follows the mode's interruption policy instead of turning a freeze into free survival time.

The lifecycle is: loading → menu → admission/ready → playing → ended → result/settlement → menu or next Streak round. Practice additionally supports paused → playing. Each transition is idempotent. Ready cannot be entered twice, repeated taps cannot create multiple loops, and leaving while assets or admission are resolving must have an explicit cleanup/recovery branch.

For paid play, retain the site's rule that hiding/leaving an active run submits the current replay. Persist checkpoints and the finish payload under the original account, entry, round, seed, and rules version. An interrupted browser must not silently restart a staked course. Restoring a checkpoint is for finalization/recovery under the existing rules, not for rerolling the run.

Replay verification protects against forged totals but does not, by itself, prove that a human supplied every input or prevent automated play. Do not present it as complete anti-cheat.

## 10. Chip modes and backend reliability

### Practice

Free, immediate, and locally playable after assets load. It can pause. Save a device-local best score separately from verified competitive history. Practice does not train the personalized payout reference.

### 1v1

Reuse the site's asynchronous score-challenge flow: both players receive the same seed and rules version, play separate runs, and compare verified scores. Do not label this as two players simultaneously controlling one arena. The existing unequal-stake convention applies: higher score returns twice that player's own stake, the losing player loses theirs, and a tie refunds both. Show these terms clearly. Preserve existing challenge expiry/refund behavior and hide the first player's score until the challenge resolves.

### Blitz and Streak

Reuse the already approved [transparent chip rules](blitz-streak.md): one-run Blitz interpolates through 0.5×, 1×, 2×, and 3× total-return milestones; three-round Streak returns 3× only when all targets are passed. Accepted targets, rules version, and payouts are immutable. Show that total return includes the stake.

The original planning reference was **1,500 points**, explicitly provisional. Implementation calibration replaced it with **200**; current targets and evidence are in [the release notes](chaos-cum.md). The following 1,500-point examples document the original proposal. At that reference, Blitz milestones are 525 / 975 / 1,500 / 2,025; Streak targets are 900 / 1,125 / 1,350. The existing 75th-percentile adaptation across the last 20 positive verified solo rounds applies after launch. Do not copy Pulse Cut's 600-point baseline merely because its verifier is the closest technical template. Validate offer attainability before enabling wagers.

Calculate milestone ceilings with exact decimal/integer arithmetic on the server, as the current SQL does. For example, use the exact ratio 135/100 for the maximum milestone; naive binary floating-point multiplication can turn 1,500 × 1.35 into 2,025.0000000000002 and incorrectly ceil it to 2,026. The client displays the accepted server terms instead of deriving a competing offer.

Retain the existing ten-minute offer expiry, one unfinished solo entry per game, 24-hour submission window for a started round, indefinite saving between Streak rounds, full refund when no round has started, and explicit forfeiture for an interrupted started round. The three-minute gameplay limit and the 24-hour recovery deadline serve different purposes. No intermediate Streak payout is credited.

### Settlement contract

- Authenticate the site's opaque session token and verify entry ownership. Browser code never receives the service-role key.
- Restrict authoritative finalization RPCs to the trusted verifier role; ordinary callers cannot submit a trusted score.
- Keep private tables under RLS and existing grants. Versioned entry/round IDs and unique constraints make admission and settlement idempotent.
- Lock player and entry in the established order. Concurrent tabs, retries, and lost responses cannot debit or credit twice.
- Bound replay body size and work before replaying it. Verify the submitted duration against server start time and accepted limits so a complete future run cannot settle instantly.
- Bind entry and rules version at admission. A later deployment cannot change an accepted player's physics or offer. Retain old verifier versions until all valid entries using them are resolved.
- Probe feature availability before enabling wager actions. Report a missing Chaos migration/function as a game-specific connection problem, not “the casino server isn't set up” when other games are healthy.
- A successful server settlement followed by a lost network response is recoverable through the entry snapshot. A pending result survives refresh and account changes without being assigned to the wrong account.
- Test additive SQL on a disposable database and compare fresh-install and upgrade paths. Production migration and website publication belong to implementation, after verification.

## 11. Performance plan

Prioritize iPhone Safari from the first playable build because earlier games showed input and frame-time problems there. The budget is a test target, not a claim of zero latency.

- Target 60 Hz presentation with p95 frame intervals at or below 20 ms in the representative stress course; target p95 main-thread simulation + draw work below 8 ms on the selected physical baseline phone. Measure sustained play, not a short menu sample.
- Target pointer-event to changed rendered cannon pose within one presentation frame in an unstalled foreground run. Separately measure physical touch-to-photon latency with a filmed device test; event timestamps alone cannot prove it.
- Use detailed pre-baked sprites, cached shadows, cached glyphs where useful, and sprite-sheet effects. Avoid per-target CSS blur, per-frame image decoding, repeated Canvas gradients, or rebuilding offscreen surfaces on every hit.
- Separate the high-resolution object pass from soft water/glow layers. Update calm water at 20–30 Hz and composite it smoothly; keep cannon, bullets, health, and targets at full presentation rate.
- Initial cosmetic caps: 48 curls/fragments, 48 sparks, 12 air rings, 6 water ripples, 10 floating announcements, and 24 audio voices. Recycle objects in pools. Excess decoration merges or replaces the oldest low-priority effect; gameplay entities are never silently dropped.
- Keep no more than 128 live pellets under the defined weapons and lifetime; size this pool from worst-case simulation and assert that rules cannot exhaust it. If the math exceeds the capacity during tuning, enlarge the fixed pool rather than dropping real shots.
- Avoid GPU readbacks. Preload and warm the first-use effects before ready. Scope drawing to occupied bounds where possible and avoid stacking full-screen translucent layers.
- Run rendering at appropriate device resolution, preserving sharp object/label detail. Optimize overdraw and background refresh first; any optional quality setting must be visible and must not alter physics.
- Maintain one requestAnimationFrame loop per mounted game and no persistent global pointer handlers after exit. Repeated entry/exit must return memory close to baseline after collection.

Instrument update, collision, draw, audio scheduling, active entities, effect-pool saturation, long tasks, frame intervals, and input-event-to-render age. Provide a development-only overlay and machine-readable test output. Do not expose implementation counters in normal gameplay.

## 12. Test matrix and revision gates

### Revision 1 — accurate playable simulation

Build a minimal visual fixture with the final arena dimensions and collision overlay. Compare cannon travel, projectile crossings, first target timing, bounce heights, size tiers, damage, and the 10 → 5 + 5 split against timestamped reference frames. Initial acceptance targets: projectile period within one recording frame after measurement; key body dimensions/positions within about 5% of arena width/height; no obvious mismatch in the early bounce rhythm. These are comparison tolerances, not proof that hidden rules are identical.

Run deterministic tests for hundreds of seeds and complete 180-second replays. Check identical hashes at 30/60/120/144 Hz render schedules and after irregular frame timing. Verify every score increment, tier transition, exact timer boundary, death tick, zero-HP state, wall/floor correction, fast cross-screen motion, and overlapping-target hit order.

### Revision 2 — final materials and background

Replace temporary test shapes with the original cannon, translucent targets, terrace, and reflections. Inspect at actual phone scale, not just a large art preview. Review clear/near-damaged/terminal states, all tiers, all colors, every power-up combination, and both light and dark background areas. Validate number contrast, silhouette/collider alignment, texture sharpness, and calm scenery.

Produce stills for menu, early play, shield, dense wave, death, and result at phone and desktop sizes. Revise any area that reads as a flat sticker, obscures a target, or resembles a gameplay object accidentally.

### Revision 3 — animation, sound, and input

Tune recoil, latex stretch, impact air rings, fragments, water responses, UI springs, and the complete sound mix. Use repeated interactions to expose annoyances that a single showcase animation hides. Test drag anywhere, rapid reversals, lifted finger, second finger, pointer cancel, keyboard/pointer switching, HUD taps, mute, audio interruption, and reduced motion. Confirm all decorative effects leave replay hashes unchanged.

### Revision 4 — wagering and recovery

Use two independent clients and a disposable PostgreSQL database with the actual Edge handler. Cover equal and unequal stakes, ties, invalid replays, another account's entry, duplicate admission, duplicate finish, concurrent finishes, lost admission/settlement responses, late submissions, expired challenges, stale versions, and rollback on database failure.

For Blitz, test every milestone, one point below/above each, cent rounding, score zero, and maximum return. For Streak, test three wins, every possible failed round, between-round navigation, cross-device recovery, old-round retry, cancellation before starting, and no intermediate payout. Ensure free scores cannot influence offer calibration.

### Revision 5 — performance and browser behavior

Test Chromium and WebKit at 320 × 568, 390 × 844, 430 × 932, tablet portrait/landscape, and 1920 × 1080. Add physical iPhone Safari tests, including a normal browser tab and any in-app browser path relevant to the user. WebKit automation is useful but is not a physical iPhone benchmark.

Run a full dense three-minute course, repeated restarts, rapid input, all effects together, screen rotation, browser toolbar changes, fullscreen exit, page hiding, notification interruption, slow asset delivery, missing optional audio, and reconnect during result saving. Run repeated mount/unmount cycles to catch memory leaks. Record frame-time distributions and input latency separately. Rework hotspots and rerun the affected suite before broad final regression.

### Revision 6 — final calibration and release review

Play full courses with safe, aggressive, novice, and deliberately poor movement patterns. Verify that staying in a corner forever is not an accidental guaranteed strategy and that avoiding it does not make the reference-style corner tactic useless. Tune the late-game density and chip baseline from these runs, then lock the rules version. A scripted bot is useful for regression but does not replace human difficulty testing.

Trace one full run through asset readiness, admission, start, input, shooting, damage, splitting, pickup, expiry, death/time limit, result submission, confirmed history, retry, and cleanup. Check fresh installation and existing-project upgrade, module/asset paths, route labels, cache versions, all existing game smoke tests, and absence of stale imports. Publish only after this implementation review; this plan itself does not publish anything.

### Critical boundary cases

| Case | Required result |
| --- | --- |
| Bullet kills a target just before cannon contact | Correct time-of-impact ordering; dead body cannot kill |
| Shield pickup and collision occur at same instant | Defined pickup-before-contact tie rule |
| Shield expires while overlapping a target | Exact expiry tick; consistent result in replay |
| Parent dies beside a wall or floor | Both children start legal; no spawn inside the cannon due to corrective teleport |
| One tick creates multiple splits | Reserved capacity, stable IDs, no lost child or double points |
| Frozen body splits or is hit by laser | Defined freeze inheritance and damage; no permanent stuck entity |
| Triple overlaps a small target | Each real pellet is consumed/scored once; overkill clamped |
| Time expires on an apparent final shot | No score after the authoritative duration boundary |
| Rendering stalls | Simulated collisions/time preserved; no free survival or missed real projectile |
| Start is double-tapped | One run, one loop, at most one debit |
| Exit occurs during asset load or admission | Resources disposed; admitted entry recoverable under its owner |
| Save succeeds but response disappears | Retry reads settled outcome; no second credit |
| Account changes with a pending replay | Replay remains attached to original owner |
| Resize or camera shake occurs during drag | Correct world mapping; cannon does not jump |
| Audio remains locked or asset decode fails | Clear silent fallback; gameplay remains playable |
| Effects pool saturates | Decorative effects degrade gracefully; real entities and points unaffected |

## 13. Completion criteria and current verification

The implementation is complete only when the full state loop works, reference-backed mechanics pass comparison, every provisional rule has been either calibrated or deliberately retained and documented, all four mode flows settle correctly, original assets and sounds are present, and browser/device results meet the measured acceptance targets. No empty handlers, missing asset paths, silent fake-online behavior, or unverified “perfect/no lag” claims.

Work completed for this plan: source download validated; full visual timeline reviewed; detailed damage/split frames inspected; primary and secondary web sources compared; current routing, shared duel/solo UI, Edge verification, game allowlists, and chip specifications inspected; implementation dependencies and boundary cases traced.

Plan review revisions: the evidence pass separated demonstrated mechanics from community claims; the integration pass identified the game-specific finish and abandonment paths plus repeated SQL definitions; the boundary review changed capacity accounting to reserve all possible split children, specified side-entry wall handling, and required exact decimal offer arithmetic. Local document checks confirmed that linked repository documents exist and that there are no unfinished placeholder markers. These are planning checks, not new-game test results.

Subsequent implementation produced the game, original artwork and audio, verified chip modes, browser tests, and deployed backend. See [release notes](chaos-cum.md) for measured results, the calibrated payout reference, and remaining physical-device/human checks. The historical planning evidence above is distinct from those implementation results.
