import { W, H } from './pulse-course.js?v=4aaa06f6ea9c';
import { clamp01, outCubic, spring, bladeWidth, pulsePose } from './pulse-motion.js?v=4aaa06f6ea9c';

import {
  PULSE_COLORS as colors,
  DEVICE_W as width,
  DEVICE_H as height,
  pulseMaterials,
  cutInterior,
} from './pulse-materials.js?v=4aaa06f6ea9c';

const names = ['', '', '', 'TRIPLE', 'QUAD', 'QUINT'];
const asset = new URL('../../assets/pulse/targets.webp?v=eb994532877b', import.meta.url);
let pendingArt;
export function loadPulseArt() {
  if (!pendingArt)
    pendingArt = Promise.all(
      [asset, new URL('../../assets/pulse/arena.webp?v=5b23c45e35db', import.meta.url)].map(
        (url) =>
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(Error('Arena artwork unavailable'));
            image.src = url;
          }),
      ),
    ).catch((error) => {
      pendingArt = null;
      throw error;
    });
  return pendingArt;
}
function capPush(list, item, max) {
  if (list.length >= max) list.shift();
  list.push(item);
}
function tile(w, h, paint) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  paint(el.getContext('2d'));
  return el;
}

export function pulseRenderer(canvas, atlas, quiet, arena = null) {
  const c = canvas.getContext('2d');
  const materials = pulseMaterials(atlas);
  // Soft vapor uses a half-world-resolution accumulation pass; devices and UI stay at full DPR.
  const vaporLayer = tile(W / 2, H / 2, () => {}),
    vaporContext = vaporLayer.getContext('2d');
  const piecePool = [];
  const pieces = [],
    sparks = [],
    rings = [],
    labels = [],
    trail = [],
    flashes = [],
    vapor = [],
    arcs = [];
  const glows = colors.map((color) =>
    tile(96, 96, (ctx) => {
      const g = ctx.createRadialGradient(48, 48, 1, 48, 48, 48);
      g.addColorStop(0, color + 'a6');
      g.addColorStop(0.2, color + '42');
      g.addColorStop(0.55, color + '17');
      g.addColorStop(1, color + '00');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 96, 96);
    }),
  );
  const shadow = tile(96, 96, (ctx) => {
    const g = ctx.createRadialGradient(48, 48, 4, 48, 48, 48);
    g.addColorStop(0, '#01040bd4');
    g.addColorStop(0.45, '#01040b90');
    g.addColorStop(1, '#01040b00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
  });
  const light = tile(180, 360, (ctx) => {
    const g = ctx.createRadialGradient(22, 23, 2, 65, 115, 240);
    g.addColorStop(0, '#6cfff026');
    g.addColorStop(0.45, '#45b7ff07');
    g.addColorStop(1, '#00112500');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 180, 360);
    const v = ctx.createRadialGradient(90, 150, 50, 90, 180, 210);
    v.addColorStop(0, '#01040c00');
    v.addColorStop(1, '#01040c85');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 180, 360);
  });
  // Blurred spill, bevel glints and particle sprites are cached, never filtered per frame.
  const facets = colors.map((color) =>
    tile(20, 20, (ctx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(2, 8);
      ctx.lineTo(12, 3);
      ctx.lineTo(18, 11);
      ctx.lineTo(8, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffffaa';
      ctx.beginPath();
      ctx.moveTo(2, 8);
      ctx.lineTo(12, 3);
      ctx.lineTo(9, 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#07142477';
      ctx.beginPath();
      ctx.moveTo(9, 10);
      ctx.lineTo(18, 11);
      ctx.lineTo(8, 16);
      ctx.closePath();
      ctx.fill();
    }),
  );
  const motes = Array.from({ length: 22 }, (_, i) => ({
    x: 15 + ((i * 83.71) % 330),
    y: (i * 137.3) % H,
    speed: 3 + (i % 5),
    phase: i * 1.71,
  }));
  const banner = tile(256, 68, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, '#06152200');
    g.addColorStop(0.22, '#061522b8');
    g.addColorStop(0.5, '#0b2230d9');
    g.addColorStop(0.78, '#061522b8');
    g.addColorStop(1, '#06152200');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 68);
  });
  let timeGlint = null,
    last = 0,
    serial = 0,
    announcement = null,
    bonus = null;
  let impact = null,
    launchAt = -Infinity,
    cameraX = 0,
    cameraY = 0;
  let brokenBomb = null,
    pulseUntil = -Infinity,
    pulseStarted = -Infinity;
  canvas.dataset.pulse = 'false';
  let scaleX = 1,
    scaleY = 1,
    paintedRush = null;
  const roomLight = light.toDataURL();
  canvas.style.backgroundSize = '100% 100%';
  canvas.style.backgroundRepeat = 'no-repeat';
  canvas.style.willChange = 'transform';
  function paintRoom(mode) {
    if (!arena || paintedRush === mode) return;
    paintedRush = mode;
    const tint = mode === 'pulse' ? '#e628e34a' : mode ? '#dfad4820' : '#41e5d918';
    const opposite = mode === 'pulse' ? '#1d91ff35' : '#1118340a';
    canvas.style.backgroundImage = `url("${roomLight}"), radial-gradient(ellipse at 0% 25%, ${tint}, transparent 65%), radial-gradient(ellipse at 100% 70%, ${opposite}, transparent 60%), url("${arena.src}")`;
  }
  paintRoom(false);
  let frozenAt = null,
    frozenTotal = 0;
  // Freeze only presentation while paused. Physics and pointer events are never stopped.
  const clock = (now) => (frozenAt ?? now) - frozenTotal;
  function setPaused(paused, now = performance.now()) {
    if (paused && frozenAt === null) frozenAt = now;
    else if (!paused && frozenAt !== null) {
      frozenTotal += now - frozenAt;
      frozenAt = null;
    }
  }
  function reset() {
    for (const p of pieces) if (piecePool.length < 40) piecePool.push(p.image);
    pieces.length =
      sparks.length =
      rings.length =
      labels.length =
      trail.length =
      flashes.length =
      vapor.length =
      arcs.length =
        0;
    timeGlint = announcement = bonus = impact = null;
    brokenBomb = null;
    pulseUntil = pulseStarted = -Infinity;
    canvas.dataset.pulse = 'false';
    frozenAt = null;
    frozenTotal = 0;
    launchAt = performance.now();
    cameraX = cameraY = 0;
    canvas.style.transform = 'none';
    paintRoom(false);
    serial++;
    last = 0;
  }
  function resize() {
    const { width: w, height: h } = canvas.getBoundingClientRect();
    const d = Math.min(2, window.devicePixelRatio || 1);
    scaleX = w / W;
    scaleY = h / H;
    canvas.width = Math.max(1, Math.round(w * d));
    canvas.height = Math.max(1, Math.round(h * d));
    for (const p of pieces) {
      if (p.image.width < fragmentResolution()) {
        piecePool.push(p.image);
        p.image = cutSprite(p);
      }
    }
  }
  function sprite(skin) {
    c.drawImage(
      atlas,
      (atlas.width / 10) * skin,
      0,
      atlas.width / 10,
      atlas.height,
      -width / 2,
      -height / 2,
      width,
      height,
    );
  }
  function addTrail(x, y, starts = false) {
    if (starts) serial++;
    const time = clock(performance.now()),
      prev = trail.at(-1);
    const speed =
      !prev || starts ? 0.5 : Math.min(4, Math.hypot(x - prev.x, y - prev.y) / Math.max(4, time - prev.time));
    capPush(trail, { x, y, stroke: serial, time, speed }, 64);
  }
  function label(text, x, y, color, now, perfect = false, key = null) {
    const index = key === null ? -1 : labels.findIndex((p) => p.key === key);
    if (index >= 0) labels.splice(index, 1);
    capPush(labels, { text, x, y, color, time: now, perfect, key }, 10);
  }
  function kick(power, now, nx = 0.6, ny = -0.8) {
    if (quiet) return;
    // Accumulation is bounded even when one stroke cuts an entire formation.
    const length = Math.hypot(nx, ny) || 1;
    impact = {
      power: Math.min(6, Math.max(power, impact && now - impact.time < 90 ? impact.power : 0)),
      time: now,
      nx: nx / length,
      ny: ny / length,
    };
  }
  function event(e) {
    const now = clock(performance.now());
    if (e.kind === 'time') {
      bonus = { text: '+' + e.seconds + 's', time: now };
      return;
    }
    if (e.kind === 'combo' || e.kind === 'treasure' || e.kind === 'rush') {
      const text =
        e.kind === 'combo' ? names[e.count] || 'FLAWLESS ×' + e.count : e.kind === 'rush' ? 'PULSE RUSH' : 'TREASURE';
      announcement = {
        text,
        sub:
          e.kind === 'combo'
            ? '+' + e.bonus + ' COMBO BONUS'
            : e.kind === 'rush'
              ? 'FIVE SECONDS · ALL TARGETS'
              : 'CHAIN THE FORMATION',
        time: now,
        color: e.kind === 'combo' ? '#ffc1ef' : '#ffe1a1',
      };
      if (e.kind === 'combo' && e.count >= 4) {
        if (now >= pulseUntil) {
          pulseStarted = now;
          announcement.text = 'PULSE MODE';
          announcement.sub = e.count + ' CUTS · +' + e.bonus + ' COMBO BONUS';
          announcement.color = '#a5fff4';
        }
        pulseUntil = now + 4800;
      }
      kick(e.kind === 'combo' ? 2.6 : 3.2, now);
      if (e.kind !== 'rush') return;
    }
    if (!e.target) return;
    const a = e.target,
      color = colors[a.skin],
      blast = e.kind === 'bomb',
      perfect = e.grade === 'perfect';
    const normalX = e.nx ?? 0,
      normalY = e.ny ?? 1;
    capPush(rings, { x: e.x, y: e.y, color, time: now, blast, perfect }, 12);
    capPush(
      flashes,
      { x: e.x, y: e.y, skin: a.skin, angle: Math.atan2(normalY, normalX) + Math.PI / 2, time: now, blast, perfect },
      12,
    );
    kick(blast ? 6 : perfect ? 2.1 : 1.05, now, normalX, normalY);
    if (e.kind === 'gold' && e.count === 1)
      announcement = { text: 'STAR PULSE', sub: 'CROSS IT AGAIN TO CHARGE', time: now, color: '#ffe09c' };
    if (e.kind === 'gold') label('★ ×' + e.count, e.x, e.y - 31, color, now, true, a.id);
    if (blast) brokenBomb = a.id;
    if (e.kind === 'slice' || e.kind === 'rush' || blast) {
      const ca = Math.cos(a.angle),
        sa = Math.sin(a.angle);
      const lx = (e.x - a.x) * ca + (e.y - a.y) * sa,
        ly = -(e.x - a.x) * sa + (e.y - a.y) * ca;
      const nx = normalX * ca + normalY * sa,
        ny = -normalX * sa + normalY * ca;
      for (const sign of [-1, 1])
        addPiece({
          x: a.x,
          y: a.y,
          angle: a.angle,
          skin: a.skin,
          start: now,
          // Crisp local hit-stop: freeze severed hardware, never the simulation or input.
          hold: quiet ? 0 : perfect ? 0.038 : 0.026,
          vx: (a.peakX - a.startX) * 0.85 + sign * normalX * (blast ? 165 : 92),
          vy:
            (a.holdAt >= 0 ? 0 : (2 * (H + 32 - a.peakY) * ((a.age || 0) / 62 - 1) * 60) / 62) +
            sign * normalY * (blast ? 130 : 74),
          spin: sign * (blast ? 4 : 2.7) + a.spin,
          lx,
          ly,
          nx,
          ny,
          sign,
        });
      if (perfect) timeGlint = { x: e.x, y: e.y, start: now };
      if (e.kind === 'slice')
        label(
          (e.grade === 'cut' ? '' : e.grade.toUpperCase() + '  ') + '+' + e.points,
          e.x,
          e.y - 23,
          color,
          now,
          perfect,
        );
    }
    if (quiet) return;
    if (e.kind === 'slice' || e.kind === 'rush' || blast) {
      for (let i = 0; i < (blast ? 2 : 1); i++) {
        const sign = i % 2 ? 1 : -1,
          spread = (i - 2) * 0.55;
        capPush(
          vapor,
          {
            x: e.x,
            y: e.y,
            start: now,
            skin: a.skin,
            variant: (a.id + i) % 3,
            vx: normalX * sign * (30 + i * 9) + normalY * spread * 20,
            vy: normalY * sign * (22 + i * 6) - normalX * spread * 20 - 25,
            size: (blast ? 92 : perfect ? 68 : 58) + i * 8,
            angle: a.angle + i * 1.63,
            spin: sign * (0.5 + i * 0.12),
            life: 0.78 + (i % 3) * 0.17,
          },
          36,
        );
      }
      // Branch geometry is generated at impact; no random flicker in the game loop.
      for (let i = 0; i < (blast ? 6 : perfect ? 4 : 3); i++) {
        const angle = Math.atan2(normalY, normalX) + i * Math.PI * 0.72;
        const length = (blast ? 56 : 26) + Math.random() * 24;
        const points = [[0, 0]];
        for (let j = 1; j <= 5; j++) {
          const along = (j / 5) * length,
            across = j === 5 ? 0 : (Math.random() - 0.5) * 11;
          points.push([
            Math.cos(angle) * along - Math.sin(angle) * across,
            Math.sin(angle) * along + Math.cos(angle) * across,
          ]);
        }
        capPush(arcs, { x: e.x, y: e.y, points, skin: a.skin, time: now }, 40);
      }
    }
    const count = blast ? 32 : e.kind === 'rush' ? 24 : perfect ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2,
        speed = 24 + Math.random() * (blast ? 235 : 115);
      capPush(
        sparks,
        {
          x: e.x,
          y: e.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 16,
          start: now,
          skin: a.skin,
          size: 0.9 + Math.random() * 2.2,
          angle,
          spin: (i % 2 ? 1 : -1) * (2 + (i % 4)),
          chip: i % 3 === 0,
          life: 0.38 + (i % 4) * 0.075,
        },
        128,
      );
    }
  }
  function ambience(now, rushing, overdrive) {
    c.globalAlpha = 1;
    // The room and its broad lighting stay in a composited background layer.
    // Only small, moving light accents and motes need painting every frame.
    paintRoom(overdrive ? 'pulse' : rushing);
    const pulseState = String(overdrive);
    if (canvas.dataset.pulse !== pulseState) canvas.dataset.pulse = pulseState;
    if (overdrive) drawOverdrive(now);
    if (rushing) {
      c.globalAlpha = quiet ? 0.3 : 0.3 + Math.sin(now / 1200) * 0.06;
      c.drawImage(glows[8], -40, H - 100, 140, 140);
      c.drawImage(glows[8], W - 100, 110, 140, 140);
    }
    if (!quiet)
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i],
          y = (((m.y - (now / 1000) * m.speed) % H) + H) % H;
        c.globalAlpha = 0.12 + 0.17 * (0.5 + 0.5 * Math.sin(now / 1700 + m.phase));
        c.fillStyle = i % 5 === 0 ? '#ffe4ac' : '#b2f0ec';
        c.fillRect(m.x + Math.sin(now / 3100 + m.phase) * 6, y, i % 3 ? 0.75 : 1.3, i % 3 ? 0.75 : 1.3);
      }
    c.globalAlpha = 1;
  }
  function drawVapor(now) {
    const ctx = vaporContext;
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    ctx.clearRect(0, 0, W, H);
    let left = W,
      top = H,
      right = 0,
      bottom = 0;
    let visible = false;
    for (const p of vapor) {
      const t = Math.max(0, (now - p.start - 26) / 1000),
        u = t / p.life;
      if (u >= 1) continue;
      visible = true;
      const expansion = 0.52 + outCubic(u) * 1.8,
        size = p.size * expansion;
      const curl = Math.sin(u * Math.PI * 1.7) * 9;
      ctx.save();
      const x = p.x + p.vx * t + Math.cos(p.angle) * curl,
        y = p.y + p.vy * t - 17 * t * t + Math.sin(p.angle) * curl;
      left = Math.min(left, x - size * 0.72);
      right = Math.max(right, x + size * 0.72);
      top = Math.min(top, y - size * 0.72);
      bottom = Math.max(bottom, y + size * 0.72);
      ctx.translate(x, y);
      ctx.rotate(p.angle + p.spin * t);
      ctx.globalAlpha = Math.min(1, 0.38 + u * 8) * (1 - u) ** 1.5 * 0.95;
      ctx.drawImage(materials.vapor[p.skin][p.variant], -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    if (visible) {
      left = Math.max(0, Math.floor(left / 2) * 2);
      top = Math.max(0, Math.floor(top / 2) * 2);
      right = Math.min(W, Math.ceil(right / 2) * 2);
      bottom = Math.min(H, Math.ceil(bottom / 2) * 2);
      const w = right - left,
        h = bottom - top;
      if (w > 0 && h > 0) c.drawImage(vaporLayer, left / 2, top / 2, w / 2, h / 2, left, top, w, h);
    }
  }
  function drawArcs(now) {
    for (const p of arcs) {
      const t = (now - p.time) / 220;
      if (t < 0 || t >= 1) continue;
      c.save();
      c.translate(p.x, p.y);
      c.globalAlpha = (1 - t) ** 2;
      c.beginPath();
      p.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = colors[p.skin] + '55';
      c.lineWidth = 3.6;
      c.stroke();
      c.strokeStyle = '#d7fffc';
      c.lineWidth = 0.7;
      c.stroke();
      c.restore();
    }
  }
  function drawOverdrive(now) {
    const intensity = Math.min(clamp01((now - pulseStarted) / 280), clamp01((pulseUntil - now) / 650));
    const beat = quiet ? 0.5 : 0.5 + 0.5 * Math.sin(now / 240);
    c.save();
    c.globalAlpha = intensity * (0.35 + beat * 0.1);
    c.drawImage(glows[5], -75, H * 0.34, 165, 300);
    c.drawImage(glows[4], W - 90, H * 0.22, 165, 300);
    // Equalizer lives on the perimeter, leaving the collision area calm and legible.
    for (let i = 0; i < 24; i++) {
      const wave = quiet ? 0.5 : 0.5 + 0.5 * Math.sin(now / 210 + i * 0.76) * Math.cos(now / 350 - i * 0.31);
      const h = 3 + wave * 19,
        x = 17 + (i * (W - 34)) / 24;
      c.globalAlpha = intensity * 0.55;
      c.fillStyle = i % 3 ? '#56ffea' : '#ff62d4';
      c.fillRect(x, H - 17 - h, 2.5, h);
      c.globalAlpha = intensity * 0.08;
      c.fillRect(x - 2, H - 20 - h, 6.5, h + 4);
    }
    c.globalAlpha = intensity * 0.65;
    c.strokeStyle = '#b476ff';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(5, H * 0.2);
    c.lineTo(5, H * 0.79);
    c.moveTo(W - 5, H * 0.17);
    c.lineTo(W - 5, H * 0.77);
    c.stroke();
    c.globalAlpha = intensity;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 8px system-ui';
    c.fillStyle = '#b2fff3';
    c.fillText('P U L S E   M O D E', W / 2, H - 52);
    c.fillStyle = '#22324a';
    c.fillRect(W / 2 - 32, H - 43, 64, 1.5);
    c.fillStyle = '#7bffe5';
    c.fillRect(W / 2 - 32, H - 43, 64 * clamp01((pulseUntil - now) / 4800), 1.5);
    c.restore();
  }
  function fragmentResolution() {
    return (canvas.width / W) * width > 128 ? 256 : 128;
  }
  function cutSprite(p) {
    const image = piecePool.pop() || document.createElement('canvas');
    const resolution = fragmentResolution();
    if (image.width !== resolution || image.height !== resolution * 1.25) {
      image.width = resolution;
      image.height = resolution * 1.25;
    }
    const ctx = image.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, image.width, image.height);
    ctx.setTransform(image.width / width, 0, 0, image.height / height, image.width / 2, image.height / 2);
    ctx.save();
    ctx.translate(p.lx, p.ly);
    ctx.rotate(Math.atan2(p.ny, p.nx));
    ctx.beginPath();
    ctx.rect(p.sign < 0 ? -100 : 0, -100, 100, 200);
    ctx.clip();
    ctx.rotate(-Math.atan2(p.ny, p.nx));
    ctx.translate(-p.lx, -p.ly);
    ctx.drawImage(
      atlas,
      (atlas.width / 10) * p.skin,
      0,
      atlas.width / 10,
      atlas.height,
      -width / 2,
      -height / 2,
      width,
      height,
    );
    materials.screen(ctx, p.skin, p.start, 0);
    ctx.restore();
    cutInterior(ctx, p);
    return image;
  }
  function addPiece(p) {
    // Bound and reuse surfaces: arbitrary cut masks are rasterized once at device
    // resolution instead of reopening two antialiased clips on every animation frame.
    while (pieces.length && (pieces.length >= 40 || p.start - pieces[0].start > 860)) {
      if (piecePool.length < 40) piecePool.push(pieces.shift().image);
      else pieces.shift();
    }
    p.image = cutSprite(p);
    pieces.push(p);
  }
  function drawPiece(p, now) {
    const age = (now - p.start) / 1000;
    if (age < 0 || age > 0.86) return;
    const t = Math.max(0, age - p.hold);
    c.save();
    c.globalAlpha = clamp01((0.86 - age) * 3.4);
    c.translate(p.x + p.vx * t, p.y + p.vy * t + 250 * t * t);
    c.rotate(p.angle + p.spin * t);
    c.scale(0.88 + 0.12 * Math.cos(t * 7), 1);
    c.drawImage(p.image, -width / 2, -height / 2, width, height);
    c.restore();
  }
  function drawTarget(a, tick, fraction, now) {
    const p = pulsePose(a, tick, fraction),
      age = tick - a.born + fraction;
    const altitude = clamp01((H - p.y) / 440);
    c.save();
    c.globalAlpha = 0.55;
    c.drawImage(shadow, p.x - 27 + 5 * altitude, p.y - 19 + 14 * altitude, 55 + 8 * altitude, 53 + 8 * altitude);
    c.restore();
    if (!quiet && age < 25) {
      c.save();
      c.globalAlpha = 0.8 * (1 - age / 25);
      c.translate(a.startX, H - 15);
      c.scale(1.6, 0.2);
      c.drawImage(glows[a.skin], -38, -38, 76, 76);
      c.restore();
    }
    c.save();
    c.translate(p.x, p.y);
    c.globalAlpha = a.skin === 8 ? 0.85 : 0.4;
    c.drawImage(glows[a.skin], -36, -36, 72, 72);
    c.globalAlpha = 1;
    c.rotate(p.angle);
    sprite(a.skin);
    materials.screen(c, a.skin, quiet ? 0 : now, a.id);
    materials.sheen(c, a.skin, p.angle);
    if (a.skin === 9 && !quiet) {
      // Small incandescent fuse, safely distinct from the colored target trails.
      c.globalCompositeOperation = 'screen';
      c.globalAlpha = 0.62 + Math.sin(now / 95 + a.id) * 0.15;
      c.drawImage(glows[9], -6, -44, 25, 25);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    if (a.skin === 8) {
      for (let j = 0; j < 7; j++) {
        c.strokeStyle = j < a.hits ? '#fff4cc' : '#b58c417f';
        c.lineWidth = j < a.hits ? 2 : 1;
        c.beginPath();
        c.arc(0, 0, 28, -Math.PI / 2 + (j * Math.PI * 2) / 7 + 0.07, -Math.PI / 2 + ((j + 1) * Math.PI * 2) / 7 - 0.07);
        c.stroke();
      }
      for (let j = 0; j < a.hits; j++) {
        const y = -14 + j * 4;
        c.strokeStyle = '#ffe6ab';
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(-9, y + 3);
        c.lineTo(-2, y);
        c.lineTo(3, y + 1);
        c.lineTo(9, y - 3);
        c.stroke();
      }
    }
    c.restore();
  }
  function drawTrail(now) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1],
        b = trail[i],
        age = (now - a.time) / 155;
      if (age >= 1 || a.stroke !== b.stroke) continue;
      const prev = i > 1 && trail[i - 2].stroke === a.stroke ? trail[i - 2] : a;
      const next = i + 1 < trail.length && trail[i + 1].stroke === b.stroke ? trail[i + 1] : b;
      // Midpoint smoothing removes jagged joins without waiting for another input sample.
      c.beginPath();
      c.moveTo(prev === a ? a.x : (prev.x + a.x) / 2, prev === a ? a.y : (prev.y + a.y) / 2);
      c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
      if (next === b) c.lineTo(b.x, b.y);
      const fade = (1 - age) ** 1.4,
        core = bladeWidth(b.speed, age);
      c.globalAlpha = fade * 0.22;
      c.strokeStyle = now < pulseUntil ? '#b95cff' : '#43e7ff';
      c.lineWidth = core * 5 + 0.6;
      c.stroke();
      c.globalAlpha = fade * 0.7;
      c.strokeStyle = '#65fff1';
      c.lineWidth = core * 1.8 + 0.4;
      c.stroke();
      c.globalAlpha = fade;
      c.strokeStyle = '#edfffd';
      c.lineWidth = core * 0.6 + 0.2;
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  function draw(s, wallNow, fraction = 0) {
    const now = clock(wallNow),
      rushing = s.rushUntil > s.tick && !s.end,
      overdrive = now < pulseUntil && !s.end;
    const f = s.end || frozenAt !== null ? 0 : clamp01(fraction);
    c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    c.clearRect(0, 0, W, H);
    cameraX = cameraY = 0;
    if (impact && !quiet) {
      const t = (now - impact.time) / 300;
      if (t >= 0 && t < 1) {
        const amplitude = impact.power * (1 - t) ** 3;
        const along = Math.sin(t * 31) * amplitude,
          across = Math.cos(t * 39) * amplitude * 0.25;
        cameraX = along * impact.nx - across * impact.ny;
        cameraY = along * impact.ny + across * impact.nx;
      }
    }
    // Keep the composited room on physical pixels. Fractional camera offsets would
    // resample the entire portrait surface and soften the artwork on every shake.
    const pixelX = canvas.width / W,
      pixelY = canvas.height / H;
    cameraX = Math.round(cameraX * pixelX) / pixelX;
    cameraY = Math.round(cameraY * pixelY) / pixelY;
    canvas.style.transform =
      cameraX || cameraY ? `translate3d(${cameraX * scaleX}px, ${cameraY * scaleY}px, 0)` : 'none';
    c.save();
    ambience(now, rushing, overdrive);
    if (rushing) {
      c.globalAlpha = quiet ? 0.5 : 0.6 + 0.15 * Math.sin(now / 330);
      c.strokeStyle = '#edc784';
      c.lineWidth = 1.6;
      c.strokeRect(5, 6, W - 10, H - 12);
      c.globalAlpha = 1;
      if (!quiet)
        for (let i = 0; i < 8; i++) {
          const t = (now / 1800 + i / 8) % 1;
          c.globalAlpha = Math.sin(Math.PI * t) * 0.6;
          c.fillStyle = '#ffe6b0';
          c.fillRect(i % 2 ? W - 8 : 6, H * (1 - t), 1, 18 + i * 2);
        }
      c.globalAlpha = 1;
    }
    if (!quiet) drawVapor(now);
    for (const p of pieces) drawPiece(p, now);
    for (const a of s.targets) if (a.born <= s.tick && a.id !== brokenBomb) drawTarget(a, s.tick, f, now);
    for (const p of sparks) {
      const t = (now - p.start) / 1000;
      if (t < 0 || t > p.life) continue;
      const x = p.x + p.vx * t,
        y = p.y + p.vy * t + 110 * t * t;
      c.globalAlpha = (1 - t / p.life) ** 1.4;
      if (p.chip) {
        c.save();
        c.translate(x, y);
        c.rotate(p.angle + p.spin * t);
        const size = p.size * 2.7;
        c.drawImage(facets[p.skin], -size / 2, -size / 2, size, size);
        c.restore();
      } else {
        c.strokeStyle = colors[p.skin];
        c.lineWidth = p.size * 0.65;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + p.vx * 0.025, y + p.vy * 0.025);
        c.stroke();
      }
    }
    if (!quiet) drawArcs(now);
    for (const p of rings) {
      const t = (now - p.time) / 530;
      if (t < 0 || t > 1) continue;
      c.globalAlpha = (1 - t) ** 2 * (quiet ? 0.35 : 0.75);
      c.strokeStyle = p.color;
      c.lineWidth = p.blast ? 3 * (1 - t) + 0.5 : 0.8;
      c.beginPath();
      c.arc(p.x, p.y, 4 + outCubic(t) * (p.blast ? 140 : p.perfect ? 32 : 22), 0, Math.PI * 2);
      c.stroke();
    }
    if (!quiet)
      for (const p of flashes) {
        const t = (now - p.time) / (p.blast ? 420 : 230);
        if (t < 0 || t > 1) continue;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.angle);
        c.globalCompositeOperation = 'screen';
        c.globalAlpha = (1 - t) ** 2 * 0.8;
        const size = (p.blast ? 180 : p.perfect ? 95 : 64) * (0.7 + outCubic(t) * 0.3);
        c.drawImage(glows[p.skin], -size / 2, -size / 2, size, size);
        c.scale(1, 0.055);
        c.globalAlpha = (1 - t) ** 2;
        c.drawImage(glows[p.skin], -size * 0.65, -size / 2, size * 1.3, size);
        c.restore();
      }
    c.globalAlpha = 1;
    drawTrail(now);
    c.restore();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of labels) {
      const t = (now - p.time) / 800;
      if (t < 0 || t > 1) continue;
      const y = p.y - (quiet ? 0 : 26 * outCubic(t));
      // A combo headline takes priority over per-item grades in its own text band.
      if (announcement && now - announcement.time < 1250 && y > 124 && y < 206) continue;
      c.save();
      c.globalAlpha = clamp01((1 - t) * 3);
      c.translate(Math.max(62, Math.min(W - 62, p.x)), y);
      const scale = quiet ? 1 : 0.75 + 0.25 * spring(t / 0.44);
      c.scale(scale, scale);
      c.font = 'italic 850 ' + (p.perfect ? 13 : 11) + 'px system-ui';
      c.strokeStyle = '#05111be6';
      c.lineWidth = 3;
      c.strokeText(p.text, 0, 0);
      c.fillStyle = p.perfect ? '#f2fff5' : p.color;
      c.fillText(p.text, 0, 0);
      if (p.perfect) {
        c.fillStyle = p.color;
        c.globalAlpha *= 0.8;
        c.fillRect(-17, 10, 34, 1);
      }
      c.restore();
    }
    if (announcement) {
      const t = (now - announcement.time) / 1250;
      if (t >= 0 && t < 1) {
        c.save();
        c.globalAlpha = clamp01(t * 14) * clamp01((1 - t) * 5);
        c.translate(W / 2, 163 + (quiet ? 0 : 10 * (1 - outCubic(t / 0.18))));
        const scale = quiet ? 1 : 0.86 + 0.14 * spring(t / 0.4);
        c.scale(scale, scale);
        c.drawImage(banner, -128, -30, 256, 67);
        c.fillStyle = announcement.color;
        c.fillRect(-106, -30, 212, 1);
        c.font = 'italic 900 25px system-ui';
        c.fillText(announcement.text, 0, -4);
        c.font = '700 8px system-ui';
        c.fillStyle = '#d5eeed';
        c.fillText(announcement.sub, 0, 20);
        c.restore();
      }
    }
    if (timeGlint && !quiet) {
      const t = (now - timeGlint.start) / 460;
      if (t >= 0 && t < 1) {
        const e = t * t * (3 - 2 * t),
          x = timeGlint.x + (W - 44 - timeGlint.x) * e,
          y = timeGlint.y + (84 - timeGlint.y) * e - 50 * Math.sin(Math.PI * t);
        c.globalAlpha = Math.sin(Math.PI * t);
        c.drawImage(glows[2], x - 13, y - 13, 26, 26);
        c.globalAlpha = 1;
        c.fillStyle = '#d2fff2';
        c.beginPath();
        c.arc(x, y, 2.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (bonus && now - bonus.time < 850) {
      const t = (now - bonus.time) / 850;
      c.globalAlpha = clamp01((1 - t) * 4);
      c.fillStyle = '#a7fff1';
      c.font = 'bold 12px system-ui';
      c.fillText(bonus.text, W - 43, 107 - (quiet ? 0 : 6 * outCubic(t)));
      c.globalAlpha = 1;
    }
    if (!quiet && now - launchAt < 450) {
      c.globalAlpha = 0.22 * (1 - outCubic((now - launchAt) / 450));
      c.fillStyle = '#8affea';
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
    }
    if (now - last > 900) {
      for (const [arr, field, ttl] of [
        [pieces, 'start', 860],
        [sparks, 'start', 610],
        [rings, 'time', 530],
        [flashes, 'time', 420],
        [labels, 'time', 800],
        [trail, 'time', 155],
        [vapor, 'start', 1120],
        [arcs, 'time', 220],
      ])
        while (arr.length && now - arr[0][field] > ttl) {
          const expired = arr.shift();
          if (arr === pieces && piecePool.length < 40) piecePool.push(expired.image);
        }
      last = now;
    }
  }
  // Camera feedback is undone before collision testing, so a shake cannot move the aim.
  function inputPoint(x, y) {
    return { x: x - cameraX, y: y - cameraY };
  }
  function setReducedMotion(value) {
    quiet = !!value;
    if (quiet) {
      impact = null;
      cameraX = cameraY = 0;
      canvas.style.transform = 'none';
      sparks.length = flashes.length = vapor.length = arcs.length = 0;
    }
  }
  return {
    draw,
    event,
    resize,
    addTrail,
    reset,
    setPaused,
    inputPoint,
    setReducedMotion,
    ready: materials.ready,
    destroy: materials.dispose,
  };
}
