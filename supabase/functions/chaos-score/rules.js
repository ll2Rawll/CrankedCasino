// One versioned simulation runs in the browser and the trusted score verifier.
export const W = 360,
  H = 780,
  HZ = 120,
  FLOOR = 680,
  MUZZLE = 572;
export const MAX_TICKS = HZ * 180,
  MAX_POINTS = 86400,
  VERSION = 4;
export const POWER = Object.freeze({
  shield: 1320,
  triple: 840,
  laser: 600,
  freeze: 720,
});
export const GRAVITY = 404.6;
export const RADII = [23, 35, 52];
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const q = (n) => Math.round(n * 10000) / 10000;
function random(seed) {
  let n = seed >>> 0;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
export function segmentCircle(x, y, dx, dy, r) {
  const c = x * x + y * y - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return Infinity;
  const b = x * dx + y * dy,
    disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}
function box(x, y, dx, dy, x0, y0, x1, y1) {
  let lo = 0,
    hi = 1;
  for (const [v, d, min, max] of [
    [x, dx, x0, x1],
    [y, dy, y0, y1],
  ]) {
    if (Math.abs(d) < 1e-12) {
      if (v < min || v > max) return Infinity;
    } else {
      const a = (min - v) / d,
        b = (max - v) / d;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
  }
  return lo <= hi && lo <= 1 ? lo : Infinity;
}
function cannonContact(t, px, x, floor) {
  const rx = t.px - px,
    ry = t.py;
  const dx = t.x - t.px - (x - px),
    dy = t.y - t.py;
  const a = t.r + 18,
    b = t.r + 12;
  return Math.min(
    box(rx, ry, dx, dy, -13, floor - 18 - a, 13, floor - 18 + a),
    segmentCircle(rx + 13, ry - (floor - 18), dx, dy, a),
    segmentCircle(rx - 13, ry - (floor - 18), dx, dy, a),
    box(rx, ry, dx, dy, -b, floor - 96, b, floor - 40),
    segmentCircle(rx, ry - (floor - 96), dx, dy, b),
    segmentCircle(rx, ry - (floor - 40), dx, dy, b),
  );
}

export function chaosCourse(seed = 1, version = VERSION) {
  if (![1, 2, 3, VERSION].includes(version))
    throw new RangeError("Unsupported Chaos physics");
  const floor = version === 1 ? 616 : FLOOR;
  const muzzle = version === 1 ? 508 : MUZZLE;
  const gravity =
    version === 1 ? 700 : version === 2 ? 595 : version === 3 ? 476 : GRAVITY;
  const shotRadius = version >= 4 ? 3.75 : 2.5;
  seed = Number.isInteger(seed) && seed > 0 && seed <= 2147483645 ? seed : 1;
  const rng = random(seed),
    commands = [];
  const s = {
    version,
    seed,
    floor,
    muzzle,
    gravity,
    tick: 0,
    time: MAX_TICKS,
    x: 180,
    px: 180,
    aim: 180,
    score: 0,
    hits: 0,
    popped: 0,
    blocked: 0,
    end: null,
    targets: [],
    shots: [],
    pickups: [],
    events: [],
    effects: { shield: 0, triple: 0, laser: 0, freeze: 0 },
  };
  let serial = 0,
    shotId = 0,
    due = 144,
    nominal = 144,
    nextDrop = 1200,
    nextRoot;
  const emit = (kind, data = {}) =>
    s.events.push({ kind, tick: s.tick, ...data });
  function makeRoot() {
    const tierRoll = rng(),
      tier = serial === 0 ? 0 : tierRoll < 0.45 ? 2 : tierRoll < 0.8 ? 1 : 0;
    const tierHP =
      serial === 0
        ? 9
        : 9 + Math.floor(nominal / HZ / 4) + Math.floor(rng() * 5);
    const side = rng() < 0.5 ? -1 : 1,
      r = RADII[tier],
      progress = Math.min(1, nominal / HZ / 120);
    const root = ++serial;
    let drop = null;
    if (nominal >= nextDrop) {
      drop =
        nextDrop === 1200
          ? "shield"
          : Object.keys(POWER)[Math.floor(rng() * 4)];
      nextDrop += 2400;
    }
    const leaf =
      tier === 2
        ? 4 + Math.floor(rng() * 4)
        : tier === 1
          ? 2 + Math.floor(rng() * 2)
          : 1;
    nextRoot = {
      id: root * 8 + 1,
      root,
      node: 1,
      tier,
      r,
      x: side < 0 ? -r + 1 : W + r - 1,
      y: 70 + rng() * 60,
      vx: -side * (60 + rng() * 70) * (1 + 0.2 * progress),
      vy: -80 + rng() * 120,
      hp: tierHP,
      maxHP: tierHP,
      skin: Math.floor(rng() * 4),
      spin: (rng() - 0.5) * 2.5,
      angle: rng() * 6.28,
      entered: false,
      frozenUntil: 0,
      drop,
      dropNode: leaf,
      dead: false,
    };
    nextRoot.interval = Math.round(
      (1.5 - 0.55 * progress + rng() * (0.7 - 0.2 * progress)) * HZ,
    );
  }
  makeRoot();
  function end(reason = "quit") {
    if (s.end) return;
    s.end = ["collision", "clock", "quit"].includes(reason) ? reason : "quit";
    emit("end", { reason: s.end, x: s.x, y: floor - 55 });
  }
  function move(x) {
    if (s.end || !Number.isFinite(x)) return false;
    const value = Math.round(clamp(x, 38, W - 38) * 100);
    if (value === Math.round(s.aim * 100)) return false;
    s.aim = value / 100;
    if (commands.at(-1)?.[0] === s.tick)
      commands[commands.length - 1][1] = value;
    else commands.push([s.tick, value]);
    return true;
  }
  function hurt(t, damage, at, children, frozen = false) {
    if (t.dead) return;
    const removed = Math.min(damage, t.hp);
    t.hp -= removed;
    s.score += removed;
    s.hits += removed;
    const x = t.px + (t.x - t.px) * at,
      y = t.py + (t.y - t.py) * at;
    emit("hit", { id: t.id, x, y, skin: t.skin, tier: t.tier });
    if (frozen) t.frozenUntil = s.tick + 240;
    if (t.hp > 0) return;
    t.dead = true;
    s.popped++;
    emit("pop", {
      id: t.id,
      x,
      y,
      r: t.r,
      skin: t.skin,
      tier: t.tier,
      vx: t.vx,
      vy: t.vy,
    });
    if (t.tier) {
      for (const direction of [-1, 1]) {
        const tier = t.tier - 1,
          r = RADII[tier],
          node = t.node * 2 + (direction > 0 ? 1 : 0);
        children.push({
          ...t,
          id: t.root * 8 + node,
          node,
          tier,
          r,
          x: clamp(x, r, W - r),
          y: Math.min(floor - r, y),
          vx: q(direction * (95 + 15 * tier) + t.vx * 0.24),
          vy: Math.min(-180, t.vy * 0.3 - 150),
          hp: Math.ceil(t.maxHP / 2),
          maxHP: Math.ceil(t.maxHP / 2),
          entered: true,
          dead: false,
          frozenUntil: 0,
          shieldContact: false,
        });
      }
    } else if (t.drop && t.node === t.dropNode) {
      s.pickups.push({
        id: t.id,
        type: t.drop,
        x,
        px: x,
        y,
        py: y,
        vy: -70,
        r: 12,
        dead: false,
      });
      emit("drop", { x, y, type: t.drop });
    }
  }
  function step() {
    if (s.end) return;
    s.events.length = 0;
    s.tick++;
    s.time = MAX_TICKS - s.tick;
    for (const type of Object.keys(POWER))
      if (s.effects[type] === s.tick) emit("expire", { type });
    const reservation = s.targets.reduce((n, t) => n + (1 << t.tier), 0);
    if (s.tick >= due && reservation + (1 << nextRoot.tier) <= 24) {
      const t = nextRoot;
      t.px = t.x;
      t.py = t.y;
      s.targets.push(t);
      nominal += t.interval;
      due = s.tick + t.interval;
      makeRoot();
    }
    s.px = s.x;
    s.x = q(s.x + clamp(s.aim - s.x, -1600 / HZ, 1600 / HZ));
    const laser = s.effects.laser > s.tick,
      triple = s.effects.triple > s.tick;
    if ((s.tick - 1) % 6 === 0) {
      if (!laser) {
        for (const offset of triple ? [-12, 0, 12] : [0])
          s.shots.push({
            id: ++shotId,
            x: s.x + offset,
            px: s.x + offset,
            y: muzzle,
            py: muzzle,
            r: shotRadius,
            frozen: s.effects.freeze > s.tick,
            dead: false,
          });
      }
      emit("shot", {
        x: s.x,
        y: muzzle,
        type: laser ? "laser" : triple ? "triple" : "shot",
      });
    }
    for (const t of s.targets) {
      t.px = t.x;
      t.py = t.y;
      if (t.frozenUntil > s.tick) continue;
      t.vy = q(t.vy + gravity / HZ);
      t.x = q(t.x + t.vx / HZ);
      t.y = q(t.y + t.vy / HZ);
      if (!t.entered && t.x >= t.r && t.x <= W - t.r) t.entered = true;
      if (t.entered) {
        if (t.x < t.r) {
          t.x = t.r;
          t.vx = Math.abs(t.vx);
        }
        if (t.x > W - t.r) {
          t.x = W - t.r;
          t.vx = -Math.abs(t.vx);
        }
      }
      if (t.y > floor - t.r) {
        t.y = floor - t.r;
        t.vy = -650;
        emit("bounce", { x: t.x, y: floor, id: t.id, tier: t.tier });
      }
    }
    for (const p of s.pickups) {
      p.px = p.x;
      p.py = p.y;
      p.vy = q(p.vy + 400 / HZ);
      p.y = q(Math.min(floor - p.r, p.y + p.vy / HZ));
      if (p.y === floor - p.r) p.vy = 0;
    }
    const candidates = [],
      children = [],
      before = Math.floor(s.score / 250);
    for (const b of s.shots) {
      b.py = b.y;
      b.y = q(b.y - 1100 / HZ);
      for (const t of s.targets) {
        if (
          b.py < Math.min(t.py, t.y) - t.r - b.r ||
          b.y > Math.max(t.py, t.y) + t.r + b.r
        )
          continue;
        const at = segmentCircle(
          b.x - t.px,
          b.py - t.py,
          -(t.x - t.px),
          b.y - b.py - (t.y - t.py),
          t.r + b.r,
        );
        if (at !== Infinity)
          candidates.push({ at, order: 0, t, b, id: b.id * 100000 + t.id });
      }
    }
    if (laser && (s.tick - 1) % 6 === 0)
      for (const t of s.targets)
        if (Math.abs(t.x - s.x) <= t.r + 3 && t.y - t.r < muzzle)
          candidates.push({ at: 1, order: 0, t, id: t.id });
    for (const t of s.targets) {
      const at = cannonContact(t, s.px, s.x, floor);
      if (at !== Infinity) candidates.push({ at, order: 2, t, id: t.id });
      else t.shieldContact = false;
    }
    for (const p of s.pickups) {
      const at = cannonContact(p, s.px, s.x, floor);
      if (at !== Infinity) candidates.push({ at, order: 1, p, id: p.id });
    }
    candidates.sort((a, b) => a.at - b.at || a.order - b.order || a.id - b.id);
    for (const e of candidates) {
      if (s.end || (s.tick === MAX_TICKS && e.at >= 1)) break;
      if (e.order === 0) {
        if (e.t.dead || e.b?.dead) continue;
        if (e.b) e.b.dead = true;
        hurt(e.t, 1, e.at, children, Boolean(e.b?.frozen));
      } else if (e.order === 1 && !e.p.dead) {
        e.p.dead = true;
        s.effects[e.p.type] = s.tick + POWER[e.p.type];
        emit("pickup", { type: e.p.type, x: s.x, y: floor - 50 });
      } else if (e.order === 2 && !e.t.dead) {
        if (s.effects.shield > s.tick) {
          if (!e.t.shieldContact) {
            s.blocked++;
            emit("block", { x: s.x, y: floor - 55 });
            e.t.shieldContact = true;
          }
        } else {
          s.x = q(s.px + (s.x - s.px) * e.at);
          end("collision");
        }
      }
    }
    s.targets = s.targets.filter((t) => !t.dead);
    for (const t of children) {
      t.px = t.x;
      t.py = t.y;
      s.targets.push(t);
    }
    s.shots = s.shots.filter((b) => !b.dead && b.y >= -12);
    s.pickups = s.pickups.filter((p) => !p.dead);
    if (Math.floor(s.score / 250) > before)
      emit("milestone", { score: Math.floor(s.score / 250) * 250 });
    if (s.tick === MAX_TICKS && !s.end) end("clock");
  }
  return {
    s,
    move,
    step,
    end,
    run: () => ({
      version,
      ticks: s.tick,
      moves: commands.filter((m) => m[0] < s.tick).map((m) => [...m]),
      reason: s.end || "quit",
    }),
  };
}

export function replayChaos(seed, run, expectedVersion = run?.version) {
  if (
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > 2147483645 ||
    !run ||
    ![1, 2, 3, VERSION].includes(run.version) ||
    run.version !== expectedVersion ||
    !Number.isInteger(run.ticks) ||
    run.ticks < 0 ||
    run.ticks > MAX_TICKS ||
    !Array.isArray(run.moves) ||
    run.moves.length > MAX_TICKS + 1 ||
    !["collision", "clock", "quit"].includes(run.reason)
  )
    return null;
  let previous = -1;
  for (const m of run.moves) {
    if (
      !Array.isArray(m) ||
      m.length !== 2 ||
      !Number.isInteger(m[0]) ||
      m[0] <= previous ||
      m[0] < 0 ||
      m[0] >= run.ticks ||
      !Number.isInteger(m[1]) ||
      m[1] < 3800 ||
      m[1] > 32200
    )
      return null;
    previous = m[0];
  }
  const c = chaosCourse(seed, run.version);
  let index = 0;
  while (c.s.tick < run.ticks && !c.s.end) {
    if (run.moves[index]?.[0] === c.s.tick) c.move(run.moves[index++][1] / 100);
    c.step();
  }
  if (
    c.s.tick !== run.ticks ||
    index !== run.moves.length ||
    c.s.score > MAX_POINTS
  )
    return null;
  if (run.reason !== "quit" && c.s.end !== run.reason) return null;
  if (c.s.end && c.s.end !== run.reason) return null;
  return c.s.score;
}
