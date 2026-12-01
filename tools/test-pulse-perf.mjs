// Exercise the real renderer at 2x resolution with repeated Rush waves, simultaneous
// splits and a dense swipe trail. The wall-clock sample includes browser scheduling.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const root = resolve(new URL('..', import.meta.url).pathname);
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await p.route('https://pulse.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<style>*{margin:0}canvas{width:390px;height:780px}</style><canvas></canvas>',
      });
    return route.fulfill({ path: join(root, path) });
  });
  await p.goto('https://pulse.test/');
  const stats = await p.evaluate(async () => {
    const { pulseRenderer, loadPulseArt } = await import('/js/games/pulse-renderer.js');
    const { pulseCourse } = await import('/js/games/pulse-course.js');
    const [atlas] = await loadPulseArt(),
      r = pulseRenderer(document.querySelector('canvas'), atlas, false);
    r.resize();
    const g = pulseCourse(891);
    g.s.rushUntil = 60000;
    const gaps = [],
      cost = [];
    let last = 0,
      frames = 0,
      splits = 0;
    return await new Promise((resolve) => {
      function frame(now) {
        const start = performance.now();
        g.step();
        for (const t of [...g.s.targets]) {
          if (t.y < 460 && t.y > 0) {
            const x = Math.round(t.x),
              y = Math.round(t.y);
            g.point(0, x - 26, y);
            g.point(1, x + 26, y);
            g.point(2, x + 26, y);
            splits++;
          }
        }
        for (const e of g.s.events) r.event(e);
        g.s.events.length = 0;
        r.addTrail(180 + 140 * Math.sin(frames / 6), 375 + 80 * Math.cos(frames / 15));
        r.draw(g.s, now);
        if (frames > 30) {
          gaps.push(now - last);
          cost.push(performance.now() - start);
        }
        last = now;
        if (++frames < 240) {
          requestAnimationFrame(frame);
          return;
        }
        const percentile = (values, p) => values.slice().sort((a, b) => a - b)[Math.floor(values.length * p)];
        resolve({
          frames,
          splits,
          medianFrameMs: percentile(gaps, 0.5),
          p95FrameMs: percentile(gaps, 0.95),
          p95DrawMs: percentile(cost, 0.95),
        });
      }
      requestAnimationFrame(frame);
    });
  });
  assert(stats.splits >= 12);
  assert(stats.p95DrawMs < 12, JSON.stringify(stats));
  console.log(stats);
} finally {
  await browser.close();
}
