// Small, pre-rasterized material passes. No per-frame blur, pixel reads or noise generation.
export const PULSE_COLORS = [
  '#ff429e',
  '#ff963b',
  '#38ffd2',
  '#ad7aff',
  '#35dfff',
  '#ff49c1',
  '#89ff42',
  '#ff596f',
  '#ffd56e',
  '#ff8754',
];
export const DEVICE_W = (128 * 48) / 112;
export const DEVICE_H = (160 * 48) / 112;

export function surface(w, h, paint) {
  const image = document.createElement('canvas');
  image.width = w;
  image.height = h;
  paint(image.getContext('2d'));
  return image;
}

function vaporTile(color, variant) {
  // Rasterize turbulent density into pixels once. A canvas made of dozens of live
  // radial gradients can replay its paint record on every drawImage in Safari/Chrome.
  // Pixel-backed tiles avoid that hidden raster cost and give the vapor fine structure.
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const hash = (x, y) => {
    let n = Math.imul(x + variant * 71, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x, y) => {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    let u = x - ix,
      v = y - iy;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const top = hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u;
    const bottom = hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u;
    return top * (1 - v) + bottom * v;
  };
  return surface(128, 128, (c) => {
    const pixels = c.createImageData(128, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const dx = (x - 64) / 58,
          dy = (y - 64) / 58;
        const r = Math.hypot(dx, dy),
          angle = Math.atan2(dy, dx) + (1 - r) * 2.6;
        const u = Math.cos(angle) * r * 3.2 + 11,
          v = Math.sin(angle) * r * 3.2 + 19;
        const n =
          noise(u, v) * 0.55 +
          noise(u * 2.3, v * 2.3) * 0.28 +
          noise(u * 5.1, v * 5.1) * 0.12 +
          noise(u * 11, v * 11) * 0.05;
        const density = Math.max(0, Math.min(1, (1 - r * r) * 1.35 + n * 0.95 - 0.62));
        const highlight = Math.max(0, n - 0.46) * 1.1;
        const index = (y * 128 + x) * 4;
        for (let j = 0; j < 3; j++) pixels.data[index + j] = rgb[j] * (0.65 + n * 0.45) + (255 - rgb[j]) * highlight;
        pixels.data[index + 3] = Math.round(density ** 1.3 * 235);
      }
    c.putImageData(pixels, 0, 0);
  });
}

function displayFrame(skin, frame) {
  const narrow = skin < 4,
    w = narrow ? 40 : 88,
    h = 160;
  return surface(w, h, (c) => {
    const color = PULSE_COLORS[skin],
      phase = (frame / 16) * Math.PI * 2;
    c.beginPath();
    c.roundRect(0, 0, w, h, narrow ? 3 : 11);
    c.clip();
    const glass = c.createLinearGradient(0, 0, w, h);
    glass.addColorStop(0, '#061926');
    glass.addColorStop(0.45, '#080c1b');
    glass.addColorStop(1, '#0b1722');
    c.fillStyle = glass;
    c.fillRect(0, 0, w, h);
    const nebula = c.createRadialGradient(w * 0.65, 70, 1, w * 0.5, 70, w * 0.8);
    nebula.addColorStop(0, color + '3d');
    nebula.addColorStop(1, color + '00');
    c.fillStyle = nebula;
    c.fillRect(0, 14, w, 120);
    c.strokeStyle = color + '37';
    c.lineWidth = 0.6;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(w / 2, 72, w * (0.2 + i * 0.1), 24 + i * 9, -0.5, 0, Math.PI * 2);
      c.stroke();
    }
    for (let i = 0; i < 18; i++) {
      const x = 5 + ((i * 23.19) % (w - 10)),
        y = 28 + ((i * 17.7) % 80);
      c.globalAlpha = 0.2 + 0.65 * (0.5 + 0.5 * Math.sin(phase + i));
      c.fillStyle = '#c9faff';
      c.fillRect(x, y, i % 6 ? 0.8 : 1.6, i % 6 ? 0.8 : 1.6);
    }
    c.globalAlpha = 1;
    // A traveling pulse, not a static printed constellation.
    c.beginPath();
    for (let i = 0; i <= 32; i++) {
      const x = 3 + ((w - 6) * i) / 32;
      const envelope = Math.exp(-(((i / 32 - frame / 16) * 5) ** 2));
      const y = 74 + Math.sin(i * 0.9 - phase * 2) * envelope * 16;
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.strokeStyle = color + '40';
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = 1.9;
    c.stroke();
    c.strokeStyle = '#eaffff';
    c.lineWidth = 0.6;
    c.stroke();
    // Battery and juice stay full: these are cosmetic displays, not game timers.
    c.strokeStyle = '#89fff2';
    c.lineWidth = 1;
    c.strokeRect(w / 2 - 8, 12, 15, 7);
    c.fillStyle = '#89fff2';
    c.fillRect(w / 2 + 7, 14, 2, 3);
    for (let i = 0; i < 3; i++) c.fillRect(w / 2 - 6 + i * 4, 14, 3, 3);
    c.beginPath();
    c.moveTo(w / 2, 117);
    c.bezierCurveTo(w / 2 - 10, 129, w / 2 - 2, 132, w / 2, 132);
    c.bezierCurveTo(w / 2 + 8, 132, w / 2 + 7, 126, w / 2, 117);
    c.fillStyle = color;
    c.fill();
    c.textAlign = 'center';
    c.font = '600 7px system-ui';
    c.fillStyle = '#d5fffa';
    c.fillText('100', w / 2, 29);
    c.fillText('100%', w / 2, 144);
    // Curved cover-glass reflection and scan lines are baked into each small frame.
    const reflection = c.createLinearGradient(0, 0, w, 0);
    reflection.addColorStop(0, '#dbffff25');
    reflection.addColorStop(0.14, '#b1cfff05');
    reflection.addColorStop(0.8, '#fff0');
    reflection.addColorStop(1, '#c5f6ff19');
    c.fillStyle = reflection;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#00000018';
    for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 0.6);
  });
}

