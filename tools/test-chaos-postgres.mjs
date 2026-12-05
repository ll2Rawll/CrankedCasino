import assert from "node:assert/strict";
import { chaosCourse } from "../supabase/functions/chaos-score/rules.js";
import { pilot } from "./chaos-pilot.mjs";
import { account, rpc, sql, lit, post, edge } from "./chaos-qa.mjs";
const host = await account("Host"),
  guest = await account("Guest"),
  outsider = await account("Other");
const balance = async (a) => (await rpc("cc_me", { p_token: a.token })).balance;
const initial = await balance(host),
  id = crypto.randomUUID();
const creates = await Promise.all(
  Array.from({ length: 4 }, () =>
    rpc("cc_chaos_duel_create", { p_token: host.token, p_bet: 12.5, p_id: id }),
  ),
);
assert(creates.every((r) => r.ok && r.duel.id === id));
assert.equal(await balance(host), initial - 12.5);
assert.equal(
  (
    await rpc("cc_chaos_duel_create", {
      p_token: outsider.token,
      p_bet: 12.5,
      p_id: id,
    })
  ).error,
  "duel_missing",
);
assert.equal(
  (
    await rpc("cc_duel_finish", {
      p_token: host.token,
      p_id: id,
      p_run: { score: 9999 },
    })
  ).error,
  "verified_replay_required",
);
await sql(
  `update cc.duels set seed=1,host_started=clock_timestamp()-interval '5 minutes' where id=${lit(id)};`,
);
function run(seconds) {
  const c = chaosCourse(1, 1);
  while (c.s.tick < seconds * 120 && !c.s.end) c.step();
  if (!c.s.end) c.end("quit");
  return { run: c.run(), score: c.s.score };
}
const h = run(8),
  g = run(3);
assert(h.score > g.score);
assert.equal(
  (await post({ p_token: outsider.token, p_id: id, p_run: h.run })).error,
  "duel_missing",
);
assert.equal(
  (
    await post({
      p_token: host.token,
      p_id: id,
      p_run: { ...h.run, ticks: -1 },
    })
  ).error,
  "bad_run",
);
let r = await post({
  p_token: host.token,
  p_id: id,
  p_run: { ...h.run, score: 999999 },
});
assert(r.ok);
assert.equal(r.duel.host_score, h.score);
const guestInitial = await balance(guest);
const joined = await Promise.all(
  Array.from({ length: 3 }, () =>
    rpc("cc_chaos_duel_join", { p_token: guest.token, p_id: id, p_bet: 7.25 }),
  ),
);
assert(joined.every((r) => r.ok));
assert.equal(await balance(guest), guestInitial - 7.25);
await sql(
  `update cc.duels set guest_started=clock_timestamp()-interval '5 minutes' where id=${lit(id)};`,
);
const finishes = await Promise.all(
  Array.from({ length: 3 }, () =>
    post({ p_token: guest.token, p_id: id, p_run: g.run }),
  ),
);
assert(finishes.every((r) => r.ok && r.duel.state === "done"));
assert.equal(await balance(host), initial + 12.5);
assert.equal(await balance(guest), guestInitial - 7.25);
assert.equal(
  (await post({ p_token: host.token, p_id: id, p_run: h.run })).duel.state,
  "done",
);
assert.equal(await balance(host), initial + 12.5);
await assert.rejects(() =>
  rpc("cc_chaos_verified_finish", {
    p_token: host.token,
    p_id: id,
    p_ticks: 0,
    p_score: 999,
  }),
);
await assert.rejects(() =>
  rpc("cc_solo_chaos_verified", {
    p_token: host.token,
    p_id: id,
    p_round: 1,
    p_ticks: 0,
    p_score: 999,
  }),
);
assert.equal((await post({ action: "info" })).version, 1);
assert.equal((await edge({}, { method: "GET", body: undefined })).status, 405);
assert.equal(
  (await edge({}, { method: "OPTIONS", body: undefined })).status,
  200,
);
assert.equal((await edge({ extra: "x".repeat(600100) })).status, 400);
assert.equal((await post({ action: "unknown" })).error, "action");

