// Validate the actual codec used on each deployment with the target browser decoder.
// BROWSER=webkit uses the configured Playwright WebKit installation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const { chromium, webkit } = createRequire(import.meta.url)('playwright-core');
const type = process.env.BROWSER === 'webkit' ? webkit : chromium;
const root = resolve(new URL('../assets/beat/', import.meta.url).pathname);
const manifest = JSON.parse(await readFile(resolve(root, 'tracks-v2.json'), 'utf8'));
const browser = await type.launch(
  type === chromium ? { executablePath: process.env.CHROMIUM || '/usr/bin/chromium' } : {},
);
try {
  const p = await browser.newPage();
  await p.route('https://beat-audio.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: 'Audio decoder validation' });
    const contentType = path.endsWith('.flac') ? 'audio/flac' : 'audio/ogg';
    return route.fulfill({ body: await readFile(resolve(root, '.' + path)), contentType });
  });
  await p.goto('https://beat-audio.test/');
  assert.equal(manifest.length, 3);
  for (const song of manifest) {
    const file = resolve(root, song.file.split('?')[0]);
    const compressed = (await stat(file)).size;
    assert(compressed <= 3_000_000);
    assert.equal(song.accents[0][0], 0);
    assert(song.accents.every(([t]) => t >= 0 && t < song.bars * 4));
    const pcm = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      resolve(root, song.fallback.split('?')[0]),
      '-t',
      '0.25',
      '-af',
      'pan=mono|c0=c0',
      '-f',
      's16le',
      'pipe:1',
    ]);
    const reference = Array.from(new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2));
    for (const asset of [song.file, song.fallback]) {
      const measured = await p.evaluate(
        async ({ asset, reference }) => {
          const decoder = new OfflineAudioContext(1, 1, 48000);
          const buffer = await decoder.decodeAudioData(await (await fetch('/' + asset)).arrayBuffer());
          const first = buffer.getChannelData(0);
          // Compare a short, spectrally rich piece of the FFmpeg reference against
          // this browser's decoded downbeat, searching past an AAC priming packet.
          let best = -1,
            lag = 0;
          for (let shift = -1800; shift <= 1800; shift++) {
            let a2 = 0,
              b2 = 0,
              ab = 0;
            for (let i = 1900; i < 4900; i += 4) {
              const a = first[i + shift],
                b = reference[i] / 32768;
              a2 += a * a;
              b2 += b * b;
              ab += a * b;
            }
            const r = ab / Math.sqrt(a2 * b2 || 1);
            if (r > best) {
              best = r;
              lag = shift;
            }
          }
          return {
            rate: buffer.sampleRate,
            channels: buffer.numberOfChannels,
            duration: buffer.duration,
            lag,
            correlation: best,
            sizeMiB: Number(((4 * buffer.length * buffer.numberOfChannels) / 1024 ** 2).toFixed(2)),
          };
        },
        { asset, reference },
      );
      console.log(type.name(), asset, compressed, measured);
      assert.equal(measured.channels, 2);
      assert.equal(measured.rate, 48000);
      assert.equal(Math.round(measured.duration * song.sampleRate), song.sampleFrames);
      assert(measured.correlation > 0.9);
      // Lossy Opus can change the best waveform correlation by a few samples;
      // require <0.17 ms alignment, and exact lossless timing, rather than phase identity.
      assert(
        Math.abs(measured.lag) <= (asset.includes('.opus') ? 8 : 2),
        'decoded downbeat stays on the canonical grid',
      );
    }
  }
  const map = JSON.parse(await readFile(resolve(root, 'cue-map-v2.json'), 'utf8'));
  const decoded = await p.evaluate(async () => {
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const b = await ctx.decodeAudioData(await (await fetch('/sfx-v2.flac')).arrayBuffer());
    return Array.from(b.getChannelData(0), (x) => Math.round(x * 30000));
  });
  for (const [name, variants] of Object.entries(map)) {
    if (name.endsWith('-hit')) assert.equal(variants.length, 3);
    for (const [start, duration] of variants) {
      const lo = Math.round(start * 48000),
        hi = lo + Math.round(duration * 48000);
      assert(lo >= 0 && hi <= decoded.length && hi > lo);
      const chunk = decoded.slice(lo, hi);
      assert(chunk.some((x) => Math.abs(x) > 1000));
      if (name.endsWith('-hold')) assert(Math.abs(chunk.at(-1) - chunk[0]) < 3200);
    }
  }
} finally {
  await browser.close();
}
