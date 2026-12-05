import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const kind = process.env.BROWSER || "chromium";
const browser = await (kind === "webkit" ? webkit : chromium).launch(
  kind === "webkit"
    ? {}
    : { executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] },
);
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const root = resolve(new URL("..", import.meta.url).pathname),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.route("https://chaos.test/**", (r) =>
  new URL(r.request().url()).pathname === "/qa.html"
    ? r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}canvas{display:block;width:390px;height:844px}</style><canvas></canvas>',
      })
    : r.fulfill({
        path: resolve(root, new URL(r.request().url()).pathname.slice(1)),
      }),
);
try {
  await p.goto("https://chaos.test/qa.html");
  const result = await p.evaluate(async (browserKind) => {
    const [{ loadChaosArt, chaosRenderer }, { chaosCourse }] =
      await Promise.all([
        import("/js/games/chaos-renderer.js"),
        import("/supabase/functions/chaos-score/rules.js"),
      ]);
    const art = await loadChaosArt(),
      canvas = document.querySelector("canvas"),
      ctx = canvas.getContext("2d");
    const calls = [],
      shotCalls = [],
      originalDraw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (im, ...args) => {
      if (im.width === 48 && im.height === 48) shotCalls.push(args);
      if (im === art[1] || im === art[3])
        calls.push({
          target: im === art[1],
          args,
          matrix: Array.from(ctx.getTransform().toFloat64Array()),
        });
      originalDraw(im, ...args);
    };
    const renderer = chaosRenderer(canvas, art),
      g = chaosCourse(42),
      s = g.s;
    s.targets = [0, 1, 2, 3].map((skin) => ({
      id: skin + 1,
      x: 65 + (skin % 2) * 220,
      y: 260 + Math.floor(skin / 2) * 170,
      r: 35 + skin * 5,
      skin,
      hp: 24 - skin * 5,
      maxHP: 24,
      angle: skin * 0.43,
      spin: 1.2,
      vx: 0,
      vy: 200,
      frozenUntil: skin === 0 ? 240 : 0,
    }));
    s.effects.shield = 1000;
    s.pickups = [
      { id: 50, x: 95, y: 540, py: 540, type: "freeze" },
      { id: 51, x: 280, y: 550, py: 550, type: "triple" },
    ];
    const freeze = (o) => {
      for (const v of Object.values(o))
        if (v && typeof v === "object") freeze(v);
      return Object.freeze(o);
    };
    freeze(s);
    const serialized = JSON.stringify(s);
    let now = 1000;
    const render = (state = s) => {
      calls.length = 0;
      shotCalls.length = 0;
      renderer.draw(state, (now += 1000 / 60), 1);
      return calls.filter((c) => c.target).map((c) => c.matrix);
    };
    const initial = render();
    for (let i = 0; i < 30; i++) render();
    const spinning = render();
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const pixels = () =>
      ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    // WebKit can vary a few antialiased edge pixels when replaying identical
    // Canvas transforms. Keep the transform assertion exact; allow only eight
    // pixels with at most eight channel values of rasterization noise.
    const samePixels = (before) => {
      const after = pixels();
      let changed = 0;
      for (let i = 0; i < before.length; i += 4) {
        let delta = 0;
        for (let ch = 0; ch < 4; ch++)
          delta = Math.max(delta, Math.abs(before[i + ch] - after[i + ch]));
        if (delta && (browserKind !== "webkit" || delta > 8 || ++changed > 8))
          return false;
      }
      return true;
    };
    const frozenStable = same(initial[0], spinning[0]),
      unfrozenRotates = !same(initial[1], spinning[1]);
    renderer.event({
      kind: "pop",
      id: 5,
      x: 180,
      y: 300,
      r: 45,
      skin: 2,
      tier: 2,
      vx: 180,
    });
    renderer.event({ kind: "bounce", id: 2, tier: 2, x: 285 });
    render();
    renderer.setPaused(true);
    render();
    const pausedPixels = pixels(),
      pausedURL = canvas.toDataURL(),
      pausedTransforms = JSON.stringify(calls);
    let pauseTransformsStable = true;
    for (let i = 0; i < 30; i++) {
      render();
      pauseTransformsStable &&= pausedTransforms === JSON.stringify(calls);
    }
    const pauseStable = pauseTransformsStable && samePixels(pausedPixels);
    if (!pauseStable) window.pauseFailure = [pausedURL, canvas.toDataURL()];
    renderer.setPaused(false);
    const thawed = { ...s, tick: 241 };
    const beforeThaw = render(thawed);
    for (let i = 0; i < 10; i++) render(thawed);
    const afterThaw = render(thawed),
      thawResumes = !same(beforeThaw[0], afterThaw[0]);
    for (let i = 0; i < 250; i++)
      renderer.event({
        kind: "pop",
        id: i + 10,
        x: 180,
        y: 320,
        r: 40,
        skin: i % 4,
        tier: 2,
        vx: 100,
      });
    render();
    const bounded = renderer.stats.maxEffects <= 114;
    renderer.setReducedMotion(true);
    render();
    const reducedPixels = pixels();
    for (let i = 0; i < 30; i++) render();
    const reducedStable = samePixels(reducedPixels);
    renderer.setReducedMotion(false);
    renderer.reset();
    for (let i = 0; i < 30; i++) render();
    // The same-frame base translation must follow input, while only the upper layer bends.
    const oldBase = calls.find((c) => !c.target),
      moved = { ...s, x: 260 };
    render(moved);
    const newBase = calls.find((c) => !c.target),
      delta = newBase.matrix[12] - oldBase.matrix[12];
    const directInput = Math.abs(delta - (80 * canvas.width) / 360) < 1e-4;
    const barrelCalls = calls.filter(
      (c) => !c.target && c.args[1] >= art[3].height / 2,
    );
    const flexibleBarrel =
      barrelCalls.length === 16 &&
      Math.abs(barrelCalls[0].matrix[4] - barrelCalls[15].matrix[4]) > 0.001;
    renderer.reset();
    const stationary = {
      ...s,
      targets: s.targets.map((t, i) => ({
        ...t,
        angle: 0,
        spin: 0,
        vy: 0,
        frozenUntil: i === 0 ? 240 : 0,
      })),
    };
    const rest = render(stationary),
      restBase = calls.find((c) => !c.target).matrix,
      restBarrel = calls.filter((c) => !c.target).at(-1).matrix;
    for (const t of stationary.targets) renderer.event({ kind: "hit", ...t });
    renderer.event({ kind: "shot" });
    const struck = render(stationary),
      struckBase = calls.find((c) => !c.target).matrix,
      struckBarrel = calls.filter((c) => !c.target).at(-1).matrix;
    const targetReacts = !same(rest[1], struck[1]),
      centersAligned = rest.every(
        (m, i) => m[12] === struck[i][12] && m[13] === struck[i][13],
      ),
      frozenNoTwist = struck[0][1] === 0 && struck[0][4] === 0,
      shotRecoil =
        !same(restBarrel, struckBarrel) && restBase[12] === struckBase[12];
    renderer.setPaused(true);
    const impactPixels = pixels();
    for (let i = 0; i < 30; i++) render(stationary);
    const impactPauseStable = samePixels(impactPixels);
    renderer.setPaused(false);
    for (let i = 0; i < 90; i++) render(stationary);
    const settled = render(stationary),
      impactSettles = same(rest, settled);
    for (let i = 0; i < 250; i++)
      renderer.event({ kind: "hit", id: i, x: 180, y: 320, tier: 2 });
    render(stationary);
    const impactsBounded =
      renderer.stats.maxHitTargets <= 48 &&
      renderer.stats.maxHitWaves <= 384 &&
      renderer.stats.maxEffects <= 114;
    renderer.setReducedMotion(true);
    const quiet = render(stationary);
    for (const t of stationary.targets) renderer.event({ kind: "hit", ...t });
    renderer.event({ kind: "shot" });
    const quietImpact = render(stationary),
      reducedImpactStable = same(quiet, quietImpact);
    renderer.setReducedMotion(false);
    renderer.reset();
    render();
    const shots = [-12, 0, 12].map((offset) => ({
      x: 180 + offset,
      y: 350,
      py: 350,
      r: 3.75,
      frozen: true,
    }));
    render({ ...s, version: 4, shots });
    const largerShotsAligned = shots.every((b, i) => {
      const [x, y, width, height] = shotCalls[i * 3];
      return (
        Math.abs((width * 40) / 48 - b.r * 2) < 1e-10 &&
        width === height &&
        x + width / 2 === b.x &&
        y + height / 2 === b.y
      );
    });
    render({ ...s, version: 3, shots: [{ ...shots[0], r: 2.5 }] });
    const legacyShotsUnchanged = shotCalls[0][2] === 6.2;
    renderer.reset();
    render();
    window.fixture = { renderer, s, render, stationary, pixels, samePixels };
    return {
      frozenStable,
      unfrozenRotates,
      pauseStable,
      thawResumes,
      bounded,
      reducedStable,
      directInput,
      flexibleBarrel,
      targetReacts,
      centersAligned,
      frozenNoTwist,
      shotRecoil,
      impactPauseStable,
      impactSettles,
      impactsBounded,
      reducedImpactStable,
      largerShotsAligned,
      legacyShotsUnchanged,
      stateUnchanged: serialized === JSON.stringify(s),
      inputDelta: delta,
      art: art.map((im) => [im.naturalWidth, im.naturalHeight]),
    };
  }, kind);
  await mkdir("/workspace/scratch/chaos-qa", { recursive: true });
  if (!result.pauseStable) {
    const frames = await p.evaluate(() => window.pauseFailure);
    for (let i = 0; i < frames.length; i++)
      await writeFile(
        `/workspace/scratch/chaos-qa/pause-${kind}-${i}.png`,
        Buffer.from(frames[i].split(",")[1], "base64"),
      );
  }
  for (const [key, value] of Object.entries(result))
    if (key !== "art" && key !== "inputDelta") assert.equal(value, true, key);
  await mkdir("/workspace/scratch/chaos-qa", { recursive: true });
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/materials-${kind}.png`,
  });
  await p.evaluate(() => {
    fixture.renderer.reset();
    fixture.render(fixture.stationary);
    for (const t of fixture.stationary.targets)
      fixture.renderer.event({ kind: "hit", ...t });
    fixture.renderer.event({ kind: "shot" });
    for (let i = 0; i < 3; i++) fixture.render(fixture.stationary);
  });
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/impacts-${kind}.png`,
  });
  await p.evaluate(() => {
    fixture.renderer.event({
      kind: "pop",
      id: 99,
      x: 180,
      y: 360,
      r: 50,
      skin: 1,
      tier: 2,
      vx: 160,
    });
    for (let i = 0; i < 7; i++) fixture.render();
  });
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/fragments-${kind}.png`,
  });
  const collision = await p.evaluate(() => {
    const { renderer, s, render } = fixture;
    renderer.reset();
    renderer.event({ kind: "end", reason: "collision", x: s.x, y: 560 });
    const ended = { ...s, end: "collision", effects: {} };
    render(ended);
    const first = document.querySelector("canvas").toDataURL();
    for (let i = 0; i < 30; i++) render(ended);
    const changed = first !== document.querySelector("canvas").toDataURL();
    renderer.setPaused(true);
    const last = fixture.pixels();
    for (let i = 0; i < 30; i++) render(ended);
    return changed && fixture.samePixels(last);
  });
  assert(collision, "collision settles and respects pause");
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/collision-${kind}.png`,
  });
  await p.evaluate(() => {
    fixture.renderer.destroy();
    fixture.renderer.event({ kind: "hit", id: 999, x: 0, y: 0 });
    fixture.render();
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, browser: kind, ...result }));
} finally {
  await browser.close();
}
