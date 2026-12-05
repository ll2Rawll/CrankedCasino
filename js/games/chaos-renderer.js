import {
  addImpact,
  impactEnvelope,
  HIT_LIFE,
} from "./chaos-feedback.js?v=de7aa588939f";
import { POWER_PATHS } from "./chaos-icons.js?v=de7aa588939f";
import {
  W,
  H,
  FLOOR,
  MUZZLE,
  HZ,
  POWER,
  RADII,
  GRAVITY,
} from "./chaos-course.js?v=de7aa588939f";
import {
  damp,
  boundedPush,
  springStep,
} from "./chaos-motion.js?v=de7aa588939f";
const colors = ["#8fe5cc", "#ffad99", "#c9b2ff", "#9cdaff"];

const powerColors = {
  shield: "#98efcf",
  triple: "#ffca8c",
  laser: "#d0b4ff",
  freeze: "#acdeff",
};
const urls = [
  new URL("../../assets/chaos/cannon.webp?v=d1fa3543c17a", import.meta.url),
  new URL("../../assets/chaos/targets.webp?v=fa271133f942", import.meta.url),
  new URL("../../assets/chaos/terrace.webp?v=5574fe636394", import.meta.url),
  new URL(
    "../../assets/chaos/cannon-parts.webp?v=9198d410030e",
    import.meta.url,
  ),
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
  let floor = FLOOR,
    muzzle = MUZZLE;
  const [cannon, targets, terrace, cannonParts] = art,
    c = canvas.getContext("2d", { alpha: false });
  const glows = colors.map(glow),
    warmGlow = glow("#ffc5a0"),
    mintGlow = glow("#9bf0d3");
  const films = colors.map((color) =>
    surface(128, 128, (ctx) => {
      const g = ctx.createLinearGradient(26, 20, 105, 115);
      g.addColorStop(0, "#edf5e8");
      g.addColorStop(0.26, color);
      g.addColorStop(0.65, color + "80");
      g.addColorStop(1, "#132b35");
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = g;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(22, 85);
      ctx.bezierCurveTo(18, 18, 97, 26, 92, 68);
      ctx.bezierCurveTo(85, 110, 37, 100, 61, 64);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#f5fff6b8";
      ctx.beginPath();
      ctx.moveTo(18, 82);
      ctx.bezierCurveTo(16, 22, 95, 28, 87, 69);
      ctx.stroke();
    }),
  );
  const rimLight = surface(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 89, 128, 128, 123);
    g.addColorStop(0, "#d3e5e000");
    g.addColorStop(0.72, "#d3e5e000");
    g.addColorStop(0.91, "#c1e4e42b");
    g.addColorStop(1, "#c1e4e400");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#f0f5de5c";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(90, 89, 55, 69, 0.65, Math.PI * 0.8, Math.PI * 1.45);
    ctx.stroke();
  });
  const frost = surface(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 65, 128, 128, 125);
    g.addColorStop(0, "#ddf6ff00");
    g.addColorStop(0.6, "#ddf6ff12");
    g.addColorStop(0.9, "#d7f3ff74");
    g.addColorStop(1, "#d7f3ff00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#e8faffb0";
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI * 2) / 18,
        r = 102 + (i % 3) * 4,
        x = 128 + Math.cos(a) * r,
        y = 128 + Math.sin(a) * r;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-12 - (i % 4) * 2, 0);
      ctx.moveTo(-4, 0);
      ctx.lineTo(-11, -5);
      ctx.moveTo(3, 0);
      ctx.lineTo(-4, 5);
      ctx.stroke();
      ctx.restore();
    }
  });
  const flex = { value: 0, velocity: 0 },
    suspension = { value: 0, velocity: 0 },
    kick = { value: 0, velocity: 0 },
    rotations = new Map();
  // Clip the contact light once, not once per hit per frame. In particular,
  // WebKit otherwise rasterizes many small translucent clip layers during fire.
  const contactLights = glows.map((im) =>
    surface(192, 192, (ctx) => {
      ctx.beginPath();
      ctx.arc(96, 96, 96 * 0.96, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(im, 96 * 0.3, 96 * 1.05, 96 * 1.4, 96 * 1.4);
    }),
  );
  const foam = surface(48, 48, (ctx) => {
    const g = ctx.createRadialGradient(18, 15, 2, 25, 26, 21);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.45, "#f8faf3");
    g.addColorStop(0.82, "#d2e6e2");
    g.addColorStop(1, "#86b7b7");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(24, 24, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffffdc";
    ctx.beginPath();
    ctx.ellipse(18, 15, 6, 3, -0.5, 0, Math.PI * 2);
    ctx.fill();
  });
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
  const stats = {
    frames: 0,
    drawMs: 0,
    maxEffects: 0,
    maxHitTargets: 0,
    maxHitWaves: 0,
  };
  let shotAt = -100;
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
    if (disposed) return;
    if (e.kind === "shot") {
      recoil = Math.min(2.4, recoil + 0.8);
      shotAt = time;
      if (!reduced) kick.velocity = Math.min(175, kick.velocity + 120);
      return;
    }
    if (e.kind === "hit") {
      addImpact(hits, e.id, time);
      if (!reduced) {
        const r = RADII[e.tier] || RADII[0];
        for (let i = 0; i < 2; i++)
          boundedPush(
            sparks,
            {
              x: e.x + (i - 0.5) * r * 0.26,
              y: e.y + r * 0.76,
              vx: (i ? 1 : -1) * (35 + (e.id % 17)),
              vy: 25 + i * 13,
              born: time,
              col: "#edf8ee",
              fine: true,
            },
            48,
          );
      }
      return;
    }
    if (e.kind === "bounce") {
      bounces.set(e.id, time);
      if (e.tier === 2) ripple(e.x, 0.4);
      return;
    }
    if (e.kind === "pop") {
      if (!reduced)
        boundedPush(
          shells,
          { ...e, angle: rotations.get(e.id)?.angle || 0, born: time },
          6,
        );
      const col = colors[e.skin];
      ring(e.x, e.y, col, e.r);
      if (!reduced) ring(e.x, e.y, "#e2f5e6", e.r * 0.58);
      ripple(e.x, e.tier ? 0.9 : 0.5);
      if (!reduced) {
        shakeDirection = Math.sign(e.vx || e.x - lastX || 1);
        shake = Math.min(1.5, shake + (e.tier === 2 ? 0.6 : 0.08));
        for (let i = 0; i < (e.tier === 2 ? 12 : e.tier === 1 ? 8 : 4); i++) {
          const a = (i / 12) * Math.PI * 2 + e.id * 0.6;
          boundedPush(
            fragments,
            {
              x: e.x + Math.cos(a) * e.r * 0.42,
              y: e.y + Math.sin(a) * e.r * 0.42,
              vx: Math.cos(a) * (60 + i * 9) + e.vx * 0.2,
              vy: Math.sin(a) * 100 - 65,
              spin: (i % 2 ? 1 : -1) * (3 + i * 0.4),
              angle: a,
              born: time,
              col,
              skin: e.skin,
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
    }
  }
  function drawTarget(t, alpha, tick = 0) {
    const x = t.px == null ? t.x : t.px + (t.x - t.px) * alpha,
      y = t.py == null ? t.y : t.py + (t.y - t.py) * alpha;
    const height = floor - y - t.r;
    if (height < 110) {
      c.globalAlpha = Math.max(0, 1 - height / 110) * 0.3;
      c.drawImage(shadow, x - t.r, floor - 3, t.r * 2, 12);
      c.globalAlpha = 1;
    }
    let rotation = rotations.get(t.id);
    if (!rotation) {
      rotation = { angle: t.angle, last: time };
      rotations.set(t.id, rotation);
    }
    const age = time - rotation.last;
    if (!reduced && !(t.frozenUntil > tick)) rotation.angle += t.spin * age;
    rotation.last = time;
    const pressure = impactEnvelope(hits.get(t.id), time);
    const frozen = t.frozenUntil > tick;
    const twist = reduced || frozen ? 0 : pressure.twist * (t.id % 2 ? 1 : -1);
    const angle = reduced ? t.angle : rotation.angle + twist;
    const since = time - (bounces.get(t.id) ?? -100);
    const bounce =
      !reduced && since < 0.35
        ? Math.exp(-since * 13) * Math.sin(since * 30) * 0.12
        : 0;
    const tension = !reduced ? Math.min(0.017, Math.abs(t.vy || 0) / 40000) : 0;
    const impact = reduced ? 0 : pressure.squash * (frozen ? 0.2 : 1);
    const limit = Math.min(0.075, 3 / t.r);
    const squeeze = Math.max(
      -limit,
      Math.min(limit, bounce - tension + impact),
    );
    c.save();
    c.translate(x, y);
    c.scale(
      1 + squeeze,
      Math.max(1 - limit, Math.min(1 + limit, 1 / (1 + squeeze))),
    );
    c.rotate(angle);
    c.drawImage(
      targets,
      t.skin * 384,
      0,
      384,
      384,
      -t.r * 1.3,
      -t.r * 1.37,
      t.r * 2.6,
      t.r * 2.6,
    );
    if (t.hp < t.maxHP) {
      const damage = 1 - t.hp / t.maxHP;
      c.globalAlpha = damage * 0.33;
      c.strokeStyle = "#e3fffa";
      c.lineWidth = 0.6;
      for (let j = 0; j < 3; j++) {
        const xx = (-0.61 + j * 0.11) * t.r;
        c.beginPath();
        c.moveTo(xx, -t.r * (0.3 - j * 0.06));
        c.bezierCurveTo(
          xx + t.r * 0.26,
          -t.r * 0.1,
          xx - t.r * 0.12,
          t.r * 0.24,
          xx + t.r * 0.11,
          t.r * 0.44,
        );
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    c.restore();
    // The soft sky reflection stays in world space as the thin film rotates.
    c.globalAlpha = 0.4 + (reduced ? 0 : pressure.flash * 0.24);
    c.drawImage(
      rimLight,
      x - t.r * 1.04,
      y - t.r * 1.04,
      t.r * 2.08,
      t.r * 2.08,
    );
    c.globalAlpha = 1;
    if (t.frozenUntil > tick) {
      c.globalAlpha = Math.min(0.8, (t.frozenUntil - tick) / 24);
      c.drawImage(
        frost,
        x - t.r * 1.03,
        y - t.r * 1.03,
        t.r * 2.06,
        t.r * 2.06,
      );
      c.globalAlpha = 1;
    }
    const hit = hits.get(t.id);
    if (hit && !reduced) {
      // The ripple stays within the body by construction; it needs no clip.
      for (
        let i = Math.max(0, hit.waves.length - 3);
        i < hit.waves.length;
        i++
      ) {
        const wave = hit.waves[i],
          p = (time - wave.at) / 0.26;
        if (p < 0 || p >= 1) continue;
        c.globalAlpha = (1 - p) * 0.52 * Math.min(1.25, wave.strength);
        c.strokeStyle = frozen ? "#effcff" : "#e9fff3";
        c.lineWidth = 0.65 + (1 - p) * 0.45;
        c.beginPath();
        c.ellipse(
          x,
          y + t.r * (0.72 - p * 1.28),
          t.r * (0.36 + Math.sin(p * Math.PI) * 0.55),
          t.r * (0.09 + p * 0.04),
          0,
          0,
          Math.PI * 2,
        );
        c.stroke();
      }
      if (pressure.flash > 0) {
        c.globalAlpha = pressure.flash * 0.23;
        c.drawImage(contactLights[t.skin], x - t.r, y - t.r, t.r * 2, t.r * 2);
      }
      c.globalAlpha = 1;
    }
    // Upright, high-contrast numbers remain independent of target rotation.
    const size = Math.max(15, (14 * W) / (canvas.width / ratio), t.r * 0.51),
      width = String(t.hp).length * size * 0.64 + 13;
    c.save();
    c.translate(x, y);
    const labelScale = 1 + (reduced ? 0 : pressure.label * 0.075);
    c.scale(labelScale, labelScale);
    c.fillStyle = contrast ? "#071218" : "#10232bbd";
    c.beginPath();
    c.roundRect(-width / 2, -size * 0.57, width, size * 1.22, 7);
    c.fill();
    c.font = `750 ${size}px Bricolage,system-ui`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#f1fff9";
    c.fillText(t.hp, 0, 1);
    if (pressure.flash > 0) {
      c.strokeStyle = "#e7fff3";
      c.globalAlpha = pressure.flash * (reduced ? 0.22 : 0.46);
      c.lineWidth = 0.8;
      c.stroke();
    }
    c.restore();
  }
  function draw(s, now, alpha = 1, menu = false) {
    if (disposed) return;
    floor = s.floor ?? FLOOR;
    muzzle = s.muzzle ?? MUZZLE;
    const start = performance.now(),
      dt = Math.min(0.05, Math.max(0, (now - (last || now)) / 1000));
    last = now;
    if (!paused) time += dt;
    const moving = paused ? 0 : dt;
    recoil = damp(recoil, 0, 22, moving);
    springStep(kick, 0, 12, 0.58, moving);
    const kickAmount = reduced ? 0 : Math.max(-0.2, Math.min(1.5, kick.value));
    shake = damp(shake, 0, 24, moving);
    light = damp(light, 0, 2.7, moving);
    const speed =
      moving > 0 ? Math.max(-1600, Math.min(1600, (s.x - lastX) / moving)) : 0;
    lean = springStep(
      flex,
      reduced ? 0 : (-speed / 1600) * 2.8,
      3.7,
      0.67,
      moving,
    );
    springStep(
      suspension,
      reduced ? 0 : (Math.abs(speed) / 1600) * 0.35,
      7,
      0.72,
      moving,
    );
    if (Math.abs(s.x - lastX) > 2 && time - (ripples.at(-1)?.born ?? -10) > 0.2)
      ripple(s.x, 0.25);
    lastX = s.x;
    c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    parallax = reduced
      ? 0
      : damp(parallax, menu ? parallaxAim : (s.x - 180) / 142, 2, moving);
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
        for (let i = 0; i < 11; i++) {
          const y = 7 + i * 6,
            x = 55 + Math.sin(time * 0.26 + i) * 5;
          wc.beginPath();
          wc.moveTo(x, y);
          for (let j = 1; j <= 9; j++) {
            const xx = x + j * 25,
              yy = y + Math.sin(j * 1.6 + i * 0.4 + time * 0.32) * 1.2;
            wc.lineTo(xx, yy);
          }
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
    const x = menu ? 180 : s.x;
    const fall =
      !menu && s.end === "collision" && !reduced
        ? Math.min(1, Math.max(0, (time - deathAt) / 0.5))
        : 0;
    const settle =
      1 - Math.exp(-7 * fall) * (Math.cos(9 * fall) + 0.2 * Math.sin(9 * fall));
    const fallDirection = x > W / 2 ? -1 : 1;
    c.globalAlpha = 0.6;
    c.drawImage(shadow, x - 52, floor - 4, 104, 25);
    c.globalAlpha = 1;
    {
      c.save();
      c.globalAlpha = 0.12 * (1 - fall * 0.4);
      c.translate(x, floor + 3);
      c.scale(1, -0.25);
      c.drawImage(cannon, -40, -112, 80, 112);
      c.restore();
    }
    {
      const pw = cannonParts.width,
        ph = cannonParts.height / 2;
      c.save();
      c.translate(
        x,
        floor - (reduced ? 0 : suspension.value) + kickAmount * 0.1,
      );
      c.rotate(
        fallDirection *
          (0.055 * settle + 0.07 * Math.exp(-6 * fall) * Math.sin(19 * fall)),
      );
      c.drawImage(cannonParts, 0, 0, pw, ph, -40, -112, 80, 112);
      const bend = reduced
        ? 0
        : lean +
          (menu ? Math.sin(time * 1.4) * 0.45 : 0) +
          fallDirection * 22 * settle;
      const squash = reduced ? 1 : 1 - kickAmount * 0.012 - fall * 0.08;
      // Affine strips share a curved centerline so the soft barrel bends without stepped edges.
      c.translate(0, -19);
      c.scale(1 + Math.max(0, kickAmount) * 0.007, squash);
      c.translate(0, 19);
      const strips = 16;
      for (let i = 0; i < strips; i++) {
        const y = (i * ph) / strips,
          h = Math.min(ph - y, ph / strips + 3);
        const t = (i + 0.5) / strips,
          curve = Math.max(0, 1 - t / 0.82),
          shift = bend * curve * curve;
        const slope = (-2 * bend * curve) / (0.82 * 112),
          destY = -112 + (i * 112) / strips;
        const centerY = destY + 56 / strips;
        c.save();
        c.transform(1, 0, slope, 1, shift - slope * centerY, 0);
        c.drawImage(
          cannonParts,
          0,
          ph + y,
          pw,
          h,
          -40,
          destY,
          80,
          (h / ph) * 112,
        );
        c.restore();
      }
      c.restore();
      if (!menu && !s.end && recoil > 0.2) {
        c.globalAlpha = Math.min(0.62, recoil * 0.3);
        c.drawImage(warmGlow, x - 9, muzzle - 13, 18, 18);
        c.globalAlpha = 1;
      }
      const launchAge = time - shotAt;
      if (!menu && !s.end && !reduced && launchAge < 0.045) {
        const progress = launchAge / 0.045;
        c.globalAlpha = (1 - progress) * 0.27;
        c.strokeStyle = "#f3f9ed";
        c.lineWidth = 0.7;
        c.beginPath();
        c.ellipse(
          x,
          muzzle - 3 - progress * 5,
          3 + progress * 4,
          1 + progress * 1.2,
          0,
          0,
          Math.PI * 2,
        );
        c.stroke();
        c.globalAlpha = 1;
      }
      // Small indicator lamps keep the whimsical chassis grounded in the product design.
      c.globalAlpha = 0.1 + (reduced ? 0 : recoil * 0.025);
      for (const xx of [-21, 21])
        c.drawImage(mintGlow, x + xx - 5, floor - 20, 10, 10);
      c.globalAlpha = 1;
    }
    if (!menu && s.effects.shield > s.tick) {
      const remaining = (s.effects.shield - s.tick) / HZ;
      c.globalAlpha =
        remaining < 2 && !reduced ? 0.55 + 0.25 * Math.sin(time * 9) : 0.75;
      c.drawImage(bubble, x - 76, floor - 145, 152, 152);
      c.globalAlpha = 1;
    }
    for (const p of s.pickups) {
      const y = p.py + (p.y - p.py) * alpha;
      c.drawImage(shadow, p.x - 17, floor - 1, 34, 9);
      c.save();
      c.translate(p.x, y + (reduced ? 0 : Math.sin(time * 3 + p.id) * 1.4));
      c.rotate(reduced ? 0 : Math.sin(time * 2 + p.id) * 0.08);
      c.drawImage(tokens[p.type], -15, -15, 30, 30);
      c.restore();
    }
    if (!menu && s.effects.laser > s.tick && !s.end) {
      c.globalAlpha = 0.24;
      c.fillStyle = "#c3a7ff";
      c.fillRect(x - 7, 0, 14, muzzle);
      c.globalAlpha = 0.8;
      c.fillStyle = "#bfa2ff";
      c.fillRect(x - 2.5, 0, 5, muzzle);
      c.fillStyle = "#fff5ff";
      c.fillRect(x - 0.75, 0, 1.5, muzzle);
      c.globalAlpha = 1;
    }
    for (const b of s.shots) {
      if (s.end && time - deathAt > 0.3) continue;
      const y =
        b.py + (b.y - b.py) * alpha - (s.end ? (time - deathAt) * 1100 : 0);
      // The opaque sphere occupies 40 of the 48 texture pixels. Match its
      // visible edge to the authoritative radius, preserving legacy artwork.
      const size = s.version >= 4 ? b.r * 2.4 : 6.2,
        scale = size / 6.2;
      c.globalAlpha = 0.26;
      c.drawImage(
        b.frozen ? mintGlow : warmGlow,
        b.x - 5 * scale,
        y - 5 * scale,
        10 * scale,
        10 * scale,
      );
      c.globalAlpha = 1;
      c.drawImage(foam, b.x - size / 2, y - size / 2, size, size);
      if (!reduced) {
        c.globalAlpha = 0.38;
        c.drawImage(
          foam,
          b.x - 1.4 * scale,
          y + 4 * scale,
          2.8 * scale,
          2.8 * scale,
        );
        c.globalAlpha = 0.16;
        c.drawImage(
          foam,
          b.x - 0.8 * scale,
          y + 8 * scale,
          1.6 * scale,
          1.6 * scale,
        );
        c.globalAlpha = 1;
      }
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
              y: Math.min(
                floor - t.r,
                t.y + t.vy * a + (s.gravity ?? GRAVITY) * 0.5 * a * a,
              ),
            },
            1,
            s.tick,
          );
        } else drawTarget(t, alpha, s.tick);
      }
    for (const sh of shells) {
      const age = time - sh.born;
      if (age > 0.105) continue;
      c.save();
      c.globalAlpha = (1 - age / 0.105) * 0.22;
      c.translate(sh.x + (sh.vx || 0) * age * 0.15, sh.y);
      c.scale(1 + age * 2, Math.max(0.3, 1 - age * 5));
      c.rotate(sh.angle);
      c.drawImage(
        targets,
        sh.skin * 384,
        0,
        384,
        384,
        -sh.r * 1.3,
        -sh.r * 1.37,
        sh.r * 2.6,
        sh.r * 2.6,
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
      const turn = Math.cos(a * f.spin);
      c.globalAlpha *= 0.72 + 0.28 * Math.max(0, turn);
      c.scale(Math.sign(turn || 1) * Math.max(0.14, Math.abs(turn)), 1);
      c.drawImage(
        films[f.skin || 0],
        -f.size * 1.5,
        -f.size * 1.5,
        f.size * 3,
        f.size * 3,
      );
      c.restore();
    }
    for (const f of sparks) {
      const a = time - f.born;
      if (a > 0.22) continue;
      c.save();
      c.globalAlpha = 1 - a / 0.22;
      c.strokeStyle = f.col;
      c.lineWidth = f.fine ? 0.7 : 1;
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
    shells = shells.filter((f) => time - f.born < 0.105);
    fragments = fragments.filter((f) => time - f.born < 1.2);
    rings = rings.filter((r) => time - r.born < 0.38);
    ripples = ripples.filter((r) => time - r.born < 2);
    sparks = sparks.filter((f) => time - f.born < 0.22);
    for (const [id, hit] of hits) if (time - hit.at > HIT_LIFE) hits.delete(id);
    for (const [id, t] of bounces) if (time - t > 0.4) bounces.delete(id);
    for (const [id, v] of rotations)
      if (time - v.last > 0.5) rotations.delete(id);
    stats.maxHitTargets = Math.max(stats.maxHitTargets, hits.size);
    let waveCount = 0;
    for (const hit of hits.values()) waveCount += hit.waves.length;
    stats.maxHitWaves = Math.max(stats.maxHitWaves, waveCount);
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
    rotations.clear();
    flex.value = flex.velocity = suspension.value = suspension.velocity = 0;
    kick.value = kick.velocity = 0;
    shotAt = -100;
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
        foam,
        rimLight,
        frost,
        ...films,
        backplate,
        bubble,
        shadow,
        shade,
        ...glows,
        ...contactLights,
        warmGlow,
        mintGlow,
        ...Object.values(tokens),
      ]) {
        im.width = im.height = 1;
      }
    },
  };
}
