import { H } from './pulse-course.js?v=8fc532d07ec4';

export const clamp01 = (n) => Math.max(0, Math.min(1, n));
export const outCubic = (n) => 1 - (1 - clamp01(n)) ** 3;
export const outBack = (n) => {
  const t = clamp01(n) - 1;
  return 1 + 2.70158 * t ** 3 + 1.70158 * t ** 2;
};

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
