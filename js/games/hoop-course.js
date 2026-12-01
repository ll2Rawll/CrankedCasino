// Hoop Shoot. Integer 1/1000-world-unit physics at 120 Hz. Keep the replay in
// supabase/hoop-shoot.sql identical. Artwork and effects never influence this model.
export const HS = Object.freeze({
  W: 360,
  H: 780,
  FPS: 120,
  Q: 1000,
  R: 17,
  RIM: 27.5,
  RIM_R: 3,
  FLOOR: 690,
  GRAVITY: 54,
  KICK: -2900,
  TIME: 2400,
  BONUS: 240,
  MAX_TICKS: 72000,
  MAX_TAPS: 6000,
  VERSION: 2,
});
const q = (v) => Math.floor(v + 0.5);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export function hoopAt(seed, index) {
  const n = ((seed % 2147483647) * 48271 + index * 69621 + index * index * 1500450271) % 2147483647;
  return {
    index,
    x: index % 2 ? 288 : 72,
    y: index ? 413 + Math.floor((n / 2147483647) * 113) : 486,
    side: index % 2 ? 1 : -1,
  };
}

export function hoopCourse(seed = 1, version = HS.VERSION) {
  seed = Math.max(1, Math.floor(seed) % 2147483647);
  const legacy = version === 1;
  const rim = legacy ? 29 : HS.RIM;
  const tapGain = legacy ? 0.018 : 0.0153;
  const maxSideSpeed = legacy ? 1580 : 1343;
  const s = {
    version,
    rim,
    seed,
    phase: 'ready',
    ticks: 0,
    x: 270000,
    y: 552000,
    vx: 0,
    vy: 0,
    spin: 0,
    score: 0,
    baskets: 0,
    clean: 0,
    time: HS.TIME,
    index: 0,
    hoop: hoopAt(seed, 0),
    touched: false,
    armed: false,
    cool: 0,
    lastTap: -100,
    taps: [],
    started: false,
    queued: false,
    impacts: 0,
  };
  const events = [];
  function tap() {
    if (!['ready', 'playing'].includes(s.phase) || s.time <= 0 || s.queued || s.taps.length >= HS.MAX_TAPS)
      return false;
    s.queued = true;
    if (s.phase === 'ready') s.phase = 'playing';
    return true;
  }
  function impact(kind, speed) {
    s.touched = true;
    // Sound/render events are throttled; collision resolution itself is never throttled.
    if (speed > 180 && s.ticks - s.impacts > 5) {
      events.push({ type: kind, x: s.x / 1000, y: s.y / 1000, force: Math.min(1, speed / 3600) });
      s.impacts = s.ticks;
    }
  }
  function circle(cx, cy) {
    let dx = s.x - cx,
      dy = s.y - cy;
    const r = 20000,
      d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return;
    const d = Math.sqrt(d2);
    const nx = d > 0 ? dx / d : 0,
      ny = d > 0 ? dy / d : -1;
    s.x = q(cx + nx * (r + 1));
    s.y = q(cy + ny * (r + 1));
    const dot = s.vx * nx + s.vy * ny;
    if (dot < 0) {
      s.vx = q((s.vx - 1.56 * dot * nx) * 0.985);
      s.vy = q((s.vy - 1.56 * dot * ny) * 0.985);
      impact('rim', -dot);
    }
  }
  function step() {
    events.length = 0;
    if (s.phase !== 'playing' && s.phase !== 'last') return events;
    if (s.queued && s.time > 0) {
      s.queued = false;
      s.taps.push(s.ticks);
      s.lastTap = s.ticks;
      const dx = s.hoop.x * 1000 - s.x;
      // A tap sends the ball upward and toward the active basket. The ball is never
      // moved to the hoop: all subsequent travel, banks and misses are physical.
      s.vx = q(clamp(dx * tapGain, -maxSideSpeed, maxSideSpeed));
      s.vy = HS.KICK;
      events.push({ type: 'tap' });
    } else s.queued = false;
    s.ticks++;
    if (s.started || s.ticks > 1200) s.time = Math.max(0, s.time - 1);
    if (s.time === 0 && s.phase === 'playing') {
      s.phase = 'last';
      events.push({ type: 'last' });
    }
    if (s.cool > 0) s.cool--;
    s.vy = Math.min(7000, s.vy + HS.GRAVITY);
    // Two short substeps prevent tunnelling through the rim/backboard at max speed.
    for (let sub = 0; sub < 2; sub++) {
      const prevY = s.y;
      s.x += q(s.vx / 2);
      s.y += q(s.vy / 2);
      if (s.x < 17000) {
        s.x = 17000;
        s.vx = q(Math.abs(s.vx) * 0.72);
      }
      if (s.x > 343000) {
        s.x = 343000;
        s.vx = -q(Math.abs(s.vx) * 0.72);
      }
      if (s.y < 62000) {
        s.y = 62000;
        s.vy = Math.abs(s.vy);
      }
      const hx = s.hoop.x * 1000,
        hy = s.hoop.y * 1000;
      if (s.cool === 0) {
        const bx = hx + s.hoop.side * 42000;
        // The support occupies the off-court side. Resolve its top/bottom as well
        // as its front, so a ball above the board cannot become trapped behind it.
        if ((s.hoop.side < 0 ? s.x < bx + 21000 : s.x > bx - 21000) && s.y > hy - 90000 && s.y < hy + 66000) {
          if (prevY <= hy - 90000) {
            s.y = hy - 90001;
            impact('board', Math.abs(s.vy));
            s.vy = -q(Math.abs(s.vy) * 0.7);
          } else if (prevY >= hy + 66000) {
            s.y = hy + 66001;
            impact('board', Math.abs(s.vy));
            s.vy = q(Math.abs(s.vy) * 0.7);
          } else {
            const side = -s.hoop.side;
            s.x = bx + side * 21000;
            if (s.vx * side < 0) {
              impact('board', Math.abs(s.vx));
              s.vx = q(-s.vx * 0.7);
            }
          }
        }
        circle(hx - rim * HS.Q, hy);
        circle(hx + rim * HS.Q, hy);
        if (s.y < hy - 17000) s.armed = true;
        if (s.armed && s.vy > 0 && prevY < hy + 11000 && s.y >= hy + 11000 && Math.abs(s.x - hx) < (rim - 8) * HS.Q) {
          const clean = !s.touched;
          const points = clean ? 2 : 1;
          s.score += points;
          s.baskets++;
          if (clean) s.clean++;
          s.time = s.started ? Math.min(HS.TIME, s.time + HS.BONUS) : HS.TIME;
          s.started = true;
          s.phase = 'playing';
          events.push({ type: 'basket', clean, points, x: s.hoop.x, y: s.hoop.y, hoop: s.hoop });
          s.index++;
          s.hoop = hoopAt(seed, s.index);
          s.touched = false;
          s.armed = false;
          s.cool = 30;
        }
      }
      if (s.y >= HS.FLOOR * 1000 - 17000) {
        s.y = HS.FLOOR * 1000 - 17000;
        if (s.time === 0) {
          s.phase = 'over';
          s.vy = 0;
          events.push({ type: 'over' });
          break;
        }
        const speed = s.vy;
        s.vy = -q(Math.abs(s.vy) * 0.68);
        s.vx = q(s.vx * 0.82);
        s.touched = true;
        if (speed > 250) events.push({ type: 'floor', force: Math.min(1, speed / 5000) });
      }
    }
    s.spin += s.vx / 17000;
    if (s.ticks >= HS.MAX_TICKS && s.phase !== 'over') {
      s.phase = 'over';
      events.push({ type: 'over' });
    }
    return events;
  }
  return { state: s, tap, step, run: () => ({ version, frames: s.ticks, taps: s.taps.slice() }) };
}

export function hoopReplay(seed, run, elapsedMs = Infinity) {
  if (
    !run ||
    (run.version !== 1 && run.version !== HS.VERSION) ||
    !Number.isInteger(run.frames) ||
    run.frames < 0 ||
    run.frames > HS.MAX_TICKS ||
    run.frames > (elapsedMs * HS.FPS) / 1000 + 240 ||
    !Array.isArray(run.taps) ||
    run.taps.length > HS.MAX_TAPS
  )
    return null;
  let last = -1;
  for (const t of run.taps) {
    if (!Number.isInteger(t) || t <= last || t < 0 || t >= run.frames) return null;
    last = t;
  }
  const game = hoopCourse(seed, run.version);
  let i = 0;
  for (let f = 0; f < run.frames; f++) {
    if (run.taps[i] === f) {
      if (!game.tap()) return null;
      i++;
    }
    if (game.state.phase === 'ready' || game.state.phase === 'over') return null;
    game.step();
  }
  return game.state;
}
