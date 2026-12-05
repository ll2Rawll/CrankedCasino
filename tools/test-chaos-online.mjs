// Browser UI -> actual Edge handler -> disposable PostgreSQL; never the live casino.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { account, rpc, sql, lit, edge } from "./chaos-qa.mjs";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const kind = process.env.BROWSER || "chromium";
const browser = await (kind === "webkit" ? webkit : chromium).launch(
  kind === "webkit"
    ? {}
    : { executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] },
);
const root = resolve(new URL("..", import.meta.url).pathname),
  errors = [];
async function client(label) {
  const a = await account(label),
    ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
  const c = {
    ...a,
    ctx,
    dropCreate: false,
    dropFinish: false,
    created: null,
    submitted: null,
  };
  await ctx.addInitScript(
    (session) => {
      localStorage.setItem("cc:seen", "true");
      localStorage.setItem("cc:session", JSON.stringify(session));
    },
    { username: a.name, token: a.token, mode: "server" },
  );
  await ctx.route("https://chaos.test/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/js/config.js")
      return r.fulfill({
        contentType: "text/javascript",
        body: "export const CONFIG={supabaseUrl:'https://chaos-db.test',supabaseKey:'sb_publishable_qa',ads:{}};",
      });
    return r.fulfill({
      path: resolve(root, path === "/" ? "index.html" : path.slice(1)),
    });
  });
  await ctx.route("https://chaos-db.test/rest/v1/rpc/**", async (route) => {
    const fn = new URL(route.request().url()).pathname.split("/").pop(),
      args = route.request().postDataJSON();
    try {
      const r = await rpc(fn, args);
      if (fn === "cc_chaos_duel_create" && r.ok) {
        c.created = r.duel.id;
        await sql(
          `update cc.duels set seed=1200012,host_started=clock_timestamp()-interval '4 minutes' where id=${lit(r.duel.id)};`,
        );
        if (r.duel.seed !== null) r.duel.seed = 1200012;
        if (c.dropCreate) {
          c.dropCreate = false;
          return route.abort();
        }
      }
      if (fn === "cc_chaos_duel_join" && r.ok)
        await sql(
          `update cc.duels set guest_started=clock_timestamp()-interval '4 minutes' where id=${lit(r.duel.id)};`,
        );
      if (fn === "cc_solo_next" && r.ok)
        await sql(
          `update cc.solo_rounds set started_at=clock_timestamp()-interval '4 minutes' where series_id=${lit(r.series.id)};`,
        );
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(r),
      });
    } catch (e) {
      errors.push(e.message);
      await route.fulfill({ status: 500, body: "{}" });
    }
  });
  await ctx.route(
    "https://chaos-db.test/functions/v1/chaos-score",
    async (route) => {
      const body = route.request().postDataJSON(),
        r = await edge(body);
      c.submitted = body;
      if (c.dropFinish && body.action !== "info") {
        c.dropFinish--;
        return route.abort();
      }
      await route.fulfill({
        status: r.status,
        contentType: "application/json",
        body: await r.text(),
      });
    },
  );
  const p = (c.p = await ctx.newPage());
  p.on("pageerror", (e) => errors.push(e.message));
  await p.clock.install();
  await p.goto("https://chaos.test/#/chaos");
  await p.locator(".cg[data-phase=title]").waitFor();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 100)));
  return c;
}
const balance = (c) =>
  rpc("cc_me", { p_token: c.token }).then((r) => Number(r.balance));
async function online(c, amount) {
  await c.p.locator("[data-act=online]").click();
  await c.p.locator("[data-post]").waitFor();
  await c.p.locator("[data-bet] input").fill(String(amount));
  await c.p.locator("[data-bet] input").blur();
}
try {
  const a = await client("WebH"),
    b = await client("WebG"),
    baseA = await balance(a),
    baseB = await balance(b);
  await online(a, 12.5);
  a.dropCreate = true;
  await a.p.locator("[data-post]").click();
  await a.p.waitForFunction(() =>
    Object.keys(localStorage).some((k) => k.startsWith("cc:chaos:admission:")),
  );
  await a.p.locator("[data-post]:not([disabled])").waitFor();
  assert.equal(await balance(a), baseA - 12.5);
  await a.p.locator("[data-post]").click();
  await a.p.locator(".cg[data-phase=play]").waitFor();
  assert.equal(
    await balance(a),
    baseA - 12.5,
    "lost admission response cannot debit twice",
  );
  await a.p.clock.runFor(3200);
  await a.p.locator("[data-act=finish]").click();
  await a.p
    .locator("[data-status]")
    .filter({ hasText: "Challenge posted" })
    .waitFor();
  assert(a.submitted.p_run.ticks > 0);
  assert(
    (await rpc("cc_duel_get", { p_token: a.token, p_id: a.created })).duel
      .host_score > 0,
  );
  await online(b, 7.25);
  await b.p.locator(`[data-accept="${a.created}"]`).waitFor();
  await b.p.locator(`[data-accept="${a.created}"]`).click();
  await b.p.locator(".cg[data-phase=play]").waitFor();
  b.dropFinish = 2;
  await b.p.clock.runFor(100);
  await b.p.locator("[data-act=finish]").click();
  await b.p.locator("[data-act=retry]").waitFor();
  assert.equal(await balance(a), baseA + 12.5);
  assert.equal(await balance(b), baseB - 7.25);
  await b.p.locator("[data-act=retry]").click();
  await b.p.locator("[data-status]").filter({ hasText: "bet lost" }).waitFor();
  assert.equal(await balance(a), baseA + 12.5);
  assert.equal(await balance(b), baseB - 7.25);
  assert.equal(
    await b.p.evaluate(
      () =>
        Object.keys(localStorage).filter((k) =>
          k.startsWith("cc:chaos:pending:"),
        ).length,
    ),
    0,
  );
  await b.p.locator(".cg-result [data-act=menu]").click();
  await b.p.locator("[data-solo=blitz]").click();
  await b.p.locator("[data-enter]").waitFor();
  await b.p.screenshot({ path: "/workspace/scratch/chaos-qa/solo-offer.png" });
  await b.p.locator("[data-enter]").click();
  await b.p.locator(".cg[data-phase=play]").waitFor();
  assert.equal(await b.p.locator("[data-act=pause]").isVisible(), false);
  await b.p.clock.runFor(600);
  await b.p.locator("[data-end]").click();
  await b.p
    .locator(".solo-status")
    .filter({ hasText: "Score verified" })
    .waitFor();
  assert.equal(b.submitted.action, "solo");
  assert.equal(
    await b.p.locator(".cg-result [data-act=again]").textContent(),
    "Blitz & Streak",
  );
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      passed: true,
      browser: kind,
      checks: [
        "two clients",
        "unequal stakes",
        "lost admission response",
        "lost settlement response",
        "no double debit or credit",
        "pending cleared",
        "Blitz UI through verifier",
      ],
      errors,
    }),
  );
} finally {
  await browser.close();
}
