// Instrument actual frame scheduling and pointer-to-model response. This is a Cloud
// Chromium measurement, not a claim about physical iPhone touch-to-photon latency.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  await p.goto((process.env.BASE || 'http://localhost:3000/') + '#/hoop');
  await p.locator('.hs[data-phase="title"]').waitFor();
  await p.locator('[data-play]').tap();
  const result = await p.evaluate(async () => {
    const frames = [],
      latencies = [],
      long = [];
    let previous = 0,
      stop = false,
      raf;
    const observer = new PerformanceObserver((list) => long.push(...list.getEntries().map((x) => x.duration)));
    observer.observe({ type: 'longtask' });
    const loop = (now) => {
      if (previous) frames.push(now - previous);
      previous = now;
      if (!stop) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const field = document.querySelector('canvas');
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const old = window.__ccHoop().taps.length,
        start = performance.now();
      field.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: 0,
          pointerType: 'touch',
          pointerId: 1,
        }),
      );
      await new Promise((resolve) => {
        let n = 0;
        const probe = () => {
          if (window.__ccHoop().taps.length > old || n++ > 10) resolve();
          else requestAnimationFrame(probe);
        };
        requestAnimationFrame(probe);
      });
      latencies.push(performance.now() - start);
    }
    stop = true;
    cancelAnimationFrame(raf);
    observer.disconnect();
    frames.sort((a, b) => a - b);
    latencies.sort((a, b) => a - b);
    return {
      frames: frames.length,
      frameP95: frames[Math.floor(frames.length * 0.95)],
      frameP99: frames[Math.floor(frames.length * 0.99)],
      inputP95: latencies[Math.floor(latencies.length * 0.95)],
      longTasks: long,
      canvasPixels: field.width * field.height,
    };
  });
  console.log(JSON.stringify(result));
  assert(result.frameP95 < 25, 'steady frame cadence');
  assert(result.inputP95 < 50, 'input responds promptly');
  assert(result.longTasks.length === 0, 'no long tasks during rapid input');
  const cdp = await p.context().newCDPSession(p);
  async function remount() {
    await p.goto((process.env.BASE || 'http://localhost:3000/') + '#/');
    await p.locator('.view[data-route="lobby"]').waitFor();
    await p.goto((process.env.BASE || 'http://localhost:3000/') + '#/hoop');
    await p.locator('.hs[data-phase="title"]').waitFor();
  }
  for (let i = 0; i < 3; i++) await remount();
  await p.waitForLoadState('networkidle');
  await p.waitForTimeout(2000);
  await cdp.send('HeapProfiler.collectGarbage');
  const before = await cdp.send('Memory.getDOMCounters'),
    heapBefore = await cdp.send('Runtime.getHeapUsage');
  for (let i = 0; i < 20; i++) await remount();
  await p.waitForLoadState('networkidle');
  await p.waitForTimeout(2000);
  await cdp.send('HeapProfiler.collectGarbage');
  const after = await cdp.send('Memory.getDOMCounters'),
    heapAfter = await cdp.send('Runtime.getHeapUsage');
  const growth = heapAfter.usedSize - heapBefore.usedSize;
  console.log(JSON.stringify({ remounts: 20, domBefore: before, domAfter: after, heapGrowthBytes: growth }));
  assert(after.nodes - before.nodes < 100, 'no accumulating detached game UI');
  assert(after.jsEventListeners - before.jsEventListeners < 20, 'old game listeners are released');
  assert(growth < 2 * 1024 * 1024, 'heap remains bounded across remounts');
} finally {
  await b.close();
}
