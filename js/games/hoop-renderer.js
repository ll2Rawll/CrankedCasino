import { HS } from './hoop-course.js?v=4969bcfbf285';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export async function loadHoopArt() {
  const load = async (src) => {
    const im = new Image();
    im.src = src;
    await im.decode();
    return im;
  };
  const [court, ball] = await Promise.all([
    load(new URL('../../assets/hoop/court.webp?v=8184673da9b5', import.meta.url)),
    load(new URL('../../assets/hoop/ball.webp?v=57d8d3445065', import.meta.url)),
  ]);
  return { court, ball };
}

export class HoopRenderer {
  constructor(canvas, art, quiet = false) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.art = art;
    this.quiet = quiet;
    this.effects = [];
    this.hoopSprites = new Map();
    this.impact = null;
    this.oldHoop = null;
    this.w = 360;
    this.h = 780;
    this.scale = 1;
    this.lastDraw = 0;
    // Cache a soft contact shadow once, never blur the canvas during a frame.
    this.shadow = document.createElement('canvas');
    this.shadow.width = 128;
    this.shadow.height = 40;
    const c = this.shadow.getContext('2d'),
      g = c.createRadialGradient(64, 20, 0, 64, 20, 61);
    g.addColorStop(0, 'rgba(0,0,0,.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.scale(1, 0.3);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 134);
  }
  resize(width, height, dpr = window.devicePixelRatio || 1) {
    this.w = width;
    this.h = height;
    this.scale = width / HS.W;
    const ratio = Math.min(2, dpr);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio * this.scale, 0, 0, ratio * this.scale, 0, 0);
  }
  event(e, now) {
    if (e.type === 'basket') {
      this.impact = null;
      this.oldHoop = { ...e.hoop, born: now, clean: e.clean };
      this.effects.push({ type: 'basket', born: now, x: e.x, y: e.y, clean: e.clean, points: e.points });
    } else if (e.type === 'rim' && !this.quiet) {
      this.impact = { born: now, force: e.force, direction: e.x < HS.W / 2 ? -1 : 1 };
      if (e.force > 0.4) this.effects.push({ ...e, born: now });
    }
    if (this.effects.length > 12) this.effects.shift();
  }
  reset() {
    this.effects.length = 0;
    this.impact = null;
    this.oldHoop = null;
  }
  hoop(h, radius, front, stretch, sway, alpha) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.translate(h.x, h.y);
    if (Math.abs(stretch) + Math.abs(sway) > 0.01) {
      paintHoop(c, h.side, radius, front, stretch, sway);
    } else {
      // The resting rim, braided cord and board share one cached draw per depth layer.
      const key = [h.side, radius, front].join('/');
      let sprite = this.hoopSprites.get(key);
      if (!sprite) {
        sprite = document.createElement('canvas');
        sprite.width = 160 * 3;
        sprite.height = 136 * 3;
        const layer = sprite.getContext('2d');
        layer.setTransform(3, 0, 0, 3, 240, 228);
        paintHoop(layer, h.side, radius, front, 0, 0);
        this.hoopSprites.set(key, sprite);
      }
      c.drawImage(sprite, -80, -76, 160, 136);
    }
    c.restore();
  }
  ball(x, y, angle, scale = 1) {
    const c = this.ctx,
      f = ((Math.floor((angle / TAU) * 64) % 64) + 64) % 64,
      r = HS.R * scale;
    c.drawImage(this.art.ball, (f % 8) * 128, Math.floor(f / 8) * 128, 128, 128, x - r, y - r, r * 2, r * 2);
  }
  draw(s, now, idle = false) {
    const c = this.ctx;
    c.clearRect(0, 0, 360, 780);
    const x = idle ? 270 : s.x / 1000,
      y = idle ? 552 + Math.sin(now * 0.002) * 3 : s.y / 1000;
    const height = clamp((HS.FLOOR - y) / 460, 0, 1);
    c.save();
    c.globalAlpha = 0.65 - height * 0.37;
    c.drawImage(this.shadow, x - (21 + height * 8), 685 - height * 6, 42 + height * 16, 13 + height * 4);
    c.restore();
    const old = this.oldHoop,
      age = old ? now - old.born : Infinity;
    const showOld = old && age < 600;
    const oldAlpha = clamp(1 - (age - 270) / 330, 0, 1);
    const stretch = showOld ? Math.exp(-age / 190) * Math.sin(age / 70) : 0;
    const newAlpha = showOld ? clamp(age / 200, 0, 1) : 1;
    if (showOld) this.hoop(old, s.rim, false, stretch, stretch * 2, oldAlpha);
    const impactAge = this.impact ? now - this.impact.born : Infinity;
    const sway =
      impactAge < 420
        ? this.impact.direction * this.impact.force * 3 * Math.sin(impactAge / 30) * Math.exp(-impactAge / 98)
        : 0;
    this.hoop(s.hoop, s.rim, false, 0, sway, newAlpha);
    // Ball behind front net only while actually crossing the basket plane.
    const inNew = Math.abs(x - s.hoop.x) < 48 && y > s.hoop.y - 9 && y < s.hoop.y + 65;
    const inOld = showOld && Math.abs(x - old.x) < 48 && y > old.y - 9 && y < old.y + 70;
    if (inNew || inOld) this.ball(x, y, s.spin);
    if (showOld) this.hoop(old, s.rim, true, stretch, stretch * 2, oldAlpha);
    this.hoop(s.hoop, s.rim, true, 0, sway, newAlpha);
    if (!inNew && !inOld) this.ball(x, y, s.spin);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i],
        t = (now - e.born) / 1000;
      if (t > 1) {
        this.effects.splice(i, 1);
        continue;
      }
      c.save();
      c.globalAlpha = 1 - t;
      if (e.type === 'basket') {
        c.font = 'italic 900 19px system-ui';
        c.textAlign = 'center';
        c.fillStyle = e.clean ? '#ffe3a0' : '#fff6df';
        c.fillText('+' + e.points, e.x, e.y - 27 - t * 24);
        if (!this.quiet && e.clean) {
          for (let j = 0; j < 14; j++) {
            const a = (j / 14) * TAU,
              dist = t * 65;
            c.fillStyle = j % 2 ? '#ff974e' : '#ffe5a5';
            c.fillRect(e.x + Math.cos(a) * dist, e.y + Math.sin(a) * dist * 0.48 + t * t * 30, 2.4, 2.4);
          }
          c.strokeStyle = '#ffe3a0';
          c.lineWidth = 2 * (1 - t);
          c.beginPath();
          c.ellipse(e.x, e.y, 30 + t * 42, 9 + t * 12, 0, 0, TAU);
          c.stroke();
        }
      } else {
        c.fillStyle = '#ffc393';
        for (let j = 0; j < 4; j++)
          c.fillRect(e.x + Math.cos(j * 2) * t * 25, e.y + Math.sin(j * 2) * t * 22, 1.5, 1.5);
      }
      c.restore();
    }
  }
}

