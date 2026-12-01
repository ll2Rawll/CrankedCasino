// Pulse Cut rules v1. This exact module also runs inside the score verifier.
export const W = 360,
  H = 720,
  HZ = 60,
  MAX_TICKS = 60 * 180,
  MAX_POINTS = 28000;
const normalWaves = [
  'pair',
  'pair',
  'guard',
  'column',
  'triple',
  'fan',
  'guard',
  'pair',
  'star',
  'fan',
  'guard',
  'column',
  'treasure',
  'arc',
  'treasure',
  'guard',
];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export function pulseCourse(seed = 1, record = true) {
  let random,
    rushWave = 0;
  const roll = (n) => {
    random = (random * 48271) % 2147483647;
    return Math.floor((random / 2147483647) * n);
  };
  const s = {
    tick: 0,
    time: 45 * HZ,
    score: 0,
    hits: 0,
    perfect: 0,
    streak: 0,
    bestCombo: 0,
    rushUntil: 0,
    end: '',
    wave: 0,
    targets: [],
    events: [],
    points: [],
  };
  let id = 0,
    nextWave = 14,
    previous = null,
    chain = 0,
    lastCut = -1000,
    comboX = 0,
    comboY = 0;
  let pointsThisTick = 0,
    totalPoints = 0;
  const emit = (kind, fields = {}) => s.events.push({ kind, ...fields });
  function wave() {
    const rushing = s.tick < s.rushUntil;
    // Independently seed every formation so a missed special never changes later normal layouts.
    random =
      1 + ((Math.abs(Math.floor(seed)) + (rushing ? 1000003 + rushWave++ * 110351 : s.wave * 69061)) % 2147483646);
    const kind = rushing ? 'rush' : normalWaves[s.wave++ % normalWaves.length];
    const side = roll(2) ? 1 : -1,
      cx = 105 + roll(150),
      skew = roll(31) - 15;
    const peak = 300 + roll(80),
      firstSkin = roll(8);
    function add(skin, x, y, startX, delay = 0) {
      // All targets share a one-second ascent. Differences in apex height make the formation.
      const born = s.tick + delay,
        life = skin === 8 ? 200 : 132;
      s.targets.push({
        id: id++,
        skin,
        born,
        life,
        x: 0,
        y: H + 40,
        angle: 0,
        peakX: x,
        peakY: y,
        startX,
        spin: (roll(81) - 40) / 65,
        tilt: (roll(101) - 50) / 100,
        hits: 0,
        inside: false,
        holdAt: -1,
        mark: 0,
      });
    }
    if (kind === 'column') {
      const x = side > 0 ? 115 : 245;
      for (let i = 0; i < 6; i++) add(firstSkin, x, 228 + i * 53, x, 0);
      add(9, x + side * 74, 397, x + side * 87);
    } else if (['fan', 'arc', 'treasure'].includes(kind)) {
      const count = kind === 'treasure' ? 7 : kind === 'arc' ? 4 : 6;
      if (kind === 'treasure') emit('treasure');
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1),
          x = 34 + t * 292;
        add(
          (firstSkin + (kind === 'treasure' ? i % 2 : i)) % 8,
          x,
          peak + 95 * (2 * t - 1) ** 2 + skew * t,
          180 + (x - 180) * 0.4,
        );
      }
    } else if (kind === 'star') {
      add(8, cx, 335, clamp(cx + skew, 50, 310));
      add(firstSkin, 48, 395, 66);
      add((firstSkin + 2) % 8, 312, 394, 294);
    } else {
      const count = kind === 'pair' ? 2 : 3;
      const center = clamp(cx, 110, 250);
      for (let i = 0; i < count; i++) {
        const lane = i - (count - 1) / 2,
          x = center + side * lane * 82;
        add(
          kind === 'guard' && i === 1 ? 9 : (firstSkin + i) % 8,
          x,
          peak + lane * 35,
          clamp(x - side * (20 + roll(35)), 18, 342),
          i * 3,
        );
      }
    }
    nextWave =
      s.tick +
      (rushing
        ? 38
        : kind === 'star'
          ? 155
          : kind === 'column' || kind === 'treasure'
            ? 124
            : Math.max(75, 101 - Math.floor(s.wave / 7)));
  }
  function combo() {
    if (chain >= 3) {
      const bonus = 3 * (chain - 2);
      s.score += bonus;
      s.bestCombo = Math.max(s.bestCombo, chain);
      emit('combo', { count: chain, bonus, x: comboX, y: comboY });
    }
    chain = 0;
  }
  function end(reason) {
    if (s.end) return;
    combo();
    s.end = reason;
    previous = null;
    emit('end', { reason });
  }
  function step() {
    if (s.end) return;
    s.tick++;
    pointsThisTick = 0;
    if (--s.time <= 0 || s.tick >= MAX_TICKS) {
      end('clock');
      return;
    }
    if (s.tick >= nextWave) wave();
    if (chain && s.tick - lastCut > 15) combo();
    for (let i = s.targets.length - 1; i >= 0; i--) {
      const a = s.targets[i],
        age = s.tick - a.born;
      if (age < 0) continue;
      if (a.holdAt >= 0) {
        a.angle += 0.005;
        if (s.tick - a.holdAt > 112) s.targets.splice(i, 1);
        continue;
      }
      const t = age / 62;
      a.x = a.startX + (a.peakX - a.startX) * t;
      a.y = a.peakY + (H + 32 - a.peakY) * (1 - t) ** 2;
      a.angle = a.tilt + a.spin * t;
      if (age > a.life || (t > 1 && a.y > H + 35)) {
        s.targets.splice(i, 1);
        if (a.skin !== 9) s.streak = 0;
      }
    }
  }
  function bonusTime(seconds) {
    s.time = Math.min(HZ * 60, s.time + Math.round(seconds * HZ));
    emit('time', { seconds });
  }
  function point(type, x, y) {
    // Keep a slot for lifting the finger even during a dense coalesced input burst.
    if (s.end || (type !== 2 && pointsThisTick >= 9) || totalPoints >= MAX_POINTS) return false;
    if (totalPoints === MAX_POINTS - 1 && type !== 2) return false;
    if ((type === 0 && previous) || (type !== 0 && !previous)) return false;
    if (type === 1 && previous.x === x && previous.y === y) return false;
    pointsThisTick++;
    totalPoints++;
    if (record) s.points.push([s.tick, type, x, y]);
    if (type === 2) {
      previous = null;
      combo();
      for (const a of s.targets) a.inside = false;
      if (totalPoints >= MAX_POINTS - 1) end('limit');
      return true;
    }
    const from = previous;
    previous = { x, y };
    if (!from) return true;
    const dx = x - from.x,
      dy = y - from.y,
      length = Math.hypot(dx, dy);
    const contacts = [];
    for (const a of s.targets) {
      if (a.born > s.tick || a.y > H + 5) continue;
      const cos = Math.cos(a.angle),
        sin = Math.sin(a.angle);
      const rx = a.skin === 9 ? 22 : a.skin < 4 ? 15 : 16,
        ry = a.skin === 9 ? 22 : 24;
      const fx = (from.x - a.x) * cos + (from.y - a.y) * sin,
        fy = -(from.x - a.x) * sin + (from.y - a.y) * cos;
      const u = (dx * cos + dy * sin) / rx,
        v = (-dx * sin + dy * cos) / ry;
      const ax = fx / rx,
        ay = fy / ry,
        den = u * u + v * v;
      const t = clamp(-(ax * u + ay * v) / den, 0, 1);
      const distance = (ax + u * t) ** 2 + (ay + v * t) ** 2;
      const inside = (ax + u) ** 2 + (ay + v) ** 2 <= 1;
      if (distance <= 1 && !(a.skin === 8 && a.inside)) {
        // Resolve contact order along a fast stroke, including a bomb between two safe targets.
        const mid = -(ax * u + ay * v) / den,
          near = (ax + u * mid) ** 2 + (ay + v * mid) ** 2;
        contacts.push({ a, t, distance: near, entry: Math.max(0, mid - Math.sqrt(Math.max(0, 1 - near) / den)) });
      }
      a.inside = inside;
    }
    contacts.sort((a, b) => a.entry - b.entry || a.a.id - b.a.id);
    for (const { a, t, distance } of contacts) {
      const cut = {
        target: { ...a, age: s.tick - a.born },
        x: from.x + dx * t,
        y: from.y + dy * t,
        nx: -dy / length,
        ny: dx / length,
      };
      if (a.skin === 9) {
        emit('bomb', cut);
        end('bomb');
        break;
      }
      if (a.skin === 8) {
        if (a.hits && s.tick - a.mark < 3) continue;
        a.mark = s.tick;
        a.hits++;
        s.score += 3;
        if (a.hits === 1) {
          a.holdAt = s.tick;
          bonusTime(5);
        }
        emit('gold', { ...cut, count: a.hits });
        if (a.hits < 7) continue;
        s.rushUntil = s.tick + 5 * HZ;
        nextWave = s.tick + 1;
        emit('rush', cut);
      } else {
        const grade = distance < 0.14 ? 'perfect' : distance < 0.56 ? 'great' : 'cut';
        const points = 3 + (a.skin % 4) + (grade === 'perfect' ? 2 : grade === 'great' ? 1 : 0);
        s.hits++;
        s.streak++;
        s.score += points;
        if (grade === 'perfect') {
          s.perfect++;
          bonusTime(0.5);
        }
        if (s.streak % 6 === 0) bonusTime(Math.min(4, s.streak / 6));
        chain++;
        s.bestCombo = Math.max(s.bestCombo, chain);
        lastCut = s.tick;
        comboX = cut.x;
        comboY = cut.y;
        emit('slice', { ...cut, grade, points });
      }
      s.targets.splice(s.targets.indexOf(a), 1);
    }
    return true;
  }
  return { s, step, point, end, run: () => ({ version: 1, ticks: s.tick, points: s.points, reason: s.end || 'quit' }) };
}

