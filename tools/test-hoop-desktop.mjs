import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const browser = await type.launch({ executablePath: type === chromium ? '/usr/bin/chromium' : undefined });
const base = process.env.BASE || 'http://localhost:3000/';
const output = process.env.OUTPUT || '/workspace/scratch/hoop-desktop';
mkdirSync(output, { recursive: true });
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.install();
  await p.goto(base + '#/hoop');
  await p.locator('.hs[data-phase="title"]').waitFor();
  await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 1000));
  const state = () => p.evaluate(() => window.__ccHoop());
  assert(await p.locator('.hs').evaluate((el) => el.classList.contains('is-desktop')));
  await p.screenshot({ path: output + '/title-' + type.name() + '.png' });
  await p.keyboard.press('Enter');
  assert.equal((await state()).phaseUI, 'ready');
  await p.keyboard.down('Space');
  await p.clock.runFor(34);
  await p.keyboard.down('Space');
  await p.clock.runFor(34);
  assert.equal((await state()).taps.length, 1, 'held keys never auto-shoot');
  await p.keyboard.up('Space');
  const court = await p.locator('.hs-stage').boundingBox();
  await p.mouse.click(court.x + court.width * 0.5, court.y + court.height * 0.6);
  await p.clock.runFor(34);
  assert.equal((await state()).taps.length, 2);
  await p.keyboard.press('KeyP');
  assert.equal((await state()).phaseUI, 'paused');
  const frozen = (await state()).ticks;
  await p.clock.runFor(1000);
  assert.equal((await state()).ticks, frozen);
  await p.keyboard.press('KeyP');
  assert.equal((await state()).phaseUI, 'playing');
  await p.keyboard.press('KeyM');
  assert.equal(await p.locator('[data-sound]').getAttribute('aria-pressed'), 'false');
  await p.keyboard.press('KeyM');
  await p.keyboard.press('KeyR');
  assert.equal((await state()).phaseUI, 'ready');
  assert.equal((await state()).taps.length, 0);
  await p.locator('[data-shoot]').click();
  await p.clock.runFor(34);
  assert.equal((await state()).taps.length, 1);
  assert.equal(await p.evaluate(() => document.activeElement.classList.contains('hs')), true);
  await p.screenshot({ path: output + '/playing-' + type.name() + '.png' });
  for (const [w, h] of [
    [1024, 768],
    [1920, 1080],
    [960, 620],
    [700, 800],
    [1440, 900],
  ]) {
    const version = (await state()).version,
      seed = (await state()).seed;
    await p.setViewportSize({ width: w, height: h });
    await p.clock.runFor(34);
    const box = await p.locator('.hs-stage').boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= w + 1 && box.y + box.height <= h + 1);
    assert(Math.abs(box.width / box.height - 360 / 780) < 0.001);
    assert.equal((await state()).version, version);
    assert.equal((await state()).seed, seed);
    assert.equal(await p.locator('.hs-menu').count(), 1);
    assert.equal(await p.locator('.hs-score').count(), 1);
  }
  await p.keyboard.press('Escape');
  assert.equal((await state()).phaseUI, 'paused');
  await p.keyboard.press('Escape');
  assert.equal((await state()).phaseUI, 'playing');
  if (type === chromium) {
    await p.locator('[data-fullscreen]').click();
    assert(await p.evaluate(() => !!document.fullscreenElement));
    await p.keyboard.press('KeyF');
    assert.equal(await p.evaluate(() => !!document.fullscreenElement), false);
  }
  // Keyboard shortcuts must leave online wager editing to the input.
  await p.keyboard.press('KeyP');
  await p.locator('[data-quit]').click();
  await p.locator('[data-court]').click();
  await p.locator('.hs-modes [data-mode=duel]').click();
  await p.getByRole('spinbutton', { name: 'Bet amount' }).fill('15');
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyM');
  assert.equal((await state()).phaseUI, 'title');
  assert.equal(await p.locator('[data-sound]').getAttribute('aria-pressed'), 'true');
  await p.screenshot({ path: output + '/online-' + type.name() + '.png' });
  assert.deepEqual(errors, []);
  console.log(
    type.name() +
      ': desktop layout, mouse, hold suppression, shortcuts, focus, resize, online input and fullscreen checks passed',
  );
} finally {
  await browser.close();
}
