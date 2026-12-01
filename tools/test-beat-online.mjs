// Real browser UI -> actual Edge verifier -> disposable PostgreSQL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { chartFor } from '../supabase/functions/beat-score/charts-v2.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const db = process.env.MULTIPLAYER_DB;
assert(db, 'Set MULTIPLAYER_DB to a disposable database container.');
const type = process.env.BROWSER === 'webkit' ? webkit : chromium,
  browser = await type.launch(type === chromium ? { executablePath: '/usr/bin/chromium' } : {});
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
    c.on('close', (code) => (code ? reject(Error(err)) : resolve(out.trim() ? JSON.parse(out.trim()) : null)));
    c.stdin.end(q);
  });
}
const rpc = (name, args = {}, role = 'anon') =>
  sql(
    `set role ${role};select public.${name}(${Object.entries(args)
      .map(([k, v]) => k + '=>' + lit(v))
      .join(',')});`,
  );
let edge,
  dropFinish = false;
let releaseCreate = null,
  gateCreate = true;
globalThis.Deno = {
  serve: (f) => (edge = f),
  env: { get: (k) => (k === 'SUPABASE_URL' ? 'https://beat-db.test' : k.includes('_KEYS') ? undefined : k) },
};
const nativeFetch = fetch;
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://beat-db.test/rest/v1/rpc/')) return nativeFetch(url, opts);
  return Response.json(
    await rpc(
      url.split('/').pop(),
      JSON.parse(opts.body),
      opts.headers.apikey === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service_role' : 'anon',
    ),
  );
};
await import('../supabase/functions/beat-score/index.ts');
async function client(who) {
  const name = 'BWeb' + who + crypto.randomUUID().slice(0, 5),
    a = await rpc('cc_signup', { p_username: name, p_password: crypto.randomUUID() });
  assert(a.ok);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addInitScript(
    (session) => {
      localStorage.setItem('cc:seen', 'true');
      localStorage.setItem('cc:session', JSON.stringify(session));
      Object.defineProperty(AudioContext.prototype, 'currentTime', { get: () => performance.now() / 1000 });
      AudioContext.prototype.getOutputTimestamp = () => ({
        contextTime: performance.now() / 1000,
        performanceTime: performance.now(),
      });
      Object.defineProperty(Event.prototype, 'timeStamp', { get: () => performance.now() });
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
        if (this.buffer?.duration > 20) window.songAnchor = { when: when * 1000, offset: offset * 1000 };
        return start.call(this, when, offset, ...rest);
      };
    },
    { username: name, token: a.token, mode: 'server' },
  );
  await ctx.route('https://beat.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'https://beat-db.test',supabaseKey:'sb_publishable_qa',ads:{}};",
      });
    return route.fulfill({ path: join(root, path === '/' ? 'index.html' : path) });
  });
  await ctx.route('https://beat-db.test/rest/v1/rpc/**', async (route) => {
    const fn = new URL(route.request().url()).pathname.split('/').pop(),
      args = route.request().postDataJSON();
    assert(/^cc_[a-z_]+$/.test(fn));
    assert(Object.keys(args).every((k) => /^p_[a-z_]+$/.test(k)));
    try {
      if (fn === 'cc_duel_create' && who === 'Host' && gateCreate)
        await new Promise((resolve) => {
          releaseCreate = resolve;
        });
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(await rpc(fn, args)) });
    } catch (e) {
      errors.push(e.message);
      await route.fulfill({ status: 500, body: '{}' });
    }
  });
  await ctx.route('https://beat-db.test/functions/v1/beat-score', async (route) => {
    const body = route.request().postDataJSON(),
      r = await edge(new Request('https://beat-db.test', { method: 'POST', body: JSON.stringify(body) }));
    if (dropFinish && who === 'Guest' && body.action === 'duel') {
      dropFinish = false;
      return route.abort();
    }
    await route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.install();
  await p.goto('https://beat.test/#/beat');
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('[data-level=chill]').click();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 100)));
  return { p, ctx, token: a.token, name };
}
async function online(p, amount) {
  await p.locator('[data-act=online]').click();
  await p.locator('[data-post]').waitFor();
  const input = p.locator('[data-bet] input');
  await input.fill(String(amount));
  await input.blur();
}
async function at(p, ms) {
  const delta = await p.evaluate((ms) => window.songAnchor.when + ms - performance.now(), ms);
  if (delta > 0) await p.clock.runFor(delta);
}
try {
  const host = await client('Host'),
    guest = await client('Guest');
  const balances = await Promise.all(
    [host, guest].map((c) => rpc('cc_me', { p_token: c.token }).then((r) => Number(r.balance))),
  );
  await online(host.p, 12.5);
  await host.p.locator('[data-post]').click();
  for (let i = 0; i < 100 && !releaseCreate; i++) await new Promise((r) => setTimeout(r, 10));
  assert(releaseCreate);
  await host.p.locator('[data-panel=online] [data-act=menu]').click();
  assert.equal(await host.p.locator('.bb').getAttribute('data-phase'), 'online');
  gateCreate = false;
  releaseCreate();
  await host.p.locator('.bb[data-phase=count]').waitFor();
  await host.p.waitForFunction(() => window.songAnchor);
  await at(host.p, 100);
  await host.p.locator('.bb[data-phase=play]').waitFor();
  const chart = chartFor('garden', 'chill');
  await at(host.p, chart.notes[0].at);
  await host.p.keyboard.down('KeyD');
  await at(host.p, chart.notes[0].at + 30);
  await host.p.keyboard.up('KeyD');
  // A competitive interruption submits the actual score; it never opens pause.
  await host.p.keyboard.press('Escape');
  await host.p.locator('[data-panel=over]').waitFor();
  try {
    await host.p.waitForFunction(
      () => document.querySelector('[data-result-status]').textContent.includes('Challenge posted'),
      null,
      { timeout: 10000 },
    );
  } catch (e) {
    console.log(
      'host diagnostics',
      await host.p.locator('[data-result-status]').textContent(),
      await host.p.evaluate((name) => localStorage.getItem('cc:beat:pending:' + name), host.name),
      errors,
    );
    throw e;
  }
  const pending = await host.p.evaluate((name) => localStorage.getItem('cc:beat:pending:' + name), host.name);
  assert.equal(pending, null);
  const list = await rpc('cc_duel_list', { p_token: host.token, p_game: 'beat-v2-garden-chill' }),
    duel = list.mine.find((d) => d.state === 'open');
  assert(duel.host_score > 0);
  assert.equal(duel.host_bet, 12.5);
  await online(guest.p, 7.25);
  await guest.p.locator('[data-accept="' + duel.id + '"]').waitFor();
  await guest.p.locator('[data-accept="' + duel.id + '"]').click();
  await guest.p.locator('.bb[data-phase=count]').waitFor();
  await guest.p.waitForFunction(() => window.songAnchor);
  dropFinish = true;
  await at(guest.p, 100);
  await guest.p.keyboard.press('Escape');
  await guest.p.locator('[data-panel=over]').waitFor();
  await guest.p.locator('[data-act=retry]').waitFor();
  await guest.p.locator('[data-act=retry]').click();
  await guest.p.waitForFunction(() => document.querySelector('[data-result-status]').textContent.includes('wins'));
  const after = await Promise.all(
    [host, guest].map((c) => rpc('cc_me', { p_token: c.token }).then((r) => Number(r.balance))),
  );
  assert.equal(after[0], balances[0] + 12.5);
  assert.equal(after[1], balances[1] - 7.25);
  const finished = await rpc('cc_duel_get', { p_token: guest.token, p_id: duel.id });
  assert.equal(finished.duel.state, 'done');
  // Daily chart is obtained from the server, and a full UI run is verified on completion.
  await guest.p.locator('[data-panel=over] [data-act=menu]').click();
  await guest.p.locator('[data-act=daily]').click();
  await guest.p.locator('[data-act=daily-play]:not([disabled])').waitFor({ timeout: 45000 });
  await guest.p.evaluate(() => (window.songAnchor = null));
  await guest.p.locator('[data-act=daily-play]').click();
  await guest.p.locator('.bb[data-phase=count]').waitFor();
  await guest.p.waitForFunction(() => window.songAnchor);
  await sql(
    "update cc.beat_sessions set started_at=clock_timestamp()-interval '100 seconds' where player_id=(select id from cc.players where username=" +
      lit(guest.name) +
      ');',
  );
  await guest.p.clock.fastForward(94000);
  await guest.p.locator('[data-panel=over]').waitFor();
  await guest.p.waitForFunction(() => document.querySelector('[data-result-status]').textContent.includes('verified'));
  const info = await rpc('cc_beat_info_v2', { p_token: guest.token });
  assert(info.leaderboard.some((x) => x.username === guest.name));
  assert.equal(info.bests[info.chart].plays, 1);
  // An expired solo ticket must not permanently block future ranked sessions.
  await guest.p.evaluate(
    (name) =>
      localStorage.setItem(
        'cc:beat:pending:' + name,
        JSON.stringify({
          kind: 'solo',
          id: crypto.randomUUID(),
          liveUntil: 0,
          run: { version: 1, track: 'garden', level: 'chill', endMs: 0, reason: 'quit', inputs: [] },
        }),
      ),
    guest.name,
  );
  await guest.p.reload();
  await guest.p.waitForFunction((name) => !localStorage.getItem('cc:beat:pending:' + name), guest.name);
  await guest.p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });

  assert.deepEqual(errors, []);
  console.log(
    type.name(),
    'two browser accounts, real Edge/Postgres: custom stakes, input replay, interrupt settlement, lost response retry without duplicate payment, server daily chart and complete ranked run passed.',
  );
  await host.ctx.close();
  await guest.ctx.close();
} finally {
  await browser.close();
}
