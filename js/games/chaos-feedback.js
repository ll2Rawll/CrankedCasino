// Presentation only: impacts never move a collider or delay a simulation tick.
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const HIT_LIFE = 0.42,
  HIT_TARGET_CAP = 48,
  HIT_WAVE_CAP = 8;
export function addImpact(hits, id, time) {
  let hit = hits.get(id);
  if (!hit) {
    if (hits.size >= HIT_TARGET_CAP) hits.delete(hits.keys().next().value);
    hit = { at: time, waves: [] };
    hits.set(id, hit);
  }
  hit.at = time;
  hit.waves = hit.waves.filter((w) => time - w.at < HIT_LIFE);
  const previous = hit.waves.at(-1);
  if (previous && time - previous.at < 0.008)
    previous.strength = Math.min(1.65, previous.strength + 0.3);
  else {
    if (hit.waves.length >= HIT_WAVE_CAP) hit.waves.shift();
    hit.waves.push({ at: time, strength: 1 });
  }
  return hit;
}
const quiet = Object.freeze({ squash: 0, twist: 0, flash: 0, label: 0 });
export function impactEnvelope(hit, time) {
  if (!hit) return quiet;
  let squash = 0,
    twist = 0,
    flash = 0,
    label = 0;
  for (const wave of hit?.waves || []) {
    const age = time - wave.at;
    if (age < 0 || age >= HIT_LIFE) continue;
    squash += wave.strength * Math.exp(-11 * age) * Math.sin(34 * age) * 0.072;
    twist += wave.strength * Math.exp(-13 * age) * Math.sin(27 * age) * 0.045;
    flash += wave.strength * Math.max(0, 1 - age / 0.13);
    label +=
      wave.strength *
      Math.exp(-19 * age) *
      Math.sin(Math.min(Math.PI, age * 30));
  }
  return {
    squash: clamp(squash, -0.075, 0.075),
    twist: clamp(twist, -0.045, 0.045),
    flash: Math.min(1, flash),
    label: Math.min(1, label),
  };
}
