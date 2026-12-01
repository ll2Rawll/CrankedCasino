// Exercise the actual decoders and mixer without playing a wager or reaching a server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const root = resolve(new URL('..', import.meta.url).pathname);
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const browser = await type.launch(
  type === chromium ? { executablePath: process.env.CHROMIUM || '/usr/bin/chromium' } : {},
);
try {
  const page = await browser.newPage();
  await page.route('https://audio.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<button>Listen</button>' });
    const contentType = path.endsWith('.js')
      ? 'text/javascript'
      : path.endsWith('.json')
        ? 'application/json'
        : 'audio/flac';
    return route.fulfill({ body: await readFile(resolve(root, '.' + path)), contentType });
  });
  await page.goto('https://audio.test/');
  // Import sound via the same URL as the implementation, including a stamped build tag.
  const bank = await page.evaluate(async () => {
    const actual = await fetch('/js/games/pulse-audio.js').then((r) => r.text());
    const match = actual.match(/from '(\.\.\/sound\.js[^']*)'/);
    window.shared = await import(new URL(match[1], new URL('/js/games/pulse-audio.js', location.href)));
    window.audio = (await import('/js/games/pulse-audio.js')).createPulseAudio();
    const start = AudioBufferSourceNode.prototype.start;
    window.starts = [];
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.starts.push({ offset: args[1], duration: args[2], bufferLength: this.buffer?.length, loop: this.loop });
      return start.apply(this, args);
    };
    document.querySelector('button').onclick = () => shared.unlockAudio();
    return await audio.prepare();
  });
  assert(bank, 'both real 48 kHz banks decode');
  await page.locator('button').click();
  const result = await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 3; i++) {
      audio.play('pulse');
      await pause(20);
    }
    const distinct = new Set(starts.map((s) => s.offset)).size;
    await pause(24);
    const beforeBurst = starts.length;
    for (let i = 0; i < 60; i++) {
      audio.play('pulse');
      audio.play('x');
      audio.play('perfect');
    }
    const burstCost = starts.length - beforeBurst;
    await pause(110);
    for (const name of ['swipe', 'gold', 'combo', 'rush', 'bomb', 'record']) audio.play(name);
    await pause(520);
    for (const name of ['treasure', 'result', 'x']) audio.play(name);
    const expectedNames = await fetch('/assets/pulse/cue-map.json').then((r) => r.json());
    const missing = Object.entries(expectedNames)
      .filter(([, slots]) => !slots.some(([offset]) => starts.some((s) => s.offset === offset)))
      .map(([name]) => name);
    const allSlicesInside = starts.every(
      (s) => s.offset >= 0 && s.offset + s.duration <= s.bufferLength / 48000 + 0.000002,
    );
    shared.setSound(false);
    const beforeMute = starts.length;
    audio.play('pulse');
    const muted = starts.length === beforeMute;
    audio.music(true, false);
    audio.music(true, true);
    audio.music(true, true);
    const musicWhileMuted = starts.filter((s) => s.loop).length;
    audio.music(false, false);
    audio.music(true, false);
    audio.stop();
    shared.setSound(true);
    audio.dispose();
    const ended = starts.length;
    audio.music(true, true);
    audio.play('pulse');
    return {
      distinct,
      burstCost,
      missing,
      allSlicesInside,
      muted,
      musicWhileMuted,
      afterDispose: starts.length - ended,
    };
  });
  assert.equal(result.distinct, 3);
  assert(result.burstCost <= 2 && result.burstCost >= 1);
  assert.deepEqual(result.missing, []);
  assert(result.allSlicesInside);
  assert(result.muted);
  assert.equal(result.musicWhileMuted, 1);
  assert.equal(result.afterDispose, 0);
  // Disconnect just the independent music track during preparation. Effects
  // remain playable and retrying after reconnecting restores the locked stems.
  await page.route('**/music.flac*', (route) => route.fulfill({ status: 503, body: 'offline' }));
  const partial = await page.evaluate(async () => {
    const module = await import('/js/games/pulse-audio.js?network-test');
    window.partialAudio = module.createPulseAudio();
    const ready = await partialAudio.prepare();
    const before = starts.length;
    partialAudio.play('pulse');
    return { ready, audible: starts.length === before + 1 };
  });
  assert.deepEqual(partial, { ready: false, audible: true });
  await page.unroute('**/music.flac*');
  assert.equal(
    await page.evaluate(async () => {
      const ready = await partialAudio.prepare();
      partialAudio.dispose();
      return ready;
    }),
    true,
  );
  console.log(type.name(), result, 'partial load and retry passed');
} finally {
  await browser.close();
}
