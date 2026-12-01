// Two independent mobile clients, real PostgreSQL RPCs. No fake scores or payouts.
// MULTIPLAYER_DB=<disposable container> NODE_PATH=... node tools/test-hoop-online.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { pulseCourse } from '../supabase/functions/pulse-score/rules.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const db = process.env.MULTIPLAYER_DB;
assert(db, 'A disposable MULTIPLAYER_DB is required.');
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const b = await type.launch({
  executablePath: type === chromium ? process.env.CHROMIUM || '/usr/bin/chromium' : undefined,
});
const root = resolve(new URL('..', import.meta.url).pathname),
  errors = [];
const lit = (v) =>
  v == null ? 'NULL' : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replaceAll("'", "''") + "'";
function sql(q) {
  return new Promise((resolve, reject) => {
    const c = spawn('docker', ['exec', '-i', db, 'psql', '-U', 'postgres', '-Atq', '-v', 'ON_ERROR_STOP=1']);
    let out = '',
      err = '';
    c.stdout.on('data', (x) => (out += x));
    c.stderr.on('data', (x) => (err += x));
    c.on('close', (code) => (code ? reject(new Error(err)) : resolve(out.trim() ? JSON.parse(out.trim()) : null)));
    c.stdin.end(q);
  });
}
async function rpc(name, args = {}, role = 'anon') {
  return sql(
    `set role ${role};select public.${name}(${Object.entries(args)
      .map(([k, v]) => k + '=>' + lit(v))
      .join(',')});`,
  );
}
let handleEdge;
globalThis.Deno = {
  serve: (f) => (handleEdge = f),
  env: { get: (key) => (key === 'SUPABASE_URL' ? 'https://pulse-db.test' : key) },
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://pulse-db.test/rest/v1/rpc/')) return nativeFetch(url, opts);
  const fn = url.split('/').pop();
  assert(['cc_pulse_info', 'cc_pulse_verified_finish', 'cc_duel_get'].includes(fn));
  const args = JSON.parse(opts.body);
  return Response.json(
    await rpc(fn, args, opts.headers.apikey === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service_role' : 'anon'),
  );
};
await import('../supabase/functions/pulse-score/index.ts');
let dropGuestFinish = false;
async function client(label) {
  const name = 'CWeb' + label + crypto.randomUUID().slice(0, 5),
    a = await rpc('cc_signup', { p_username: name, p_password: crypto.randomUUID() });
  assert(a.ok);
  const ctx = await b.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addInitScript((session) => localStorage.setItem('cc:session', JSON.stringify(session)), {
    token: a.token,
    username: name,
    mode: 'server',
  });
  await ctx.route('https://pulse.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'https://pulse-db.test',supabaseKey:'sb_publishable_qa',ads:{}};",
      });
    return route.fulfill({ path: join(root, path === '/' ? 'index.html' : path) });
  });
  await ctx.route('https://pulse-db.test/rest/v1/rpc/**', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop(),
      args = route.request().postDataJSON();
    assert(/^cc_[a-z_]+$/.test(name));
    assert(Object.keys(args).every((k) => /^p_[a-z_]+$/.test(k)));
    try {
      const r = await rpc(name, args);
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) });
    } catch (e) {
      errors.push(e.message);
      await route.fulfill({ status: 500, body: '{}' });
    }
  });
  await ctx.route('https://pulse-db.test/functions/v1/pulse-score', async (route) => {
    const body = route.request().postDataJSON();
    const result = await handleEdge(
      new Request('https://pulse-db.test', { method: 'POST', body: JSON.stringify(body) }),
    );
    if (label === 'Guest' && body.p_run && dropGuestFinish) {
      dropGuestFinish = false;
      return route.abort();
    }
    await route.fulfill({ status: result.status, contentType: 'application/json', body: await result.text() });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  // Payment/retry checks use a frozen simulation clock; keep CSS springs from
  // stranding locator clicks halfway through a menu transition. Animated menus
  // are covered separately by test-pulse-browser and test-pulse-visuals.
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.clock.install();
  await p.goto('https://pulse.test/#/pulse');
  await p.locator('.pc[data-phase="title"]').waitFor();

  await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 1000));
  return { p, name, token: a.token };
}
async function swipe(p, x, y) {
  const box = await p.locator('.pc canvas').boundingBox();
  await p.mouse.move(box.x + ((x - 28) / 360) * box.width, box.y + (y / 720) * box.height);
  await p.mouse.down();
  await p.mouse.move(box.x + ((x + 28) / 360) * box.width, box.y + (y / 720) * box.height);
  await p.mouse.up();
}
async function fleeBomb(p, seed, already) {
  const model = pulseCourse(seed);
  for (let i = 0; i < 267; i++) model.step();
  const bomb = model.s.targets.find((t) => t.skin === 9);
  await p.clock.runFor(4450 - already);
  await swipe(p, bomb.x, bomb.y);
  await p.clock.runFor(850);
}
try {
  const host = await client('Host'),
    guest = await client('Guest');
  const h = host.p,
    g = guest.p;
  await h.bringToFront();
  await h.locator('[data-act=online]').click();
  await h.locator('[data-post]').waitFor();
  await h.getByRole('spinbutton', { name: 'Bet amount' }).fill('12.50');
  const created = h.waitForResponse((r) => r.url().endsWith('/cc_duel_create'));
  await h.locator('[data-post]').click();
  const room = (await (await created).json()).duel;
  await h.locator('.pc[data-phase=play]').waitFor();
  assert.equal(room.game, 'pulse');
  await sql(`update cc.duels set host_started=clock_timestamp()-interval '80 seconds' where id=${lit(room.id)};`);
  await h.clock.runFor(1000);
  const game = pulseCourse(room.seed);
  for (let i = 0; i < 60; i++) game.step();
  await swipe(h, game.s.targets[0].x, game.s.targets[0].y);
  await fleeBomb(h, room.seed, 1000);
  await h.waitForFunction(() => document.querySelector('[data-status]').textContent.includes('Challenge posted'));
  const score = Number(await h.locator('[data-total]').textContent());
  assert(score > 0);
  await g.bringToFront();
  await g.locator('[data-act=online]').click();
  const accept = g.locator('.duel-row').filter({ hasText: host.name }).locator('[data-accept]');
  await accept.waitFor();
  await g.getByRole('spinbutton', { name: 'Bet amount' }).fill('7.25');
  await accept.click();
  await g.locator('.pc[data-phase=play]').waitFor();
  await sql(`update cc.duels set guest_started=clock_timestamp()-interval '80 seconds' where id=${lit(room.id)};`);
  dropGuestFinish = true;
  await fleeBomb(g, room.seed, 0);
  await g.locator('[data-act=retry]').waitFor();
  await g.locator('[data-act=retry]').click();
  await g.locator('[data-act=retry]').waitFor({ state: 'hidden' });
  const settled = (await rpc('cc_duel_get', { p_token: host.token, p_id: room.id })).duel;
  assert.equal(settled.state, 'done');
  assert.equal(settled.host_score, score);
  assert.equal(settled.guest_score, 0);
  assert.equal(settled.payout, 25);
  assert.equal((await rpc('cc_me', { p_token: host.token })).balance, 1012.5);
  assert.equal((await rpc('cc_me', { p_token: guest.token })).balance, 992.75);
  assert.deepEqual(errors, []);
  console.log(
    type.name(),
    'two independent players, actual verifier and PostgreSQL, unequal stakes, lost-response recovery passed.',
  );
} finally {
  await b.close();
}