// Solo admission, replay verification, immutable terms and exact decimal offers.
const a = await account("Solo");
let l = await rpc("cc_solo_lobby", { p_token: a.token, p_game: "chaos" });
assert(l.ok);
assert.deepEqual(
  l.offers.blitz.terms.ladder.map((x) => x.score),
  [70, 130, 200, 270],
);
async function enter(kind) {
  l = await rpc("cc_solo_lobby", { p_token: a.token, p_game: "chaos" });
  const sid = crypto.randomUUID();
  const entries = await Promise.all(
    [1, 2].map(() =>
      rpc("cc_solo_enter", {
        p_token: a.token,
        p_offer: l.offers[kind].id,
        p_bet: 10,
        p_id: sid,
      }),
    ),
  );
  assert(entries.every((x) => x.ok));
  return entries[0].series;
}
async function next(s, seed = 1) {
  const n = await rpc("cc_solo_next", {
    p_token: a.token,
    p_id: s.id,
    p_round: s.round + 1,
  });
  assert(n.ok, JSON.stringify(n));
  await sql(
    `update cc.solo_rounds set seed=${seed},started_at=clock_timestamp()-interval '5 minutes' where series_id=${lit(s.id)} and number=${n.series.round};`,
  );
  return n.series;
}
let s = await enter("blitz");
const terms = structuredClone(s.terms);
s = await next(s);
assert.equal(
  (
    await rpc("cc_solo_finish", {
      p_token: a.token,
      p_id: s.id,
      p_round: s.round,
      p_run: h.run,
    })
  ).error,
  "verified_replay_required",
);
r = await post({
  action: "solo",
  p_token: a.token,
  p_id: s.id,
  p_round: s.round,
  p_run: h.run,
});
assert(r.ok);
assert.equal(r.series.rounds[0].score, h.score);
assert.deepEqual(r.series.terms, terms);
const paid = r.balance;
assert.equal(
  (
    await post({
      action: "solo",
      p_token: a.token,
      p_id: s.id,
      p_round: s.round,
      p_run: h.run,
    })
  ).balance,
  paid,
);
assert.equal(
  (
    await post({
      action: "solo",
      p_token: outsider.token,
      p_id: s.id,
      p_round: 1,
      p_run: h.run,
    })
  ).error,
  "solo_missing",
);
// Real production targets, completed by a valid deterministic input trace.
s = await enter("streak");
const skilled = pilot(16, "careful", 1);
assert(skilled.s.score >= s.terms.targets.at(-1));
for (let i = 1; i <= 3; i++) {
  s = await next(s, 16);
  r = await post({
    action: "solo",
    p_token: a.token,
    p_id: s.id,
    p_round: i,
    p_run: skilled.run(),
  });
  assert(r.ok);
  s = r.series;
  if (i < 3) {
    assert.equal(s.state, "ready");
    assert.equal(s.payout, 0);
  } else {
    assert.equal(s.state, "won");
    assert.equal(s.payout, 30);
  }
  const retry = await post({
    action: "solo",
    p_token: a.token,
    p_id: s.id,
    p_round: i,
    p_run: skilled.run(),
  });
  assert.equal(retry.series.round, i);
}
s = await enter("streak");
const beforeRefund = await balance(a);
r = await rpc("cc_solo_cancel", { p_token: a.token, p_id: s.id });
assert(r.ok);
assert.equal(r.balance, beforeRefund + 10);
s = await enter("streak");
s = await next(s);
r = await post({
  action: "solo",
  p_token: a.token,
  p_id: s.id,
  p_round: 1,
  p_run: { version: 1, ticks: 0, moves: [], reason: "quit" },
});
assert(r.ok);
assert.equal(r.series.state, "lost");
assert.equal(r.series.payout, 0);
// Started rounds expire; waiting between rounds is covered by the shared solo suite.
s = await enter("blitz");
s = await next(s);
await sql(
  `update cc.solo_rounds set started_at=clock_timestamp()-interval '25 hours' where series_id=${lit(s.id)};`,
);
r = await post({
  action: "solo",
  p_token: a.token,
  p_id: s.id,
  p_round: 1,
  p_run: h.run,
});
assert(r.ok);
assert.equal(r.series.payout, 0);
// A tie refunds unequal stakes exactly once.
const tieId = crypto.randomUUID(),
  beforeTie = [await balance(host), await balance(guest)];
await rpc("cc_chaos_duel_create", {
  p_token: host.token,
  p_bet: 12.5,
  p_id: tieId,
});
const zero = { version: 1, ticks: 0, moves: [], reason: "quit" };
await post({ p_token: host.token, p_id: tieId, p_run: zero });
await rpc("cc_chaos_duel_join", {
  p_token: guest.token,
  p_bet: 7.25,
  p_id: tieId,
});
await post({ p_token: guest.token, p_id: tieId, p_run: zero });
await post({ p_token: guest.token, p_id: tieId, p_run: zero });
assert.deepEqual([await balance(host), await balance(guest)], beforeTie);
console.log(
  JSON.stringify({
    passed: true,
    hostScore: h.score,
    guestScore: g.score,
    concurrentAdmission: 4,
    concurrentSettlement: 3,
    solo: [
      "blitz",
      "three-round streak",
      "miss",
      "refund",
      "expiry",
      "ownership",
      "retry",
    ],
    http: ["auth", "bounds", "method", "cors", "body limit"],
  }),
);
