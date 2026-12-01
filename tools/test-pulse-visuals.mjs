// Actual renderer + actual seeded course: effect lifetime, pause, motion preferences,
// camera/aim mapping, atlas size and representative screenshots. No production hooks.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const kind = process.env.BROWSER || 'chromium';
const browser = await (kind === 'webkit' ? webkit : chromium).launch(
  kind === 'webkit'
    ? {}
    : {
        executablePath: '/usr/bin/chromium',
        args: ['--no-sandbox'],
      },
);
const root = resolve(new URL('..', import.meta.url).pathname),
  out = '/workspace/scratch/pulse-qa';
try {
  await mkdir(out, { recursive: true });
  const p = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('https://pulse.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<style>*{margin:0}canvas{width:390px;height:780px;background:#081725}</style><canvas></canvas>',
      });
    return route.fulfill({ path: join(root, path) });
  });
  await p.clock.install();
  await p.goto('https://pulse.test/');
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 100)));
  const dimensions = await p.evaluate(async () => {
    const { loadPulseArt, pulseRenderer } = await import('/js/games/pulse-renderer.js');
    const { pulseCourse } = await import('/js/games/pulse-course.js');
    const [atlas, arena] = await loadPulseArt(),
      canvas = document.querySelector('canvas');
    const r = pulseRenderer(canvas, atlas, false, arena);
    r.resize();
    r.reset();
    const g = pulseCourse(1);
    window.fx = { r, g, pulseCourse, canvas };
    window.flush = () => {
      for (const e of fx.g.s.events) r.event(e);
      fx.g.s.events.length = 0;
    };
    window.draw = () => r.draw(fx.g.s, performance.now(), 0.5);
    const cell = document.createElement('canvas');
    cell.width = 256;
    cell.height = 320;
    const c = cell.getContext('2d'),
      heights = [];
    for (let i = 0; i < 10; i++) {
      c.clearRect(0, 0, 256, 320);
      c.drawImage(atlas, i * 256, 0, 256, 320, 0, 0, 256, 320);
      const data = c.getImageData(0, 0, 256, 320).data;
      let top = 320,
        bottom = 0;
      for (let y = 0; y < 320; y++)
        for (let x = 0; x < 256; x++) {
          if (data[(y * 256 + x) * 4 + 3] > 32) {
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        }
      heights.push(bottom - top + 1);
    }
    return { width: atlas.width, height: atlas.height, heights };
  });
  assert.equal(dimensions.width, 2560);
  assert.equal(dimensions.height, 320);
  for (const h of dimensions.heights.slice(0, 9)) assert(h >= 221 && h <= 225, 'target size remains 48 world pixels');
  await p.clock.runFor(1000);
  await p.evaluate(() => {
    for (let i = 0; i < 76; i++) fx.g.step();
    flush();
    draw();
  });
  await p.screenshot({ path: `${out}/v2-targets-${kind}.png` });
  const score = await p.evaluate(() => {
    const t = fx.g.s.targets[0],
      g = fx.g;
    g.point(0, t.x - 35, t.y);
    g.point(1, t.x + 35, t.y);
    g.point(2, t.x + 35, t.y);
    fx.r.addTrail(t.x - 35, t.y, true);
    fx.r.addTrail(t.x + 35, t.y);
    flush();
    return g.s.score;
  });
  assert(score > 0);
  await p.clock.runFor(70);
  await p.evaluate(() => draw());
  await p.screenshot({ path: `${out}/v2-split-${kind}.png` });
  const shaken = await p.evaluate(() => {
    const { canvas, r } = fx;
    draw();
    const matrix = new DOMMatrix(getComputedStyle(canvas).transform);
    const x = (matrix.m41 * 360) / canvas.clientWidth,
      y = (matrix.m42 * 720) / canvas.clientHeight;
    const p = r.inputPoint(180 + x, 350 + y);
    return { displacement: Math.hypot(x, y), aim: p };
  });
  assert(shaken.displacement > 0);
  assert(Math.abs(shaken.aim.x - 180) < 1e-4 && Math.abs(shaken.aim.y - 350) < 1e-4);
  // Resize while paused cannot advance/fade the effect timeline.
  await p.evaluate(() => {
    fx.r.setPaused(true);
    draw();
  });
  const paused = await p.locator('canvas').screenshot();
  await p.clock.runFor(2000);
  await p.evaluate(() => {
    fx.r.resize();
    draw();
  });
  assert(paused.equals(await p.locator('canvas').screenshot()), 'all visual effects freeze across a paused resize');
  await p.evaluate(() => fx.r.setPaused(false));
  await p.clock.runFor(1300);
  await p.evaluate(() => {
    fx.r.setReducedMotion(true);
    draw();
  });
  const quiet = await p.locator('canvas').screenshot();
  await p.clock.runFor(1000);
  await p.evaluate(() => draw());
  assert(
    quiet.equals(await p.locator('canvas').screenshot()),
    'reduced motion has no idle flicker, moving dust or camera motion',
  );
  assert.deepEqual(await p.evaluate(() => fx.r.inputPoint(120, 250)), { x: 120, y: 250 });
  // Six-object column: exercise actual combo generation and multiple split directions.
  await p.evaluate(() => {
    fx.r.setReducedMotion(false);
    fx.r.reset();
    fx.g = fx.pulseCourse(1);
    while (fx.g.s.wave < 4) fx.g.step();
    for (let i = 0; i < 62; i++) fx.g.step();
    fx.g.s.events.length = 0;
    const ts = fx.g.s.targets.filter((t) => t.skin !== 9).sort((a, b) => a.y - b.y);
    const x = ts[0].x,
      y = ts[0].y - 30,
      end = ts.at(-1).y + 30;
    fx.g.point(0, x, y);
    fx.g.point(1, x, end);
    fx.g.point(2, x, end);
    fx.r.addTrail(x, y, true);
    fx.r.addTrail(x, end);
    flush();
  });
  await p.clock.runFor(150);
  await p.evaluate(() => draw());
  assert((await p.evaluate(() => fx.g.s.bestCombo)) >= 6);
  await p.screenshot({ path: `${out}/v2-combo-${kind}.png` });
  // Gold target re-crosses feed the real seven-hit Rush transition.
  await p.evaluate(() => {
    fx.r.reset();
    fx.g = fx.pulseCourse(1);
    while (fx.g.s.wave < 9) fx.g.step();
    for (let i = 0; i < 62; i++) fx.g.step();
    fx.g.s.events.length = 0;
    const a = fx.g.s.targets.find((t) => t.skin === 8);
    for (let i = 0; i < 7; i++) {
      fx.g.point(0, a.x - 40, a.y);
      fx.g.point(1, a.x + 40, a.y);
      fx.g.point(2, a.x + 40, a.y);
      flush();
      for (let tick = 0; tick < 3; tick++) fx.g.step();
    }
  });
  await p.clock.runFor(160);
  await p.evaluate(() => draw());
  assert(await p.evaluate(() => fx.g.s.rushUntil > fx.g.s.tick));
  await p.screenshot({ path: `${out}/v2-rush-${kind}.png` });
  await p.evaluate(() => {
    fx.r.reset();
    fx.g = fx.pulseCourse(1);
    for (let i = 0; i < 300; i++) fx.g.step();
    fx.g.s.events.length = 0;
    const a = fx.g.s.targets.find((t) => t.skin === 9);
    fx.g.point(0, a.x - 35, a.y);
    fx.g.point(1, a.x + 35, a.y);
    flush();
  });
  await p.clock.runFor(110);
  await p.evaluate(() => draw());
  assert.equal(await p.evaluate(() => fx.g.s.end), 'bomb');
  await p.screenshot({ path: `${out}/v2-bomb-${kind}.png` });
  assert.deepEqual(errors, []);
  console.log(
    kind,
    'atlas size, cut/combo/Rush/bomb effects, pause+resize stability, reduced motion and shake-compensated input passed.',
  );
} finally {
  await browser.close();
}
