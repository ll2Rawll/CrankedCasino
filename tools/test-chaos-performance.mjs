import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core"),
  kind = process.env.BROWSER || "chromium";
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
  }),
  root = resolve(new URL("..", import.meta.url).pathname),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.route("https://chaos.test/**", (r) =>
  new URL(r.request().url()).pathname === "/qa.html"
    ? r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><canvas></canvas>',
      })
    : r.fulfill({
        path: resolve(root, new URL(r.request().url()).pathname.slice(1)),
      }),
);
try {
  await p.goto("https://chaos.test/qa.html");
  const version = (
    await readFile(resolve(root, "js/games/chaos-audio.js"), "utf8")
  ).match(/sound\.js\?v=([a-f0-9]+)/)[1];
  const result = await p.evaluate(async (version) => {
    const [
      { loadChaosArt, chaosRenderer },
      { chaosCourse, MAX_TICKS },
      { createChaosAudio },
      sound,
    ] = await Promise.all([
      import("/js/games/chaos-renderer.js"),
      import("/supabase/functions/chaos-score/rules.js"),
      import("/js/games/chaos-audio.js"),
      import("/js/sound.js?v=" + version),
    ]);
    document.body.innerHTML =
      '<canvas style="width:390px;height:844px"></canvas>';
    document.body.style.margin = "0";
    const canvas = document.querySelector("canvas"),
      art = await loadChaosArt(),
      renderer = chaosRenderer(canvas, art),
      audio = createChaosAudio();
    const prepared = await audio.prepare();
    sound.unlockAudio();
    audio.music(true);
    const g = chaosCourse(42),
      cpu = [],
      draw = [],
      frames = [];
    let last = 0,
      acc = 0,
      maxTargets = 0,
      maxBullets = 0,
      maxVoices = 0;
    // This protected stress fixture is intentionally ineligible for competitive verification.
    const frameTotal =
      Number(new URL(location.href).searchParams.get("frames")) || 10800;
    for (let frame = 0; frame < frameTotal; frame++) {
      const now = await new Promise(requestAnimationFrame);
      if (last) frames.push(now - last);
      last = now;
      const start = performance.now();
      for (let n = 0; n < 2; n++) {
        g.s.effects.shield = MAX_TICKS + 100;
        if (frame % 1200 < 600) {
          g.s.effects.triple = MAX_TICKS + 100;
          g.s.effects.freeze = MAX_TICKS + 100;
          g.s.effects.laser = 0;
        } else g.s.effects.laser = MAX_TICKS + 100;
        if (g.s.tick % 20 === 0) g.move(38 + ((g.s.tick * 11) % 285));
        g.step();
        for (const e of g.s.events) {
          renderer.event(e);
          if (e.kind === "pop")
            audio.play(["small", "medium", "large"][e.tier]);
          if (e.kind === "shot") audio.play("shot");
        }
        g.s.events.length = 0;
      }
      maxTargets = Math.max(maxTargets, g.s.targets.length);
      maxBullets = Math.max(maxBullets, g.s.shots.length);
      audio.powers(g.s.effects.laser > g.s.tick);
      maxVoices = Math.max(maxVoices, audio.voiceCount);
      cpu.push(performance.now() - start);
      renderer.draw(g.s, now, 1);
      draw.push(renderer.stats.drawMs);
    }
    audio.stop();
    const stopped = audio.voiceCount;
    renderer.destroy();
    audio.dispose();
    const pct = (a, n) =>
      a.sort((a, b) => a - b)[Math.floor((a.length - 1) * n)];
    return {
      ticks: g.s.tick,
      end: g.s.end,
      score: g.s.score,
      frames: frames.length + 1,
      frameP50: pct(frames, 0.5),
      frameP95: pct(frames, 0.95),
      updateP95: pct(cpu, 0.95),
      drawP95: pct(draw, 0.95),
      maxTargets,
      maxBullets,
      maxEffects: renderer.stats.maxEffects,
      maxHitTargets: renderer.stats.maxHitTargets,
      maxHitWaves: renderer.stats.maxHitWaves,
      maxVoices,
      audioDecoded: prepared,
      voicesAfterStop: stopped,
    };
  }, version);
  assert.equal(result.ticks, 21600);
  assert.equal(result.end, "clock");
  assert(
    result.maxEffects <= 114 &&
      result.maxHitTargets <= 48 &&
      result.maxHitWaves <= 384,
    "decorative effects and impact waves stay bounded",
  );
  assert(
    result.maxTargets <= 24 &&
      result.maxBullets <= 128 &&
      result.maxVoices <= 24,
  );
  assert(result.drawP95 < 8, "rendering exceeds the 8 ms CPU budget");
  assert(result.updateP95 < 4, "simulation/audio exceeds the 4 ms CPU budget");
  assert.equal(result.voicesAfterStop, 0);
  assert(result.audioDecoded);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      passed: true,
      browser: kind,
      environment: "cloud headless, not a physical phone",
      ...result,
    }),
  );
} finally {
  await browser.close();
}
