import assert from "node:assert/strict";
import {
  chaosCourse,
  replayChaos,
  MAX_TICKS,
  FLOOR,
  POWER,
  segmentCircle,
} from "../supabase/functions/chaos-score/rules.js";
const body = (extra = {}) => {
  const t = {
    id: 9,
    root: 1,
    node: 1,
    tier: 0,
    r: 23,
    x: 180,
    y: 450,
    px: 180,
    py: 450,
    vx: 0,
    vy: 0,
    hp: 9,
    maxHP: 9,
    skin: 0,
    spin: 1,
    angle: 0,
    entered: true,
    frozenUntil: 0,
    dead: false,
    drop: null,
    dropNode: 1,
    ...extra,
  };
  t.y += FLOOR - 616;
  t.py += FLOOR - 616;
  return t;
};
const c = chaosCourse(1);
c.s.targets = [body({ tier: 2, r: 52, hp: 1, maxHP: 10 })];
c.step();
assert.equal(c.s.score, 1);
assert.equal(c.s.targets.length, 2);
assert.deepEqual(
  c.s.targets.map((t) => t.hp),
  [5, 5],
);
assert(c.s.targets.every((t) => t.tier === 1));
const triple = chaosCourse();
triple.s.effects.triple = 100;
triple.s.targets = [body({ y: 480, hp: 1, maxHP: 1 })];
triple.step();
assert.equal(triple.s.score, 1, "overkill cannot score twice");
assert.equal(triple.s.popped, 1);
const shield = chaosCourse();
shield.s.targets = [body({ y: 560 })];
shield.s.pickups = [
  {
    id: 99,
    type: "shield",
    x: 180,
    px: 180,
    y: FLOOR - 96,
    py: FLOOR - 96,
    vy: 0,
    r: 12,
  },
];
shield.step();
assert.equal(shield.s.end, null, "simultaneous pickup protects");
assert.equal(shield.s.effects.shield, 1 + POWER.shield);
assert.equal(shield.s.blocked, 1);
const expired = chaosCourse();
expired.s.effects.shield = 1;
expired.s.targets = [body({ y: 560 })];
expired.step();
assert.equal(expired.s.end, "collision");
const frozen = chaosCourse();
frozen.s.targets = [body({ x: 80, y: 300, vx: 100, vy: 30, frozenUntil: 4 })];
for (let i = 0; i < 3; i++) frozen.step();
assert.equal(frozen.s.targets[0].x, 80);
assert.equal(frozen.s.targets[0].vy, 30);
frozen.step();
assert(frozen.s.targets[0].x > 80);
const split = chaosCourse();
split.s.effects.laser = 100;
split.s.targets = Array.from({ length: 6 }, (_, i) =>
  body({
    id: i * 8 + 1,
    root: i,
    tier: 2,
    r: 52,
    y: 150 + i * 35,
    hp: 1,
    maxHP: 1,
  }),
);
split.step();
assert.equal(split.s.targets.length, 12);
for (let i = 0; i < 6; i++) split.step();
assert.equal(split.s.targets.length, 24);
for (let i = 0; i < 6; i++) split.step();
assert.equal(split.s.targets.length, 0);
assert.equal(split.s.score, 42);
const wall = chaosCourse();
wall.s.targets = [body({ x: 22, vx: -100, y: 200 })];
wall.step();
assert.equal(wall.s.targets[0].x, 23);
assert(wall.s.targets[0].vx > 0);
const entry = chaosCourse();
entry.s.targets = [body({ x: -20, y: 200, vx: 100, entered: false })];
entry.step();
assert(entry.s.targets[0].x < 0, "side entry does not teleport");
assert(segmentCircle(-200, 0, 400, 0, 20) < 0.5, "fast sweeps cannot tunnel");
assert.equal(segmentCircle(-200, 50, 400, 0, 20), Infinity);
const empty = chaosCourse();
empty.move(38);
empty.end();
assert.equal(
  replayChaos(1, empty.run()),
  0,
  "unapplied last-tick input is omitted",
);
let totalTicks = 0,
  maxBodies = 0,
  maxBullets = 0;
const golden = [];
for (let seed = 1; seed <= 512; seed++) {
  const a = chaosCourse(seed),
    b = chaosCourse(seed);
  while (!a.s.end) {
    if (a.s.tick % 37 === 0) {
      const x = 38 + ((a.s.tick * 17 + seed * 71) % 285);
      a.move(x);
      b.move(x);
    }
    a.step();
    b.step();
    totalTicks++;
    maxBodies = Math.max(maxBodies, a.s.targets.length);
    maxBullets = Math.max(maxBullets, a.s.shots.length);
    assert(a.s.targets.length <= 24);
    assert(a.s.shots.length <= 128);
  }
  assert.equal(a.s.score, b.s.score);
  assert.deepEqual(a.run(), b.run());
  assert.equal(replayChaos(seed, a.run()), a.s.score);
  golden.push([seed, a.s.tick, a.s.score]);
  assert.equal(replayChaos(seed, { ...a.run(), ticks: a.s.tick + 1 }), null);
  assert.equal(replayChaos(seed, { ...a.run(), version: 99 }), null);
}
// A protected stress fixture exercises all 21,600 ticks; it is deliberately not a valid paid replay.
const marathon = chaosCourse(41);
marathon.s.effects.shield = MAX_TICKS + 100;
marathon.s.effects.laser = MAX_TICKS + 100;
while (!marathon.s.end) {
  marathon.s.effects.shield = MAX_TICKS + 100;
  marathon.s.effects.laser = MAX_TICKS + 100;
  if (marathon.s.tick % 120 === 0)
    marathon.move(38 + (((marathon.s.tick / 120) * 53) % 285));
  marathon.step();
  maxBodies = Math.max(maxBodies, marathon.s.targets.length);
  maxBullets = Math.max(maxBullets, marathon.s.shots.length);
}
assert.equal(marathon.s.tick, MAX_TICKS);
assert.equal(marathon.s.end, "clock");
assert.equal(marathon.s.time, 0);
assert.equal(
  replayChaos(41, marathon.run()),
  null,
  "forged protection cannot pass verifier",
);
const invalid = [
  null,
  {},
  { version: 1, ticks: 10, moves: [[0, 3700]], reason: "quit" },
  {
    version: 1,
    ticks: 10,
    moves: [
      [1, 10000],
      [1, 20000],
    ],
    reason: "quit",
  },
  { version: 1, ticks: 10, moves: [[10, 10000]], reason: "quit" },
  { version: 1, ticks: MAX_TICKS + 1, moves: [], reason: "clock" },
  { version: 1, ticks: 0, moves: [], reason: "collision" },
];
for (const run of invalid) assert.equal(replayChaos(1, run), null);
console.log(
  JSON.stringify(
    {
      passed: true,
      seeds: 512,
      totalTicks,
      maxBodies,
      maxBullets,
      marathonScore: marathon.s.score,
      golden: golden.slice(0, 12),
    },
    null,
    2,
  ),
);