// Input records contain only bounded world coordinates, a simulation tick and a stroke boundary.
export function replayPulse(seed, run, elapsed = Infinity) {
  if (
    !run ||
    run.version !== 1 ||
    !Number.isInteger(run.ticks) ||
    run.ticks < 0 ||
    run.ticks > MAX_TICKS ||
    (run.ticks * 1000) / HZ > elapsed + 1500 ||
    !Array.isArray(run.points) ||
    run.points.length > MAX_POINTS ||
    !['clock', 'bomb', 'quit', 'limit'].includes(run.reason)
  )
    return null;
  const g = pulseCourse(seed, false);
  for (const p of run.points) {
    if (!Array.isArray(p) || p.length !== 4 || !p.every(Number.isInteger)) return null;
    const [tick, type, x, y] = p;
    if (tick < g.s.tick || tick > run.ticks || type < 0 || type > 2 || x < 0 || x > W || y < 0 || y > H) return null;
    while (g.s.tick < tick) {
      if (g.s.end) return null;
      g.step();
      g.s.events.length = 0;
    }
    if (!g.point(type, x, y)) return null;
    g.s.events.length = 0;
  }
  while (g.s.tick < run.ticks) {
    if (g.s.end) return null;
    g.step();
    g.s.events.length = 0;
  }
  if (!g.s.end && run.reason === 'quit') g.end('quit');
  return g.s.end === run.reason ? g.s.score : null;
}
