export const spring = (t) =>
  1 - Math.exp(-7.5 * t) * (Math.cos(11 * t) + 0.15 * Math.sin(11 * t));
export function damp(value, target, speed, dt) {
  return value + (target - value) * (1 - Math.exp(-speed * dt));
}
export function boundedPush(list, value, cap) {
  if (list.length >= cap) list.shift();
  list.push(value);
}