// Geometry is drawn around the same rim centers and board face used by the replay.
function paintHoop(c, side, radius, front, stretch, sway) {
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (!front) {
    c.save();
    c.scale(side, 1);
    const steel = c.createLinearGradient(0, -12, 0, 19);
    steel.addColorStop(0, '#273746');
    steel.addColorStop(0.56, '#677d88');
    steel.addColorStop(1, '#29333f');
    c.fillStyle = steel;
    c.beginPath();
    c.moveTo(44, -23);
    c.lineTo(64, 10);
    c.lineTo(80, 10);
    c.lineTo(80, 17);
    c.lineTo(60, 17);
    c.lineTo(42, -11);
    c.fill();
    // Backboard seen nearly edge-on, with a polished glass bevel and padded lower rail.
    const glass = c.createLinearGradient(36, 0, 47, 0);
    glass.addColorStop(0, '#ebfcff');
    glass.addColorStop(0.18, '#87c7d1');
    glass.addColorStop(0.35, 'rgba(57,109,130,.84)');
    glass.addColorStop(0.76, 'rgba(49,73,90,.85)');
    glass.addColorStop(1, '#a3c5cd');
    c.fillStyle = glass;
    c.beginPath();
    c.moveTo(38, -73);
    c.lineTo(46, -70);
    c.lineTo(46, 47);
    c.lineTo(38, 49);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(203,244,249,.5)';
    c.beginPath();
    c.moveTo(39, -53);
    c.lineTo(44.6, -65);
    c.lineTo(44.6, -54);
    c.lineTo(39, -42);
    c.fill();
    c.fillStyle = '#223442';
    c.fillRect(37.7, 41, 8.8, 7.5);
    c.fillStyle = '#b1cbd1';
    c.fillRect(38, 41, 1.1, 6.5);
    c.fillStyle = '#732d1b';
    c.fillRect(36.4, -7, 2.4, 17);
    c.fillStyle = '#ce5932';
    c.beginPath();
    c.moveTo(radius - 2, -1.7);
    c.lineTo(37.5, -2.2);
    c.lineTo(37.5, 7);
    c.lineTo(radius, 1.6);
    c.fill();
    c.fillStyle = '#f9b47a';
    c.fillRect(radius - 1, -1.7, 38 - radius, 0.85);
    c.fillStyle = '#c5d4d5';
    for (const y of [-5, 7]) {
      c.beginPath();
      c.arc(37.5, y, 0.8, 0, TAU);
      c.fill();
    }
    c.restore();
  }
  const mesh = new Path2D();
  const knots = new Path2D();
  const links = 12,
    rows = 6,
    drop = 32 + stretch * 13;
  function node(row, index) {
    const t = row / rows;
    const angle = ((index + 0.5 * (row % 2)) * TAU) / links;
    const width = (radius - 1) * (1 - 0.57 * Math.sin((t * Math.PI) / 2));
    return [Math.cos(angle) * width + sway * t * t, 1 + t * drop + Math.sin(angle) * (5.3 - 2.8 * t)];
  }
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < links; i++) {
      const [x, y] = node(row, i);
      for (const shift of [0, row % 2 ? 1 : -1]) {
        const middle = ((i + 0.5 * (row % 2) + i + shift + 0.5 * ((row + 1) % 2)) * Math.PI) / links;
        if (Math.sin(middle) > 0 !== front) continue;
        const [endX, endY] = node(row + 1, i + shift);
        mesh.moveTo(x, y);
        mesh.lineTo(endX, endY);
      }
      const angle = ((i + 0.5 * (row % 2)) * TAU) / links;
      if (Math.sin(angle) > 0 === front) {
        knots.moveTo(x - 0.4, y + 0.5);
        knots.lineTo(x + 0.4, y + 1.2);
      }
    }
  }
  c.strokeStyle = front ? '#53616a' : 'rgba(53,72,84,.83)';
  c.lineWidth = front ? 1.5 : 1.15;
  c.stroke(mesh);
  c.strokeStyle = front ? '#f1e6d0' : '#90a4ad';
  c.lineWidth = front ? 0.88 : 0.62;
  c.stroke(mesh);
  c.strokeStyle = front ? '#fff4df' : '#aec1c6';
  c.lineWidth = 0.98;
  c.stroke(knots);
  const start = front ? 0 : Math.PI,
    end = front ? Math.PI : TAU;
  function tube(offset, thickness, color) {
    c.beginPath();
    c.ellipse(0, offset, radius, 5.8, 0, start, end);
    c.lineWidth = thickness;
    c.strokeStyle = color;
    c.stroke();
  }
  const enamel = c.createLinearGradient(-radius, 0, radius, 0);
  enamel.addColorStop(0, '#c04d29');
  enamel.addColorStop(0.22, '#ff9760');
  enamel.addColorStop(0.54, '#ec6234');
  enamel.addColorStop(0.84, '#e26335');
  enamel.addColorStop(1, '#aa442a');
  tube(0.45, 5.1, '#65291d');
  tube(-0.2, 4.0, enamel);
  tube(-1.3, 0.8, front ? '#ffa976' : '#ffd6a2');
}
