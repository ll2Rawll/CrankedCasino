import assert from "node:assert/strict";
import { chaosCourse } from "../supabase/functions/chaos-score/rules.js";
import { pilot } from "./chaos-pilot.mjs";
import { account, rpc, sql, lit, post } from "./chaos-qa.mjs";
async function verifyVersion(version) {
  const a = await account(`V${version}Host`),
    b = await account(`V${version}Guest`);
  const balance = async (a) =>
    (await rpc("cc_me", { p_token: a.token })).balance;
  const id = crypto.randomUUID(),
    initial = await balance(a);
  const create = { p_token: a.token, p_bet: 10, p_id: id, p_physics: version };
  const created = await Promise.all([
    rpc("cc_chaos_duel_create", create),
    rpc("cc_chaos_duel_create", create),
  ]);
  assert(created.every((r) => r.ok && r.duel.physics === version));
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
    `update cc.duels set seed=514735,host_started=clock_timestamp()-interval '5 minutes' where id=${lit(id)};`,
  );
  const game = chaosCourse(514735, version);
  while (game.s.tick < 420 && !game.s.end) game.step();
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
  assert.equal(
    (
      await rpc("cc_chaos_duel_join", {
        p_token: b.token,
        p_id: id,
        p_bet: 7,
        p_physics: version - 1,
      })
    ).error,
    "update_required",
  );
  assert.equal(await balance(b), guestBalance);
  const joined = await rpc("cc_chaos_duel_join", {
    p_token: b.token,
    p_id: id,
    p_bet: 7,
    p_physics: 5,
  });
  assert(joined.ok);
  assert.equal(joined.duel.physics, version);
  const empty = chaosCourse(514735, version);
  empty.end();
  const settled = await post({
    p_token: b.token,
    p_id: id,
    p_run: empty.run(),
  });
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
    p_physics: version,
  });
  assert.equal(legacy.duel.physics, 1);
  assert.equal(
    (
      await post({
        p_token: b.token,
        p_id: legacyId,
        p_run: { ...oldRun.run(), version },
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
    p_physics: version,
  });
  assert.equal(offer.offers.blitz.terms.physics, version);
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
  assert.equal(
    (await rpc("cc_solo_enter", { ...entry, p_physics: version - 1 })).error,
    "update_required",
  );
  assert.equal(await balance(a), prior);
  assert((await rpc("cc_solo_enter", { ...entry, p_physics: version })).ok);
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
    p_physics: 5,
  });
  assert(started.ok);
  assert.equal(started.series.terms.physics, version);
  const soloRun = chaosCourse(started.series.seed, version);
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
  const streakOffer = await rpc("cc_solo_lobby", {
    p_token: a.token,
    p_game: "chaos",
    p_physics: version,
  });
  const streakId = crypto.randomUUID();
  const accepted = await rpc("cc_solo_enter", {
    p_token: a.token,
    p_offer: streakOffer.offers.streak.id,
    p_bet: 5,
    p_id: streakId,
    p_physics: 5,
  });
  assert(accepted.ok);
  const seed = version === 2 || version === 5 ? 2 : 1,
    skilled = pilot(seed, "careful", version);
  assert(skilled.s.score >= accepted.series.terms.targets.at(-1));
  for (let round = 1; round <= 3; round++) {
    const next = await rpc("cc_solo_next", {
      p_token: a.token,
      p_id: streakId,
      p_round: round,
      p_physics: 5,
    });
    assert(next.ok);
    assert.equal(next.series.terms.physics, version);
    await sql(
      `update cc.solo_rounds set seed=${seed}, started_at=clock_timestamp()-interval '4 minutes' where series_id=${lit(streakId)} and number=${round};`,
    );
    const completed = await post({
      action: "solo",
      p_token: a.token,
      p_id: streakId,
      p_round: round,
      p_run: skilled.run(),
    });
    assert(completed.ok);
    assert.equal(completed.series.state, round === 3 ? "won" : "ready");
    assert.equal(completed.series.payout, round === 3 ? 15 : 0);
  }
}
for (const version of [2, 3, 4, 5]) await verifyVersion(version);
console.log(
  JSON.stringify({
    passed: true,
    checks: [
      "version 2–5 admission",
      "duplicate admission",
      "no stale-client debit",
      "new duel settlement",
      "legacy opponent compatibility",
      "replay version binding",
      "solo version binding",
      "three-round wins in versions 2–5 resumed by the current client",
    ],
  }),
);