export function pulseMaterials(atlas) {
  for (let skin = 0; skin < 10; skin++) sectionImage(skin);
  const screens = PULSE_COLORS.slice(0, 9).map((_, skin) =>
    Array.from({ length: 16 }, (_, frame) => displayFrame(skin, frame)),
  );
  const vapor = PULSE_COLORS.map((color) => [vaporTile(color, 0), vaporTile(color, 1), vaporTile(color, 2)]);
  let disposed = false;
  const ready =
    typeof createImageBitmap === 'function'
      ? Promise.all(
          vapor.flatMap((variants) =>
            variants.map(async (tile, index) => {
              try {
                const bitmap = await createImageBitmap(tile);
                if (disposed) bitmap.close();
                else variants[index] = bitmap;
              } catch {
                /* Canvas tiles remain a complete fallback on older browsers. */
              }
            }),
          ),
        )
      : Promise.resolve();
  function dispose() {
    disposed = true;
    for (const variants of vapor) for (const image of variants) image.close?.();
  }
  const lighting = PULSE_COLORS.map((color, skin) =>
    [-1, 1].map((side) =>
      surface(128, 160, (c) => {
        c.drawImage(atlas, (skin * atlas.width) / 10, 0, atlas.width / 10, atlas.height, 0, 0, 128, 160);
        c.globalCompositeOperation = 'source-in';
        const g = c.createLinearGradient(side < 0 ? 15 : 110, 0, side < 0 ? 110 : 15, 120);
        g.addColorStop(0, side < 0 ? '#a7ffffb0' : color + '90');
        g.addColorStop(0.31, '#e7ffff08');
        g.addColorStop(0.44, '#fff8');
        g.addColorStop(0.48, '#fff0');
        g.addColorStop(1, '#fff0');
        c.fillStyle = g;
        c.fillRect(0, 0, 128, 160);
      }),
    ),
  );
  function screen(c, skin, time, id = 0) {
    if (skin === 9) return;
    const frame = screens[skin][(((Math.floor(time / 64) + id * 3) % 16) + 16) % 16];
    c.save();
    if (skin < 4) {
      c.transform(1, 0.4, 0, 1, -13.4, -14.2);
      c.drawImage(frame, 0, 0, 5.0, 33);
    } else {
      c.transform(1, -0.1, 0, 1, -5.8, -12.2);
      c.drawImage(frame, 0, 0, 18.0, 33.4);
    }
    c.restore();
  }
  function sheen(c, skin, angle) {
    if (skin === 9) return;
    c.save();
    const shift = 0.5 + 0.5 * Math.sin(angle * 1.4 - 0.7);
    for (let i = 0; i < 2; i++) {
      c.globalAlpha = 0.05 + (i ? shift : 1 - shift) * 0.3;
      c.drawImage(lighting[skin][i], -DEVICE_W / 2, -DEVICE_H / 2, DEVICE_W, DEVICE_H);
    }
    c.restore();
  }
  return { vapor, screen, sheen, ready, dispose };
}

