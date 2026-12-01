import { W, H } from './pulse-course.js?v=a5daf6ddb987';

const colors = [
  '#ff7fb9',
  '#ffa753',
  '#73f2cc',
  '#c19aff',
  '#63dfff',
  '#ff89c9',
  '#88ffae',
  '#ff787e',
  '#ffd982',
  '#ff8954',
];
const names = ['', '', '', 'TRIPLE', 'QUAD', 'QUINT'];
const asset = new URL('../../assets/pulse/targets.webp?v=65aa071e352f', import.meta.url);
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
export function pulseRenderer(canvas, atlas, quiet) {
  const c = canvas.getContext('2d'),
    pieces = [],
    sparks = [],
    rings = [],
    labels = [],
    trail = [];
  const glows = colors.map((color) => {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 80;
    const ctx = tile.getContext('2d'),
      glow = ctx.createRadialGradient(40, 40, 0, 40, 40, 40);
    glow.addColorStop(0, color + '62');
    glow.addColorStop(0.52, color + '23');
    glow.addColorStop(1, color + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 80, 80);
    return tile;
  });
  const width = (128 * 48) / 112,
    height = (160 * 48) / 112;
  let timeGlint = null,
    last = 0,
    serial = 0,
    announcement = null,
    bonus = null;
  function reset() {
    pieces.length = sparks.length = rings.length = labels.length = trail.length = 0;
    timeGlint = announcement = bonus = null;
    serial++;
    last = 0;
  }
  function resize() {
    const { width: w, height: h } = canvas.getBoundingClientRect(),
      d = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(w * d));
    canvas.height = Math.max(1, Math.round(h * d));
  }
  function sprite(skin) {
    c.drawImage(atlas, 128 * skin, 0, 128, 160, -width / 2, -height / 2, width, height);
  }
  function addTrail(x, y, starts = false) {
    if (starts) serial++;
    capPush(trail, { x, y, stroke: serial, time: performance.now() }, 48);
  }
  function label(text, x, y, color, now) {
    capPush(labels, { text, x, y, color, time: now }, 8);
  }
  function event(e) {
    const now = performance.now();
    if (e.kind === 'time') {
      bonus = { text: '+' + e.seconds + 's', time: now };
      return;
    }
    if (e.kind === 'combo' || e.kind === 'treasure' || e.kind === 'rush') {
      const text =
        e.kind === 'combo'
          ? (names[e.count] || 'FLAWLESS ×' + e.count) + '  +' + e.bonus
          : e.kind === 'rush'
            ? 'PULSE RUSH'
            : 'TREASURE';
      announcement = { text, time: now, color: e.kind === 'combo' ? '#ffc1ef' : '#ffe1a1' };
      if (e.kind !== 'rush') return;
    }
    if (!e.target) return;
    const a = e.target,
      color = colors[a.skin],
      blast = e.kind === 'bomb';
    capPush(rings, { x: e.x, y: e.y, color, time: now, blast }, 10);
    if (e.kind === 'gold' && e.count === 1) announcement = { text: 'STAR PULSE', time: now, color: '#ffe09c' };
    if (e.kind === 'gold') {
      label('★ ×' + e.count, e.x, e.y - 25, color, now);
    }
    if (e.kind === 'slice' || e.kind === 'rush') {
      const ca = Math.cos(a.angle),
        sa = Math.sin(a.angle);
      const lx = (e.x - a.x) * ca + (e.y - a.y) * sa,
        ly = -(e.x - a.x) * sa + (e.y - a.y) * ca;
      const nx = e.nx * ca + e.ny * sa,
        ny = -e.nx * sa + e.ny * ca;
      for (const sign of [-1, 1])
        capPush(
          pieces,
          {
            x: a.x,
            y: a.y,
            angle: a.angle,
            skin: a.skin,
            start: now,
            vx: (a.peakX - a.startX) * 0.85 + sign * e.nx * 82,
            vy: (a.holdAt >= 0 ? 0 : (2 * (H + 32 - a.peakY) * ((a.age || 0) / 62 - 1) * 60) / 62) + sign * e.ny * 65,
            spin: sign * 1.9 + a.spin,
            lx,
            ly,
            nx,
            ny,
            sign,
          },
          36,
        );
      if (e.grade === 'perfect') timeGlint = { x: e.x, y: e.y, start: now };
      if (e.kind === 'slice')
        label((e.grade === 'cut' ? '' : e.grade.toUpperCase() + '  ') + '+' + e.points, e.x, e.y - 18, color, now);
    }
    if (quiet) return;
    const count = blast ? 26 : e.kind === 'rush' ? 20 : 6;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2,
        speed = 22 + Math.random() * (blast ? 230 : 100);
      capPush(
        sparks,
        {
          x: e.x,
          y: e.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 12,
          start: now,
          color,
          size: 0.7 + Math.random() * 1.4,
        },
        90,
      );
    }
  }
  function draw(s, now) {
    c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    c.clearRect(0, 0, W, H);
    const rush = s.rushUntil > s.tick && !s.end;
    if (rush) {
      c.strokeStyle = '#eab459';
      c.lineWidth = 2;
      c.strokeRect(4, 5, W - 8, H - 10);
      for (let i = 0; i < 8; i++) {
        const t = quiet ? i / 8 : (now / 1600 + i / 8) % 1;
        c.globalAlpha = Math.sin(Math.PI * t) * 0.7;
        c.strokeStyle = '#ffe7a7';
        c.beginPath();
        c.moveTo(6, H * (1 - t));
        c.quadraticCurveTo(16, H * (1 - t) - 35, 5, H * (1 - t) - 72);
        c.stroke();
        c.beginPath();
        c.moveTo(W - 6, H * t);
        c.quadraticCurveTo(W - 16, H * t + 35, W - 5, H * t + 72);
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    for (const p of pieces) {
      const t = (now - p.start) / 1000;
      if (t > 0.72) continue;
      c.save();
      c.globalAlpha = Math.min(1, (0.72 - t) * 4);
      c.translate(p.x + p.vx * t, p.y + p.vy * t + 250 * t * t);
      c.rotate(p.angle + p.spin * t);
      c.save();
      c.translate(p.lx, p.ly);
      c.rotate(Math.atan2(p.ny, p.nx));
      c.beginPath();
      c.rect(p.sign < 0 ? -100 : 0, -100, 100, 200);
      c.clip();
      c.rotate(-Math.atan2(p.ny, p.nx));
      c.translate(-p.lx, -p.ly);
      sprite(p.skin);
      c.restore();
      // Limit the exposed ceramic face to the original shell's cross section.
      c.beginPath();
      c.ellipse(0, 2, 13, 20, 0, 0, 2 * Math.PI);
      c.clip();
      c.translate(p.lx, p.ly);
      c.rotate(Math.atan2(p.ny, p.nx));
      const faceWidth = (p.skin === 8 ? 5 : p.skin < 4 ? 2.5 : 3.6) * Math.min(1, 0.4 + t * 8);
      c.fillStyle = colors[p.skin];
      c.fillRect(-faceWidth / 2, -35, faceWidth, 70);
      c.fillStyle = '#fff5d8';
      c.fillRect(-0.4, -35, 0.8, 70);
      if (p.skin >= 4) {
        c.strokeStyle = '#ecfffb';
        c.lineWidth = 0.55;
        c.beginPath();
        for (let j = 0; j < 8; j++) {
          const xx = Math.sin(j * 2.8) * faceWidth * 0.43,
            yy = (j - 4) * 3;
          c.lineTo(xx, yy);
          c.fillRect(xx - 0.65, yy - 0.65, 1.3, 1.3);
        }
        c.stroke();
      }
      for (let j = -18; j <= 18; j += 5) c.fillRect(-1.4, j, 2.8, 0.7);
      c.restore();
    }
    for (const a of s.targets) {
      if (a.born > s.tick) continue;
      const launch = (s.tick - a.born) / 25;
      if (!quiet && launch < 1) {
        c.save();
        c.globalAlpha = 0.7 * (1 - launch);
        c.translate(a.startX, H - 14);
        c.scale(1.5, 0.18);
        c.drawImage(glows[a.skin], -36, -36, 72, 72);
        c.restore();
      }
      c.save();
      c.translate(a.x, a.y);
      c.drawImage(glows[a.skin], -32, -32, 64, 64);
      c.rotate(a.angle);
      sprite(a.skin);
      if (a.skin === 8) {
        c.strokeStyle = '#ffda83';
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(0, 0, 27, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (0.15 + (0.85 * a.hits) / 7));
        c.stroke();
        for (let j = 0; j < a.hits; j++) {
          const yy = -15 + j * 4;
          c.beginPath();
          c.moveTo(-9, yy + 3);
          c.lineTo(9, yy - 3);
          c.stroke();
        }
      }
      c.restore();
    }
    for (const p of sparks) {
      const t = (now - p.start) / 1000;
      if (t > 0.38) continue;
      c.globalAlpha = Math.max(0, 1 - t / 0.38);
      c.strokeStyle = p.color;
      c.lineWidth = p.size;
      c.beginPath();
      c.moveTo(p.x + p.vx * t, p.y + p.vy * t + 110 * t * t);
      c.lineTo(p.x + p.vx * (t + 0.03), p.y + p.vy * (t + 0.03) + 110 * t * t);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (const p of rings) {
      const t = (now - p.time) / 500;
      if (t > 1) continue;
      c.globalAlpha = (1 - t) * 0.8;
      c.strokeStyle = p.color;
      c.lineWidth = p.blast ? 5 * (1 - t) + 1 : 1.1;
      c.beginPath();
      c.arc(p.x, p.y, 3 + t * (p.blast ? 125 : 22), 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1],
        b = trail[i],
        age = (now - a.time) / 125;
      if (age >= 1 || a.stroke !== b.stroke) continue;
      c.globalAlpha = (1 - age) * 0.4;
      c.strokeStyle = '#12dcff';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
      c.globalAlpha = 1 - age;
      c.lineWidth = 1.7;
      c.strokeStyle = '#ecffff';
      c.stroke();
    }
    c.globalAlpha = 1;
    c.textAlign = 'center';
    c.font = 'italic 800 13px system-ui';
    for (const p of labels) {
      const t = (now - p.time) / 650;
      if (t > 1) continue;
      c.globalAlpha = Math.min(1, (1 - t) * 3);
      c.fillStyle = p.color;
      c.fillText(p.text, Math.max(51, Math.min(W - 51, p.x)), p.y - 17 * t);
    }
    c.globalAlpha = 1;
    if (announcement && now - announcement.time < 850) {
      c.fillStyle = announcement.color;
      c.font = 'italic 900 24px system-ui';
      c.fillText(announcement.text, W / 2, 162);
    }
    if (timeGlint && !quiet) {
      const t = (now - timeGlint.start) / 400;
      if (t >= 0 && t < 1) {
        const x = timeGlint.x + (W - 44 - timeGlint.x) * t,
          y = timeGlint.y + (84 - timeGlint.y) * t - 46 * Math.sin(Math.PI * t);
        c.fillStyle = '#b3fff1';
        c.beginPath();
        c.arc(x, y, 2.7 - t, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (bonus && now - bonus.time < 700) {
      c.fillStyle = '#7ef5ed';
      c.font = 'bold 14px system-ui';
      c.fillText(bonus.text, W - 43, 100);
    }
    if (now - last > 850) {
      for (const [arr, field, ttl] of [
        [pieces, 'start', 720],
        [sparks, 'start', 380],
        [rings, 'time', 500],
        [labels, 'time', 650],
        [trail, 'time', 125],
      ])
        while (arr.length && now - arr[0][field] > ttl) arr.shift();
      last = now;
    }
  }
  return { draw, event, resize, addTrail, reset };
}
