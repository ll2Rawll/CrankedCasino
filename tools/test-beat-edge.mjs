import assert from 'node:assert/strict';
import { beatRun } from '../supabase/functions/beat-score/rules-v2.js';
let handler,
  done = false,
  commits = 0,
  kind = 'duel';
globalThis.Deno = {
  serve: (fn) => (handler = fn),
  env: { get: (key) => (key === 'SUPABASE_URL' ? 'https://beat-db.test' : key.includes('_KEYS') ? undefined : key) },
};
const g = beatRun();
g.input(0, 0, g.chart.notes[0].at);
g.input(1, 0, g.chart.notes[0].at + 30);
g.advance(1500);
g.finish('quit');
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body),
    name = url.split('/').pop();
  if (body.p_token !== 'player') return Response.json({ ok: false, error: 'auth' });
  if (name === 'cc_duel_get')
    return Response.json({ ok: true, duel: { game: 'beat-v2-garden-chill', seat: 0, seed: done ? null : 123 } });
  if (name === 'cc_beat_ticket')
    return Response.json({
      ok: true,
      chart: 'v2-garden-chill',
      elapsed: 10000,
      result: done ? { score: g.state.score } : null,
    });
  if (name === 'cc_beat_duel_verified' || name === 'cc_beat_verified') {
    assert.equal(opts.headers.apikey, 'SUPABASE_SERVICE_ROLE_KEY');
    assert.equal(body.p_score ?? body.p_result.score, g.state.score);
    done = true;
    commits++;
    return Response.json(kind === 'duel' ? { ok: true, duel: { state: 'open' } } : { ok: true, result: body.p_result });
  }
  throw Error('Unexpected RPC ' + name);
};
await import('../supabase/functions/beat-score/index.ts');
const base = {
  action: 'duel',
  p_id: '0a000000-1111-4040-aaaa-571000000000',
  p_token: 'player',
  p_run: { ...g.run(), score: 1000000 },
};
const post = async (body) =>
  (await handler(new Request('https://test', { method: 'POST', body: JSON.stringify(body) }))).json();
for (const action of ['duel', 'solo']) {
  done = false;
  kind = action;
  assert.equal((await post({ ...base, action, p_token: 'wrong' })).error, 'auth');
  for (const p_run of [
    { ...g.run(), track: 'sugar' },
    { ...g.run(), version: 99 },
    { ...g.run(), endMs: -1 },
    { ...g.run(), inputs: Array(6001).fill([0, 0, 0]) },
  ])
    assert.equal((await post({ ...base, action, p_run })).error, 'bad_run');
  assert((await post({ ...base, action })).ok);
  assert((await post({ ...base, action })).ok);
}
assert.equal(commits, 2);
assert.equal((await handler(new Request('https://test', { method: 'GET' }))).status, 405);
assert.equal((await handler(new Request('https://test', { method: 'POST', body: '{broken' }))).status, 400);
assert.equal((await handler(new Request('https://test', { method: 'POST', body: ' '.repeat(800001) }))).status, 400);
console.log(
  'Actual Edge handler: authentication, shared replay score, chart/version binding, malformed/oversized inputs, privilege boundary and idempotent response retries passed.',
);
