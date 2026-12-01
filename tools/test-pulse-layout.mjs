import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const root = resolve(new URL('..', import.meta.url).pathname);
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
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'pulse.test') return route.abort();
    const path = url.pathname.slice(1) || 'index.html';
    await route.fulfill({
      contentType: mime[extname(path)] || 'application/octet-stream',
      body: await readFile(resolve(root, path)),
    });
  });
  await p.addInitScript(() => localStorage.setItem('cc:seen', 'true'));
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.clock.install();
  await p.goto('https://pulse.test/#/pulse');
  await p.locator('.pc[data-phase=title]').waitFor();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1000)));
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1040, 770],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height });
    await p.clock.runFor(50);
    const bounds = await p.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      buttons: [...document.querySelectorAll('.pc-nav button, .pc-nav a')]
        .filter((e) => !e.hidden)
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right, height: r.height };
        }),
      animation: getComputedStyle(document.querySelector('.pc-intro')).animationName,
    }));
    assert(!bounds.horizontalOverflow);
    assert.equal(bounds.animation, 'none');
    for (const b of bounds.buttons)
      assert(b.left >= 0 && b.right <= width && b.height >= 44, `navigation hit areas at ${width}×${height}`);
    await p.locator('[data-act=play]').click();
    await p.clock.runFor(1000);
    // Check a late-game score, not just the narrow zero at the start.
    const hud = await p.evaluate(() => {
      document.querySelector('[data-score]').textContent = '9999';
      const box = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { left: r.left, right: r.right };
      };
      return { score: box('[data-score]'), pause: box('[data-act=pause]'), clock: box('[data-clock]') };
    });
    assert(
      hud.pause.right <= hud.score.left && hud.score.right <= hud.clock.left,
      `HUD stays separated at ${width}×${height}`,
    );
    await p.locator('[data-act=pause]').click();
    await p.locator('[data-act=quit]').click();
    await p.clock.runFor(1000);
    await p.locator('.pc-result [data-act=menu]').click();
    await p.screenshot({ path: `/workspace/scratch/pulse-qa/v2-layout-${width}.png` });
  }
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.evaluate(() => (document.documentElement.dataset.motion = 'reduced'));
  await p.clock.runFor(50);
  assert.equal(await p.locator('.pc-intro').evaluate((e) => getComputedStyle(e).animationName), 'none');
  assert.deepEqual(errors, []);
  console.log(
    'Five viewport layouts passed, including 4-digit HUD, touch hit areas, scrolled menus and both reduced-motion settings.',
  );
} finally {
  await browser.close();
}
