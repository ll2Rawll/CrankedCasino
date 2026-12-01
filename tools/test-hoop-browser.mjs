// NODE_PATH=... CHROMIUM=/usr/bin/chromium BASE=http://localhost:3000/ node tools/test-hoop-browser.mjs
// BROWSER=webkit runs the same touch flows in WebKit. No production wagers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { shouldTap } from './hoop-pilot.mjs';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const browser = await type.launch({
  executablePath: type === chromium ? process.env.CHROMIUM || '/usr/bin/chromium' : undefined,
});
const output = process.env.OUTPUT || '/workspace/scratch/hoop-reference';
mkdirSync(output, { recursive: true });
const base = process.env.BASE || 'http://localhost:3000/';
try {
  const errors = [];
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  p.on('pageerror', (e) => errors.push(e.message));
  // Observe sound sources reaching the shared Web Audio mixer, including mute behavior.
  await p.addInitScript(() => {
    window.courtCues = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration === 9 && args[2] === 0.6) window.courtCues.push(Math.round(args[1] / 0.6));
      return start.apply(this, args);
    };
  });
  await p.clock.install();
  await p.goto(base + '#/hoop');
  await p.locator('.hs[data-phase="title"]').waitFor();
  await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 1000));
  const state = () => p.evaluate(() => window.__ccHoop());
  const tap = () => p.touchscreen.tap(195, 400);
  assert.equal(await p.locator('[data-play]').isEnabled(), true);
  await p.screenshot({ path: output + `/hoop-title-${type.name()}.png` });
  await p.locator('[data-play]').tap();
  assert.equal((await state()).phaseUI, 'ready');
  await tap();
  await p.clock.runFor(34);
  assert((await state()).y < 552000);
  assert.equal((await state()).taps.length, 1);
  await p.waitForFunction(() => window.courtCues.includes(0), {}, { polling: 20 });
  await p.locator('[data-sound]').tap();
  const mutedCount = await p.evaluate(() => window.courtCues.length);
  await tap();
  await p.clock.runFor(34);
  assert.equal(await p.evaluate(() => window.courtCues.length), mutedCount);
  await p.locator('[data-sound]').tap();
  // Real touch taps and browser gestures stay in the game surface.
  const v0 = await p.evaluate(() => ({ scale: visualViewport.scale, y: scrollY }));
  for (let i = 0; i < 6; i++) {
    await tap();
    await p.clock.runFor(34);
  }
  assert.deepEqual(await p.evaluate(() => ({ scale: visualViewport.scale, y: scrollY })), v0);
  await p.locator('[data-pause]').tap();
  const frozen = await state();
  await p.clock.runFor(1000);
  assert.equal((await state()).ticks, frozen.ticks);
  await p.locator('[data-resume]').tap();
  await p.clock.runFor(20);
  for (let i = 0; i < 700 && (await state()).score < 8; i++) {
    const s = await state();
    if (shouldTap(s)) await tap();
    await p.clock.runFor(34);
  }
  const scored = await state();
  assert(scored.score >= 8, `touch pilot reaches eight points: ${scored.score}`);
  assert(scored.clean > 0, 'real touch flow makes clean shots');
  await p.screenshot({ path: output + `/hoop-play-${type.name()}.png` });
  assert.equal(Number(await p.locator('.hs-score b').textContent()), scored.score);
  // Let the actual countdown and last shot expire; result UI must use the model score.
  await p.clock.runFor(26000);
  assert.equal(
    (await state()).phaseUI,
    'over',
    JSON.stringify({ state: await state(), pause: await p.locator('.hs').getAttribute('data-pause-reason') }),
  );
  assert(
    await p.evaluate(() => [0, 12, 13, 14].every((cue) => window.courtCues.includes(cue))),
    'touch, clean swish, last-shot cue and buzzer use the decoded samples',
  );
  const done = await state();
  assert.equal(Number(await p.locator('[data-total]').textContent()), done.score);
  assert(Number(await p.locator('[data-result-best]').textContent()) >= done.score);
  await p.screenshot({ path: output + `/hoop-results-${type.name()}.png` });
  await p.locator('[data-again]').tap();
  assert.equal((await state()).score, 0);
  assert.equal((await state()).time, 2400);
  await p.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal((await state()).phaseUI, 'paused');
  await p.locator('[data-resume]').tap();
  await p.keyboard.press('Space');
  await p.clock.runFor(25);
  assert.equal((await state()).taps.length, 1);
  await p.locator('[data-help]').tap();
  assert.equal((await state()).phaseUI, 'paused');
  await p.getByRole('button', { name: 'Close', exact: true }).click();
  await p.clock.runFor(300);
  await p.clock.resume();
  await p.locator('.hs-nav a').click();
  await p.waitForURL('**/#/');
  await p.locator('.view[data-route="lobby"]').waitFor();
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('hoop-open')), false);
  assert.equal(await p.evaluate(() => typeof window.__ccHoop), 'undefined');
  // Repeated navigation removes the old listener, canvas, and frame loop.
  for (let i = 0; i < 3; i++) {
    await p.goto(base + '#/hoop');
    await p.locator('.hs[data-phase="title"]').waitFor();
    await p.locator('[data-play]').tap();
    await tap();
    await p.clock.runFor(34);
    assert.equal((await state()).taps.length, 1);
    await p.clock.resume();
    await p.locator('.hs-nav a').click();
    await p.waitForURL('**/#/');
    await p.locator('.view[data-route="lobby"]').waitFor();
  }
  // Phone sizes, landscape and desktop keep the entire fixed-aspect playfield visible.
  for (const [w, h] of [
    [320, 568],
    [430, 932],
    [844, 390],
    [1280, 800],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await p.goto(base + '#/hoop');
    await p.locator('.hs[data-phase="title"]').waitFor();
    const box = await p.locator('.hs-stage').boundingBox();
    assert(box.x >= -1 && box.y >= -1 && box.x + box.width <= w + 1 && box.y + box.height <= h + 1);
    assert(Math.abs(box.width / box.height - 360 / 780) < 0.001);
    const play = await p.locator('[data-play]').boundingBox();
    assert(play.y >= 0 && play.y + play.height <= h);
    await p.screenshot({ path: output + `/hoop-${type.name()}-${w}x${h}.png` });
  }
  assert.deepEqual(errors, []);
  console.log(
    `${type.name()}: touch/keyboard, clean baskets, timer/results, pause/help, zoom lock, lifecycle and 5 viewport checks passed.`,
  );
} finally {
  await browser.close();
}
