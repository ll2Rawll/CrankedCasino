import { sectionAt } from '../../supabase/functions/beat-score/charts.js?v=deccc945738e';

export const BW = 360,
  BH = 720;
const NOTE_TOP = 300;
const colors = ['#78fff0', '#ffc1fb'];
const palette = { garden: ['#65ffe6', '#ff80e4'], chrome: ['#8feaff', '#ffbd64'], sugar: ['#aaffef', '#ffa9e7'] };
const stages = {
  garden: new URL('../../assets/beat/garden-stage.webp?v=db354d618c8a', import.meta.url).href,
  chrome: new URL('../../assets/beat/chrome-stage.webp?v=292268d289f1', import.meta.url).href,
  sugar: new URL('../../assets/beat/sugar-stage.webp?v=4887c0e29ba3', import.meta.url).href,
};
export const beatCovers = {
  garden: new URL('../../assets/beat/garden-cover.webp?v=68c6fbbe9226', import.meta.url).href,
  chrome: new URL('../../assets/beat/chrome-cover.webp?v=13ef3952235c', import.meta.url).href,
  sugar: new URL('../../assets/beat/sugar-cover.webp?v=4d4b5b44b740', import.meta.url).href,
};
const atlasUrl = new URL('../../assets/beat/bloom-atlas.webp?v=e1a84738b2ba', import.meta.url).href;
const images = new Map();
function load(url) {
  if (!images.has(url))
    images.set(
      url,
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => {
          images.delete(url);
          reject(Error('Stage artwork could not load'));
        };
        img.src = url;
      }),
    );
  return images.get(url);
}
export const loadBeatArt = (world) => Promise.all([load(stages[world]), load(atlasUrl)]);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const smooth = (x) => x * x * (3 - 2 * x);
function shape(c, lane, r) {
  c.beginPath();
  if (lane === 0) c.arc(0, 0, r, 0, Math.PI * 2);
  else {
    c.moveTo(0, -r);
    c.quadraticCurveTo(r * 0.18, -r * 0.8, r, 0);
    c.quadraticCurveTo(r * 0.8, r * 0.18, 0, r);
    c.quadraticCurveTo(-r * 0.18, r * 0.8, -r, 0);
    c.quadraticCurveTo(-r * 0.8, -r * 0.18, 0, -r);
  }
  c.closePath();
}
function gem(lane, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const x = c.getContext('2d');
  x.scale(1.5, 1.5);
  x.translate(64, 64);
  let g = x.createRadialGradient(0, 0, 4, 0, 0, 61);
  g.addColorStop(0, color + 'a0');
  g.addColorStop(0.55, color + '45');
  g.addColorStop(1, color + '00');
  x.fillStyle = g;
  x.fillRect(-64, -64, 128, 128);
  x.save();
  x.scale(1, 0.48);
  shape(x, lane, 35);
  x.fillStyle = '#080c37cc';
  x.translate(0, 17);
  x.fill();
  x.restore();
  shape(x, lane, 35);
  g = x.createLinearGradient(-24, -34, 27, 34);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.15, color);
  g.addColorStop(0.42, '#a2bfed');
  g.addColorStop(0.47, '#253b70');
  g.addColorStop(0.64, color);
  g.addColorStop(1, '#26306c');
  x.fillStyle = g;
  x.fill();
  shape(x, lane, 30);
  g = x.createRadialGradient(-13, -17, 1, 5, 10, 48);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.12, color);
  g.addColorStop(0.45, color + 'c0');
  g.addColorStop(1, '#14213e');
  x.fillStyle = g;
  x.fill();
  x.strokeStyle = '#ffffffa0';
  x.lineWidth = 1.4;
  x.stroke();
  x.save();
  shape(x, lane, 28);
  x.clip();
  x.rotate(-0.45);
  x.fillStyle = '#ffffff60';
  x.fillRect(-35, -22, 70, 9);
  x.fillStyle = '#ffffff25';
  x.fillRect(-35, -9, 70, 3);
  for (let i = 0; i < 19; i++) {
    x.fillStyle = i % 2 ? '#fff4' : '#1e2b4b25';
    x.fillRect(-26 + i * 3, -28 + ((i * 11) % 48), 0.6, 3);
  }
  x.restore();
  x.save();
  shape(x, lane, 28);
  x.clip();
  x.beginPath();
  x.moveTo(-28, -3);
  x.lineTo(-9, 21);
  x.lineTo(12, -23);
  x.lineTo(27, 10);
  x.strokeStyle = '#ffffff30';
  x.lineWidth = 0.8;
  x.stroke();
  x.beginPath();
  x.moveTo(-26, 8);
  x.lineTo(24, 17);
  x.strokeStyle = '#07152c35';
  x.stroke();
  x.restore();
  x.fillStyle = '#ffffff';
  x.beginPath();
  x.arc(-13, -18, 3, 0, Math.PI * 2);
  x.fill();
  return c;
}
function receiver(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.save();
  c.translate(64, 40);
  c.scale(1, 0.57);
  let metal = c.createLinearGradient(-40, -48, 35, 48);
  metal.addColorStop(0, '#eefbff');
  metal.addColorStop(0.12, color);
  metal.addColorStop(0.36, '#263c54');
  metal.addColorStop(0.64, '#101c30');
  metal.addColorStop(1, '#a0b8c4');
  c.fillStyle = metal;
  c.beginPath();
  c.arc(0, 0, 50, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#071327';
  c.beginPath();
  c.arc(0, 0, 45, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = color + 'aa';
  c.lineWidth = 1.4;
  c.stroke();
  c.beginPath();
  c.arc(0, 0, 40, 0, Math.PI * 2);
  c.strokeStyle = '#ffffff2b';
  c.lineWidth = 1;
  c.stroke();
  c.strokeStyle = '#ecfaff6a';
  c.lineWidth = 0.8;
  for (let tick = 0; tick < 24; tick++) {
    const a = (tick * Math.PI) / 12;
    c.beginPath();
    c.moveTo(Math.cos(a) * 46, Math.sin(a) * 46);
    c.lineTo(Math.cos(a) * 49, Math.sin(a) * 49);
    c.stroke();
  }
  c.restore();
  return canvas;
}
export function beatRenderer(canvas) {
  const c = canvas.getContext('2d', { alpha: true });
  const scenery = document.createElement('div'),
    light = document.createElement('div');
  scenery.className = 'bb-scenery';
  light.className = 'bb-light';
  scenery.setAttribute('aria-hidden', 'true');
  scenery.append(light);
  canvas.before(scenery);
  const sculpture = document.createElement('div'),
    poseA = document.createElement('i'),
    poseB = document.createElement('i'),
    orbit = document.createElement('i');
  sculpture.className = 'bb-sculpture';
  poseA.className = poseB.className = 'bb-pose';
  orbit.className = 'bb-orbit';
  sculpture.setAttribute('aria-hidden', 'true');
  sculpture.append(poseA, poseB, orbit);
  canvas.before(sculpture);
  let actorX = 180,
    actorY = 338,
    actorSize = 182,
    pose = -1,
    decorAt = -1000,
    impactAt = -1000;
  let art = null,
    world = 'garden',
    atlas = null,
    reduced = false,
    cosmetic = 'classic',
    width = 0,
    height = 0,
    viewWidth = BW;
  let gems = colors.map((color, i) => gem(i, color)),
    receivers = colors.map(receiver),
    last = 0,
    open = 0,
    burst = 0,
    section = -1,
    headline = '',
    headlineAt = -5000;
  const pads = [
      { flash: 0, label: '', at: 0 },
      { flash: 0, label: '', at: 0 },
    ],
    particles = [],
    ripples = [];
  const pool = Array.from({ length: 96 }, () => ({}));
  let poolIndex = 0;
  function laneX(lane) {
    return viewWidth / 2 + (lane ? 1 : -1) * (88 + Math.max(0, viewWidth - BW) * 0.25);
  }
  function sizeSculpture() {
    const size = (canvas.parentElement.clientHeight * actorSize) / BH;
    sculpture.style.width = sculpture.style.height = size + 'px';
  }
  function resize() {
    const rect = canvas.getBoundingClientRect(),
      dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr),
      h = Math.round(rect.height * dpr);
    if (w !== width || h !== height) {
      width = w;
      height = h;
      canvas.width = w;
      canvas.height = h;
      const old = viewWidth;
      viewWidth = h ? (w / h) * (BH - NOTE_TOP) : BW;
      for (const p of [...particles, ...ripples]) p.x *= viewWidth / old;
      sizeSculpture();
    }
  }
  function setWorld(id, assets) {
    world = id;
    [art, atlas] = assets;
    scenery.style.backgroundImage = `url("${art.src}")`;
    canvas.closest('.bb').dataset.world = id;
    light.style.background = `linear-gradient(to bottom,${palette[id][0]},${palette[id][0]}00 53%)`;
    const row = { garden: 0, chrome: 1, sugar: 2 }[id];
    [actorX, actorY, actorSize] = { garden: [180, 308, 195], chrome: [180, 308, 195], sugar: [180, 308, 195] }[id];
    sculpture.style.left = (actorX / BW) * 100 + '%';
    sculpture.style.top = (actorY / BH) * 100 + '%';
    sizeSculpture();
    for (const image of [poseA, poseB]) {
      image.style.backgroundImage = `url("${atlas.src}")`;
      image.style.backgroundPositionY = row * 50 + '%';
    }
    pose = -1;
    decorAt = -1000;
    gems = palette[id].map((color, i) => gem(i, color));
    receivers = palette[id].map(receiver);
    open = 0;
    section = -1;
  }
  function reset() {
    particles.length = ripples.length = 0;
    open = burst = 0;
    impactAt = -1000;
    section = -1;
    headline = '';
    pads.forEach((p) => {
      p.flash = 0;
      p.label = '';
    });
  }
  function event(e, now) {
    if (e.kind === 'hit') {
      const p = pads[e.lane];
      p.flash = 1;
      p.label = e.grade.toUpperCase();
      p.at = now;
      const color = palette[world][e.lane],
        count = reduced ? 4 : e.grade === 'perfect' ? 16 : 9;
      for (let i = 0; i < count; i++) {
        if (particles.length >= pool.length) particles.shift();
        const v = pool[poolIndex++ % pool.length],
          a = (i / count) * Math.PI * 2 + poolIndex * 0.72,
          speed = 40 + ((i * 31) % 105);
        const occupied = particles.indexOf(v);
        if (occupied >= 0) particles.splice(occupied, 1);
        Object.assign(v, {
          x: laneX(e.lane),
          y: 610,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 70,
          born: now,
          life: 350 + (i % 4) * 70,
          r: 1.8 + (i % 3),
          color,
          lane: e.lane,
        });
        particles.push(v);
      }
      ripples.push({ x: laneX(e.lane), y: 610, born: now, color });
      if (ripples.length > 12) ripples.shift();
      if (e.grade === 'perfect') {
        burst = Math.min(1, burst + 0.16);
        impactAt = now;
      }
    } else if (e.kind === 'miss' || e.kind === 'stray' || (e.kind === 'release' && !e.complete)) {
      const p = pads[e.lane];
      p.label = e.kind === 'stray' ? 'EXTRA TAP' : e.kind === 'release' ? 'HOLD LOST' : 'MISS';
      p.at = now;
      p.flash = -0.45;
    } else if (e.kind === 'combo') {
      headline = e.count + ' IN BLOOM';
      headlineAt = now;
      burst = 1;
    }
  }
  function point(lane, p) {
    // Cubic ribbons fan out, then straighten well before the fixed judgment line.
    const q = clamp(p, 0, 1.18),
      a = lane ? 1 : -1;
    const start = 34 + Math.min(30, Math.max(0, viewWidth - BW) * 0.055),
      spread = Math.abs(laneX(lane) - viewWidth / 2);
    return {
      x: viewWidth / 2 + a * (start + (spread - start) * smooth(clamp(q * 1.4, 0, 1))),
      y: 320 + 290 * q,
      size: 30 + 31 * q,
    };
  }
  function ribbon(lane, from, to, thickness, color) {
    c.beginPath();
    const start = clamp(from, 0, 1.18),
      end = Math.max(start, clamp(to, 0, 1.18)),
      straight = 1 / 1.4,
      p0 = point(lane, start);
    c.moveTo(p0.x, p0.y);
    if (start < straight) {
      const bendEnd = Math.min(end, straight),
        p1 = point(lane, bendEnd),
        span = (bendEnd - start) / 3,
        side = lane ? 1 : -1,
        spread = Math.abs(laneX(lane) - viewWidth / 2),
        inset = 34 + Math.min(30, Math.max(0, viewWidth - BW) * 0.055),
        dx = (q) => side * (spread - inset) * 6 * (q * 1.4) * (1 - q * 1.4) * 1.4;
      c.bezierCurveTo(
        p0.x + dx(start) * span,
        p0.y + 290 * span,
        p1.x - dx(bendEnd) * span,
        p1.y - 290 * span,
        p1.x,
        p1.y,
      );
    }
    if (end > straight) {
      const p1 = point(lane, end);
      c.lineTo(p1.x, p1.y);
    }
    c.lineWidth = thickness;
    c.strokeStyle = color;
    c.lineCap = 'round';
    c.stroke();
  }
  function draw(
    state,
    chart,
    ms,
    now,
    { playing = false, paused = false, keys = ['D', 'K'], motion = false, style = 'classic', accents = [] } = {},
  ) {
    if (!width || !height || !art) return;
    reduced = motion;
    cosmetic = style;
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016;
    last = now;
    const t = Math.max(0, ms),
      beat = t / chart.beatMs,
      part = sectionAt(chart, t),
      drop = ['drop', 'final'].includes(part.kind);
    if (part.index !== section && playing) {
      section = part.index;
      if (drop) {
        headline = part.name.toUpperCase();
        headlineAt = now;
        burst = 1;
      }
    }
    const target = paused
      ? open
      : playing
        ? drop
          ? 1
          : part.kind === 'build'
            ? 0.75
            : state.combo >= 50
              ? 0.5
              : state.combo >= 10
                ? 0.25
                : 0
        : 0;
    open += (target - open) * (1 - Math.exp(-dt * 7));
    if (Math.abs(target - open) < 0.005) open = target;
    burst = Math.max(0, burst - dt * 1.3);
    c.setTransform(height / (BH - NOTE_TOP), 0, 0, height / (BH - NOTE_TOP), 0, (-NOTE_TOP * height) / (BH - NOTE_TOP));
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    const shake = !reduced && burst > 0.8 ? (burst - 0.8) * 4 * Math.sin(now * 0.07) : 0;
    c.clearRect(0, NOTE_TOP, viewWidth, BH - NOTE_TOP);

    // The whole music world breathes, while the scoring plane remains motionless.
    let pulse = 0;
    if (playing && !paused) {
      const near = accents.findLast?.((a) => a[0] <= beat);
      if (near) pulse = Math.exp(-(beat - near[0]) * 10);
      else pulse = Math.exp(-(beat % 1) * 8);
    }
    // Decorations run at 30 Hz; notes/input retain the display's full refresh rate.
    // A short sculpture impact is visual only: the audio clock never stops.
    if (now - decorAt >= 32) {
      decorAt = now;
      scenery.style.transform = shake ? `translateX(${shake.toFixed(2)}px)` : 'translateX(0)';
      light.style.opacity = (reduced ? 0.035 : 0.035 + pulse * 0.045 + burst * 0.045).toFixed(2);

      const frame = clamp(open * 4, 0, 4),
        low = Math.floor(frame),
        mix = frame - low;
      if (pose !== low) {
        pose = low;
        poseA.style.backgroundPositionX = low * 25 + '%';
        poseB.style.backgroundPositionX = Math.min(4, low + 1) * 25 + '%';
      }
      poseA.style.opacity = String(1 - mix);
      poseB.style.opacity = String(mix);
      const lift = reduced || paused ? 0 : Math.sin(now / 650) * 1.5;
      const impactAge = now - impactAt,
        impact =
          reduced || impactAge > 420
            ? 0
            : impactAge < 45
              ? 0.025
              : 0.025 * Math.exp(-(impactAge - 45) / 115) * Math.cos((impactAge - 45) / 42);
      sculpture.style.transform = `translate(-50%,calc(-76% + ${lift.toFixed(2)}px)) scale(${1 + (reduced ? 0 : pulse * 0.018) + impact},${1 - impact * 0.65})`;
    }
    orbit.hidden = cosmetic !== 'halo';
    for (let lane = 0; lane < 2; lane++) {
      ribbon(lane, 0, 1, 34, '#0913296a');
      ribbon(lane, 0, 1, 1.3, palette[world][lane] + '60');
      const p = pads[lane],
        x = laneX(lane),
        down = state?.down[lane] && playing;
      p.flash *= Math.exp(-dt * 9);
      c.drawImage(receivers[lane], x - 64, 570, 128, 80);
      c.globalAlpha = 0.8 + Math.abs(p.flash) * 0.2;
      const impactAge = now - p.at,
        recoil = reduced || impactAge > 420 ? 0 : 3 * Math.exp(-impactAge / 140) * Math.sin(impactAge / 45);
      c.drawImage(gems[lane], x - 32 - recoil, 578 + recoil, 64 + recoil * 2, 64 - recoil * 2);
      c.globalAlpha = 1;
      if (down || p.flash > 0.05) {
        c.save();
        c.globalAlpha = down ? 0.35 : p.flash * 0.5;
        c.fillStyle = palette[world][lane];
        c.beginPath();
        c.ellipse(x, 610, 46, 26, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      c.textAlign = 'center';
      c.font = '600 10px system-ui';
      c.fillStyle = '#f7f4ffb0';
      c.fillText((lane ? 'RIGHT ◇' : 'LEFT ○') + '  ·  ' + keys[lane], x, 667);
      c.font = '800 12px system-ui';
      const age = now - p.at;
      if (age < 600 && p.label) {
        c.globalAlpha = clamp(1 - (age - 200) / 400, 0, 1);
        c.fillStyle = p.flash < 0 ? '#ffadbd' : palette[world][lane];
        c.fillText(p.label, x, 562 - (reduced ? 0 : Math.min(age / 50, 8)));
        c.globalAlpha = 1;
      }
    }
    if (playing || paused) {
      for (const n of state.notes) {
        if (
          !['waiting', 'holding'].includes(n.status) ||
          n.end < t - chart.level.windows[2] ||
          n.at > t + chart.level.lead
        )
          continue;
        const head = n.status === 'holding' ? 1 : 1 - (n.at - ms) / chart.level.lead,
          tail = 1 - (n.end - ms) / chart.level.lead;
        if (head < 0 || head > 1.14) continue;
        const p = point(n.lane, head),
          color = palette[world][n.lane];
        if (n.hold) {
          ribbon(n.lane, Math.max(0, tail), Math.min(1, head), 14, color + '66');
          ribbon(n.lane, Math.max(0, tail), Math.min(1, head), 3, '#ffffffc0');
          const q = point(n.lane, tail);
          if (tail >= 0) {
            c.globalAlpha = 0.8;
            c.drawImage(gems[n.lane], q.x - 19, q.y - 19, 38, 38);
            c.globalAlpha = 1;
          }
        }
        const appear = reduced ? 1 : smooth(clamp(head / 0.08, 0, 1)),
          size = p.size * (0.84 + 0.16 * appear);
        c.globalAlpha = appear;
        c.drawImage(gems[n.lane], p.x - size / 2, p.y - size / 2, size, size);
        c.globalAlpha = 1;
        if (n.hold) {
          c.textAlign = 'center';
          c.fillStyle = '#18253b';
          c.font = '900 9px system-ui';
          c.fillText('Ⅱ', p.x, p.y + 3);
        }
      }
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i],
        age = (now - r.born) / 500;
      if (age > 1) {
        ripples.splice(i, 1);
        continue;
      }
      c.globalAlpha = (1 - age) * 0.6;
      c.strokeStyle = r.color;
      c.lineWidth = 2 * (1 - age) + 0.4;
      c.beginPath();
      c.ellipse(r.x, r.y, 30 + age * 42, 17 + age * 24, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i],
        age = now - p.born;
      if (age > p.life) {
        particles.splice(i, 1);
        continue;
      }
      const s = age / 1000,
        drift = (1 - Math.exp(-s * 2)) / 2,
        fade = 1 - smooth(age / p.life),
        size = p.r * (cosmetic === 'prism' ? 5 : 3.5);
      c.globalAlpha = fade;
      c.drawImage(gems[p.lane], p.x + p.vx * drift - size / 2, p.y + p.vy * drift + s * s * 90 - size / 2, size, size);
    }
    c.globalAlpha = 1;
    if (headline && now - headlineAt < 1800) {
      const age = now - headlineAt;
      c.globalAlpha = Math.min(1, age / 180, (1800 - age) / 400);
      c.textAlign = 'center';
      c.font = '800 15px system-ui';
      c.fillStyle = '#fff6d8';
      c.shadowColor = '#281b60';
      c.shadowBlur = 12;
      c.fillText(headline, viewWidth / 2, 390 - (reduced ? 0 : Math.sin(clamp(age / 1800, 0, 1) * Math.PI) * 5));
      c.shadowBlur = 0;
      c.globalAlpha = 1;
    }
  }
  return { resize, setWorld, reset, event, draw };
}
