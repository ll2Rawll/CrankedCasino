// Render the actual shared mixer into an OfflineAudioContext, including rapid inputs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
try {
  const page = await browser.newPage();
  await page.goto((process.env.BASE || 'http://localhost:3000/') + '#/hoop');
  const result = await page.evaluate(async () => {
    const native = new OfflineAudioContext(1, 48000 * 3, 48000);
    let clock = 0;
    const context = new Proxy(native, {
      get(target, key) {
        if (key === 'currentTime') return clock;
        if (key === 'state') return 'running';
        const value = target[key];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    window.AudioContext = class {
      constructor() {
        return context;
      }
    };
    const starts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      starts.push({ offset, duration, time: clock });
      return start.call(this, when || clock, offset, duration);
    };
    const source = [...document.scripts].find((s) => s.src.includes('/js/main.js')).src;
    const tag = new URL(source).search;
    // The page has not received a gesture, so this is its first mixer context.
    const mixer = await import(new URL('./sound.js' + tag, source));
    const { createHoopAudio } = await import(new URL('./games/hoop-audio.js' + tag, source));
    const audio = createHoopAudio();
    await audio.prepare();
    mixer.unlockAudio();
    // Twenty taps per second, interrupted by a swish and a backboard hit.
    for (let i = 0; i < 20; i++) {
      clock = i * 0.05;
      audio.play({ type: 'tap' });
      if (i === 5) audio.play({ type: 'basket', clean: true });
      if (i === 12) audio.play({ type: 'board', force: 1 });
    }
    clock = 1;
    mixer.setSound(false);
    const before = starts.length;
    audio.play({ type: 'rim', force: 1 });
    const muted = starts.length === before;
    clock = 1.2;
    mixer.setSound(true);
    audio.play({ type: 'floor', force: 1 });
    clock = 1.6;
    audio.stop();
    const buffer = await native.startRendering();
    const pcm = buffer.getChannelData(0);
    const peak = Math.max(...pcm.slice(0, 60000).map(Math.abs));
    const rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
    const tail = pcm.slice(48000 * 1.65).reduce((maximum, x) => Math.max(maximum, Math.abs(x)), 0);
    return {
      peak,
      rms,
      tail,
      muted,
      variants: [...new Set(starts.filter((s) => s.offset < 1.5).map((s) => s.offset))],
    };
  });
  assert(result.muted, 'mute suppresses new sample voices');
  assert(result.peak < 0.7 && result.peak > 0.05, 'rapid input mix has audible output and headroom');
  assert(result.rms > 0.005 && result.rms < 0.12, 'effects retain dynamics');
  assert(result.tail < 0.00001, 'stop fades and releases every sound');
  assert.equal(result.variants.length, 3, 'successive taps rotate three recorded contacts');
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
