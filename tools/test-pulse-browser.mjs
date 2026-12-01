// Serves the real checkout from a controlled origin. No casino account or wallet traffic.
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { pulseCourse } from '../supabase/functions/pulse-score/rules.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const kind = process.env.BROWSER || 'chromium',
  mobile = process.env.DESKTOP !== '1';
const browser = await (kind === 'webkit' ? webkit : chromium).launch(
  kind === 'webkit' ? {} : { executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] },
);
const root = resolve(new URL('..', import.meta.url).pathname),
  out = process.env.OUTPUT || '/workspace/scratch/pulse-qa';
const mime = {
  '.js': 'application/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
};
try {
  await mkdir(out, { recursive: true });
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1370, height: 860 },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const errors = [],
    missing = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'pulse.test') return route.abort();
    let path = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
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
  await p.addInitScript(() => {
    localStorage.setItem('cc:seen', 'true');
    const orig = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (a) => (a instanceof Uint32Array && a.length === 1 ? ((a[0] = 0), a) : orig(a));
  });
  await p.clock.install();
  await p.goto('https://pulse.test/#/pulse');
  await p.locator('.pc[data-phase=title]').waitFor();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1000)));
  await p.screenshot({ path: out + '/title-' + kind + '-' + mobile + '.png' });
  await p.locator('[data-act=help]').click();
  await p.locator('.pc-help').waitFor();
  await p.clock.runFor(450);
  await p.locator('.pc-help [data-act=menu]').click();
  await p.clock.runFor(450);
  await p.locator('[data-act=play]').click();
  await p.clock.runFor(1000);
  const area = await p.locator('.pc canvas').boundingBox(),
    pt = (x, y) => [area.x + (x / 360) * area.width, area.y + (y / 720) * area.height];
  const ref = pulseCourse(1);
  for (let t = 0; t < 61; t++) ref.step();
  const a = ref.s.targets[0];
  async function stroke(x1, y1, x2, y2) {
    const [x, y] = pt(x1, y1),
      [ex, ey] = pt(x2, y2);
    if (mobile && kind === 'chromium') {
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ex, y: ey }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(ex, ey);
      await p.mouse.up();
    }
  }
  if (mobile && kind === 'chromium') {
    const cdp = await p.context().newCDPSession(p);
    const [x, y] = pt(22, 250),
      [bx, by] = pt(315, 560);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x, y, id: 1 },
        { x: bx, y: by, id: 2 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await cdp.detach();
    assert.equal(await p.locator('[data-score]').textContent(), '0');
  }
  await stroke(a.x - 44, a.y, a.x + 42, a.y);
  assert(Number(await p.locator('[data-score]').textContent()) > 0, 'real swipe scores');
  await p.clock.runFor(40);
  await p.screenshot({ path: out + '/cut-' + kind + '-' + mobile + '.png' });
  await p.locator('[data-act=pause]').click();
  const clock = await p.locator('[data-clock]').textContent();
  await p.clock.runFor(2000);
  assert.equal(await p.locator('[data-clock]').textContent(), clock);
  if (!mobile) {
    await p.setViewportSize({ width: 1040, height: 770 });
    await p.clock.runFor(34);
    assert.equal(await p.locator('[data-clock]').textContent(), clock);
    await p.setViewportSize({ width: 1370, height: 860 });
    await p.clock.runFor(34);
  }
  await p.locator('[data-act=resume]').click();
  await p.clock.runFor(48000);
  await p.locator('.pc-result').waitFor();
  assert(Number(await p.locator('[data-total]').textContent()) > 0);
  assert.equal(await p.locator('[data-total]').textContent(), await p.locator('[data-score]').textContent());
  await p.locator('[data-act=again]').click();
  assert.equal(await p.locator('[data-score]').textContent(), '0');
  await p.clock.runFor(4450);
  const guard = pulseCourse(1);
  for (let i = 0; i < 267; i++) guard.step();
  const b = guard.s.targets.find((t) => t.skin === 9);
  assert(b);
  await stroke(b.x - 30, b.y, b.x + 30, b.y);
  await p.clock.runFor(850);
  assert.equal(await p.locator('[data-reason]').textContent(), 'Bomb hit');
  assert.deepEqual(await p.evaluate(() => [scrollY, visualViewport.scale]), [0, 1]);
  await p.locator('.pc-nav a').click();
  await p.locator('a.gcard[href="#/pulse"]').waitFor();
  assert(!(await p.locator('html').getAttribute('class'))?.includes('pulse-open'));
  await p.locator('a.gcard[href="#/pulse"]').evaluate((e) => e.click());
  await p.locator('.pc[data-phase=title]').waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(
    missing.filter((x) => x !== 'favicon.ico'),
    [],
  );
  console.log(
    kind,
    mobile ? 'mobile' : 'desktop',
    'passed full menu, input, scoring, pause, clock end, bomb end, restart, lobby and remount',
  );
} finally {
  await browser.close();
}
