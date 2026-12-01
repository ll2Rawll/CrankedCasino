import { HS } from './hoop-course.js?v=49f4b8e6959a';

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
    load(new URL('../../assets/hoop/ball.webp?v=8c32a17def45', import.meta.url)),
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
      this.oldHoop = { ...e.hoop, born: now, clean: e.clean };
      this.effects.push({ type: 'basket', born: now, x: e.x, y: e.y, clean: e.clean, points: e.points });
    } else if (e.type === 'rim' && !this.quiet && e.force > 0.4) this.effects.push({ ...e, born: now });
    if (this.effects.length > 12) this.effects.shift();
  }
  reset() {
    this.effects.length = 0;
    this.oldHoop = null;
  }
  hoop(h, front, time, stretch = 0, alpha = 1) {
    const c = this.ctx,
      x = h.x,
      y = h.y,
      side = h.side;
    c.save();
    c.globalAlpha = alpha;
    if (!front) {
      // Bracket and edge-on backboard, with distinct painted metal and glass edges.
      const bx = x + side * 42;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = '#532b28';
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(bx + side * 36, y + 16);
      c.lineTo(bx + side * 15, y + 16);
      c.lineTo(bx, y - 15);
      c.stroke();
      c.strokeStyle = '#c45842';
      c.lineWidth = 3;
      c.stroke();
      c.fillStyle = '#243646';
      c.fillRect(bx - 5, y - 73, 11, 124);
      const board = c.createLinearGradient(bx - 5, 0, bx + 6, 0);
      board.addColorStop(0, '#829fae');
      board.addColorStop(0.3, '#e5edf0');
      board.addColorStop(0.7, '#f4f3e8');
      board.addColorStop(1, '#8aa5b3');
      c.fillStyle = board;
      c.fillRect(bx - 4, y - 73, 8, 122);
      c.fillStyle = '#e9754b';
      c.fillRect(bx - 2, y - 1, 4, 6);
      c.strokeStyle = '#e47343';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(x + side * 27, y);
      c.lineTo(bx, y);
      c.stroke();
    }
    // The net has two depth layers; only its lower section stretches with a swish.
    const drop = 37 + stretch * 14,
      sway = stretch * 2.5 * Math.sin(time * 0.025);
    c.strokeStyle = front ? 'rgba(240,238,220,.92)' : 'rgba(137,161,171,.72)';
    c.lineWidth = front ? 1.05 : 0.8;
    c.lineCap = 'round';
    for (let i = 0; i <= 8; i++) {
      const start = x - 27 + i * 6.75;
      const bottom = x - 12 + i * 3 + sway;
      c.beginPath();
      c.moveTo(start, y + (front ? 3 : -2));
      c.quadraticCurveTo(start + (bottom - start) * 0.35, y + drop * 0.56, bottom, y + drop);
      c.stroke();
      if (i < 8) {
        c.beginPath();
        c.moveTo(start, y + (front ? 3 : -2));
        c.lineTo(x - 12 + (i + 2) * 3 + sway, y + drop);
        c.stroke();
      }
    }
    for (let row = 1; row < 5; row++) {
      const p = row / 5,
        hw = 27 - (27 - 12) * p;
      c.beginPath();
      c.ellipse(x + sway * p, y + drop * p, hw, 3 * (1 - p), 0, 0, Math.PI);
      c.stroke();
    }
    const metal = c.createLinearGradient(0, y - 6, 0, y + 8);
    metal.addColorStop(0, '#ffc095');
    metal.addColorStop(0.3, '#ec764b');
    metal.addColorStop(0.7, '#b53b27');
    metal.addColorStop(1, '#6d241e');
    c.lineWidth = 5.5;
    c.strokeStyle = metal;
    c.beginPath();
    c.ellipse(x, y, 29, 7, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
    c.stroke();
    c.strokeStyle = front ? 'rgba(255,178,115,.6)' : 'rgba(255,227,190,.8)';
    c.lineWidth = 0.8;
    c.beginPath();
    c.ellipse(x, y - 1, 28, 6.3, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
    c.stroke();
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
    if (showOld) this.hoop(old, false, now, stretch, oldAlpha);
    this.hoop(s.hoop, false, now, 0, newAlpha);
    // Ball behind front net only while actually crossing the basket plane.
    const inNew = Math.abs(x - s.hoop.x) < 48 && y > s.hoop.y - 9 && y < s.hoop.y + 65;
    const inOld = showOld && Math.abs(x - old.x) < 48 && y > old.y - 9 && y < old.y + 70;
    if (inNew || inOld) this.ball(x, y, s.spin);
    if (showOld) this.hoop(old, true, now, stretch, oldAlpha);
    this.hoop(s.hoop, true, now, 0, newAlpha);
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
