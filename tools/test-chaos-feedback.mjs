import assert from "node:assert/strict";
import {
  addImpact,
  impactEnvelope,
  HIT_LIFE,
  HIT_TARGET_CAP,
  HIT_WAVE_CAP,
} from "../js/games/chaos-feedback.js";
import { springStep } from "../js/games/chaos-motion.js";

const hits = new Map();
const hit = addImpact(hits, 1, 0);
assert.equal(impactEnvelope(hit, 0).flash, 1, "instant impact feedback");
const rebound = [];
for (let i = 0; i <= 100; i++) {
  const v = impactEnvelope(hit, i / 200);
  rebound.push(v.squash);
  assert(Object.values(v).every(Number.isFinite));
}
assert(Math.max(...rebound) > 0.04, "visible initial compression");
assert(Math.min(...rebound) < -0.01, "elastic rebound");
assert.deepEqual(impactEnvelope(hit, HIT_LIFE + 0.001), impactEnvelope());
assert.deepEqual(impactEnvelope(hit, -1), impactEnvelope());
for (let i = 0; i < 100; i++) addImpact(hits, 1, 0);
assert.equal(hit.waves.length, 1, "same-frame triple hits merge");
assert.equal(hit.waves[0].strength, 1.65);
for (let i = 1; i < 1000; i++) {
  addImpact(hits, 1, i / 100);
  const v = impactEnvelope(hit, i / 100 + 0.02);
  assert(hit.waves.length <= HIT_WAVE_CAP);
  assert(Math.abs(v.squash) <= 0.075 && Math.abs(v.twist) <= 0.045);
  assert(v.flash >= 0 && v.flash <= 1 && v.label >= 0 && v.label <= 1);
}
addImpact(hits, 1, 20);
assert.equal(hit.waves.length, 1, "stale impulses expire before reuse");
for (let i = 2; i < 10000; i++) addImpact(hits, i, 20);
assert.equal(hits.size, HIT_TARGET_CAP, "rapid target turnover stays bounded");

// Sample the same impact timeline at different display rates. The analytic
// envelope must produce the same answer without advancing hidden state.
const sampled = [];
for (const hz of [30, 60, 90, 120, 144]) {
  const map = new Map();
  addImpact(map, 1, 0);
  addImpact(map, 1, 0.05);
  for (let i = 0; i < hz; i++) impactEnvelope(map.get(1), i / hz);
  sampled.push(impactEnvelope(map.get(1), 0.125));
}
for (const v of sampled) assert.deepEqual(v, sampled[0]);

// A single launch kick must remain stable with stalls and fully settle; the
// engine never delays direct cannon positioning to wait for this animation.
for (const hz of [30, 60, 90, 120, 144]) {
  const kick = { value: 0, velocity: 120 };
  let peak = 0;
  for (let i = 0; i < hz; i++) {
    springStep(kick, 0, 12, 0.58, 1 / hz);
    peak = Math.max(peak, Math.abs(kick.value));
  }
  assert(peak < 1 && peak > 0.4);
  assert(Math.abs(kick.value) < 1e-12);
  const paused = { ...kick };
  springStep(kick, 0, 12, 0.58, 0);
  assert.deepEqual(kick, paused);
}
console.log(
  JSON.stringify({
    passed: true,
    checks: [
      "instant feedback",
      "elastic rebound",
      "same-frame merging",
      "rapid-fire bounds",
      "expiry",
      "30–144 Hz sampling",
      "recoil settling and pause",
    ],
  }),
);
