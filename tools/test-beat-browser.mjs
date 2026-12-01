import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chartFor } from '../supabase/functions/beat-score/charts-v2.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const kind = process.env.BROWSER || 'chromium',
  mobile = process.env.DESKTOP !== '1';
const browser = await (kind === 'webkit' ? webkit : chromium).launch(
  kind === 'webkit' ? {} : { executablePath: '/usr/bin/chromium' },
);
const root = resolve(new URL('..', import.meta.url).pathname),
  out = '/workspace/scratch/beat-qa';
const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
};
try {
  await mkdir(out, { recursive: true });
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const errors = [],
    missing = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'beat.test') return route.abort();
    const path = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
    if (path === 'js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'',supabaseKey:'',ads:{}};",
      });
    try {
      await route.fulfill({
        contentType: mime[extname(path)] || 'application/octet-stream',
        body: await readFile(resolve(root, path)),
      });
    } catch {
      missing.push(path);
      await route.fulfill({ status: 404 });
    }
  });
  await p.clock.install();
  await p.addInitScript(() => {
    localStorage.setItem('cc:seen', 'true');
    Object.defineProperty(AudioContext.prototype, 'currentTime', { get: () => performance.now() / 1000 });
    AudioContext.prototype.getOutputTimestamp = () => ({
      contextTime: performance.now() / 1000,
      performanceTime: performance.now(),
    });
    Object.defineProperty(Event.prototype, 'timeStamp', { get: () => performance.now() });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
      if (this.buffer?.duration <= 20) (window.cueStarts ||= []).push(when * 1000);
      if (this.buffer?.duration > 20) window.songAnchor = { when: when * 1000, offset: offset * 1000 };
      return start.call(this, when, offset, ...rest);
    };
  });
  await p.goto('https://beat.test/#/beat');
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  assert.equal(await p.locator('[data-level=groove]').getAttribute('aria-pressed'), 'true');
  await p.waitForFunction(() =>
    getComputedStyle(document.querySelector('.bb-aura')).backgroundImage.includes('data:image/svg+xml'),
  );
  await p.locator('[data-level=chill]').click();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 100)));
  assert.equal(await p.locator('.bb-song').count(), 3);
  await p.screenshot({ path: out + '/title-' + kind + '-' + mobile + '.png' });
  await p.locator('[data-act=help]').click();
  await p.locator('[data-panel=help]').waitFor();
  await p.locator('[data-panel=help] [data-act=menu]').click();
  await p.locator('.bb-heading [data-act=settings]').click();
  await p.locator('[data-remap="0"]').click();
  await p.keyboard.press('KeyA');
  assert.match(await p.locator('[data-remap="0"]').innerText(), /A$/);
  await p.locator('[data-act=reset]').click();
  await p.locator('[data-panel=settings] [data-act=menu]').click();
  await p.locator('[data-act=play]').click();
  await p.waitForFunction(() => window.songAnchor);
  const anchor = await p.evaluate(() => window.songAnchor.when);
  async function at(ms) {
    const now = await p.evaluate(() => performance.now());
    const d = anchor + ms - now;
    if (d > 0) await p.clock.runFor(d);
  }
  const chart = chartFor('garden', 'chill');
  const events = chart.notes
    .flatMap((n) => [
      [n.at, n.lane, 0],
      [n.hold ? n.end : n.at + 50, n.lane, 1],
    ])
    .sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  await at(0);
  await p.clock.runFor(20);
  await p.locator('.bb[data-phase=play]').waitFor();
  if (!mobile) {
    const field = await p.locator('.bb-field').boundingBox();
    assert.equal(Math.round(field.width), 1440);
    assert.equal(Math.round(field.height), 900);
    const prop = await p.locator('.bb-sculpture').boundingBox();
    assert(
      Math.abs(prop.width / prop.height - 1) < 0.04,
      'Landscape artwork preserves its proportions apart from subtle impact recoil',
    );
    await p.locator('[data-act=full]').click();
    await p.waitForFunction(() => document.fullscreenElement?.classList.contains('bb'));
    await p.keyboard.press('KeyF');
    await p.waitForFunction(() => !document.fullscreenElement);
  }
  for (const [ms, lane, type] of events) {
    await at(ms);
    await p.keyboard[type ? 'up' : 'down'](lane ? 'KeyK' : 'KeyD');
    if (ms > 20000) break;
  }
  await p.screenshot({ path: out + '/play-' + kind + '-' + mobile + '.png' });
  assert(Number((await p.locator('[data-score]').innerText()).replaceAll(',', '')) > 100000);
  await p.keyboard.press('Escape');
  await p.locator('.bb[data-phase=pause]').waitFor();
  await p.clock.runFor(100);
  const score = await p.locator('[data-score]').innerText();
  await p.clock.runFor(3000);
  assert.equal(await p.locator('[data-score]').innerText(), score);
  await p.locator('[data-act=resume]').click();
  await p.clock.runFor(1800);
  await p.locator('.bb[data-phase=play]').waitFor();
  await p.clock.fastForward(26000);
  await p.clock.runFor(500);
  await p.screenshot({ path: out + '/drop-' + kind + '-' + mobile + '.png' });
  await p.clock.fastForward(65500);
  await p.locator('[data-panel=over]').waitFor();
  assert.match(await p.locator('[data-result-title]').innerText(), /personal best|bloom/i);
  await p.screenshot({ path: out + '/result-' + kind + '-' + mobile + '.png' });
  const progress = await p.evaluate(() => JSON.parse(localStorage.getItem('cc:beat:progress:guest')));
  assert.equal(progress['v2-garden-chill'].plays, 1);
  await p.locator('[data-panel=over] [data-act=menu]').click();
  await p.locator('[data-track=chrome]').click();
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('[data-level=rush]').click();
  await p.locator('[data-act=play]').click();
  await p.clock.runFor(3500);
  await p.locator('.bb[data-phase=play]').waitFor();
  await p.screenshot({ path: out + '/chrome-' + kind + '-' + mobile + '.png' });
  await p.keyboard.press('Escape');
  await p.locator('[data-act=quit]').click();
  await p.locator('[data-panel=over] [data-act=menu]').click();
  await p.locator('[data-track=sugar]').click();
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('[data-act=preview]').click();
  await p.clock.runFor(11000);
  assert.equal(await p.locator('[data-act=preview]').innerText(), 'Preview');
  await p.locator('[data-act=play]').click();
  await p.clock.runFor(3000);
  await p.locator('.bb[data-phase=play]').waitFor();
  await p.screenshot({ path: out + '/sugar-' + kind + '-' + mobile + '.png' });
  await p.locator('.bb-nav a').click();
  await p.clock.runFor(500);
  await p.locator('.bb').waitFor({ state: 'detached' });
  assert.equal(await p.locator('.bb').count(), 0);
  await p.evaluate(() => (location.hash = '#/beat'));
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.keyboard.up('KeyD');
  await p.keyboard.up('KeyK');
  // Offset calibration and a hold spanning pause must preserve the same song timeline.
  await p.locator('.bb-heading [data-act=settings]').click();
  await p.locator('[data-act=calibrate]').click();
  await p.locator('.bb-calibration').waitFor();
  const calStart = await p.evaluate(() => window.cueStarts.slice(-12)[0]);
  for (let beat = 2; beat < 12; beat++) {
    const delta = await p.evaluate((t) => t - performance.now(), calStart + beat * 500 + 55);
    if (delta > 0) await p.clock.runFor(delta);
    await p.locator('.bb-calibration').dispatchEvent('pointerdown', { timeStamp: calStart + beat * 500 + 55 });
  }
  await p.clock.runFor(900);
  assert.equal(await p.locator('[data-setting=input]').inputValue(), '55');
  await p.locator('[data-panel=settings] [data-act=menu]').click();
  await p.locator('[data-level=groove]').click();
  await p.locator('[data-act=play]').click();
  await p.clock.runFor(2500);
  const h = chartFor('garden', 'groove').notes.find((n) => n.hold);
  const runAt = async (ms) => {
    const d = await p.evaluate((ms) => window.songAnchor.when + ms - window.songAnchor.offset - performance.now(), ms);
    if (d > 0) await p.clock.runFor(d);
  };
  await runAt(h.at + 55);
  await p.keyboard.down(h.lane ? 'KeyK' : 'KeyD');
  await p.clock.runFor(180);
  assert(
    Number((await p.locator('[data-score]').innerText()).replaceAll(',', '')) > 0,
    'hold head judged with calibrated input',
  );
  await p.keyboard.press('Escape');
  await p.keyboard.up(h.lane ? 'KeyK' : 'KeyD');
  await p.locator('[data-act=resume]').click();
  await p.keyboard.down(h.lane ? 'KeyK' : 'KeyD');
  await runAt(h.end + 55);
  await p.keyboard.up(h.lane ? 'KeyK' : 'KeyD');
  await p.clock.runFor(90);
  await p.keyboard.press('Escape');
  await p.locator('[data-act=quit]').click();
  const expected = Math.round(2000000 / chartFor('garden', 'groove').maxWeight);
  assert.equal(Number((await p.locator('[data-total]').innerText()).replaceAll(',', '')), expected);
  assert.equal(await p.locator('[data-stat=perfect]').textContent(), '1');
  if (kind === 'chromium' && mobile) {
    await p.locator('[data-panel=over] [data-act=menu]').click();
    await p.locator('[data-act=play]').click();
    await p.clock.runFor(2500);
    const pair = chartFor('garden', 'groove').notes.find((n, i, a) => i && n.at === a[i - 1].at);
    await runAt(pair.at + 55);
    const area = await p.locator('.bb-field').boundingBox(),
      cdp = await p.context().newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: area.x + area.width * 0.25, y: area.y + area.height * 0.25 },
        { x: area.x + area.width * 0.75, y: area.y + area.height * 0.6 },
      ],
    });
    await p.clock.runFor(30);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.keyboard.press('Escape');
    await p.locator('[data-act=quit]').click();
    assert.equal(await p.locator('[data-stat=perfect]').textContent(), '2');
    assert.equal(await p.evaluate(() => visualViewport.scale), 1);
    await cdp.detach();
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
  console.log(
    kind,
    mobile ? 'mobile' : 'desktop',
    'menus, real audio decoding, remapping, count-in, scoring, pause/resume, song completion, progress, all stages, preview and remount passed.',
  );
} finally {
  await browser.close();
}
