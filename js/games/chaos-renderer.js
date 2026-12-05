import { POWER_PATHS } from "./chaos-icons.js?v=7c13a70844e6";
import {
  W,
  H,
  FLOOR,
  MUZZLE,
  HZ,
  POWER,
} from "./chaos-course.js?v=7c13a70844e6";
import { damp, boundedPush } from "./chaos-motion.js?v=7c13a70844e6";
const colors = ["#8fe5cc", "#ffad99", "#c9b2ff", "#9cdaff"];

const powerColors = {
  shield: "#98efcf",
  triple: "#ffca8c",
  laser: "#d0b4ff",
  freeze: "#acdeff",
};
const urls = [
  new URL("../../assets/chaos/cannon.webp?v=a3cd7565e3c5", import.meta.url),
  new URL("../../assets/chaos/targets.webp?v=a0e65bf4b8df", import.meta.url),
  new URL("../../assets/chaos/terrace.webp?v=91b41de8b7da", import.meta.url),
];
export async function loadChaosArt() {
  return Promise.all(
    urls.map(
      (url) =>
        new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(Error("Game artwork unavailable"));
          im.src = url.href;
        }),
    ),
  );
}
function surface(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  return c;
}
function glow(color) {
  return surface(96, 96, (c) => {
    const g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.12, color);
    g.addColorStop(0.38, color + "80");
    g.addColorStop(1, color + "00");
    c.fillStyle = g;
    c.fillRect(0, 0, 96, 96);
  });
}
function token(type) {
  return surface(128, 128, (c) => {
    const col = powerColors[type],
      g = c.createLinearGradient(15, 8, 100, 122);
    g.addColorStop(0, "#e6fffccc");
    g.addColorStop(0.1, col + "b0");
    g.addColorStop(0.5, "#16303eee");
    g.addColorStop(1, "#0b1d2fff");
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      c.lineTo(64 + 50 * Math.cos(a), 64 + 50 * Math.sin(a));
    }
    c.closePath();
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = col;
    c.lineWidth = 3;
    c.stroke();
    c.beginPath();
    c.moveTo(25, 39);
    c.quadraticCurveTo(58, 9, 101, 40);
    c.strokeStyle = "#ffffffa0";
    c.lineWidth = 2;
    c.stroke();
    c.save();
    c.translate(36, 36);
    c.scale(56 / 24, 56 / 24);
    c.strokeStyle = "#f1ffff";
    c.lineWidth = 1.8;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.stroke(new Path2D(POWER_PATHS[type]));
    c.restore();
  });
}
export function chaosRenderer(canvas, art, reduced = false) {
  const [cannon, targets, terrace] = art,
    c = canvas.getContext("2d", { alpha: false });
  const glows = colors.map(glow),
    warmGlow = glow("#ffc5a0"),
    mintGlow = glow("#9bf0d3");
  const tokens = Object.fromEntries(
    Object.keys(POWER).map((k) => [k, token(k)]),
  );
  const bubble = surface(320, 320, (c) => {
    const g = c.createRadialGradient(112, 88, 15, 160, 160, 152);
    g.addColorStop(0, "#b9fff900");
    g.addColorStop(0.66, "#b9fff906");
    g.addColorStop(0.91, "#6ee8d42d");
    g.addColorStop(0.98, "#c7fff38a");
    g.addColorStop(1, "#99ffdd00");
    c.fillStyle = g;
    c.fillRect(0, 0, 320, 320);
    c.strokeStyle = "#c4fff949";
    c.lineWidth = 1;
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) {
        const x = 34 + i * 36 + (j % 2) * 18,
          y = 32 + j * 31;
        if (Math.hypot(x - 160, y - 160) > 128) continue;
        c.beginPath();
        for (let k = 0; k < 6; k++)
          c.lineTo(
            x + 20 * Math.cos((k * Math.PI) / 3),
            y + 20 * Math.sin((k * Math.PI) / 3),
          );
        c.closePath();
        c.stroke();
      }
    c.beginPath();
    c.ellipse(135, 84, 83, 25, -0.48, Math.PI, Math.PI * 1.95);
    c.lineWidth = 4;
    c.strokeStyle = "#f1fffb88";
    c.stroke();
  });
  const shadow = surface(128, 48, (c) => {
    const g = c.createRadialGradient(64, 24, 1, 64, 24, 64);
    g.addColorStop(0, "#00000099");
    g.addColorStop(1, "#00000000");
    c.scale(1, 0.375);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const shade = surface(360, 780, (c) => {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#06131fc9");
    g.addColorStop(0.27, "#06131f60");
    g.addColorStop(0.6, "#06131f15");
    g.addColorStop(1, "#06131f65");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  });
  const backplate = surface(terrace.width, terrace.height, (ctx, w, h) => {
    ctx.drawImage(terrace, 0, 0, w, h);
    ctx.drawImage(shade, 0, 0, w, h);
  });
  const water = surface(720, 180, () => {});
  let waterAt = -10,
    parallax = 0,
    parallaxAim = 0,
    contrast = false;
  let time = 0,
    last = 0,
    paused = false,
    disposed = false,
    recoil = 0,
    lean = 0,
    shake = 0,
    shakeDirection = 1,
    deathAt = -100,
    notice = "",
    noticeAt = -100,
    light = 0;
  let shells = [],
    fragments = [],
    rings = [],
    ripples = [],
    sparks = [],
    hits = new Map(),
    bounces = new Map(),
    lastX = 180,
    ratio = 1;
  const stats = { frames: 0, drawMs: 0, maxEffects: 0 };
  function resize() {
    const r = canvas.getBoundingClientRect();
    ratio = Math.min(2, devicePixelRatio || 1);
    const width = Math.max(1, Math.round(r.width * ratio)),
      height = Math.max(1, Math.round(r.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }
  function ring(x, y, col, size = 20) {
    boundedPush(rings, { x, y, col, size, born: time }, 12);
  }
  function ripple(x, weight = 1) {
    if (reduced) return;
    const r = ripples.at(-1);
    if (r && time - r.born < 0.16) {
      r.weight = Math.min(1.4, r.weight + 0.1);
      return;
    }
    boundedPush(
      ripples,
      { x: 45 + x * 0.75, y: 510 + (x % 43), born: time, weight },
      6,
    );
  }
  function event(e) {
    if (e.kind === "shot") {
      recoil = Math.min(2.4, recoil + 0.8);
      return;
    }
    if (e.kind === "hit") {
      hits.set(e.id, time);
      return;
    }
    if (e.kind === "bounce") {
      bounces.set(e.id, time);
      if (e.tier === 2) ripple(e.x, 0.4);
      return;
    }
    if (e.kind === "pop") {
      if (!reduced) boundedPush(shells, { ...e, born: time }, 6);
      const col = colors[e.skin];
      ring(e.x, e.y, col, e.r);
      ripple(e.x, e.tier ? 0.9 : 0.5);
      if (!reduced) {
        shakeDirection = Math.sign(e.vx || e.x - lastX || 1);
        shake = Math.min(1.5, shake + (e.tier === 2 ? 0.6 : 0.08));
        for (let i = 0; i < (e.tier === 2 ? 12 : e.tier === 1 ? 8 : 4); i++) {
          const a = (i / 12) * Math.PI * 2 + e.id * 0.6;
          boundedPush(
            fragments,
            {
              x: e.x,
              y: e.y,
              vx: Math.cos(a) * (60 + i * 9) + e.vx * 0.2,
              vy: Math.sin(a) * 100 - 65,
              spin: (i % 2 ? 1 : -1) * (3 + i * 0.4),
              angle: a,
              born: time,
              col,
              size: 3 + (i % 3) * 1.5,
            },
            48,
          );
        }
        for (let i = 0; i < 5; i++)
          boundedPush(
            sparks,
            {
              x: e.x,
              y: e.y,
              vx: Math.cos(i * 1.7) * 150,
              vy: Math.sin(i * 1.7) * 150,
              born: time,
              col,
            },
            48,
          );
      }
    }
    if (e.kind === "pickup") {
      ring(e.x, e.y, powerColors[e.type], 60);
      ripple(e.x, 1.4);
      light = 1;
      notice = e.type.toUpperCase();
      noticeAt = time;
    }
    if (e.kind === "block") {
      ring(e.x, e.y, "#b9ffec", 63);
    }
    if (e.kind === "milestone") {
      notice = [
        "POP CULTURE",
        "AIR TRAFFIC",
        "BUBBLE TROUBLE",
        "POP RESPONSIBLY",
      ][Math.floor(e.score / 250 - 1) % 4];
      noticeAt = time;
      light = 0.7;
    }
    if (e.kind === "end") {
      deathAt = time;
      if (e.reason === "clock") {
        light = 1;
        notice = "THAT’S A WRAP";
        noticeAt = time;
      }
    }
    if (e.kind === "end" && e.reason === "collision") {
      deathAt = time;
      shake = reduced ? 0 : 1.5;
      ring(e.x, e.y, "#ddc5ff", 60);
      ripple(e.x, 1.4);
      for (let i = 0; i < 6 && !reduced; i++)
        boundedPush(
          fragments,
          {
            x: e.x + ((i % 2) - 0.5) * 34,
            y: e.y - 40 + Math.floor(i / 2) * 30,
            vx: (i % 2 ? 1 : -1) * (45 + i * 14),
            vy: -130 - i * 14,
            spin: (i % 2 ? 1 : -1) * 3,
            angle: 0,
            born: time,
            piece: i,
            size: 24,
          },
          48,
        );
    }
  }
  function drawTarget(t, alpha, tick = 0) {
    const x = t.px == null ? t.x : t.px + (t.x - t.px) * alpha,
      y = t.py == null ? t.y : t.py + (t.y - t.py) * alpha;
    const height = FLOOR - y - t.r;
    if (height < 110) {
      c.globalAlpha = Math.max(0, 1 - height / 110) * 0.3;
      c.drawImage(shadow, x - t.r, FLOOR - 3, t.r * 2, 12);
      c.globalAlpha = 1;
    }
    const angle = t.angle + (reduced ? 0 : time * t.spin),
      since = time - (bounces.get(t.id) ?? -100),
      bounce =
        !reduced && since < 0.13
          ? Math.sin((since / 0.13) * Math.PI) * 0.08
          : 0;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(1 + bounce, 1 - bounce);
    c.drawImage(
      targets,
      t.skin * 384,
      0,
      384,
      384,
      -t.r * 1.22,
      -t.r * 1.24,
      t.r * 2.44,
      t.r * 2.44,
    );
    if (t.hp < t.maxHP) {
      c.globalAlpha = (1 - t.hp / t.maxHP) * 0.32;
      c.strokeStyle = "#e3fffa";
      c.lineWidth = 0.6;
      c.beginPath();
      c.moveTo(-t.r * 0.61, -t.r * 0.3);
      c.quadraticCurveTo(-t.r * 0.3, 0, -t.r * 0.48, t.r * 0.42);
      c.stroke();
      c.globalAlpha = 1;
    }
    c.restore();
    if (t.frozenUntil > 0 && t.frozenUntil > tick) {
      c.save();
      c.strokeStyle = "#c6efffaa";
      c.lineWidth = 1.4;
      c.setLineDash([3, 5]);
      c.beginPath();
      c.arc(x, y, t.r + 0.5, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    const hit = time - (hits.get(t.id) ?? -100);
    if (hit < 0.08) {
      c.globalAlpha = (1 - hit / 0.08) * 0.24;
      c.drawImage(glows[t.skin], x - t.r, y - t.r, t.r * 2, t.r * 2);
      c.globalAlpha = 1;
    }
    // Upright, high-contrast numbers remain independent of target rotation.
    const size = Math.max(15, (14 * W) / (canvas.width / ratio), t.r * 0.51),
      width = String(t.hp).length * size * 0.64 + 13;
    c.fillStyle = contrast ? "#071218" : "#10232bbd";
    c.beginPath();
    c.roundRect(x - width / 2, y - size * 0.57, width, size * 1.22, 7);
    c.fill();
    c.font = `750 ${size}px Bricolage,system-ui`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#f1fff9";
    c.fillText(t.hp, x, y + 1);
  }
  function draw(s, now, alpha = 1, menu = false) {
    if (disposed) return;
    const start = performance.now(),
      dt = Math.min(0.05, Math.max(0, (now - (last || now)) / 1000));
    last = now;
    if (!paused) time += dt;
    const moving = paused ? 0 : dt;
    recoil = damp(recoil, 0, 22, moving);
    shake = damp(shake, 0, 24, moving);
    light = damp(light, 0, 2.7, moving);
    lean = damp(
      lean,
      Math.max(-0.055, Math.min(0.055, (s.x - lastX) * 0.005)),
      18,
      moving,
    );
    if (Math.abs(s.x - lastX) > 2 && time - (ripples.at(-1)?.born ?? -10) > 0.2)
      ripple(s.x, 0.25);
    lastX = s.x;
    c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    parallax = damp(
      parallax,
      menu ? parallaxAim : (s.x - 180) / 142,
      2,
      moving,
    );
    c.drawImage(backplate, -2 + parallax, -2, W + 4, H + 4);
    // Calm water motion is bounded and never enters the collision simulation.
    if (!reduced) {
      if (time - waterAt >= 1 / 30) {
        waterAt = time;
        const wc = water.getContext("2d");
        wc.clearRect(0, 0, 720, 180);
        wc.save();
        wc.scale(2, 2);
        wc.strokeStyle = "#b8ffed";
        wc.lineWidth = 0.45;
        for (let i = 0; i < 12; i++) {
          const y = 5 + i * 6,
            x = 55 + Math.sin(time * 0.35 + i) * 8;
          wc.beginPath();
          wc.moveTo(x, y);
          wc.bezierCurveTo(120, y - 1.2, 230, y + 1.2, 305 - x * 0.2, y);
          wc.stroke();
        }
        wc.restore();
      }
      c.globalAlpha = 0.055;
      c.drawImage(water, 0, 480, 360, 90);
      c.globalAlpha = 1;
    }
    for (const r of ripples) {
      const a = time - r.born;
      if (a > 2) continue;
      c.save();
      c.globalAlpha = (1 - a / 2) * 0.22 * r.weight;
      c.strokeStyle = "#baffec";
      c.lineWidth = 0.7;
      c.beginPath();
      c.ellipse(r.x, r.y, 5 + a * 35, (5 + a * 35) * 0.19, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    if (!menu && (s.effects.laser > s.tick || s.effects.triple > s.tick)) {
      c.globalAlpha = 0.1;
      c.drawImage(
        s.effects.laser > s.tick ? glows[2] : warmGlow,
        60,
        476,
        240,
        80,
      );
      c.globalAlpha = 1;
    }
    if (!menu && s.effects.shield > s.tick) {
      c.globalAlpha = 0.18;
      c.drawImage(
        mintGlow,
        50 + (reduced ? 0 : (Math.sin(time * 0.8) + 1) * 110),
        518,
        55,
        20,
      );
      c.globalAlpha = 1;
    }
    if (light > 0) {
      c.globalAlpha = light * 0.12;
      c.drawImage(mintGlow, 25, 460, 310, 140);
      c.globalAlpha = 1;
    }
    const sx = reduced ? 0 : Math.sin(time * 81) * shake * shakeDirection,
      sy = reduced ? 0 : Math.cos(time * 67) * shake * 0.65;
    c.save();
    c.translate(sx, sy);
    const x = menu ? 180 : s.x,
      idle = menu && !reduced ? Math.sin(time * 1.7) * 0.7 : 0;
    c.globalAlpha = 0.6;
    c.drawImage(shadow, x - 52, FLOOR - 4, 104, 25);
    c.globalAlpha = 1;
    if (menu || s.end !== "collision") {
      c.save();
      c.globalAlpha = 0.12;
      c.translate(x, FLOOR + 3);
      c.scale(1, -0.25);
      c.drawImage(cannon, -40, -112, 80, 112);
      c.restore();
    }
    if (menu || s.end !== "collision") {
      c.save();
      c.translate(x, FLOOR + idle);
      c.rotate(reduced ? 0 : lean);
      c.scale(1, 1 - (reduced ? 0 : recoil * 0.005));
      c.drawImage(cannon, -40, -112, 80, 112);
      c.restore();
      if (!menu && !s.end && recoil > 0.2) {
        c.globalAlpha = Math.min(1, recoil * 0.5);
        c.drawImage(warmGlow, x - 10, MUZZLE - 14, 20, 20);
        c.globalAlpha = 1;
      }
      // A tiny pair of eyes on the bumper gives the machine a mildly worried personality.
      const blink = reduced ? 1 : time % 4.7 < 0.12 ? 0.18 : 1;
      c.save();
      c.fillStyle = "#eefcf4";
      for (const xx of [-5, 5]) {
        c.beginPath();
        c.ellipse(x + xx, FLOOR - 25, 2.6, 3.0 * blink, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#223343";
      for (const xx of [-5, 5]) {
        c.beginPath();
        c.ellipse(
          x + xx + lean * 12,
          FLOOR - 25,
          1.1,
          1.5 * blink,
          0,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
      c.restore();
    }
    if (!menu && s.effects.shield > s.tick) {
      const remaining = (s.effects.shield - s.tick) / HZ;
      c.globalAlpha =
        remaining < 2 && !reduced ? 0.55 + 0.25 * Math.sin(time * 9) : 0.75;
      c.drawImage(bubble, x - 76, FLOOR - 145, 152, 152);
      c.globalAlpha = 1;
    }
    for (const p of s.pickups) {
      const y = p.py + (p.y - p.py) * alpha;
      c.drawImage(shadow, p.x - 17, FLOOR - 1, 34, 9);
      c.save();
      c.translate(p.x, y + (reduced ? 0 : Math.sin(time * 3 + p.id) * 1.4));
      c.rotate(reduced ? 0 : Math.sin(time * 2 + p.id) * 0.08);
      c.drawImage(tokens[p.type], -15, -15, 30, 30);
      c.restore();
    }
    if (!menu && s.effects.laser > s.tick && !s.end) {
      c.globalAlpha = 0.24;
      c.fillStyle = "#c3a7ff";
      c.fillRect(x - 7, 0, 14, MUZZLE);
      c.globalAlpha = 0.8;
      c.fillStyle = "#bfa2ff";
      c.fillRect(x - 2.5, 0, 5, MUZZLE);
      c.fillStyle = "#fff5ff";
      c.fillRect(x - 0.75, 0, 1.5, MUZZLE);
      c.globalAlpha = 1;
    }
    for (const b of s.shots) {
      if (s.end && time - deathAt > 0.3) continue;
      const y =
        b.py + (b.y - b.py) * alpha - (s.end ? (time - deathAt) * 1100 : 0);
      c.drawImage(b.frozen ? mintGlow : warmGlow, b.x - 7, y - 10, 14, 20);
      c.fillStyle = b.frozen ? "#d9fffa" : "#fff4d3";
      c.beginPath();
      c.ellipse(b.x, y, 1.8, 3.8, 0, 0, Math.PI * 2);
      c.fill();
    }
    if (menu) {
      for (const [i, xx, yy, r] of [
        [0, 66, 250, 34],
        [1, 295, 310, 42],
        [2, 250, 175, 25],
      ])
        drawTarget(
          {
            id: -i - 1,
            x: xx,
            y: yy + (reduced ? 0 : Math.sin(time * 0.7 + i) * 7),
            r,
            skin: i,
            hp: [9, 18, 5][i],
            maxHP: 20,
            angle: i * 0.6,
            spin: 0.1,
            frozenUntil: 0,
          },
          1,
        );
    } else
      for (const t of s.targets) {
        if (s.end) {
          const a = Math.min(0.5, Math.max(0, time - deathAt));
          const xx = t.x + t.vx * a;
          drawTarget(
            {
              ...t,
              px: undefined,
              x: Math.max(t.r, Math.min(W - t.r, xx)),
              y: Math.min(FLOOR - t.r, t.y + t.vy * a + 350 * a * a),
            },
            1,
            s.tick,
          );
        } else drawTarget(t, alpha, s.tick);
      }
    for (const sh of shells) {
      if (time - sh.born > 0.024) continue;
      c.save();
      c.globalAlpha = 0.22;
      c.translate(sh.x, sh.y);
      c.drawImage(
        targets,
        sh.skin * 384,
        0,
        384,
        384,
        -sh.r * 1.22,
        -sh.r * 1.24,
        sh.r * 2.44,
        sh.r * 2.44,
      );
      c.restore();
    }
    for (const r of rings) {
      const a = time - r.born;
      if (a > 0.38) continue;
      c.save();
      c.globalAlpha = (1 - a / 0.38) * 0.5;
      c.strokeStyle = r.col;
      c.lineWidth = 1.7 * (1 - a / 0.38);
      c.beginPath();
      c.arc(r.x, r.y, r.size * 0.5 + a * r.size * 2, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    for (const f of fragments) {
      const a = time - f.born;
      if (a > 1.2) continue;
      c.save();
      c.globalAlpha = Math.min(1, (1.2 - a) * 2);
      c.translate(f.x + f.vx * a, f.y + f.vy * a + 180 * a * a);
      c.rotate(f.angle + f.spin * a);
      if (f.piece != null) {
        const sw = cannon.width / 2,
          sh = cannon.height / 3;
        c.drawImage(
          cannon,
          (f.piece % 2) * sw,
          Math.floor(f.piece / 2) * sh,
          sw,
          sh,
          -20,
          -18,
          40,
          37,
        );
      } else {
        c.strokeStyle = f.col;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(-f.size, 0);
        c.bezierCurveTo(-f.size, -f.size, f.size, f.size, f.size, 0);
        c.stroke();
      }
      c.restore();
    }
    for (const f of sparks) {
      const a = time - f.born;
      if (a > 0.22) continue;
      c.save();
      c.globalAlpha = 1 - a / 0.22;
      c.strokeStyle = f.col;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(f.x + f.vx * a, f.y + f.vy * a);
      c.lineTo(f.x + f.vx * (a + 0.025), f.y + f.vy * (a + 0.025));
      c.stroke();
      c.restore();
    }
    if (time - noticeAt < 1.5 && !menu) {
      const a = time - noticeAt;
      c.globalAlpha = Math.min(1, a * 8, (1.5 - a) * 3);
      c.font = "700 14px Bricolage,system-ui";
      c.fillStyle = "#d8fff0";
      c.textAlign = "center";
      c.fillText(notice, W / 2, 175 - (reduced ? 0 : Math.min(6, a * 7)));
      c.globalAlpha = 1;
    }
    c.restore();
    // Cleanup is bounded, including stale IDs from destroyed targets.
    shells = shells.filter((f) => time - f.born < 0.024);
    fragments = fragments.filter((f) => time - f.born < 1.2);
    rings = rings.filter((r) => time - r.born < 0.38);
    ripples = ripples.filter((r) => time - r.born < 2);
    sparks = sparks.filter((f) => time - f.born < 0.22);
    for (const [id, t] of hits) if (time - t > 0.1) hits.delete(id);
    for (const [id, t] of bounces) if (time - t > 0.15) bounces.delete(id);
    stats.frames++;
    stats.drawMs = performance.now() - start;
    stats.maxEffects = Math.max(
      stats.maxEffects,
      fragments.length + rings.length + ripples.length + sparks.length,
    );
  }
  function reset() {
    shells = [];
    fragments = [];
    rings = [];
    ripples = [];
    sparks = [];
    hits.clear();
    bounces.clear();
    deathAt = -100;
    noticeAt = -100;
    shake = 0;
    recoil = 0;
    lean = 0;
    lastX = 180;
    light = 0;
  }
  resize();
  return {
    draw,
    event,
    resize,
    reset,
    stats,
    ready: Promise.resolve(),
    inputPoint(x, y) {
      return {
        x: x - (reduced ? 0 : Math.sin(time * 81) * shake * shakeDirection),
        y: y - (reduced ? 0 : Math.cos(time * 67) * shake * 0.65),
      };
    },
    setParallax(x) {
      parallaxAim = Math.max(-2, Math.min(2, x));
    },
    setContrast(v) {
      contrast = !!v;
    },
    setPaused(v) {
      paused = v;
    },
    setReducedMotion(v) {
      reduced = v;
      if (v) reset();
    },
    destroy() {
      disposed = true;
      reset();
      for (const im of [
        water,
        backplate,
        bubble,
        shadow,
        shade,
        ...glows,
        warmGlow,
        mintGlow,
        ...Object.values(tokens),
      ]) {
        im.width = im.height = 1;
      }
    },
  };
}
