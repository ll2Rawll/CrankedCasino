import assert from "node:assert/strict";
import { springStep } from "../js/games/chaos-motion.js";
function integrate(hz) {
  const s = { value: 0, velocity: 0 };
  for (let i = 0; i < hz; i++) springStep(s, 2.8, 3.7, 0.67, 1 / hz);
  return s;
}
const expected = integrate(120);
for (const hz of [30, 60, 90, 144]) {
  const s = integrate(hz);
  assert(Math.abs(s.value - expected.value) < 1e-10);
  assert(Math.abs(s.velocity - expected.velocity) < 1e-10);
}
const s = { value: 0, velocity: 0 };
let peak = 0;
for (let i = 0; i < 1200; i++) {
  springStep(s, i < 600 ? 2.8 : -2.8, 3.7, 0.67, i % 3 === 0 ? 0.05 : 1 / 120);
  peak = Math.max(peak, Math.abs(s.value));
  assert(Number.isFinite(s.value) && Number.isFinite(s.velocity));
}
assert(peak < 3.5);
assert(Math.abs(s.value + 2.8) < 0.001);
const before = { ...s };
springStep(s, 2.8, 3.7, 0.67, 0);
assert.deepEqual(s, before);
console.log(
  JSON.stringify({
    passed: true,
    checks: [
      "30/60/90/120/144 Hz equivalence",
      "rapid reversal",
      "stalled frames",
      "settles",
      "paused",
    ],
    peak,
  }),
);
