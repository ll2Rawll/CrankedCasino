import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core"),
  kind = process.env.BROWSER || "chromium";
const browser = await (kind === "webkit" ? webkit : chromium).launch(
  kind === "webkit"
    ? {}
    : { executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] },
);
const p = await browser.newPage(),
  root = resolve(new URL("..", import.meta.url).pathname);
const version = (
  await readFile(resolve(root, "js/games/chaos-audio.js"), "utf8")
).match(/sound\.js\?v=([a-f0-9]+)/)[1];
await p.route("https://chaos.test/**", (r) => {
  const path = new URL(r.request().url()).pathname;
  return path === "/qa.html"
    ? r.fulfill({
        contentType: "text/html",
        body: "<button>Unlock sound</button>",
      })
    : r.fulfill({ path: resolve(root, path.slice(1)) });
});
try {
  await p.goto("https://chaos.test/qa.html");
  assert(
    await p.evaluate(async (version) => {
      const [{ createChaosAudio }, sound] = await Promise.all([
        import("/js/games/chaos-audio.js"),
        import("/js/sound.js?v=" + version),
      ]);
      window.sound = sound;
      window.mix = createChaosAudio();
      document.querySelector("button").onclick = () => {
        sound.setSound(true);
        sound.unlockAudio();
        window.ctx = sound.gameAudioContext();
        mix.music(true);
      };
      return mix.prepare();
    }, version),
  );
  await p.locator("button").click();
  await p.waitForFunction(() => ctx.state === "running");
  const r = await p.evaluate(async () => {
    let peak = 0;
    for (let i = 0; i < 12; i++) {
      for (const cue of [
        "shot",
        "hit",
        "small",
        "medium",
        "large",
        "shield",
        "triple",
        "laser",
        "freeze",
        "bounce",
        "block",
        "expire",
        "death",
        "milestone",
        "result",
        "record",
        "ui",
      ])
        mix.play(cue);
      mix.powers(true);
      peak = Math.max(peak, mix.voiceCount);
      await new Promise((r) => setTimeout(r, 40));
    }
    sound.setSound(false);
    mix.stopEffects();
    const musicOnly = mix.voiceCount;
    mix.music(false);
    const quiet = mix.voiceCount;
    await ctx.suspend();
    return { peak, musicOnly, quiet };
  });
  assert(r.peak > 1 && r.peak <= 24);
  assert.equal(r.musicOnly, 1);
  assert.equal(r.quiet, 0);
  await p.locator("button").click();
  await p.waitForFunction(() => ctx.state === "running");
  assert(await p.evaluate(() => mix.voiceCount > 0));
  await p.evaluate(() => mix.dispose());
  assert.equal(await p.evaluate(() => mix.voiceCount), 0);
  console.log(
    JSON.stringify({
      passed: true,
      browser: kind,
      ...r,
      checks: [
        "decode",
        "gesture unlock",
        "voice cap",
        "FX mute retains music",
        "music mute",
        "context suspend/resume",
        "dispose",
      ],
    }),
  );
} finally {
  await browser.close();
}
