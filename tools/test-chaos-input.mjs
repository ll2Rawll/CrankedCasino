import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright-core"),
  browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
const root = resolve(new URL("..", import.meta.url).pathname),
  p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  }),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.route("https://chaos.test/**", (r) => {
  const path = new URL(r.request().url()).pathname;
  if (path === "/js/config.js")
    return r.fulfill({
      contentType: "text/javascript",
      body: "export const CONFIG={ads:{}};",
    });
  return r.fulfill({
    path: resolve(root, path === "/" ? "index.html" : path.slice(1)),
  });
});
await p.addInitScript(() => localStorage.setItem("cc:seen", "true"));
try {
  await p.goto("https://chaos.test/?chaosDebug=1#/chaos");
  await p.locator(".cg[data-phase=title]").waitFor();
  await p.locator("[data-act=play]").click();
  const area = await p.locator(".cg-field canvas").boundingBox();
  await p.mouse.move(area.x + area.width / 2, area.y + area.height * 0.85);
  await p.mouse.down();
  for (let i = 0; i < 30; i++) {
    await p.mouse.move(
      area.x + area.width * (0.35 + (i % 10) / 30),
      area.y + area.height * 0.85,
    );
    await p.evaluate(() => new Promise(requestAnimationFrame));
  }
  await p.mouse.up();
  const m = await p.evaluate(() => __chaosMetrics);
  assert(m.input.length >= 25);
  assert(m.x !== 180);
  assert(m.frames > 25);
  const ages = m.input.sort((a, b) => a - b),
    p95 = ages[Math.floor(ages.length * 0.95)];
  assert(p95 < 100, "foreground input is not stalling");
  await p.locator(".cg-nav a").click();
  await p.waitForFunction(() => !window.__chaosMetrics);
  assert.deepEqual(errors, []);
  // Optional sound download failure cannot block ready/play.
  await p.route("**/assets/chaos/*.flac*", (r) => r.abort());
  await p.goto("https://chaos.test/#/chaos");
  await p.locator(".cg[data-phase=title]").waitFor();
  assert.equal(
    await p.locator("[data-act=sound]").textContent(),
    "Retry sound",
  );
  await p.locator("[data-act=play]").click();
  await p.locator(".cg[data-phase=play]").waitFor();
  console.log(
    JSON.stringify({
      passed: true,
      events: ages.length,
      inputToDrawP95: p95,
      environment:
        "cloud Chromium; event-to-draw, not physical touch-to-photon",
      checks: [
        "rapid drag",
        "actual rendered x",
        "no stuck pointer",
        "debug cleanup",
        "missing audio fallback",
      ],
    }),
  );
} finally {
  await browser.close();
}
