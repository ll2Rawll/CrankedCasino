import assert from "node:assert/strict";
import { chaosCourse } from "../supabase/functions/chaos-score/rules.js";
import { account, rpc, sql, lit, post } from "./chaos-qa.mjs";
const a = await account("V2Host"),
  b = await account("V2Guest");
const balance = async (a) => (await rpc("cc_me", { p_token: a.token })).balance;
const id = crypto.randomUUID(),
  initial = await balance(a);
const create = { p_token: a.token, p_bet: 10, p_id: id, p_physics: 2 };
const created = await Promise.all([
  rpc("cc_chaos_duel_create", create),
  rpc("cc_chaos_duel_create", create),
]);
assert(created.every((r) => r.ok && r.duel.physics === 2));
assert.equal(await balance(a), initial - 10);
assert.equal(
  (await rpc("cc_chaos_duel_create", { ...create, p_physics: 1 })).error,
  "duel_missing",
);
const { p_physics, ...oldCreate } = create;
assert.equal(
  (await rpc("cc_chaos_duel_create", oldCreate)).error,
  "update_required",
);
await sql(
  `update cc.duels set seed=1200012,host_started=clock_timestamp()-interval '5 minutes' where id=${lit(id)};`,
);
const game = chaosCourse(1200012);
while (game.s.tick < 360 && !game.s.end) game.step();
if (!game.s.end) game.end();
assert(game.s.score > 0);
assert.equal(
  (
    await post({
      p_token: a.token,
      p_id: id,
      p_run: { ...game.run(), version: 1 },
    })
  ).error,
  "bad_run",
);
const hostResult = await post({
  p_token: a.token,
  p_id: id,
  p_run: game.run(),
});
assert(hostResult.ok);
const guestBalance = await balance(b);
assert.equal(
  (await rpc("cc_chaos_duel_join", { p_token: b.token, p_id: id, p_bet: 7 }))
    .error,
  "update_required",
);
assert.equal(
  await balance(b),
  guestBalance,
  "old clients cannot be charged for incompatible rooms",
);
const joined = await rpc("cc_chaos_duel_join", {
  p_token: b.token,
  p_id: id,
  p_bet: 7,
  p_physics: 2,
});
assert(joined.ok);
assert.equal(joined.duel.physics, 2);
const empty = chaosCourse(1200012);
empty.end();
const settled = await post({ p_token: b.token, p_id: id, p_run: empty.run() });
assert.equal(settled.duel.state, "done");
assert.equal(await balance(a), initial + 10);
assert.equal(await balance(b), guestBalance - 7);
const legacyId = crypto.randomUUID();
let legacy = await rpc("cc_chaos_duel_create", {
  p_token: a.token,
  p_bet: 1,
  p_id: legacyId,
});
assert.equal(legacy.duel.physics, 1);
const oldRun = chaosCourse(legacy.duel.seed, 1);
oldRun.end();
assert(
  (await post({ p_token: a.token, p_id: legacyId, p_run: oldRun.run() })).ok,
);
legacy = await rpc("cc_chaos_duel_join", {
  p_token: b.token,
  p_id: legacyId,
  p_bet: 1,
  p_physics: 2,
});
assert.equal(legacy.duel.physics, 1);
assert.equal(
  (
    await post({
      p_token: b.token,
      p_id: legacyId,
      p_run: { ...oldRun.run(), version: 2 },
    })
  ).error,
  "bad_run",
);
assert.equal(
  (await post({ p_token: b.token, p_id: legacyId, p_run: oldRun.run() })).duel
    .state,
  "done",
);
const offer = await rpc("cc_solo_lobby", {
  p_token: a.token,
  p_game: "chaos",
  p_physics: 2,
});
assert.equal(offer.offers.blitz.terms.physics, 2);
const sid = crypto.randomUUID(),
  entry = {
    p_token: a.token,
    p_offer: offer.offers.blitz.id,
    p_bet: 5,
    p_id: sid,
  },
  prior = await balance(a);
assert.equal((await rpc("cc_solo_enter", entry)).error, "update_required");
assert.equal(await balance(a), prior);
assert((await rpc("cc_solo_enter", { ...entry, p_physics: 2 })).ok);
assert.equal(await balance(a), prior - 5);
assert.equal(
  (await rpc("cc_solo_next", { p_token: a.token, p_id: sid, p_round: 1 }))
    .error,
  "update_required",
);
const started = await rpc("cc_solo_next", {
  p_token: a.token,
  p_id: sid,
  p_round: 1,
  p_physics: 2,
});
assert(started.ok);
assert.equal(started.series.terms.physics, 2);
const soloRun = chaosCourse(started.series.seed);
soloRun.end();
assert.equal(
  (
    await post({
      action: "solo",
      p_token: a.token,
      p_id: sid,
      p_round: 1,
      p_run: { ...soloRun.run(), version: 1 },
    })
  ).error,
  "bad_run",
);
assert(
  (
    await post({
      action: "solo",
      p_token: a.token,
      p_id: sid,
      p_round: 1,
      p_run: soloRun.run(),
    })
  ).ok,
);
console.log(
  JSON.stringify({
    passed: true,
    checks: [
      "versioned admission",
      "duplicate admission",
      "no stale-client debit",
      "new duel settlement",
      "legacy opponent compatibility",
      "replay version binding",
      "solo version binding",
    ],
  }),
);
