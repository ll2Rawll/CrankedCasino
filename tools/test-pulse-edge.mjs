// Runs the actual Edge HTTP handler against a fixture database transport.
import assert from 'node:assert/strict';
import { pulseCourse } from '../supabase/functions/pulse-score/rules.js';
let handler,
  done = false,
  commits = 0;
globalThis.Deno = {
  serve: (fn) => (handler = fn),
  env: { get: (k) => (k === 'SUPABASE_URL' ? 'https://db.test' : k) },
};
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  if (url.endsWith('cc_duel_get'))
    return Response.json(
      body.p_token === 'player'
        ? { ok: true, duel: { game: 'pulse', seat: 0, seed: done ? null : 5 } }
        : { ok: false, error: 'auth' },
    );
  if (url.endsWith('cc_pulse_verified_finish')) {
    assert.equal(opts.headers.apikey, 'SUPABASE_SERVICE_ROLE_KEY');
    assert.equal(body.p_score, expected);
    done = true;
    commits++;
    return Response.json({ ok: true, duel: { state: 'open' } });
  }
  throw Error('unexpected database endpoint');
};
await import('../supabase/functions/pulse-score/index.ts');
const g = pulseCourse(5);
for (let n = 0; n < 65; n++) g.step();
const t = g.s.targets[0],
  x = Math.round(t.x),
  y = Math.round(t.y);
g.point(0, x - 30, y);
g.point(1, x + 30, y);
g.point(2, x + 30, y);
g.end('quit');
const expected = g.s.score;
assert(expected > 0);
const payload = {
  p_id: '0a000000-1111-4040-aaaa-571000000000',
  p_token: 'player',
  p_run: { ...g.run(), score: 10000 },
};
async function post(data) {
  return (await handler(new Request('https://test', { method: 'POST', body: JSON.stringify(data) }))).json();
}
assert.equal((await post({ ...payload, p_token: 'wrong' })).error, 'auth');
assert.equal((await post({ ...payload, p_run: { ...g.run(), ticks: -1 } })).error, 'bad_run');
assert((await post(payload)).ok);
assert((await post(payload)).ok);
assert.equal(commits, 1);
console.log(
  'HTTP verifier derives score using the seeded run, authenticates, bounds input and tolerates response retries.',
);
