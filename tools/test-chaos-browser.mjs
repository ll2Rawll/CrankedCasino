import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { chaosCourse } from "../supabase/functions/chaos-score/rules.js";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const kind = process.env.BROWSER || "chromium",
  desktop = process.env.DESKTOP === "1";
const browser = await (kind === "webkit" ? webkit : chromium).launch(
  kind === "webkit"
    ? {}
    : { executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] },
);
const root = resolve(new URL("..", import.meta.url).pathname),
  out = "/workspace/scratch/chaos-qa";
await mkdir(out, { recursive: true });
const p = await browser.newPage({
  viewport: desktop
    ? { width: 1440, height: 1000 }
    : { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: !desktop,
  hasTouch: !desktop,
});
const errors = [],
  missing = [];
p.on("pageerror", (e) => errors.push(e.message));
const mime = {
  ".js": "application/javascript",
  ".html": "text/html",
  ".css": "text/css",
  ".webp": "image/webp",
  ".flac": "audio/flac",
  ".json": "application/json",
  ".woff2": "font/woff2",
};
await p.route("**/*", async (r) => {
  const u = new URL(r.request().url());
  if (u.hostname !== "chaos.test") return r.abort();
  if (u.pathname === "/js/config.js")
    return r.fulfill({
      contentType: "application/javascript",
      body: "export const CONFIG={ads:{}};",
    });
  const file = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
  try {
    await r.fulfill({
      contentType: mime[extname(file)] || "application/octet-stream",
      body: await readFile(resolve(root, file)),
    });
  } catch {
    missing.push(file);
    await r.fulfill({ status: 404 });
  }
});
await p.addInitScript(() => {
  localStorage.setItem("cc:seen", "true");
  const orig = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (a) =>
    a instanceof Uint32Array && a.length === 1 ? ((a[0] = 0), a) : orig(a);
});
try {
  await p.clock.install();
  await p.goto("https://chaos.test/#/chaos");
  await p.locator(".cg[data-phase=title]").waitFor();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 600)));
  await p.clock.runFor(600);
  await p.screenshot({ path: `${out}/menu-${kind}-${desktop}.png` });
  const dimensions = await p.locator(".cg-keyart").evaluate((el) => {
    const a = el.getBoundingClientRect(),
      b = el.querySelector("img").getBoundingClientRect();
    return {
      container: a.height,
      image: b.height,
      top: b.top - a.top,
      bottom: b.bottom - a.bottom,
    };
  });
  assert(
    dimensions.image <= dimensions.container + 2,
    JSON.stringify(dimensions),
  );
  await p.locator("[data-act=help]").click();
  await p.clock.runFor(500);
  assert.equal(await p.locator(".cg-power-guide>div").count(), 4);
  await p.locator(".cg-help [data-act=menu]").click();
  await p.clock.runFor(500);
  await p.locator("[data-act=play]").click();
  await p.clock.runFor(3000);
  assert(
    Number(await p.locator("[data-score]").textContent()) > 0,
    "auto-fire scores without tapping",
  );
  await p.locator("[data-act=pause]").click();
  await p.clock.runFor(300);
  const score = await p.locator("[data-score]").textContent(),
    clock = await p.locator("[data-clock]").textContent();
  await p.clock.runFor(2000);
  assert.equal(await p.locator("[data-clock]").textContent(), clock);
  assert.equal(await p.locator("[data-score]").textContent(), score);
  await p.setViewportSize(
    desktop ? { width: 1280, height: 850 } : { width: 430, height: 932 },
  );
  await p.clock.runFor(200);
  assert.equal(
    await p.locator("[data-clock]").textContent(),
    clock,
    "resize preserves pause",
  );
  await p.locator("[data-act=resume]").click();
  await p.clock.runFor(300);
  const area = await p.locator(".cg-field canvas").boundingBox();
  const mid = [area.x + area.width * 0.5, area.y + area.height * 0.83];
  if (desktop) {
    await p.keyboard.down("ArrowLeft");
    await p.clock.runFor(90);
    await p.keyboard.up("ArrowLeft");
  } else {
    await p.mouse.move(...mid);
    await p.mouse.down();
    await p.mouse.move(mid[0] - area.width * 0.23, mid[1]);
    await p.clock.runFor(80);
    await p.mouse.up();
    // A secondary pointer cannot replace the captured primary pointer or zoom the page.
    await p
      .locator(".cg-field canvas")
      .dispatchEvent("pointerdown", {
        pointerId: 42,
        isPrimary: false,
        button: 0,
        clientX: 100,
        clientY: 200,
      });
  }
  await p.screenshot({ path: `${out}/game-${kind}-${desktop}.png` });
  assert.equal(await p.evaluate(() => visualViewport.scale), 1);
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.clock.runFor(20000);
  await p.locator(".cg-result").waitFor();
  assert.equal(
    await p.locator("[data-total]").textContent(),
    await p.locator("[data-score]").textContent(),
  );
  await p.clock.runFor(500);
  await p.screenshot({ path: `${out}/result-${kind}-${desktop}.png` });
  await p.locator("[data-act=same]").click();
  assert.equal(await p.locator("[data-score]").textContent(), "0");
  await p.clock.runFor(50);
  await p.locator("[data-act=pause]").click();
  await p.clock.runFor(500);
  await p.locator("[data-act=quit]").click();
  await p.clock.runFor(500);
  await p.locator(".cg-result [data-act=menu]").click();
  await p.clock.runFor(500);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.clock.runFor(100);
  await p.locator("[data-act=play]").click();
  await p.clock.runFor(1200);
  assert.equal(await p.locator("[data-clock]").textContent(), "2:59");
  await p.locator(".cg-nav a").click();
  await p.clock.runFor(500);
  assert.equal(
    await p
      .locator("html")
      .evaluate((el) => el.classList.contains("chaos-open")),
    false,
  );
  await p.goto("https://chaos.test/#/chaos");
  await p.locator(".cg[data-phase=title]").waitFor();
  await p.clock.runFor(500);
  // Compare the same authoritative trace in Node and this browser engine.
  const expected = [];
  for (let seed = 1; seed <= 12; seed++) {
    const g = chaosCourse(seed);
    while (!g.s.end) {
      if (g.s.tick % 37 === 0) g.move(38 + ((g.s.tick * 17 + seed * 71) % 285));
      g.step();
    }
    expected.push([g.s.tick, g.s.score]);
  }
  const actual = await p.evaluate(async () => {
    const { chaosCourse } = await import(
      "/supabase/functions/chaos-score/rules.js"
    );
    const out = [];
    for (let seed = 1; seed <= 12; seed++) {
      const g = chaosCourse(seed);
      while (!g.s.end) {
        if (g.s.tick % 37 === 0)
          g.move(38 + ((g.s.tick * 17 + seed * 71) % 285));
        g.step();
      }
      out.push([g.s.tick, g.s.score]);
    }
    return out;
  });
  assert.deepEqual(
    actual,
    expected,
    "browser/Node authoritative replay parity",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  console.log(
    JSON.stringify({
      passed: true,
      browser: kind,
      desktop,
      checks: [
        "ready",
        "art sizing",
        "help",
        "autofire",
        "pause",
        "resize",
        "controls",
        "no zoom",
        "end",
        "retry course",
        "quit",
        "reduced motion",
        "lobby cleanup",
        "remount",
        "replay parity",
      ],
      errors,
      missing,
    }),
  );
} finally {
  await browser.close();
}