export function cutInterior(c, p) {
  // The section is painted once per fragment, along the actual swipe plane.
  // Signed depth keeps each face inside its own half, including oblique/off-center cuts.
  const bomb = p.skin === 9;
  c.save();
  c.beginPath();
  if (bomb) c.ellipse(0, 2, 21, 21, 0, 0, Math.PI * 2);
  else c.roundRect(-13.8, -16.2, 27.5, 39.5, 4.5);
  c.clip();
  c.translate(p.lx, p.ly);
  c.rotate(Math.atan2(p.ny, p.nx));
  c.scale(p.sign, 1);
  c.drawImage(sectionImage(p.skin), 0, -36, 8, 72);
  c.restore();
}
const sections = new Map();
function sectionImage(skin) {
  if (!sections.has(skin))
    sections.set(
      skin,
      surface(64, 576, (c) => {
        c.scale(8, 8);
        c.translate(0, 36);
        const bomb = skin === 9,
          color = PULSE_COLORS[skin];
        const depth = bomb ? 4 : 7.2;
        c.beginPath();
        c.rect(0, -36, depth, 72);
        c.clip();
        const alloy = c.createLinearGradient(0, 0, depth, 0);
        alloy.addColorStop(0, '#e5ffff');
        alloy.addColorStop(0.1, color);
        alloy.addColorStop(0.24, '#233a47');
        alloy.addColorStop(0.72, '#060e1b');
        alloy.addColorStop(1, '#91adc1');
        c.fillStyle = alloy;
        c.fillRect(0, -36, depth, 72);
        c.fillStyle = '#041b22';
        c.fillRect(1.3, -24, depth - 2.2, 48);
        c.strokeStyle = color + 'c0';
        c.lineWidth = 0.35;
        for (let i = -24; i < 28; i += 3) {
          c.beginPath();
          c.moveTo(depth - 1.3, i);
          c.lineTo(depth - 2.1, i + 0.7);
          c.lineTo(depth - 2.1, i + 2);
          c.stroke();
        }
        if (!bomb) {
          // Silver lithium cells, insulated collars and positive terminals.
          for (const y of [-12, -3.5]) {
            const metal = c.createLinearGradient(1.6, 0, 5.9, 0);
            metal.addColorStop(0, '#465666');
            metal.addColorStop(0.3, '#f3f8fd');
            metal.addColorStop(0.5, '#8ba0b8');
            metal.addColorStop(0.8, '#ddeaf6');
            metal.addColorStop(1, '#2c4355');
            c.fillStyle = metal;
            c.beginPath();
            c.ellipse(3.8, y, 2.2, 3.8, 0, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#58f2de';
            c.lineWidth = 0.45;
            c.stroke();
            c.fillStyle = '#10232f';
            c.beginPath();
            c.ellipse(3.8, y, 1.2, 1.6, 0, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#fff1bd';
            c.fillRect(3.45, y - 0.65, 0.7, 1.3);
          }
          // Flavor-soaked cotton surrounds two glowing mesh coils.
          for (const y of [6.5, 15]) {
            c.fillStyle = color;
            c.beginPath();
            c.ellipse(3.6, y, 2.5, 3.5, 0, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#ffe2e4b0';
            c.lineWidth = 0.3;
            for (let j = -3; j <= 3; j++) {
              c.beginPath();
              c.moveTo(1.5, y + j * 0.8);
              c.quadraticCurveTo(3.7, y + j * 0.5 - 1, 5.8, y + j * 0.8);
              c.stroke();
            }
            c.fillStyle = '#ffd094';
            c.beginPath();
            c.ellipse(3.6, y, 1.4, 2.4, 0, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#833c27';
            c.lineWidth = 0.35;
            for (let j = -2; j <= 2; j++) {
              c.beginPath();
              c.moveTo(2.5, y + j * 0.7 - 0.5);
              c.lineTo(4.7, y + j * 0.7 + 0.5);
              c.stroke();
            }
            c.fillStyle = '#fffbdc';
            c.fillRect(3.2, y - 1.7, 0.45, 3.4);
          }
        }
        c.fillStyle = '#e0ffffbb';
        c.fillRect(0, -36, 0.45, 72);
        c.fillStyle = color + '73';
        c.fillRect(depth - 0.6, -36, 0.6, 72);
      }),
    );
  return sections.get(skin);
}
