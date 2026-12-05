import assert from "node:assert/strict";
import {
  chaosCourse,
  replayChaos,
  FLOOR,
  MUZZLE,
  GRAVITY,
} from "../supabase/functions/chaos-score/rules.js";
import { readFile } from "node:fs/promises";
const golden = JSON.parse(
  await readFile(new URL("./fixtures/chaos-v1-golden.json", import.meta.url)),
);
for (const [seed, ticks, score] of golden) {
  const g = chaosCourse(seed, 1);
  while (!g.s.end) {
    if (g.s.tick % 37 === 0) g.move(38 + ((g.s.tick * 17 + seed * 71) % 285));
    g.step();
  }
  assert.deepEqual([g.s.tick, g.s.score], [ticks, score]);
  assert.equal(replayChaos(seed, g.run(), 1), g.s.score);
  assert.equal(replayChaos(seed, g.run(), 2), null);
}
function isolated(version, y = 100) {
  const g = chaosCourse(1, version);
  g.s.targets = [
    {
      id: 0,
      root: 0,
      node: 1,
      tier: 0,
      r: 23,
      x: 70,
      y,
      px: 70,
      py: y,
      vx: 0,
      vy: 0,
      hp: 999,
      maxHP: 999,
      skin: 0,
      spin: 0,
      angle: 0,
      entered: true,
      frozenUntil: 0,
      dead: false,
    },
  ];
  return g;
}
const old = isolated(1),
  gentle = isolated(2);
for (let i = 0; i < 60; i++) {
  old.step();
  gentle.step();
}
const fallRatio = (gentle.s.targets[0].y - 100) / (old.s.targets[0].y - 100);
assert(Math.abs(fallRatio - 0.85) < 0.0001);
assert.equal(FLOOR - old.s.floor, 64);
assert.equal(MUZZLE - old.s.muzzle, 64);
assert.equal(GRAVITY, 595);
for (const v of [1, 2]) {
  const c = chaosCourse(1, v);
  c.s.targets = [
    { ...isolated(v).s.targets[0], x: 180, px: 180, y: 540, py: 540 },
  ];
  c.step();
  assert.equal(
    c.s.end,
    v === 1 ? "collision" : null,
    "lower cannon adds actual collision clearance",
  );
}
assert.throws(() => chaosCourse(1, 3), RangeError);
console.log(
  JSON.stringify({
    passed: true,
    fallRatio,
    extraClearance: 64,
    checks: [
      "legacy traces",
      "bound replay versions",
      "15% gentler gravity",
      "lower collision geometry",
      "unsupported version",
    ],
  }),
);
