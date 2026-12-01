# Blitz and Streak

## Research and scope

Sources checked December 1, 2026:

- [Triumph’s Blitz help article](https://intercom.help/triumph/en/articles/10228244-blitz): solo score targets are visible before entry; higher performance earns higher multipliers, with the maximum described as 2.5×–3.5×. Offers respond to past performance.
- [Triumph Arcade Terms, §§5.6–5.7](https://docs.triumpharcade.com/terms-of-use-triumph-arcade): Blitz’s displayed distribution binds on entry. Streaks require consecutive score targets, and their game parameters stay fixed for the accepted streak.
- [Official App Store listing](https://apps.apple.com/us/app/triumph-arcade/id1608987929): distinguishes solo Blitz and Streak from multiplayer competition.
- [Community discussion of open streaks](https://www.reddit.com/r/triumpharcade/comments/1rxhieb/question_about_streaks/): supports leaving between rounds and playing another game. This is secondary evidence, not a published payout specification.

Triumph does not publish its complete personalized score/payout algorithm. The user explicitly selected matching the verified structure with transparent chip payouts. The fixed three-round offer, interpolation, calibration, time limits and refund policy below are **Cranked rules**, not a claim to reproduce Triumph’s private economics. No real-money purchase or withdrawal is included.

## Entry terms, version 1

Both modes are available in Pulse Cut, Hoop Shoot, Night Flight and Road Rooster. Each game keeps its existing physics. Hoop uses version 2. Scores are points for Pulse/Hoop, gates for Flight and furthest safely reached row for Rooster.

A custom wager is charged once on accepting the offer. An offer lasts ten minutes. Once accepted, its targets, payout curve and physics version are copied into the entry and never recalculated. A player may have one unfinished solo entry per game. Separate games may hold separate unfinished streaks.

| Rule | Blitz | Streak |
| --- | --- | --- |
| Runs per entry | 1 | 3 |
| Goal | Earn a return with each score point | Meet or exceed every round target |
| Payout | Interpolate from zero through 0.5×, 1×, 2× and 3× milestones | 3× only after passing all three rounds |
| Failure | Retain return earned before the run ends | Missing a target forfeits the entry |
| Maximum | 3× total return, including stake | 3× total return, including stake |
| Rounding | Floor total return to 0.01 chips | Exact cent stake × 3 |
| Between rounds | Not applicable | Saved indefinitely; continue on another device |

The reference score is the greater of the starting reference and the 75th percentile of the last 20 positive, server-verified solo round scores. Starting references: Pulse 600, Hoop 10, Flight 10, Rooster 20. Free/local scores do not change offers. Zero scores cannot lower the reference. Blitz milestones are the ceilings of reference × 0.35, 0.65, 1 and 1.35. Streak targets are ceilings of reference × 0.60, 0.75 and 0.90. These details appear in the offer’s rules panel. Future offers can change; an accepted entry cannot.

The HUD displays the live return or current target. Finish run submits the current score; after meeting a Streak target it reads Bank round. There is no partial Streak cash-out. Pausing a paid solo run is disabled. Hiding the tab or leaving the game submits the current replay. Existing practice, target-bet and multiplayer modes retain their behavior.

## Settlement and recovery

- SQL owns entry creation, the debit, accepted terms, each round’s seed, round progression and settlement. Public callers cannot submit a trusted score.
- Hoop, Flight and Rooster replay through the existing deterministic SQL physics. Pulse replays through the existing Edge Function, then a service-role-only RPC accepts the derived score.
- Mutations lock the authenticated player before the entry. An entry UUID makes admission idempotent; `(series_id, round_number)` makes round starts and finishes idempotent. A duplicate old-round request never starts the next round.
- One settled entry produces one bet-history record. Winning Streak legs do not create extra bets or credit intermediate winnings.
- Local replay checkpoints are copied every 15 seconds, on pagehide and on finish. Failed submissions stay under the original account’s key. Another live tab’s checkpoint is not submitted automatically.
- An interrupted entry can be explicitly forfeited with a second confirmation. An entry with no round started can be cancelled for a full refund. A completed server response lost in transit is safe to retry.
- Replays must be submitted within 24 hours of that round’s start; after that the round settles for zero. The in-game limits are Pulse’s existing 180 seconds, Hoop’s existing 600 seconds, and 600 seconds of Flight or Rooster course time. This does not expire a Streak waiting between rounds.
- Private tables have RLS, no public table access and indexes for player/round lookups. The public RPCs authenticate the casino’s opaque session token and enforce ownership. Privileged replay finalization is not granted to public, anon or authenticated roles.

## Deployment and verification

`supabase/solo-modes.sql` is the additive upgrade for an existing installation. Its definitions are included in `schema.sql` and `multiplayer.sql`. Deploy the updated `supabase/functions/pulse-score/index.ts` with its `rules.js` dependency as well. Keep the existing opaque-token authentication configuration. Stamp frontend versions before publishing.

Repeatable tests use a disposable PostgreSQL database, never altered live balances:

```sh
MULTIPLAYER_DB=cc-hoop-qa node tools/test-solo-postgres.mjs
MULTIPLAYER_DB=cc-hoop-qa NODE_PATH=/workspace/scratch/rooster-tests/node_modules node tools/test-solo-browser.mjs
DESKTOP=1 MULTIPLAYER_DB=cc-hoop-qa NODE_PATH=/workspace/scratch/rooster-tests/node_modules node tools/test-solo-browser.mjs
```

The database suite exercises real replays from all four engines, payout boundaries, a three-round win, misses, immutable terms, concurrent admission/settlement, old-round retries, ownership, refunds and invalid inputs. Browser tests operate the actual game controls against those RPCs and the Pulse Edge handler, including Streak navigation recovery and lost-response retries. `BROWSER=webkit` selects the Safari engine; it does not substitute for physical iPhone testing.
