export const spring = (t) =>
  1 - Math.exp(-7.5 * t) * (Math.cos(11 * t) + 0.15 * Math.sin(11 * t));
export function damp(value, target, speed, dt) {
  return value + (target - value) * (1 - Math.exp(-speed * dt));
}
export function boundedPush(list, value, cap) {
  if (list.length >= cap) list.shift();
  list.push(value);
}

// Analytic damped spring; stable across refresh rates and brief rendering stalls.
export function springStep(state, target, frequency, damping, dt) {
  if (!(dt > 0)) return state.value;
  const omega = frequency * Math.PI * 2,
    decay = damping * omega;
  const damped = omega * Math.sqrt(1 - damping * damping),
    angle = damped * dt;
  const y = state.value - target,
    v = state.velocity,
    e = Math.exp(-decay * dt);
  state.value =
    target +
    e * (y * Math.cos(angle) + ((v + decay * y) / damped) * Math.sin(angle));
  state.velocity =
    e *
    (v * Math.cos(angle) -
      ((decay * v + omega * omega * y) / damped) * Math.sin(angle));
  return state.value;
}
