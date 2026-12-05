// Disposable PostgreSQL only. Covers money/state concurrency and real game replay parity.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { hoopCourse } from '../js/games/hoop-course.js';
import { pulseCourse, replayPulse } from '../supabase/functions/pulse-score/rules.js';
import { flightCourse, GAP, BIRD_X, GATE_W } from '../js/games/flight-course.js';
import { pilot } from './rooster-pilot.mjs';
import { shouldTap } from './hoop-pilot.mjs';
const db = process.env.MULTIPLAYER_DB;
assert(db, 'Disposable MULTIPLAYER_DB required');
const q = (v) =>
  v == null ? 'NULL' : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replaceAll("'", "''") + "'";
function sql(query) {
  return new Promise((resolve, reject) => {
    const c = spawn('docker', ['exec', '-i', db, 'psql', '-U', 'postgres', '-Atq', '-v', 'ON_ERROR_STOP=1']);
    let out = '',
      err = '';
    c.stdout.on('data', (v) => (out += v));
    c.stderr.on('data', (v) => (err += v));
    c.on('close', (n) => (n ? reject(Error(err)) : resolve(out.trim() ? JSON.parse(out.trim()) : null)));
    c.stdin.end(query);
  });
}
const rpc = (name, args, role = 'anon') =>
  sql(
    `set role ${role};select public.${name}(${Object.entries(args)
      .map(([k, v]) => k + '=>' + q(v))
      .join(',')});`,
  );
const a = await rpc('cc_signup', {
  p_username: 'SoloQA' + crypto.randomUUID().slice(0, 7),
  p_password: crypto.randomUUID(),
});
assert(a.ok);
const b = await rpc('cc_signup', {
  p_username: 'SoloQB' + crypto.randomUUID().slice(0, 7),
  p_password: crypto.randomUUID(),
});
assert(b.ok);
const token = a.token;
const call = (name, args = {}) => rpc('cc_solo_' + name, { p_token: token, ...args });
const bal = async () => (await rpc('cc_me', { p_token: token })).balance;
async function enter(game, kind = 'blitz', amount = 12.5) {
  const l = await call('lobby', { p_game: game });
  assert(l.ok);
  const r = await call('enter', { p_offer: l.offers[kind].id, p_bet: amount, p_id: crypto.randomUUID() });
  assert(r.ok, JSON.stringify(r));
  return r.series;
}
async function next(s) {
  const r = await call('next', { p_id: s.id, p_round: s.round + 1 });
  assert(r.ok, JSON.stringify(r));
  await sql(`update cc.solo_rounds set started_at=clock_timestamp()-interval '11 minutes' where series_id=${q(s.id)};`);
  return r.series;
}
function fixture(game, seed, target = 40) {
  if (game === 'hoop') {
    const c = hoopCourse(seed, 2);
    c.tap();
    for (let i = 0; i < 72000 && c.state.phase !== 'over' && c.state.score < target; i++) {
      if (shouldTap(c.state)) c.tap();
      c.step();
    }
    return { run: c.run(), score: c.state.score };
  }
  if (game === 'pulse') {
    const c = pulseCourse(seed);
    for (let i = 0; i < 2700 && !c.s.end && c.s.score < target; i++) {
      c.step();
      const t = c.s.targets.find((t) => t.skin !== 9 && t.skin !== 8 && t.y > 80 && t.y < 620);
      if (t && i % 12 === 0 && !c.s.targets.some((b) => b.skin === 9 && Math.hypot(b.x - t.x, b.y - t.y) < 80)) {
        const x = Math.round(t.x),
          y = Math.round(t.y);
        c.point(0, Math.max(0, x - 25), y);
        c.point(1, Math.min(360, x + 25), y);
        c.point(2, Math.min(360, x + 25), y);
      }
      c.s.events.length = 0;
    }
    c.end('quit');
    assert.equal(replayPulse(seed, c.run()), c.s.score);
    return { run: c.run(), score: c.s.score };
  }
  if (game === 'flight') {
    const c = flightCourse(seed);
    c.launch();
    for (let i = 0; i < 18000 && c.state.mode === 'flying' && c.state.score < target; i++) {
      const g = c.state.gates.find((g) => g.x + GATE_W > BIRD_X);
      if (g && c.state.vy >= 0 && c.state.y > g.gapTop + GAP * 0.58) c.flap();
      c.tick();
    }
    return { run: { start: c.state.start, flaps: c.state.flaps, frames: c.state.flown }, score: c.state.score };
  }
  const moves = [];
  pilot(seed).run(target, { onMove: (mv) => moves.push([Math.round(mv.s.tl * 1000), mv.m]) });
  return { run: { moves, end_ms: moves.at(-1)[0] + 100 }, score: target };
}
async function finish(s, f) {
  const args = { p_id: s.id, p_round: s.round };
  if (s.game === 'pulse')
    return rpc(
      'cc_solo_pulse_verified',
      { p_token: token, ...args, p_ticks: f.run.ticks, p_score: replayPulse(s.seed, f.run) },
      'service_role',
    );
  return call('finish', { ...args, p_run: f.run });
}
for (const game of ['pulse', 'hoop', 'flight', 'rooster']) {
  const before = await bal();
  let s = await enter(game);
  assert.equal(await bal(), Math.round((before - 12.5)*100)/100);
  const foreign = await rpc('cc_solo_get', { p_token: b.token, p_id: s.id });
  assert.equal(foreign.error, 'solo_missing');
  s = await next(s);
  const f = fixture(game, s.seed, game === 'pulse' ? 650 : game === 'hoop' ? 18 : 30);
  if (game === 'pulse')
    assert.equal((await call('finish', { p_id: s.id, p_round: 1, p_run: f.run })).error, 'verified_replay_required');
  const results = await Promise.all([finish(s, f), finish(s, f), finish(s, f)]);
  results.forEach((r) => assert(r.ok, JSON.stringify(r)));
  assert.equal(results[0].series.rounds[0].score, f.score, game);
  const payout = await sql(`select to_jsonb(cc.solo_return(${q(s.terms)},${f.score},12.5));`);
  assert.equal(results[0].series.payout, payout);
  assert.equal(await bal(), Math.round((before - 12.5 + payout)*100)/100);
  assert.equal(
    await sql(
      `select to_jsonb(count(*)) from cc.bets where player_id=(select id from cc.players where username=${q(a.me.username)}) and game=${q(game)};`,
    ),
    1,
  );
  console.log(`${game}: real replay score ${f.score}, return ${payout}, concurrent settlement exactly once`);
}
// Every score, cent amount and boundary on the Blitz curve; decimal SQL is authoritative.
let l = await call('lobby', { p_game: 'hoop' }),
  t = l.offers.blitz.terms;
