// Two independent mobile clients, real PostgreSQL RPCs. No fake scores or payouts.
// MULTIPLAYER_DB=<disposable container> NODE_PATH=... node tools/test-hoop-online.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { shouldTap } from './hoop-pilot.mjs';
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
async function rpc(name, args = {}) {
  return sql(
    `set role anon;select public.${name}(${Object.entries(args)
      .map(([k, v]) => k + '=>' + lit(v))
      .join(',')});`,
  );
}
let dropGuestFinish = false;
async function client(label) {
  const name = 'HSWeb' + label + crypto.randomUUID().slice(0, 5),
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
  await ctx.route('https://hoop.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'https://hoop-db.test',supabaseKey:'sb_publishable_qa',ads:{}};",
      });
    return route.fulfill({ path: join(root, path === '/' ? 'index.html' : path) });
  });
  await ctx.route('https://hoop-db.test/rest/v1/rpc/**', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop(),
      args = route.request().postDataJSON();
    assert(/^cc_[a-z_]+$/.test(name));
    assert(Object.keys(args).every((k) => /^p_[a-z_]+$/.test(k)));
    try {
      const r = await rpc(name, args);
      if (label === 'Guest' && dropGuestFinish && name === 'cc_duel_finish') {
        dropGuestFinish = false;
        return route.abort('failed');
      }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) });
    } catch (e) {
      errors.push(e.message);
      await route.fulfill({ status: 500, body: '{}' });
    }
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.install();
  await p.goto('https://hoop.test/#/hoop');
  await p.locator('.hs[data-phase="title"]').waitFor();
  await p.waitForFunction(() => document.querySelector('[data-balance]').textContent === '1,000.00');
  await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 1000));
  return { p, name, token: a.token };
}
try {
  const host = await client('Host'),
    guest = await client('Guest');
  const h = host.p,
    g = guest.p;
  await h.bringToFront();
  await h.locator('.hs-modes [data-mode="duel"]').tap();
  await h.locator('[data-post]').waitFor();
  await h.getByRole('spinbutton', { name: 'Bet amount' }).fill('12.50');
  const created = h.waitForResponse((r) => r.url().endsWith('/cc_duel_create'));
  await h.locator('[data-post]').tap();
  await h.clock.runFor(350);
  const room = (await (await created).json()).duel;
  await h.locator('.hs[data-phase="ready"]').waitFor();
  // Advance only this test fixture's server start to accommodate the browser's fake clock.
  await sql(`update cc.duels set host_started=clock_timestamp()-interval '100 seconds' where id=${lit(room.id)};`);
  const state = (p) => p.evaluate(() => window.__ccHoop());
  await h.touchscreen.tap(190, 400);
  for (let i = 0; i < 700 && (await state(h)).score < 6; i++) {
    if (shouldTap(await state(h))) await h.touchscreen.tap(190, 400);
    await h.clock.runFor(34);
  }
  const score = (await state(h)).score;
  assert(score >= 6);
  await h.locator('[data-pause]').tap();
  await h.locator('[data-quit]').tap();
  await h.waitForFunction(() => document.querySelector('[data-result-note]').textContent.includes('Challenge posted'));
  assert.equal((await rpc('cc_me', { p_token: host.token })).balance, 987.5);
  await g.bringToFront();
  await g.locator('.hs-modes [data-mode="duel"]').tap();
  await g.locator('[data-post]').waitFor();
  await g.getByRole('spinbutton', { name: 'Bet amount' }).fill('7.25');
  const row = g.locator('.duel-row').filter({ hasText: host.name });
  await row.locator('[data-accept]').tap();
  await g.locator('.hs[data-phase="ready"]').waitFor();
  assert.equal(room.game, 'hoop2');
  assert.equal((await state(g)).version, 2);
  assert.equal((await state(g)).seed, room.seed);
  dropGuestFinish = true;
  await g.locator('[data-pause]').tap();
  await g.locator('[data-quit]').tap();
  await g.locator('[data-retry]').waitFor();
  await g.locator('[data-retry]').tap();
  await g.locator('[data-retry]').waitFor({ state: 'hidden' });
  assert.equal((await rpc('cc_me', { p_token: guest.token })).balance, 992.75);
  await h.locator('[data-again]').tap();
  await h.waitForFunction(() => document.querySelector('[data-balance]').textContent === '1,012.50');
  const settled = await rpc('cc_duel_get', { p_token: host.token, p_id: room.id });
  assert.equal(settled.duel.host_score, score);
  assert.equal(settled.duel.guest_score, 0);
  assert.equal(settled.duel.payout, 25);
  assert.equal(await g.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('cc:hoop:pending:'))), false);
  await h.screenshot({ path: `/workspace/scratch/hoop-reference/hoop-online-${type.name()}.png` });
  assert.deepEqual(errors, []);
  console.log(
    `${type.name()}: two mobile clients, custom bets, seeded play, score verification, winner payout, lost-response recovery passed.`,
  );
} finally {
  await b.close();
}
