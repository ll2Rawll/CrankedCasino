import assert from 'node:assert/strict';
import { pulseCourse, replayPulse, MAX_TICKS, W, H } from '../supabase/functions/pulse-score/rules.js';
function advance(g, n) {
  for (let i = 0; i < n && !g.s.end; i++) {
    g.step();
    g.s.events.length = 0;
  }
}
function stroke(g, x1, y1, x2, y2) {
  g.point(0, x1, y1);
  g.point(1, x2, y2);
  g.point(2, x2, y2);
}
for (const seed of [1, 2, 17, 199, 510443, 2147483645]) {
  const g = pulseCourse(seed);
  advance(g, 2702);
  assert.equal(g.s.end, 'clock');
  assert.equal(g.s.tick, 2700);
  assert.equal(replayPulse(seed, g.run()), 0);
  const h = pulseCourse(seed);
  advance(h, 72);
  const a = h.s.targets[0],
    x = Math.round(a.x),
    y = Math.round(a.y);
  stroke(h, x - 29, y, x + 29, y);
  assert.equal(h.s.perfect, 1);
  assert.equal(h.s.time, 2700 - 72 + 30);
  assert.equal(h.s.hits, 1);
  h.end('quit');
  assert.equal(replayPulse(seed, h.run()), h.s.score);
  assert.equal(replayPulse(seed, { ...h.run(), reason: 'bomb' }), null);
  const f = pulseCourse(seed);
  let seen = new Set();
  for (let i = 0; i < 4000 && !f.s.end; i++) {
    f.step();
    const star = f.s.targets.find((a) => a.skin === 8 && a.y < 610);
    if (star && i % 5 === 0) {
      const x = Math.round(star.x),
        y = Math.round(star.y);
      stroke(f, x - 28, y, x + 28, y);
    } else if (!star && f.s.targets.length === 6 && f.s.targets.every((a) => a.skin !== 9) && i % 30 === 0) {
      const row = f.s.targets.filter((a) => a.y > 40 && a.y < 640).sort((a, b) => a.x - b.x);
      if (row.length > 2) {
        const left = row[0];
        f.point(0, Math.round(left.x - 18), Math.round(left.y));
        for (const a of row) f.point(1, Math.round(a.x), Math.round(a.y));
        f.point(2, 0, 0);
      }
    }
    for (const e of f.s.events) seen.add(e.kind);
    f.s.events.length = 0;
  }
  assert(seen.has('rush'));
  assert(seen.has('treasure'));
  assert(seen.has('combo'));
  if (!f.s.end) f.end('quit');
  assert.equal(replayPulse(seed, f.run()), f.s.score);
}
function testTarget(id, skin, x) {
  return { id, skin, x, y: 300, angle: 0, spin: 0, born: 0, hits: 0, holdAt: -1, mark: 0, inside: false };
}
const g = pulseCourse(1);
g.s.targets.push(testTarget(1, 4, 80), testTarget(2, 9, 155), testTarget(3, 1, 245));
stroke(g, 10, 300, 300, 300);
assert.equal(g.s.end, 'bomb');
assert.equal(g.s.hits, 1);
assert(g.s.targets.some((a) => a.id === 3));
const h = pulseCourse(1);
h.s.targets.push(testTarget(1, 0, 180));
stroke(h, 10, 300, 60, 300);
stroke(h, 260, 300, 290, 300);
assert.equal(h.s.hits, 0);
assert.equal(replayPulse(1, { ticks: 999999, points: [], version: 1, reason: 'clock' }), null);
assert.equal(replayPulse(1, { ticks: 2000, points: [], version: 1, reason: 'quit' }, 20), null);
for (const point of [
  [0, 1, 20, 20],
  [0, 0, -1, 10],
  [0, 0, 20, H + 1],
  [0, 0, W + 1, 10],
  [2, 0, 20, 20],
  [0, 0, 0.5, 1],
]) {
  assert.equal(replayPulse(1, { version: 1, ticks: 1, points: [point], reason: 'quit' }), null);
}
console.log(
  'Pulse Cut seed, scoring, Rush, Treasure, timer, combo, bomb ordering, input boundaries and replay checks passed.',
);