for (const stake of [0.01, 0.03, 1, 12.5, 1000000000000]) {
  const values = await sql(
    `select jsonb_agg(cc.solo_return(${q(t)},g,${stake}) order by g) from generate_series(0,${t.ladder.at(-1).score + 3}) g;`,
  );
  assert.equal(values[0], 0);
  assert(values.every((v, i) => !i || v >= values[i - 1]));
  assert(values.every((v) => v <= stake * 3));
  for (const step of t.ladder) assert.equal(values[step.score], Math.floor((stake * step.mult + 1e-9) * 100) / 100);
}
// Fixed offer and one debit under concurrent admission.
const before = await bal(),
  id = crypto.randomUUID(),
  offer = l.offers.streak;
const entered = await Promise.all(
  Array.from({ length: 4 }, () => call('enter', { p_offer: offer.id, p_bet: 7.25, p_id: id })),
);
assert(entered.every((r) => r.ok));
assert.equal(await bal(), before - 7.25);
let s = entered[0].series;
// New score history cannot mutate an accepted entry.
assert.deepEqual(s.terms, offer.terms);
for (let round = 1; round <= 3; round++) {
  s = await next(s);
  const f = fixture('hoop', s.seed, s.terms.targets[round - 1]);
  assert(f.score >= s.terms.targets[round - 1]);
  s = (await finish(s, f)).series;
  assert.equal(s.state, round < 3 ? 'ready' : 'won');
  assert.deepEqual(s.terms, offer.terms);
  assert.equal(await bal(), before - 7.25 + (round === 3 ? 21.75 : 0));
  const repeated = (await call('next', { p_id: id, p_round: round })).series;
  assert.equal(repeated.round, round);
  assert.equal(repeated.state, s.state);
}
// Below-target loss, no partial cashout and safe no-play refund.
s = await enter('hoop', 'streak', 3);
const cost = await bal();
s = await next(s);
s = (await finish(s, { run: { version: 2, frames: 0, taps: [] }, score: 0 })).series;
assert.equal(s.state, 'lost');
assert.equal(s.payout, 0);
assert.equal(await bal(), cost);
s = await enter('flight', 'streak', 4);
const cost2 = await bal();
assert((await call('cancel', { p_id: s.id })).ok);
assert.equal(await bal(), cost2 + 4);
await call('cancel', { p_id: s.id });
assert.equal(await bal(), cost2 + 4);
// Replay rejection, future clock, expired offer, insufficient funds, owner checks.
s = await next(await enter('hoop'));
for (const run of [
  { version: 1, frames: 0, taps: [] },
  { version: 2, frames: 2, taps: [0, 0] },
  { version: 2, frames: 72001, taps: [0] },
  { score: 999999 },
  null,
])
  assert.equal((await call('finish', { p_id: s.id, p_round: 1, p_run: run })).error, 'bad_run');
await call('cancel', { p_id: s.id });
l = await call('lobby', { p_game: 'hoop' });
await sql(
  `update cc.solo_offers set expires_at=clock_timestamp()-interval '1 second' where id=${q(l.offers.blitz.id)};`,
);
assert.equal(
  (await call('enter', { p_offer: l.offers.blitz.id, p_bet: 1, p_id: crypto.randomUUID() })).error,
  'offer_expired',
);
l = await call('lobby', { p_game: 'hoop' });
for (const amount of [0, -1, 0.001, 'NaN', 'Infinity'])
  assert.equal(
    (await call('enter', { p_offer: l.offers.blitz.id, p_bet: amount, p_id: crypto.randomUUID() })).error,
    'bad_bet',
  );
assert.equal(
  (await call('enter', { p_offer: l.offers.blitz.id, p_bet: 999999, p_id: crypto.randomUUID() })).error,
  'funds',
);
assert.equal(
  await sql(
    "select to_jsonb(has_function_privilege('anon','public.cc_solo_pulse_verified(text,uuid,integer,integer,integer)','execute'));",
  ),
  false,
);
assert.equal(
  await sql("select to_jsonb(has_function_privilege('anon','cc.solo_settle(uuid,integer,integer)','execute'));"),
  false,
);
assert.equal(await sql("select to_jsonb(has_table_privilege('anon','cc.solo_series','select'));"), false);
console.log(
  'PASS: four replays, three-round win, miss, cent payouts/caps, immutable offers, resumable series, ownership, privilege boundary, refunds, duplicates and invalid requests.',
);
