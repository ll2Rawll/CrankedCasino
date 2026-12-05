import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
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
  const result = await p.evaluate(async () => {
    const [{ loadChaosArt, chaosRenderer }, { chaosCourse }] =
      await Promise.all([
        import("/js/games/chaos-renderer.js"),
        import("/supabase/functions/chaos-score/rules.js"),
      ]);
    const art = await loadChaosArt(),
      canvas = document.querySelector("canvas"),
      ctx = canvas.getContext("2d");
    const calls = [],
      originalDraw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (im, ...args) => {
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
      renderer.draw(state, (now += 1000 / 60), 1);
      return calls.filter((c) => c.target).map((c) => c.matrix);
    };
    const initial = render();
    for (let i = 0; i < 30; i++) render();
    const spinning = render();
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
    const pausedPixels = canvas.toDataURL();
    for (let i = 0; i < 30; i++) render();
    const pauseStable = pausedPixels === canvas.toDataURL();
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
    const reducedPixels = canvas.toDataURL();
    for (let i = 0; i < 30; i++) render();
    const reducedStable = reducedPixels === canvas.toDataURL();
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
    render();
    window.fixture = { renderer, s, render };
    return {
      frozenStable,
      unfrozenRotates,
      pauseStable,
      thawResumes,
      bounded,
      reducedStable,
      directInput,
      flexibleBarrel,
      stateUnchanged: serialized === JSON.stringify(s),
      inputDelta: delta,
      art: art.map((im) => [im.naturalWidth, im.naturalHeight]),
    };
  });
  for (const [key, value] of Object.entries(result))
    if (key !== "art" && key !== "inputDelta") assert.equal(value, true, key);
  await mkdir("/workspace/scratch/chaos-qa", { recursive: true });
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/materials-${kind}.png`,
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
    const last = document.querySelector("canvas").toDataURL();
    for (let i = 0; i < 30; i++) render(ended);
    return changed && last === document.querySelector("canvas").toDataURL();
  });
  assert(collision, "collision settles and respects pause");
  await p.screenshot({
    path: `/workspace/scratch/chaos-qa/collision-${kind}.png`,
  });
  await p.evaluate(() => {
    fixture.renderer.destroy();
    fixture.render();
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, browser: kind, ...result }));
} finally {
  await browser.close();
}
