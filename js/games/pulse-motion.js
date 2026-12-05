import { H } from './pulse-course.js?v=4aaa06f6ea9c';

export const clamp01 = (n) => Math.max(0, Math.min(1, n));
export const outCubic = (n) => 1 - (1 - clamp01(n)) ** 3;
export const outBack = (n) => {
  const t = clamp01(n) - 1;
  return 1 + 2.70158 * t ** 3 + 1.70158 * t ** 2;
};

// Unit step response of a damped spring, normalized to settle exactly at the end.
export function spring(n) {
  const t = clamp01(n);
  if (t === 0 || t === 1) return t;
  return 1 - Math.exp(-8 * t) * (Math.cos(12 * t) + (8 / 12) * Math.sin(12 * t));
}

export function bladeWidth(speed, age) {
  return (0.7 + Math.min(2.8, Math.max(0, speed)) * 0.9) * Math.max(0, 1 - age) ** 1.5;
}

// Render between fixed simulation ticks. Keep the replay/collision state untouched,
// and never add a frame of input delay by interpolating from an older position.
export function pulsePose(a, tick, fraction = 0) {
  const f = clamp01(Number.isFinite(fraction) ? fraction : 0);
  if (a.holdAt >= 0) return { x: a.x, y: a.y, angle: a.angle + 0.005 * f };
  const t = (tick - a.born) / 62;
  const next = t + f / 62;
  return {
    x: a.x + ((a.peakX - a.startX) * f) / 62,
    y: a.y + (H + 32 - a.peakY) * ((1 - next) ** 2 - (1 - t) ** 2),
    angle: a.angle + (a.spin * f) / 62,
  };
}
