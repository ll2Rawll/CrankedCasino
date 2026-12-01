import { sectionAt } from '../../supabase/functions/beat-score/charts-v2.js?v=62c5a341c120';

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
// Rasterized by the browser only when the song or viewport changes. No filters,
// per-frame texture generation or extra particle simulation for the background.
const svgImage = (markup) => `url("data:image/svg+xml,${encodeURIComponent(markup)}")`;
function stageLights(width, colors) {
  const [a, b] = colors,
    mid = width / 2;
  const dust = Array.from({ length: 18 }, (_, i) => {
    const side = 0.04 + (i % 9) * 0.017,
      x = width * (i % 2 ? 1 - side : side),
      y = 200 + ((i * 71) % 420);
    return `<circle cx="${x}" cy="${y}" r="${i % 3 === 0 ? 1.15 : 0.65}" fill="${i % 2 ? a : b}" opacity=".38"/>`;
  }).join('');
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 720" preserveAspectRatio="none">
    <defs>
      <radialGradient id="left" cx="0" cy=".45" r=".75"><stop stop-color="${a}" stop-opacity=".27"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
      <radialGradient id="right" cx="1" cy=".32" r=".8"><stop stop-color="${b}" stop-opacity=".3"/><stop offset="1" stop-color="${b}" stop-opacity="0"/></radialGradient>
      <linearGradient id="beam" x2="0" y2="1"><stop stop-color="${a}" stop-opacity=".2"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></linearGradient>
      <linearGradient id="beam2" x2="0" y2="1"><stop stop-color="${b}" stop-opacity=".22"/><stop offset="1" stop-color="${b}" stop-opacity="0"/></linearGradient>
      <linearGradient id="edge"><stop stop-color="${a}" stop-opacity=".38"/><stop offset=".45" stop-color="${a}" stop-opacity=".03"/><stop offset=".55" stop-color="${b}" stop-opacity=".03"/><stop offset="1" stop-color="${b}" stop-opacity=".38"/></linearGradient>
      <linearGradient id="floor" x2="0" y2="1"><stop stop-color="#080d29" stop-opacity="0"/><stop offset="1" stop-color="#080d29" stop-opacity=".55"/></linearGradient>
    </defs>
    <path fill="url(#left)" d="M0 0H${width}V720H0Z"/><path fill="url(#right)" d="M0 0H${width}V720H0Z"/>
    <path fill="url(#beam)" d="M${width * 0.03} 0H${width * 0.17}L${mid - 36} 400Z"/>
    <path fill="url(#beam2)" d="M${width * 0.83} 0H${width * 0.98}L${mid + 36} 400Z"/>
    <path fill="none" stroke="url(#beam)" stroke-width="1" d="M${width * 0.17} 0L${mid - 36} 400"/>
    <path fill="none" stroke="url(#beam2)" stroke-width="1" d="M${width * 0.83} 0L${mid + 36} 400"/>
    <path fill="url(#floor)" d="M0 380H${width}V720H0Z"/>
    <g fill="none" stroke="url(#edge)">
      <path stroke-width="1" d="M${-width * 0.1} 500Q${mid} 350 ${width * 1.1} 500"/>
      <path stroke-width=".65" opacity=".6" d="M${-width * 0.1} 516Q${mid} 366 ${width * 1.1} 516"/>
      <ellipse cx="${mid}" cy="610" rx="${width * 0.66}" ry="112" opacity=".3"/>
      <ellipse cx="${mid}" cy="610" rx="${width * 0.78}" ry="156" opacity=".2"/>
    </g>${dust}
  </svg>`);
}
function stageHalo([a, b], opacity = 1) {
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" opacity="${opacity}">
    <defs><linearGradient id="ring"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <radialGradient id="wash"><stop stop-color="${a}" stop-opacity=".12"/><stop offset=".65" stop-color="${b}" stop-opacity=".06"/><stop offset="1" stop-color="${b}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="150" cy="150" r="150" fill="url(#wash)"/>
    <g fill="none" stroke="url(#ring)">
      <circle cx="150" cy="150" r="129" stroke-width="8" opacity=".04"/>
      <circle cx="150" cy="150" r="129" stroke-width="1.3" stroke-dasharray="260 145" transform="rotate(-32 150 150)" opacity=".8"/>
      <circle cx="150" cy="150" r="116" stroke-width=".7" opacity=".24"/>
      <circle cx="150" cy="150" r="141" stroke-width="1" stroke-dasharray="2 18" opacity=".3"/>
      <path d="M19 150h12m238 0h12M150 19v12m0 238v12" stroke-width="1.5" opacity=".7"/>
    </g>
  </svg>`);
}
export function beatRenderer(canvas) {
  const c = canvas.getContext('2d', { alpha: true });
  const scenery = document.createElement('div'),
    light = document.createElement('div'),
    aura = document.createElement('div');
  scenery.className = 'bb-scenery';
  light.className = 'bb-light';
  aura.className = 'bb-aura';
  scenery.setAttribute('aria-hidden', 'true');
  scenery.append(light, aura);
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
    impactAt = -1000,
    auraAngle = 0,
    backdropBudget = 0,
    backdropStill = false;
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
  function paintScenery() {
    if (!art) return;
    const lighting = stageLights(viewWidth, palette[world]) + `,url("${art.src}")`;
    light.style.display = aura.style.display = backdropStill ? 'none' : '';
    scenery.style.backgroundRepeat = 'no-repeat';
    if (backdropStill) {
      // Flatten the still halo/wash into the same cached background paint. Leaving
      // transparent full-screen layers alive still costs software compositing time.
      const fullHeight = canvas.parentElement.clientHeight;
      const size = (fullHeight * 270) / BH;
      const [a, b] = palette[world];
      scenery.style.backgroundImage =
        stageHalo(palette[world], 0.42) +
        `,radial-gradient(ellipse at 50% 35%,${b}0e,${a}04 42%,transparent 72%),` +
        lighting;
      scenery.style.backgroundSize = `${size}px ${size}px,100% 100%,100% 100%,100% 100%`;
      scenery.style.backgroundPosition = `center ${fullHeight * 0.357 - size / 2}px,center,center,center`;
    } else {
      scenery.style.backgroundImage = lighting;
      scenery.style.backgroundSize = '100% 100%';
      scenery.style.backgroundPosition = 'center';
    }
  }
  function sizeSculpture() {
    const size = (canvas.parentElement.clientHeight * actorSize) / BH;
    sculpture.style.width = sculpture.style.height = size + 'px';
    aura.style.width = aura.style.height = (canvas.parentElement.clientHeight * 270) / BH + 'px';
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
      paintScenery();
    }
  }
  function setWorld(id, assets) {
    world = id;
    [art, atlas] = assets;
    paintScenery();
    aura.style.backgroundImage = stageHalo(palette[id]);
    canvas.closest('.bb').dataset.world = id;
    light.style.background = `radial-gradient(ellipse at 50% 35%,${palette[id][1]}50,${palette[id][0]}18 42%,transparent 72%)`;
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
    auraAngle = 0;
    backdropBudget = 0;
    backdropStill = false;
    scenery.dataset.motion = 'full';
    paintScenery();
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
    const frameMs = last ? now - last : 16;
    const dt = Math.min(0.06, frameMs / 1000);
    // Keep note movement/input at full cadence. A sustained slow compositor gets
    // a still ambient pose for this run; artwork and gameplay effects stay intact.
    // Ignore tab suspension and loading stalls rather than treating them as pacing.
    if (playing && !paused && !backdropStill && frameMs > 0 && frameMs < 100) {
      backdropBudget = Math.max(0, backdropBudget + (frameMs > 25 ? frameMs : -32));
      if (backdropBudget > 700) {
        backdropStill = true;
        scenery.dataset.motion = 'still';
        paintScenery();
      }
    }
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
      const ambientStill = reduced || backdropStill;
      light.style.opacity = (ambientStill ? 0.18 : 0.16 + pulse * 0.14 + burst * 0.16).toFixed(2);
      if (!paused) auraAngle = ambientStill ? 0 : Math.sin(beat / 10) * 9;
      aura.style.opacity = (ambientStill ? 0.42 : 0.38 + pulse * 0.1 + (drop && playing ? 0.12 : 0)).toFixed(2);
      aura.style.transform = `translate(-50%,-50%) rotate(${auraAngle.toFixed(2)}deg)`;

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
