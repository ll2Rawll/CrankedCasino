import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { HS, hoopAt, hoopCourse, hoopReplay } from '../js/games/hoop-course.js';
import { shouldTap } from './hoop-pilot.mjs';
const place = (values = {}) => {
  const g = hoopCourse(1);
  Object.assign(g.state, { phase: 'playing', started: true, x: 72000, y: 445000, vx: 0, vy: 1000 }, values);
  return g;
};
const until = (g, p, limit = 500) => {
  for (let i = 0; i < limit && !p(g.state); i++) g.step();
  assert(p(g.state), 'expected state is reachable');
};

// The tap is accepted at pointer-down, applied once, and immediately reverses descent.
{
  const g = hoopCourse();
  assert(g.tap());
  assert(!g.tap());
  g.step();
  assert(g.state.y < 552000);
  assert(g.state.vx < 0);
  assert.equal(g.state.taps.length, 1);
}
// Far and near taps lose 15% of the horizontal impulse on both sides. Vertical
// position/velocity remain identical throughout the unobstructed arc.
for (const start of [19000, 54000, 90000, 270000]) {
  const versions = [1, 2].map((version) => {
    const g = hoopCourse(1, version);
    Object.assign(g.state, { x: start, y: 285000 });
    g.tap();
    g.step();
    return g;
  });
  const [old, fresh] = versions;
  assert(Math.abs(fresh.state.vx - old.state.vx * 0.85) < 1);
  assert.equal(fresh.state.rim, 27.5);
  for (let i = 0; i < 110; i++) {
    assert.equal(old.state.vy, fresh.state.vy);
    assert.equal(old.state.y, fresh.state.y);
    old.step();
    fresh.step();
  }
}
// A centered downward shot is clean; contact changes the point award.
for (const touched of [false, true]) {
  const g = place({ touched });
  until(g, (s) => s.score > 0);
  assert.equal(g.state.score, touched ? 1 : 2);
  assert.equal(g.state.baskets, 1);
  assert.equal(g.state.hoop.side, 1);
  for (let i = 0; i < 25; i++) g.step();
  assert.equal(g.state.baskets, 1);
}
// Rising through the opening is not a basket.
{
  const g = place({ y: 510000, vy: -2900 });
  for (let i = 0; i < 15; i++) g.step();
  assert.equal(g.state.score, 0);
}
// Rim and board collisions bounce rather than tunnel at maximum fall speed.
{
  const g = place({ x: 43000, y: 463000, vy: 7000 });
  g.step();
  assert(g.state.vy < 0);
  assert(g.state.touched);
  assert.equal(g.state.score, 0);
}
{
  const g = place({ x: 20000, y: 393000, vy: 7000 });
  g.step();
  assert(g.state.vy < 0);
  assert(g.state.y <= 396000);
  g.tap();
  for (let i = 0; i < 90; i++) g.step();
  assert(g.state.x >= 17000, 'no trap behind board');
}
// At zero, input stops; the live shot can restore time and resume control.
{
  const g = place({ time: 1, y: 475000, vy: 2000, armed: true });
  g.step();
  assert.equal(g.state.phase, 'last');
  assert(!g.tap());
  until(g, (s) => s.score > 0);
  assert.equal(g.state.time, HS.BONUS);
  assert.equal(g.state.phase, 'playing');
  assert(g.tap());
}
{
  const g = place({ time: 0, phase: 'last', x: 180000, y: 650000, vy: 5000 });
  until(g, (s) => s.phase === 'over');
  assert.equal(g.state.score, 0);
  assert(!g.tap());
}
{
  const g = hoopCourse();
  g.tap();
  until(g, (s) => s.phase === 'over', 5000);
  assert.equal(g.state.time, 0);
  assert(g.state.ticks < 5000, 'unscored opening does not last forever');
}

// 10,000 approach/collision configurations stay finite and within playable bounds.
for (let i = 0; i < 10000; i++) {
  const g = place({
    x: 17000 + ((i * 7919) % 326000),
    y: 340000 + ((i * 6151) % 210000),
    vx: ((i * 71) % 5000) - 2500,
    vy: ((i * 233) % 9900) - 2900,
  });
  for (let j = 0; j < 20; j++) g.step();
  assert([g.state.x, g.state.y, g.state.vx, g.state.vy].every(Number.isFinite));
  assert(g.state.y <= 673000 && g.state.y >= 62000);
  assert(g.state.x >= 16000 && g.state.x <= 344000);
}
const heights = new Set();
for (let seed = 1; seed <= 1000; seed++)
  for (let i = 0; i < 20; i++) {
    const h = hoopAt(((seed * 2654435761) % 2147483646) + 1, i);
    assert.deepEqual(h, hoopAt(((seed * 2654435761) % 2147483646) + 1, i));
    assert(h.y >= 413 && h.y <= 526);
    assert.equal(h.side, i % 2 ? 1 : -1);
    heights.add(h.y);
  }
assert(heights.size > 100);

const fixtures = [];
for (let i = 0; i < 100; i++) {
  const seed = ((i * 2654435761) % 2147483646) + 1,
    g = hoopCourse(seed, (i % 2) + 1);
  g.tap();
  for (let f = 0; f < 9600 && g.state.phase !== 'over'; f++) {
    if (shouldTap(g.state)) g.tap();
    g.step();
  }
  const { score, baskets, clean, ticks, time, x, y, vx, vy, phase, index } = g.state;
  const expected = { score, baskets, clean, ticks, time, x, y, vx, vy, phase, index };
  const replay = hoopReplay(seed, g.run());
  for (const k of Object.keys(expected)) assert.equal(replay[k], expected[k]);
  assert(score >= 8, `course ${seed} is playable (${score})`);
  fixtures.push({ seed, run: g.run(), expected });
}
for (const run of [
  null,
  {},
  { version: 3, frames: 0, taps: [] },
  { version: 1, frames: 100, taps: [1] },
  { version: 1, frames: 1, taps: [0, 0] },
  { version: 1, frames: 1, taps: [0.5] },
  { version: 1, frames: 1, taps: [-1] },
  { version: 1, frames: 1, taps: [1] },
  { version: 1, frames: 72001, taps: [] },
  { version: 1, frames: 1.2, taps: [] },
])
  assert.equal(hoopReplay(1, run), null);
assert.equal(hoopReplay(1, { version: 1, frames: 1000, taps: [0] }, 0), null, 'cannot outrun server clock');
if (process.env.FIXTURES) writeFileSync(process.env.FIXTURES, JSON.stringify(fixtures));
console.log(
  'Hoop model: 10,000 collision cases, 1,000 seeded courses, 100 full play/replay runs, scoring/last-shot/input validation passed.',
);
