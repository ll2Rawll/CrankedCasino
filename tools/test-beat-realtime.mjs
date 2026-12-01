// Real AudioContext and real rAF, with no virtual clock. Run alone for meaningful frame samples.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
import { chartFor } from '../supabase/functions/beat-score/charts-v2.js';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const desktop = process.env.DESKTOP === '1';
const type = process.env.BROWSER === 'webkit' ? webkit : chromium,
  browser = await type.launch(type === chromium ? { executablePath: '/usr/bin/chromium' } : {});
const root = resolve(new URL('..', import.meta.url).pathname),
  errors = [];
try {
  const p = await browser.newPage({
    viewport: desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    deviceScaleFactor: desktop ? 1 : 2,
    isMobile: !desktop,
    hasTouch: !desktop,
  });
  p.on('pageerror', (e) => errors.push(e.message));
  const scriptBuilds = new Set();
  p.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.endsWith('.js') && u.searchParams.get('v')) scriptBuilds.add(u.searchParams.get('v'));
  });
  await p.route('https://beat-real.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'',supabaseKey:'',ads:{}};",
      });
    if (path === '/js/games/beat-renderer-v2.js' && process.env.PROFILE) {
      let source = await readFile(join(root, path), 'utf8');
      source = source.replace(
        'return { resize, setWorld, reset, event, draw };',
        `return {resize,setWorld,reset,event,draw:(...args)=>{const at=performance.now();${process.env.PROFILE === 'skip' ? '' : 'draw(...args);'}(window.renderTimes||=[]).push(performance.now()-at);}};`,
      );
      return route.fulfill({ contentType: 'text/javascript', body: source });
    }
    return route.fulfill({ path: join(root, path === '/' ? 'index.html' : path) });
  });
  await p.addInitScript(() => {
    localStorage.setItem('cc:seen', 'true');
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this),
        start = node.start.bind(node),
        ctx = this;
      node.start = (when = 0, offset = 0, ...rest) => {
        if (node.buffer?.duration > 20) window.audioRun = { ctx, when, offset };
        return start(when, offset, ...rest);
      };
      return node;
    };
  });
  await p.goto('https://beat-real.test/#/beat');
  if (process.env.DECOR === 'off') await p.addStyleTag({ content: '.bb-aura,.bb-light{display:none!important}' });
  if (process.env.DECOR === 'light-off') await p.addStyleTag({ content: '.bb-light{display:none!important}' });
  if (process.env.DECOR === 'halo-off') await p.addStyleTag({ content: '.bb-aura{display:none!important}' });
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('[data-level=rush]').click();
  await p.locator('[data-act=play]').click();
  const chart = chartFor('garden', 'rush'),
    events = chart.notes
      .filter((n) => n.at <= 20000)
      .flatMap((n) => [
        [n.at, n.lane, 0],
        [n.hold ? n.end : n.at + 35, n.lane, 1],
      ])
      .sort((a, b) => a[0] - b[0] || b[2] - a[2]);
  const measured = await p.evaluate(async (events) => {
    const entered = performance.now();
    while (!window.audioRun) {
      if (performance.now() - entered > 10000)
        throw Error('No song source: ' + document.querySelector('.bb').dataset.phase);
      await new Promise((r) => setTimeout(r, 5));
    }
    const { ctx, when, offset } = window.audioRun,
      samples = [],
      errors = [];
    let idx = 0,
      last = 0;
    const clock = () => {
      const stamp = ctx.getOutputTimestamp?.();
      return (
        ((stamp?.contextTime > 0 &&
        Number.isFinite(stamp.performanceTime) &&
        Math.abs(performance.now() - stamp.performanceTime) < 500
          ? stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000
          : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0)) -
          when +
          offset) *
        1000
      );
    };
    let running = true;
    const draw = (now) => {
      if (last && clock() > 0) samples.push(now - last);
      last = now;
      if (running) requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    await new Promise((resolve) => {
      const tick = () => {
        if (performance.now() - entered > 35000) {
          resolve();
          return;
        }
        const ms = clock();
        while (idx < events.length && events[idx][0] <= ms) {
          const [at, lane, type] = events[idx++];
          errors.push(ms - at);
          window.dispatchEvent(
            new KeyboardEvent(type ? 'keyup' : 'keydown', {
              code: lane ? 'KeyK' : 'KeyD',
              key: lane ? 'k' : 'd',
              bubbles: true,
            }),
          );
        }
        if (ms < 20400) setTimeout(tick, 2);
        else resolve();
      };
      tick();
    });
    running = false;
    samples.sort((a, b) => a - b);
    errors.sort((a, b) => a - b);
    return {
      elapsedWall: performance.now() - entered,
      ambientMotion: document.querySelector('.bb-scenery').dataset.motion,
      drawP95: window.renderTimes?.sort((a, b) => a - b)[Math.floor(window.renderTimes.length * 0.95)],
      contextState: ctx.state,
      contextTime: ctx.currentTime,
      songTime: clock(),
      stamp: ctx.getOutputTimestamp?.(),
      frames: samples.length,
      medianFrame: samples[Math.floor(samples.length / 2)],
      p95Frame: samples[Math.floor(samples.length * 0.95)],
      longFrames: samples.filter((x) => x > 34).length,
      inputP95: errors[Math.floor(errors.length * 0.95)],
      inputMax: errors.at(-1),
      maxFrame: samples.at(-1),
      accuracy: document.querySelector('[data-accuracy]').textContent,
      score: document.querySelector('[data-score]').textContent,
    };
  }, events);
  console.log('native-clock', type.name(), desktop ? 'desktop' : 'mobile', measured);
  if (process.env.PROFILE === 'skip') {
    console.log('Diagnostic without drawing:', measured);
    await browser.close();
    process.exit(0);
  }
  await writeFile(
    '/workspace/scratch/beat-qa/realtime-' + type.name() + (desktop ? '-desktop' : '') + '.json',
    JSON.stringify(measured, null, 2),
  );
  assert(measured.songTime >= 20400, 'Native audio clock advanced through the segment');
  assert.equal(scriptBuilds.size, 1, 'One consistent module build was loaded');
  await p.keyboard.press('Escape');
  await p.locator('[data-act=quit]').click();
  assert.equal(
    await p.locator('[data-stat=perfect]').textContent(),
    String(chart.notes.filter((n) => n.at <= 20000).length),
  );
  assert.equal(await p.locator('[data-stat=great]').textContent(), '0');
  assert.equal(await p.locator('[data-stat=good]').textContent(), '0');
  assert(measured.frames > 900);
  assert(measured.p95Frame < 25);
  assert(measured.inputP95 < 30);
  assert.deepEqual(errors, []);
  console.log(type.name(), measured);
} finally {
  await browser.close();
}
