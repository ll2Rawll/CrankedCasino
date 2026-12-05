// A deterministic regression pilot, not a human difficulty or anti-cheat claim.
import {
  chaosCourse,
  replayChaos,
  VERSION,
} from "../supabase/functions/chaos-score/rules.js";
export function aim(s) {
  const FLOOR = s.floor,
    MUZZLE = s.muzzle;
  const shield = s.effects.shield > s.tick + 120;
  const paths = s.targets.map((t) => {
    let x = t.x,
      y = t.y,
      vx = t.vx,
      vy = t.vy;
    const path = [];
    for (let i = 0; i < 12; i++) {
      const dt = 0.075;
      if (t.frozenUntil <= s.tick + i * 9) {
        vy += s.gravity * dt;
        x += vx * dt;
        y += vy * dt;
        if (x < t.r && t.entered) {
          x = t.r;
          vx = Math.abs(vx);
        }
        if (x > 360 - t.r && t.entered) {
          x = 360 - t.r;
          vx = -Math.abs(vx);
        }
        if (y > FLOOR - t.r) {
          y = FLOOR - t.r;
          vy = -650;
        }
      }
      path.push({ x, y, r: t.r });
    }
    return path;
  });
  let best = s.x,
    bestCost = Infinity;
  for (const x of [
    s.x,
    ...Array.from({ length: 25 }, (_, i) => 38 + (i * 284) / 24),
  ]) {
    let cost = Math.abs(x - s.x) * 0.045;
    if (!shield)
      for (const path of paths)
        for (let i = 0; i < path.length; i++) {
          const t = path[i],
            xx =
              s.x +
              Math.sign(x - s.x) *
                Math.min(Math.abs(x - s.x), 1600 * (i + 1) * 0.075),
            vertical = t.y + t.r - MUZZLE;
          if (vertical >= -10) {
            const overlap = t.r + 19 - Math.abs(t.x - xx);
            if (overlap > 0) cost += 10000 + (overlap * 300) / (i + 1);
            else cost += (Math.max(0, 16 + overlap) * 3) / (i + 1);
          }
        }
    let shot = 0;
    for (const t of s.targets) {
      if (t.y > MUZZLE) continue;
      const at = t.x + t.vx * Math.max(0, (MUZZLE - t.y) / 1100);
      shot = Math.max(shot, Math.max(0, t.r - Math.abs(x - at)) * 1.2);
    }
    cost -= shot;
    for (const p of s.pickups)
      if (p.y > 450)
        cost -=
          Math.max(0, 50 - Math.abs(x - p.x)) * (p.type === "shield" ? 2 : 1);
    if (cost < bestCost) {
      bestCost = cost;
      best = x;
    }
  }
  return best;
}
export function pilot(seed = 1, mode = "careful", version = VERSION) {
  const c = chaosCourse(seed, version);
  while (!c.s.end) {
    if (c.s.tick % 12 === 0) {
      if (mode === "careful") c.move(aim(c.s));
      else if (mode === "corner") c.move(38);
      else if (mode === "sweep")
        c.move(38 + (Math.floor(c.s.tick / 180) % 2) * 284);
    }
    c.step();
  }
  if (replayChaos(seed, c.run()) !== c.s.score)
    throw Error("Pilot replay differs");
  return c;
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const output = {};
  for (const mode of ["still", "corner", "sweep", "careful"]) {
    const runs = [];
    for (let seed = 1; seed <= 40; seed++) {
      const c = pilot(seed, mode);
      runs.push({
        seed,
        score: c.s.score,
        seconds: c.s.tick / 120,
        clock: c.s.end === "clock",
      });
    }
    const scores = runs.map((r) => r.score).sort((a, b) => a - b);
    output[mode] = {
      median: scores[20],
      max: scores.at(-1),
      fullRuns: runs.filter((r) => r.clock).length,
      best: runs.sort((a, b) => b.score - a.score)[0],
    };
  }
  console.log(JSON.stringify(output, null, 2));
}
