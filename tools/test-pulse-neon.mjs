// Exercise the shipped material pipeline and effects with real course events.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const kind = process.env.BROWSER || 'chromium';
const browser = await (kind === 'webkit' ? webkit : chromium).launch(
  kind === 'webkit' ? {} : { executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] },
);
const root = resolve(new URL('..', import.meta.url).pathname);
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://pulse.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<style>*{margin:0}canvas{display:block;width:390px;height:780px;background:#070c18}</style><canvas></canvas>',
      });
    return route.fulfill({ path: join(root, path) });
  });
  await page.clock.install();
  await page.goto('https://pulse.test/');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 100)));
  const materials = await page.evaluate(async () => {
    const { pulseRenderer, loadPulseArt } = await import('/js/games/pulse-renderer.js');
    const { pulseCourse } = await import('/js/games/pulse-course.js');
    const { pulseMaterials, cutInterior, DEVICE_W, DEVICE_H } = await import('/js/games/pulse-materials.js');
    const [atlas, arena] = await loadPulseArt();
    const canvas = document.querySelector('canvas'),
      renderer = pulseRenderer(canvas, atlas, false, arena);
    renderer.resize();
    renderer.reset();
    const g = pulseCourse(1);
    while (g.s.wave < 4) g.step();
    for (let i = 0; i < 62; i++) g.step();
    g.s.events.length = 0;
    const targets = g.s.targets.filter((t) => t.skin !== 9).sort((a, b) => a.y - b.y);
    const x = targets[0].x,
      y = targets[0].y - 30,
      end = targets.at(-1).y + 30;
    g.point(0, x, y);
    g.point(1, x, end);
    g.point(2, x, end);
    const state = JSON.stringify(g.s);
    for (const event of g.s.events) renderer.event(event);
    renderer.addTrail(x, y, true);
    renderer.addTrail(x, end);
    const m = pulseMaterials(atlas),
      tile = document.createElement('canvas');
    tile.width = 256;
    tile.height = 320;
    const c = tile.getContext('2d');
    const snap = (skin, time) => {
      c.setTransform(4, 0, 0, 4, 128, 160);
      c.clearRect(-32, -40, 64, 80);
      m.screen(c, skin, time);
      return tile.toDataURL();
    };
    const animated = [0, 4, 8].map((skin) => snap(skin, 0) !== snap(skin, 384));
    window.neon = {
      renderer,
      g,
      canvas,
      atlas,
      m,
      cutInterior,
      DEVICE_W,
      DEVICE_H,
      pulseCourse,
      events: [...g.s.events],
    };
    window.draw = () => renderer.draw(g.s, performance.now(), 0.5);
    return { animated, immutable: state === JSON.stringify(g.s), combo: g.s.bestCombo };
  });
  assert.deepEqual(materials.animated, [true, true, true], 'Pulse, Pulse X and gold displays animate');
  assert(materials.immutable && materials.combo >= 6, 'render events cannot change score/replay state');
  await page.clock.runFor(280);
  await page.evaluate(() => draw());
  assert.equal(await page.locator('canvas').getAttribute('data-pulse'), 'true');
  await page.screenshot({ path: `/workspace/scratch/pulse-qa/neon-vapor-${kind}.png` });
  await page.evaluate(() => {
    neon.renderer.setPaused(true);
    draw();
  });
  const paused = await page.locator('canvas').screenshot();
  await page.clock.runFor(6000);
  await page.evaluate(() => {
    neon.renderer.resize();
    draw();
  });
  assert(
    paused.equals(await page.locator('canvas').screenshot()),
    'Pulse Mode, LEDs and vapor freeze on pause and resize',
  );
  await page.evaluate(() => neon.renderer.setPaused(false));
  await page.clock.runFor(4600);
  await page.evaluate(() => draw());
  assert.equal(
    await page.locator('canvas').getAttribute('data-pulse'),
    'false',
    'overdrive expires after 4.8 active seconds',
  );
  const bounded = await page.evaluate(() => {
    const { renderer, events, g } = neon;
    renderer.reset();
    const create = document.createElement.bind(document);
    let allocated = 0;
    document.createElement = function (tag, ...args) {
      if (tag === 'canvas') allocated++;
      return create(tag, ...args);
    };
    try {
      const cut = events.find((e) => e.kind === 'slice');
      for (let i = 0; i < 40; i++) renderer.event(cut);
      const warmed = allocated;
      for (let i = 0; i < 200; i++) renderer.event(cut);
      renderer.draw(g.s, performance.now() + 100);
      return { warmed, subsequent: allocated - warmed };
    } finally {
      document.createElement = create;
    }
  });
  assert(bounded.warmed <= 40 && bounded.subsequent === 0, 'fragment canvases are pooled under repeated burst input');
  await page.evaluate(() => {
    neon.renderer.reset();
    neon.g.s.targets.length = 0;
    neon.renderer.setReducedMotion(true);
    draw();
  });
  assert.equal(await page.locator('canvas').getAttribute('data-pulse'), 'false', 'restart clears the overdrive');
  // Close-up contact sheet uses the same material functions as gameplay, for inspection.
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.evaluate(() => {
    const { canvas, atlas, m, cutInterior, DEVICE_W: w, DEVICE_H: h } = neon;
    canvas.style.width = '1200px';
    canvas.style.height = '780px';
    canvas.style.transform = 'none';
    canvas.width = 2400;
    canvas.height = 1560;
    const c = canvas.getContext('2d');
    c.scale(2, 2);
    c.fillStyle = '#080e20';
    c.fillRect(0, 0, 1200, 780);
    c.fillStyle = '#d0fff5';
    c.font = 'bold 22px system-ui';
    c.fillText('PULSE CUT / MATERIAL STUDY', 36, 44);
    const device = (skin, time) => {
      c.drawImage(atlas, skin * 256, 0, 256, 320, -w / 2, -h / 2, w, h);
      m.screen(c, skin, time);
      m.sheen(c, skin, -0.35);
    };
    for (let i = 0; i < 6; i++) {
      const skin = [0, 2, 4, 5, 6, 8][i],
        x = 100 + i * 200;
      c.save();
      c.translate(x, 223);
      c.scale(3.2, 3.2);
      c.rotate(-0.1);
      device(skin, 320);
      c.restore();
      for (const sign of [-1, 1]) {
        c.save();
        c.translate(x, 530 + sign * 30);
        c.scale(3.2, 3.2);
        c.rotate(sign * 0.12);
        const p = { skin, lx: 0, ly: 1, nx: 0.3, ny: 0.954, sign };
        c.save();
        c.translate(p.lx, p.ly);
        c.rotate(Math.atan2(p.ny, p.nx));
        c.beginPath();
        c.rect(sign < 0 ? -100 : 0, -100, 100, 200);
        c.clip();
        c.rotate(-Math.atan2(p.ny, p.nx));
        c.translate(-p.lx, -p.ly);
        device(skin, 320);
        c.restore();
        cutInterior(c, p);
        c.restore();
      }
    }
    c.fillStyle = '#98afca';
    c.font = '14px system-ui';
    c.fillText('Anodized finish / curved LED glass / split mesh coils + cotton + cells', 36, 747);
  });
  await page.screenshot({ path: `/workspace/scratch/pulse-qa/neon-materials-${kind}.png` });
  assert.deepEqual(errors, []);
  console.log(
    `${kind}: animated LEDs, real combo overdrive, pause/expiry/reset, immutable replay and bounded fragment pooling passed.`,
  );
} finally {
  await browser.close();
}
