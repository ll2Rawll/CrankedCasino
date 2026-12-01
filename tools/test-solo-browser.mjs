// Four games through real local PostgreSQL RPCs + the actual Pulse Edge handler.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { shouldTap } from './hoop-pilot.mjs';
import { pilot } from './rooster-pilot.mjs';
import { pulseCourse } from '../supabase/functions/pulse-score/rules.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const db = process.env.MULTIPLAYER_DB;
assert(db);
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const browser = await type.launch({ executablePath: type === chromium ? '/usr/bin/chromium' : undefined });
const root = resolve(new URL('..', import.meta.url).pathname),
  errors = [];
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
let handler;
globalThis.Deno = {
  serve: (f) => (handler = f),
  env: { get: (k) => (k === 'SUPABASE_URL' ? 'https://solo-db.test' : k) },
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) =>
  String(url).startsWith('https://solo-db.test/rest/v1/rpc/')
    ? Response.json(
        await rpc(
          url.split('/').pop(),
          JSON.parse(opts.body),
          opts.headers.apikey === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service_role' : 'anon',
        ),
      )
    : nativeFetch(url, opts);
await import('../supabase/functions/pulse-score/index.ts');
let page;
try {
  for (const mobile of process.env.DESKTOP === '1' ? [false] : [true]) {
    const name = 'SoloWeb' + crypto.randomUUID().slice(0, 7),
      a = await rpc('cc_signup', { p_username: name, p_password: crypto.randomUUID() });
    assert(a.ok);
    const ctx = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1,
    });
    await ctx.addInitScript((session) => localStorage.setItem('cc:session', JSON.stringify(session)), {
      token: a.token,
      username: name,
      mode: 'server',
    });
    await ctx.route('https://solo.test/**', (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/js/config.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: "export const CONFIG={supabaseUrl:'https://solo-db.test',supabaseKey:'sb_publishable_qa',ads:{}};",
        });
      return route.fulfill({ path: join(root, p === '/' ? 'index.html' : p) });
    });
    let last = null,
      dropFinish = false,
      dropEnter = false;
    await ctx.route('https://solo-db.test/**', async (route) => {
      try {
        const name = route.request().url().split('/').pop(),
          args = route.request().postDataJSON();
        let r;
        if (name === 'pulse-score') {
          const result = await handler(
            new Request('https://solo-db.test', { method: 'POST', body: JSON.stringify(args) }),
          );
          r = await result.json();
        } else r = await rpc(name, args);
        if (name === 'cc_solo_next' && r.ok && r.series.state === 'playing') {
          last = r.series;
          await sql(
            `update cc.solo_rounds set started_at=clock_timestamp()-interval '11 minutes' where series_id=${q(last.id)};`,
          );
        }
        if ((name === 'cc_solo_finish' || (name === 'pulse-score' && args.action === 'solo')) && dropFinish) {
          dropFinish = false;
          return route.abort();
        }
        if (name === 'cc_solo_enter' && dropEnter) {
          dropEnter = false;
          return route.abort();
        }
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) });
      } catch (e) {
        errors.push(e.stack);
        await route.fulfill({ status: 500, body: '{}' });
      }
    });
    page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.stack));
    await page.clock.install();
    const ready = {
      pulse: '.pc[data-phase=title]',
      hoop: '.hs[data-phase=title]',
      flight: '.nf[data-phase=title]',
      rooster: '.rr-modes',
    };
    async function open(game, kind = 'blitz') {
      await page.goto('https://solo.test/#/');
      await page.goto('https://solo.test/#/' + game);
      await page.locator(ready[game]).waitFor();
      await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
      await page.locator(`[data-solo=${kind}]`).click();
      await page.locator('.solo-dialog [data-enter]').waitFor();
      assert.equal(
        await page.locator('.solo-dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
        true,
        'Dialog has no horizontal overflow',
      );
    }
    async function enter() {
      await page.locator('.solo-dialog input').fill('12.50');
      await page.locator('.solo-dialog input').blur();
      await page.locator('[data-enter]').click();
      await page.locator('.solo-hud').waitFor({ state: 'visible' });
    }
    for (const game of ['pulse', 'hoop', 'flight', 'rooster']) {
      console.log('Testing', game, type.name(), mobile ? 'mobile' : 'desktop');
      await open(game);
      await page.screenshot({
        path: `/workspace/scratch/blitz-streak/${game}-offer-${type.name()}-${mobile ? 'mobile' : 'desktop'}.png`,
      });
      await enter();
      let expected = 0;
      if (game === 'pulse') {
        const model = pulseCourse(last.seed);
        for (let i = 0; i < 72; i++) model.step();
        const t = model.s.targets[0];
        await page.clock.runFor(1200);
        const box = await page.locator('.pc canvas').boundingBox();
        const sy = (y) => box.y + (y / 720) * box.height,
          sx = (x) => box.x + (x / 360) * box.width;
        await page.mouse.move(sx(t.x - 26), sy(t.y));
        await page.mouse.down();
        await page.mouse.move(sx(t.x + 26), sy(t.y));
        await page.mouse.up();
        expected = Number(await page.locator('.pc [data-score]').textContent());
        assert(expected > 0, 'Pulse swipe scores');
      } else if (game === 'hoop') {
        for (let i = 0; i < 2000; i++) {
          const s = await page.evaluate(() => __ccHoop());
          if (s.score >= 7) break;
          if (shouldTap(s)) await page.keyboard.press('Space');
          await page.clock.runFor(34);
        }
        expected = (await page.evaluate(() => __ccHoop())).score;
        assert(expected >= 7);
      } else if (game === 'flight') {
        await page.keyboard.press('Space');
        for (let i = 0; i < 600; i++) {
          const s = await page.evaluate(() => __ccFlight());
          if (s.score >= 3 || s.phase !== 'flying') break;
          const g = s.gates.find((g) => g.x + 52 > 57);
          if (g && s.vy >= 0 && s.y > g.gapTop + 58) await page.keyboard.press('Space');
          await page.clock.runFor(34);
        }
        expected = (await page.evaluate(() => __ccFlight())).score;
        assert(expected > 0, 'Flight earns a gate');
      } else {
        await page.clock.runFor(1500);
        await page.waitForFunction(() => __ccRooster().phase === 'run');
        // Use the game's deterministic route planner to send real input events at legal times.
        const moves = [];
        pilot(last.seed).run(3, { onMove: (mv) => moves.push([Math.round(mv.s.tl * 1000), mv.m]) });
        let cursor = (await page.evaluate(() => __ccRooster())).t * 1000;
        // Plan from time zero; restart fixture's input schedule relative to actual countdown completion.
        for (const [at, m] of moves) {
          if (at > cursor) await page.clock.runFor((at - cursor) / 0.9);
          await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][m]);
          cursor = Math.max(at, cursor);
          await page.clock.runFor(160);
          cursor += 144;
        }
        expected = (await page.evaluate(() => __ccRooster())).best;
        assert(expected > 0);
      }
      await page.screenshot({
        path: `/workspace/scratch/blitz-streak/${game}-playing-${type.name()}-${mobile ? 'mobile' : 'desktop'}.png`,
      });
      dropFinish = game === 'hoop';
      if (await page.locator('.solo-hud').isVisible()) await page.locator('.solo-hud [data-end]').click();
      await page.clock.runFor(1200);
      await page.locator('.solo-dialog[open]').waitFor();
      if (game === 'hoop') {
        await page.locator('.solo-dialog [data-retry]').waitFor();
        await page.locator('.solo-dialog [data-retry]').click();
      }
      await page.locator('.solo-dialog [data-new]').waitFor();
      const r = await rpc('cc_solo_get', { p_token: a.token, p_id: last.id });
      assert(r.ok);
      assert.equal(r.series.rounds[0].score, expected, game);
      assert.equal(r.series.state, 'paid');
      assert.equal(await page.locator('.solo-dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true);
      console.log('PASS', game, 'score', expected, 'return', r.series.payout);
      if (game !== 'hoop') {
        await open(game, 'streak');
        await enter();
        await page.locator('.solo-hud [data-end]').click();
        await page.clock.runFor(1200);
        await page.locator('.solo-dialog [data-new]').waitFor();
        const lost = await rpc('cc_solo_get', { p_token: a.token, p_id: last.id });
        assert.equal(lost.series.state, 'lost');
        assert.equal(lost.series.payout, 0);
        console.log('PASS', game, 'Streak entry and miss settlement');
      }
    }
    // Full three-round Streak with cross-page persistence and no extra debit.
    await open('hoop', 'streak');
    await enter();
    const seriesID = last.id;
    const balanceAfterEntry = (await rpc('cc_me', { p_token: a.token })).balance;
    for (let round = 1; round <= 3; round++) {
      const target = last.terms.targets[round - 1];
      for (let i = 0; i < 2000; i++) {
        const s = await page.evaluate(() => __ccHoop());
        if (s.score >= target) break;
        if (shouldTap(s)) await page.keyboard.press('Space');
        await page.clock.runFor(34);
      }
      assert((await page.evaluate(() => __ccHoop())).score >= target);
      await page.locator('.solo-hud [data-end]').click();
      if (round < 3) {
        await page.locator('.solo-dialog [data-next]').waitFor();
        assert.equal((await rpc('cc_me', { p_token: a.token })).balance, balanceAfterEntry);
        if (round === 1) {
          await page.goto('https://solo.test/#/');
          await page.goto('https://solo.test/#/hoop');
          await page.locator(ready.hoop).waitFor();
          await page.locator('[data-solo=streak]').click();
          await page.locator('.solo-dialog [data-next]').waitFor();
        }
        await page.locator('.solo-dialog [data-next]').click();
        await page.locator('.solo-hud').waitFor({ state: 'visible' });
      } else {
        await page.locator('.solo-dialog [data-new]').waitFor();
        assert.equal((await rpc('cc_me', { p_token: a.token })).balance, balanceAfterEntry + 37.5);
      }
    }
    const won = await rpc('cc_solo_get', { p_token: a.token, p_id: seriesID });
    assert.equal(won.series.state, 'won');
    await page.screenshot({
      path: `/workspace/scratch/blitz-streak/streak-win-${type.name()}-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    // Lost admission response: reopen, resume existing entry, charge once.
    await page.locator('[data-new]').click();
    await page.locator('[data-enter]').waitFor();
    dropEnter = true;
    await page.locator('[data-enter]').click();
    await page.waitForFunction(() => document.querySelector('.solo-status').textContent.includes('reach'));
    const debited = (await rpc('cc_me', { p_token: a.token })).balance;
    await page.locator('.solo-dialog [data-close]').click();
    await page.locator('[data-again]').click();
    await page.locator('[data-next]').waitFor();
    assert.equal((await rpc('cc_me', { p_token: a.token })).balance, debited);
    await page.locator('[data-cancel-entry]').click();
    await page.locator('[data-cancel-entry]').click();
    await page.locator('[data-new]').waitFor();
    assert.equal((await rpc('cc_me', { p_token: a.token })).balance, debited + 12.5);
    assert.deepEqual(errors, []);
    console.log(
      'PASS: Streak full win, navigation resume, lost finish and entry response recovery, no duplicate debits, no browser errors.',
    );
    await ctx.close();
  }
} catch (e) {
  if (page) {
    await page.screenshot({ path: '/workspace/scratch/blitz-streak/failure.png' }).catch(() => {});
    console.error(
      await page
        .locator('body')
        .innerText()
        .catch(() => ''),
    );
  }
  throw e;
} finally {
  await browser.close();
}
