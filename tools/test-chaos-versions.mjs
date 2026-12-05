import assert from "node:assert/strict";
import {
  chaosCourse,
  replayChaos,
  FLOOR,
  MUZZLE,
  GRAVITY,
} from "../supabase/functions/chaos-score/rules.js";
import { readFile } from "node:fs/promises";
for (const version of [1, 2, 3, 4]) {
  const golden = JSON.parse(
    await readFile(
      new URL(`./fixtures/chaos-v${version}-golden.json`, import.meta.url),
    ),
  );
  for (const [seed, ticks, score] of golden) {
    const g = chaosCourse(seed, version);
    while (!g.s.end) {
      if (g.s.tick % 37 === 0) g.move(38 + ((g.s.tick * 17 + seed * 71) % 285));
      g.step();
    }
    assert.deepEqual([g.s.tick, g.s.score], [ticks, score]);
    assert.equal(replayChaos(seed, g.run(), version), g.s.score);
    for (const other of [1, 2, 3, 4, 5].filter((v) => v !== version))
      assert.equal(replayChaos(seed, g.run(), other), null);
  }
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
  gentle = isolated(2),
  latest = isolated(3),
  current = isolated(4),
  slower = isolated(5);
for (let i = 0; i < 60; i++) {
  old.step();
  gentle.step();
  latest.step();
  current.step();
  slower.step();
}
const fallRatio = (gentle.s.targets[0].y - 100) / (old.s.targets[0].y - 100);
assert(Math.abs(fallRatio - 0.85) < 0.0001);
assert.equal(FLOOR - old.s.floor, 64);
assert.equal(MUZZLE - old.s.muzzle, 64);
assert.equal(GRAVITY, 323.68);
const latestRatio =
  (latest.s.targets[0].y - 100) / (gentle.s.targets[0].y - 100);
assert(Math.abs(latestRatio - 0.8) < 0.0001);
const currentRatio =
  (current.s.targets[0].y - 100) / (latest.s.targets[0].y - 100);
assert(Math.abs(currentRatio - 0.85) < 0.0001);
const slowerRatio =
  (slower.s.targets[0].y - 100) / (current.s.targets[0].y - 100);
assert(Math.abs(slowerRatio - 0.8) < 0.0001);
assert.equal(chaosCourse(1).s.version, 5);
for (const v of [1, 2, 3, 4, 5]) {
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
for (const version of [1, 2, 3, 4, 5]) {
  for (const powers of [
    {},
    { triple: 100 },
    { freeze: 100 },
    { triple: 100, freeze: 100 },
  ]) {
    const g = chaosCourse(1, version);
    Object.assign(g.s.effects, powers);
    g.step();
    assert.equal(g.s.shots.length, powers.triple ? 3 : 1);
    assert(g.s.shots.every((b) => b.r === (version >= 4 ? 3.75 : 2.5)));
    assert(g.s.shots.every((b) => b.frozen === Boolean(powers.freeze)));
  }
}
// The newly visible outer edge must hit, without expanding older replay hitboxes.
for (const version of [3, 4, 5]) {
  const g = isolated(version, 550);
  Object.assign(g.s.targets[0], { x: 206.25, px: 206.25, frozenUntil: 100 });
  for (let i = 0; i < 3; i++) g.step();
  assert.equal(g.s.score, version >= 4 ? 1 : 0);
  assert.equal(g.s.end, null);
}
assert.throws(() => chaosCourse(1, 6), RangeError);
console.log(
  JSON.stringify({
    passed: true,
    fallRatio,
    latestRatio,
    currentRatio,
    slowerRatio,
    extraClearance: 64,
    checks: [
      "legacy traces",
      "bound replay versions",
      "version 2 remains 15% gentler",
      "version 3 is another 20% gentler",
      "version 4 is another 15% gentler",
      "version 5 is another 20% gentler",
      "larger normal/triple/freeze projectiles",
      "edge collision matches larger radius",
      "lower collision geometry",
      "unsupported version",
    ],
  }),
);
