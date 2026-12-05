import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core"),
  kind = process.env.BROWSER || "chromium";
const browser = await (kind === "webkit" ? webkit : chromium).launch(
  kind === "webkit"
    ? {}
    : { executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] },
);
const root = resolve(new URL("..", import.meta.url).pathname),
  p = await browser.newPage(),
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
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1024, 768],
    [1920, 1080],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height });
    await p.goto("https://chaos.test/#/chaos");
    await p.locator(".cg[data-phase=title]").waitFor();
    const layout = await p.evaluate(() => {
      const b = document.querySelector(".cg-field").getBoundingClientRect();
      return {
        w: b.width,
        h: b.height,
        x: b.x,
        y: b.y,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert(!layout.overflow);
    assert(Math.abs(layout.w / layout.h - 6 / 13) < 0.003);
    assert(layout.x >= -1 && layout.y >= -1);
    assert(layout.h <= height + 1);
    await p.locator("[data-act=help]").click();
    await p.locator("[data-act=contrast]").click();
    assert.equal(
      await p.locator("[data-act=contrast]").getAttribute("aria-pressed"),
      "true",
    );
    await p.locator("[data-act=contrast]").click();
    await p.locator(".cg-help [data-act=menu]").click();
    await p.locator("[data-act=play]").click();
    await p.locator("[data-act=pause]").click();
    await p.screenshot({
      path: `/workspace/scratch/chaos-qa/layout-${kind}-${width}.png`,
    });
    const b = await p.locator("[data-act=pause]").evaluate((el) => {
      const s = getComputedStyle(el);
      return { w: parseFloat(s.width), h: parseFloat(s.height) };
    });
    assert(b.w >= 44 && b.h >= 44, JSON.stringify(b));
    await p.locator(".cg-nav a").click();
    await p.waitForFunction(
      () => !document.documentElement.classList.contains("chaos-open"),
    );
    assert.equal(
      await p
        .locator("html")
        .evaluate((el) => el.classList.contains("chaos-open")),
      false,
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      passed: true,
      browser: kind,
      sizes: 7,
      checks: [
        "aspect ratio",
        "visible arena",
        "no overflow",
        "scrollable menu",
        "contrast toggle",
        "44px pause",
        "unmount",
      ],
      errors,
    }),
  );
} finally {
  await browser.close();
}
