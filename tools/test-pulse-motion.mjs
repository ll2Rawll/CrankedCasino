// Presentation follows the next physics pose without changing any replay input/state.
import assert from 'node:assert/strict';
import { pulsePose, outCubic, outBack, spring, bladeWidth } from '../js/games/pulse-motion.js';
import { pulseCourse } from '../supabase/functions/pulse-score/rules.js';
let poses = 0;
for (const seed of [1, 42, 891, 2147483645]) {
  const g = pulseCourse(seed);
  for (let tick = 0; tick < 1700; tick++) {
    const before = JSON.stringify(g.s);
    const predicted = g.s.targets.filter((a) => a.born <= g.s.tick).map((a) => [a.id, pulsePose(a, g.s.tick, 1)]);
    assert.equal(JSON.stringify(g.s), before, 'render evaluation never mutates the authoritative state');
    g.step();
    for (const [id, p] of predicted) {
      const a = g.s.targets.find((a) => a.id === id);
      if (!a) continue;
      for (const axis of ['x', 'y', 'angle'])
        assert(Math.abs(p[axis] - a[axis]) < 1e-8, `next-tick continuity: ${axis}`);
      poses++;
    }
  }
}
const held = { x: 180, y: 340, angle: 0.1, holdAt: 10 };
assert.deepEqual(pulsePose(held, 42, 0.5), { x: 180, y: 340, angle: 0.10250000000000001 });
assert.deepEqual(pulsePose(held, 42, NaN), { x: 180, y: 340, angle: 0.1 });
assert.equal(outCubic(0), 0);
assert.equal(outCubic(1), 1);
assert(Math.abs(outBack(0)) < 1e-12);
assert.equal(outBack(1), 1);
console.log(
  `${poses} render poses match the next simulation tick; held targets, easing and immutable replay state passed.`,
);

assert.equal(spring(0), 0);
assert.equal(spring(1), 1);
assert.equal(spring(-2), 0);
assert.equal(spring(4), 1);
assert(spring(0.3) > 1 && spring(0.6) < 1, 'damped spring overshoots and settles');
assert(bladeWidth(2, 0) > bladeWidth(0.2, 0), 'fast strokes have stronger cores');
assert.equal(bladeWidth(2, 1), 0, 'afterimages taper to zero');
assert.equal(bladeWidth(200, 0), bladeWidth(2.8, 0), 'swipe width stays bounded');
