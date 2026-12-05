import { powerIcon } from "./chaos-icons.js?v=4aaa06f6ea9c";
import { soloModes } from "./solo-modes.js?v=4aaa06f6ea9c";
import {
  chaosCourse,
  W,
  H,
  HZ,
  POWER,
  VERSION,
} from "./chaos-course.js?v=4aaa06f6ea9c";
import {
  loadChaosArt,
  chaosRenderer,
} from "./chaos-renderer.js?v=4aaa06f6ea9c";
import { spring } from "./chaos-motion.js?v=4aaa06f6ea9c";
import { createChaosAudio } from "./chaos-audio.js?v=4aaa06f6ea9c";
import {
  unlockAudio,
  soundOn,
  setSound,
  musicOn,
  setMusic,
} from "../sound.js?v=4aaa06f6ea9c";
import { store, on } from "../store.js?v=4aaa06f6ea9c";
import { engine, MODE } from "../engine.js?v=4aaa06f6ea9c";
import { storage, reducedMotion } from "../util.js?v=4aaa06f6ea9c";
import { betInput } from "../ui.js?v=4aaa06f6ea9c";
import { duelPanel, duelOutcome } from "./duels.js?v=4aaa06f6ea9c";

// Keep a pending result recoverable on the same page when browser storage is full.
const pendingMemory = new Map();
const pendingStore = {
  get(key) {
    return storage.get(key, null) ?? pendingMemory.get(key);
  },
  set(key, value) {
    pendingMemory.set(key, value);
    storage.set(key, value);
  },
  remove(key) {
    pendingMemory.delete(key);
    storage.remove(key);
  },
};
const freshRun = (version = VERSION) => ({
  version,
  ticks: 0,
  moves: [],
  reason: "quit",
});
export default {
  title: "Chaos Cum",
  mount(view) {
    document.documentElement.classList.add("chaos-open");
    view.innerHTML = `<section class="cg" data-phase="loading" aria-label="Chaos Cum">
    <header class="cg-nav"><a href="#/">‹ <span>Lobby</span></a><div><button data-act="sound"></button><button data-act="music"></button><button data-act="full" aria-label="Fullscreen">⛶</button></div></header>
    <div class="cg-field"><canvas aria-label="Drag left or right to move. Firing is automatic. Avoid the bouncing targets."></canvas>
      <div class="cg-hud" hidden><div class="cg-time"><small>TIME LEFT</small><span data-clock>3:00</span></div><div class="cg-score"><small>POP SCORE</small><b data-score>0</b></div><button data-act="pause" aria-label="Pause practice"><i class="cg-pause" aria-hidden="true"></i></button><button data-act="finish" hidden aria-label="Finish current run">Finish</button></div>
      <div class="cg-powers" data-powers aria-label="Active power-ups"></div><span class="cg-instruct" hidden>⇄ Drag anywhere · firing is automatic</span>
      <div class="cg-floor-label" aria-hidden="true"><span>CRANKED POOL CLUB</span><small>NO RUNNING. QUESTIONABLE EQUIPMENT.</small></div>
    </div>
    <aside class="cg-side"><span class="cg-kicker">THE AFTER HOURS COLLECTION</span><b>CHAOS<br><i>CUM</i></b><p>Keep your cool.<br>Pop absolutely everything.</p><dl><dt>Move</dt><dd>A D / ← →</dd><dt>Pause practice</dt><dd>Esc</dd><dt>Sound</dt><dd>M</dd><dt>Fullscreen</dt><dd>F</dd></dl><span class="cg-side-note">A little absurd.<br>A lot of aim.</span></aside>
    <section class="cg-panel" aria-label="Game menu"><div class="cg-intro"><p class="cg-kicker">CRANKED ORIGINALS / AFTER HOURS</p><h1>Chaos <em>Cum</em></h1><p class="cg-tagline">Serious aim. Questionable equipment.</p>
      <div class="cg-keyart" aria-hidden="true"><div class="cg-orbit"></div><img src="${new URL("../../assets/chaos/cannon.webp?v=d1fa3543c17a", import.meta.url).href}" alt=""><span class="cg-sticker">HANDLE<br>WITH CARE</span><i class="cg-hero-pop cg-hero-pop-a"></i><i class="cg-hero-pop cg-hero-pop-b"></i></div>
      <div class="cg-tags"><span>⇄ MOVE & DODGE</span><span>3 MINUTES</span><span>4 POWER-UPS</span></div>
      <div class="cg-record"><span>Your personal best</span><strong data-best>0</strong><small>POINTS</small></div>
      <button class="cg-primary" data-act="play" disabled>Preparing poolside…</button><button data-act="online" disabled>Online 1v1 <span>›</span></button><button class="cg-link" data-act="help">How to play & power-ups</button></div>
      <div class="cg-help" hidden><p class="cg-kicker">SMALL INSTRUCTIONS. BIG ENERGY.</p><h2>Keep it moving.</h2><p>Drag anywhere in the arena to move left and right. On desktop, use A/D or the arrow keys. Your cannon fires automatically, even when you lift your finger.</p><p>Every health point removed earns one point. Big balloons split into two smaller ones. Dodge the bounce: one unshielded collision ends your run. Survive for up to three minutes.</p>
      <div class="cg-power-guide">${Object.entries(POWER)
        .map(
          ([key, ticks]) =>
            `<div><b>${powerIcon(key)} ${key[0].toUpperCase() + key.slice(1)}</b><span>${ticks / HZ}s</span><p>${{ shield: "Timed protection. A countdown warns before it fades.", triple: "Three parallel streams. More pops, same aim.", laser: "A piercing beam. Takes priority over Triple.", freeze: "Pellet hits freeze a balloon for two seconds." }[key]}</p></div>`,
        )
        .join(
          "",
        )}</div><p class="cg-fine">Pickups wait on the floor until collected. Collecting the same type refreshes its timer. Laser does not freeze targets; other effects can coexist. Scenery and score celebrations never change your points.</p><button data-act="contrast" aria-pressed="false">High-contrast numbers: off</button><button class="cg-primary" data-act="menu">Got it</button></div>
      <div class="cg-online" hidden><p class="cg-kicker">SAME COURSE. DIFFERENT NERVES.</p><h2>Online 1v1</h2><p>Asynchronous score challenges. Both players face the same course. Leaving your run submits your current score.</p><div data-bet></div><p data-service role="status"></p><div data-duels></div><button data-act="menu">Back</button></div>
      <div class="cg-break" hidden><p class="cg-kicker">TAKE A BREATHER</p><h2>Pool break.</h2><p>Your practice run is paused.</p><button class="cg-primary" data-act="resume">Back to popping</button><button data-act="quit">End run</button></div>
      <div class="cg-result" hidden><p class="cg-kicker" data-reason></p><h2 data-total></h2><p>POINTS · NICELY POPPED</p><div class="cg-stats"><div><b data-hits></b>Popped</div><div><b data-perfect></b>Seconds</div><div><b data-chain></b>Blocked</div></div><p data-status role="status"></p><button data-act="retry" hidden>Retry saving result</button><button class="cg-primary" data-act="again">One more round</button><button data-act="same">Practice this course</button><button data-act="menu">Back to poolside</button></div>
    </section></section>`;
    const $ = (q) => view.querySelector(q),
      root = $(".cg"),
      canvas = $("canvas"),
      audio = createChaosAudio(),
      scoreNode = $("[data-score]"),
      clockNode = $("[data-clock]"),
      motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
    const debug = new URLSearchParams(location.search).has("chaosDebug");
    const metrics = debug
      ? {
          frames: 0,
          step: [],
          draw: [],
          interval: [],
          input: [],
          longTasks: 0,
          lastInput: 0,
          x: 180,
        }
      : null;
    let perfObserver, debugNode;
    if (debug) {
      debugNode = document.createElement("output");
      debugNode.className = "cg-debug";
      root.append(debugNode);
    }
    if (debug) {
      window.__chaosMetrics = metrics;
      try {
        perfObserver = new PerformanceObserver(
          (list) => (metrics.longTasks += list.getEntries().length),
        );
        perfObserver.observe({ entryTypes: ["longtask"] });
      } catch {}
    }
    const uiAnimations = new Map();
    const abort = new AbortController(),
      listen = (el, type, fn, options = {}) =>
        el.addEventListener(type, fn, { ...options, signal: abort.signal });
    let phase = "loading",
      ready = false,
      online = false,
      disposed = false,
      renderer,
      game = chaosCourse(),
      raf = 0,
      previous = 0,
      acc = 0;
    let pointer = null,
      rect = null,
      active = null,
      owner = null,
      saving = false,
      endAt = 0,
      hasMoved = false;
    const keys = new Set();
    let grabOffset = 0,
      recoveryTimer = 0,
      runKind = "practice",
      runUser = "";
    let shownPowers = "";
    let audioReady = false,
      writtenAt = 0,
      wasOnline = false,
      wasSolo = false;
    const tabStorage = "cc:chaos:tab";
    let tabId = crypto.randomUUID();
    try {
      tabId = sessionStorage.getItem(tabStorage) || tabId;
      sessionStorage.setItem(tabStorage, tabId);
    } catch {}
    let shownScore = -1,
      shownClock = -1,
      fullscreenOwned = false,
      bootId = 0;
    const user = () => store.username || "guest",
      bestKey = () => `cc:chaos:best:${user()}`,
      pendingKey = (name) => `cc:chaos:pending:${name}`;
    const bet = betInput("chaos", { rack: false, defaultValue: 10 });
    $("[data-bet]").append(bet.el);
    const duels = duelPanel({
      game: "chaos",
      unit: "points",
      bet,
      label: "shoot",
      canStart: () =>
        online &&
        ready &&
        !saving &&
        !active &&
        phase === "online" &&
        !pendingStore.get(pendingKey(user())),
      onAbandon: (run) => {
        const name = run.owner || user();
        pendingStore.set(pendingKey(name), {
          id: run.duel.id,
          run: freshRun(run.duel.physics || 1),
        });
        settle(run, name);
      },
      onStart: (run) => {
        active = run;
        owner = run.owner || user();
        pendingStore.set(pendingKey(owner), {
          id: run.duel.id,
          run: freshRun(run.duel.physics || 1),
          tabId,
          liveUntil: Date.now() + 25000,
        });
        begin(run.duel.seed, run.duel.physics || 1);
      },
    });
    $("[data-duels]").append(duels.el);
    const solo = soloModes({
      game: "chaos",
      title: "Chaos Cum",
      host: root,
      canStart: () =>
        ready &&
        !active &&
        !saving &&
        ["title", "over", "online", "help"].includes(phase),
      onStart: (seed, physics) => {
        wasSolo = true;
        begin(seed, physics);
      },
      getRun: () => game.run(),
      onStop: () => {
        game.end("quit");
        resetPointer();
        audio.stop();
        results();
      },
    });
    $("[data-act=online]").before(solo.el);
    for (const e of solo.el.querySelectorAll("em")) e.textContent = "›";
    const soloIcons = solo.el.querySelectorAll("i");
    if (soloIcons[0]) soloIcons[0].innerHTML = powerIcon("laser");
    if (soloIcons[1]) soloIcons[1].textContent = "3";
    function show(next) {
      phase = next;
      root.dataset.phase = next;
      renderer?.setPaused(next === "pause");
      for (const [q, visible] of [
        [".cg-intro", ["title", "loading"].includes(next)],
        [".cg-help", next === "help"],
        [".cg-online", next === "online"],
        [".cg-break", next === "pause"],
        [".cg-result", next === "over"],
        [".cg-panel", !["play", "ending"].includes(next)],
        [".cg-hud", ["play", "ending", "pause"].includes(next)],
      ]) {
        $(q).hidden = !visible;
      }
      $("[data-act=pause]").hidden = !!active || solo.active;
      $("[data-act=finish]").hidden = !(active || solo.active);
      $("[data-powers]").hidden = !["play", "ending", "pause"].includes(next);
      schedule();
      duels.show(next === "online" && online);
      $(".cg-instruct").hidden =
        next !== "play" || hasMoved || game.s.tick > 480;
      $("[data-best]").textContent = storage.get(bestKey(), 0);
    }
    function contrast() {
      const on = storage.get("cc:chaos:contrast", false);
      renderer?.setContrast(on);
      const b = $("[data-act=contrast]");
      b.setAttribute("aria-pressed", String(on));
      b.textContent = "High-contrast numbers: " + (on ? "on" : "off");
    }
    function buttons() {
      for (const [key, value] of [
        ["sound", soundOn()],
        ["music", musicOn()],
      ]) {
        const b = $("[data-act=" + key + "]");
        b.textContent =
          (key === "music" ? "Music" : "Sound") + (value ? " on" : " off");
        if (key === "sound" && ready && !audioReady)
          b.textContent = "Retry sound";
        b.setAttribute("aria-pressed", String(value));
      }
      $("[data-act=full]").hidden = !root.requestFullscreen;
    }
    async function boot() {
      const id = ++bootId;
      try {
        const [art, decoded] = await Promise.all([
          loadChaosArt(),
          audio.prepare(),
        ]);
        if (disposed || id !== bootId) return;
        audioReady = decoded;
        renderer?.destroy();
        renderer = chaosRenderer(canvas, art, reducedMotion());
        contrast();
        await renderer.ready;
        if (disposed || id !== bootId) return;
        resize();
        ready = true;
        buttons();
        $("[data-act=play]").disabled = false;
        $("[data-act=play]").textContent = "Start practice";
        $("[data-act=online]").disabled = false;
        show("title");
      } catch {
        if (disposed) return;
        $("[data-act=play]").disabled = false;
        $("[data-act=play]").textContent = "Retry loading arena";
      }
    }
    function resize() {
      resetPointer();
      rect = canvas.getBoundingClientRect();
      renderer?.resize();
      if (phase === "pause") renderer?.draw(game.s, performance.now());
    }
    function feedback(node, keyframes, duration = 420) {
      uiAnimations.get(node)?.cancel();
      if (reducedMotion() || !node.animate) return;
      const from = Number(
        keyframes[0].transform.match(/scale\(([.\d]+)\)/)?.[1] || 1,
      );
      const to = Number(
        keyframes.at(-1).transform.match(/scale\(([.\d]+)\)/)?.[1] || 1,
      );
      const frames = Array.from({ length: 25 }, (_, i) => ({
        transform: `scale(${from + (to - from) * spring(i / 24)})`,
        offset: i / 24,
      }));
      if (keyframes[0].color) frames[0].color = keyframes[0].color;
      if (keyframes.at(-1).color) frames.at(-1).color = keyframes.at(-1).color;
      const animation = node.animate(frames, { duration, easing: "linear" });
      uiAnimations.set(node, animation);
      animation.onfinish = () => {
        if (uiAnimations.get(node) === animation) uiAnimations.delete(node);
      };
    }
    function hud() {
      if (shownScore !== game.s.score) solo.update(game.s.score);
      if (shownScore !== game.s.score) {
        const increased = shownScore >= 0 && game.s.score > shownScore;
        shownScore = game.s.score;
        scoreNode.textContent = shownScore;
        if (increased && game.s.tick % 12 === 0)
          feedback(scoreNode, [
            { transform: "scale(1.16)", color: "#b8fff0" },
            { transform: "scale(1)", color: "#fff" },
          ]);
      }
      const secs = Math.ceil(game.s.time / HZ);
      if (secs !== shownClock) {
        const increased = shownClock >= 0 && secs > shownClock;
        shownClock = secs;
        clockNode.textContent =
          Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
        clockNode.dataset.urgent = String(secs <= 10);
        if (increased)
          feedback(
            clockNode,
            [
              { transform: "scale(1.12)", color: "#fff1bb" },
              { transform: "scale(1)", color: "#b9fffa" },
            ],
            340,
          );
      }
    }
    function powerHud() {
      const values = Object.keys(POWER)
        .filter((k) => game.s.effects[k] > game.s.tick)
        .map((k) => [k, Math.ceil((game.s.effects[k] - game.s.tick) / HZ)]);
      const signature = JSON.stringify(values);
      if (signature === shownPowers) return;
      shownPowers = signature;
      $("[data-powers]").innerHTML = values
        .map(
          ([k, n]) =>
            `<span data-power="${k}" class="${n <= 2 ? "expiring" : ""}"><i>${powerIcon(k)}</i><b>${k}</b><small>${n}s</small></span>`,
        )
        .join("");
    }
    function begin(seed, physics = VERSION) {
      unlockAudio();
      if (!audioReady)
        audio.prepare().then((ok) => {
          audioReady = ok;
        });
      runKind = active ? "duel" : wasSolo ? "solo" : "practice";
      runUser = user();
      game = chaosCourse(seed, physics);
      for (const animation of uiAnimations.values()) animation.cancel();
      uiAnimations.clear();
      renderer.reset();
      resetPointer();
      acc = 0;
      previous = performance.now();
      hasMoved = false;
      shownScore = shownClock = -1;
      shownPowers = "";
      powerHud();
      hud();
      show("play");
      resize();
      audio.music(musicOn(), false);
      schedule();
    }
    function practice() {
      if (solo.busy) return;
      wasSolo = false;
      begin(1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483645));
    }
    function schedule() {
      if (!raf && !disposed) raf = requestAnimationFrame(frame);
    }
    function process() {
      for (const e of game.s.events) {
        renderer.event(e);
        if (e.kind === "shot")
          audio.play("shot", e.type === "laser" ? 0.35 : 1);
        else if (e.kind === "pop")
          audio.play(["small", "medium", "large"][e.tier]);
        else if (e.kind === "pickup") audio.play(e.type);
        else if (e.kind === "end" && e.reason === "collision")
          audio.play("death");
        else if (
          ["hit", "bounce", "block", "expire", "milestone"].includes(e.kind)
        )
          audio.play(e.kind);
      }
      game.s.events.length = 0;
      if (game.s.end && phase === "play") {
        show("ending");
        endAt = performance.now();
        audio.music(false);
        resetPointer();
        if (active) persistRun();
      }
    }
    function frame(now) {
      raf = 0;
      const frameStart = debug ? performance.now() : 0;
      if (metrics && phase === "play" && metrics.interval.length < 15000)
        metrics.interval.push(now - previous);
      if (phase === "play") {
        acc += Math.max(0, now - previous);
        previous = now;
        while (acc >= 1000 / HZ && !game.s.end) {
          acc -= 1000 / HZ;
          const direction =
            Number(keys.has("d") || keys.has("arrowright")) -
            Number(keys.has("a") || keys.has("arrowleft"));
          if (direction) game.move(game.s.x + (direction * 1600) / HZ);
          game.step();
          process();
        }
        hud();
        powerHud();
        audio.powers(game.s.effects.laser > game.s.tick && !game.s.end);
        if (active && !game.s.end && now - writtenAt > 12000) {
          writtenAt = now;
          persistRun(true);
        }
        if (!hasMoved && game.s.tick >= 480) {
          hasMoved = true;
          $(".cg-instruct").hidden = true;
        }
      }
      if (metrics && phase === "play" && metrics.step.length < 15000)
        metrics.step.push(performance.now() - frameStart);
      if (renderer)
        renderer.draw(
          game.s,
          now,
          phase === "play" ? acc / (1000 / HZ) : 1,
          !["play", "ending", "pause", "over"].includes(phase),
        );
      if (metrics && phase === "play") {
        metrics.frames++;
        metrics.x = game.s.x;
        if (metrics.frames % 30 === 0)
          debugNode.textContent = `${game.s.targets.length} targets · ${game.s.shots.length} pellets · draw ${renderer.stats.drawMs.toFixed(1)} ms`;
        if (metrics.draw.length < 15000)
          metrics.draw.push(renderer.stats.drawMs);
        if (metrics.lastInput) {
          metrics.input.push(performance.now() - metrics.lastInput);
          metrics.lastInput = 0;
        }
      }
      if (phase === "ending" && now - endAt > 500) results();
      if (!document.hidden && phase !== "pause") schedule();
    }
    function persistRun(live = false) {
      if (active)
        pendingStore.set(pendingKey(owner), {
          id: active.duel.id,
          run: game.run(),
          tabId,
          liveUntil: live ? Date.now() + 25000 : 0,
        });
    }
    async function settle(ticket = null, name = user()) {
      const key = pendingKey(name),
        saved = pendingStore.get(key);
      clearTimeout(recoveryTimer);
      if (saved?.liveUntil > Date.now() && saved.tabId !== tabId) {
        if (!disposed)
          recoveryTimer = setTimeout(
            () => settle(null, name),
            Math.min(30000, saved.liveUntil - Date.now() + 100),
          );
        return;
      }
      if (!saved || saving || !store.signedIn || name !== user()) return;
      saving = true;
      let duel = null;
      try {
        if (ticket) duel = await duels.finish(ticket, saved.run);
        else {
          const r = await engine.chaosFinish(saved.id, saved.run);
          if (r?.ok) {
            duel = r.duel;
            if (name === user()) store.sync(r);
          }
        }
        if (duel) {
          if (pendingStore.get(key)?.id === saved.id) pendingStore.remove(key);
          if (name === user()) await store.refresh();
        }
        if (!disposed && name === user()) {
          const outcome = duel && duelOutcome(duel, "points");
          $("[data-status]").textContent = outcome
            ? outcome.title + " · " + outcome.line
            : "Run saved on this device. Reconnect to submit it.";
          $("[data-act=retry]").hidden = !!duel;
          if (phase === "online" && duel) service();
        }
      } finally {
        saving = false;
      }
    }
    function results() {
      wasOnline = runKind === "duel";
      wasSolo = runKind === "solo";
      const oldBest = Number(storage.get(bestKey(), 0)) || 0,
        record =
          !wasOnline &&
          !wasSolo &&
          runUser === user() &&
          game.s.score > oldBest;
      if (record) storage.set(bestKey(), game.s.score);
      audio.play(record ? "record" : "result");
      show("over");
      $("[data-reason]").textContent =
        game.s.end === "collision"
          ? "Out of air. Still iconic."
          : game.s.end === "clock"
            ? "Three minutes. Zero chill."
            : "Run complete";
      for (const [key, value] of [
        ["total", game.s.score],
        ["hits", game.s.popped],
        ["perfect", (game.s.tick / HZ).toFixed(1)],
        ["chain", game.s.blocked],
      ])
        $("[data-" + key + "]").textContent = value;
      $("[data-act=same]").hidden = wasSolo || wasOnline;
      $("[data-act=again]").textContent = wasSolo
        ? "Blitz & Streak"
        : wasOnline
          ? "Back to challenges"
          : "Play again";
      $("[data-status]").textContent = wasSolo
        ? "Open Blitz & Streak for your verified result."
        : wasOnline
          ? "Submitting your score…"
          : record
            ? "New personal best"
            : "Personal best · " + oldBest;
      $("[data-act=retry]").hidden = true;
      if (solo.active) solo.finish(game.run());
      if (active) {
        const run = active;
        active = null;
        settle(run, owner);
      }
    }
    function resetPointer() {
      keys.clear();
      if (pointer !== null) {
        const id = pointer;
        pointer = null;
        if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      }
    }
    function pointerPoint(e) {
      const point = renderer.inputPoint(
        ((e.clientX - rect.left) * W) / rect.width,
        ((e.clientY - rect.top) * H) / rect.height,
      );
      game.move(point.x - grabOffset);
      if (metrics) metrics.lastInput = performance.now();
      hasMoved = true;
      $(".cg-instruct").hidden = true;
    }
    listen(root, "pointermove", (e) => {
      if (phase !== "play" && renderer)
        renderer.setParallax((e.clientX / innerWidth - 0.5) * 4);
    });
    listen(canvas, "pointerdown", (e) => {
      if (
        phase !== "play" ||
        pointer !== null ||
        e.button !== 0 ||
        !e.isPrimary
      )
        return;
      e.preventDefault();
      rect = canvas.getBoundingClientRect();
      pointer = e.pointerId;
      keys.clear();
      const point = renderer.inputPoint(
        ((e.clientX - rect.left) * W) / rect.width,
        ((e.clientY - rect.top) * H) / rect.height,
      );
      grabOffset = point.x - game.s.x;
      canvas.setPointerCapture(pointer);
    });
    listen(canvas, "pointermove", (e) => {
      if (e.pointerId === pointer && phase === "play") {
        e.preventDefault();
        pointerPoint(e);
      }
    });
    listen(canvas, "pointerup", (e) => {
      if (e.pointerId === pointer) {
        pointerPoint(e);
        resetPointer();
      }
    });
    for (const type of ["pointercancel", "lostpointercapture"])
      listen(canvas, type, (e) => {
        if (e.pointerId === pointer) resetPointer();
      });
    listen(canvas, "contextmenu", (e) => e.preventDefault());
    listen(window, "blur", () => {
      resetPointer();
      if (phase === "play" && !active && !solo.active) pause();
    });
    function pause() {
      if (phase !== "play" || active || solo.active) return;
      resetPointer();
      show("pause");
      audio.stop();
    }
    function resume() {
      if (phase !== "pause") return;
      previous = performance.now();
      show("play");
      audio.music(musicOn());
      schedule();
    }
    async function service() {
      online = false;
      duels.show(false);
      $("[data-service]").textContent = "Connecting…";
      const r = MODE === "server" ? await engine.chaosInfo() : null;
      if (disposed || phase !== "online") return;
      online = r?.ok && r.version === 1;
      $("[data-service]").textContent = online
        ? pendingStore.get(pendingKey(user()))
          ? "A previous challenge is pending. Finish it in its tab, or return here to retry."
          : ""
        : "Challenges are temporarily unavailable. Practice is ready.";
      duels.show(online);
      if (online && pendingStore.get(pendingKey(user())) && !saving) settle();
    }
    function action(act) {
      if (act === "same" && !wasOnline && !wasSolo && !solo.busy)
        begin(game.s.seed, game.s.version);
      if (act === "finish" && phase === "play") {
        game.end("quit");
        process();
        results();
      }
      if (act === "play" && !["play", "ending"].includes(phase)) {
        if (!ready) {
          boot();
          return;
        }
        practice();
      }
      if (act === "online") {
        show("online");
        service();
      }
      if (act === "again") {
        if (wasSolo) {
          solo.open();
          return;
        }
        if (!wasOnline) practice();
        else {
          show("online");
          service();
        }
      }
      if (act === "contrast") {
        storage.set(
          "cc:chaos:contrast",
          !storage.get("cc:chaos:contrast", false),
        );
        contrast();
      }
      if (act === "help") show("help");
      if (act === "menu") show("title");
      if (act === "pause") pause();
      if (act === "resume") resume();
      if (act === "quit") {
        game.end("quit");
        process();
        results();
      }
      if (act === "retry") settle();
      if (act === "sound" && !audioReady) {
        audio.prepare().then((ok) => {
          if (disposed) return;
          audioReady = ok;
          buttons();
          audio.music(phase === "play" && musicOn());
        });
        return;
      }
      if (act === "sound") {
        setSound(!soundOn());
        if (!soundOn()) audio.stopEffects();
        buttons();
      }
      if (act === "music") {
        setMusic(!musicOn());
        audio.music(phase === "play" && musicOn());
        buttons();
      }
      if (act === "full") {
        if (document.fullscreenElement === root)
          document.exitFullscreen().catch(() => {});
        else
          root
            .requestFullscreen?.()
            .then(() => {
              fullscreenOwned = true;
            })
            .catch(() => {});
      }
    }
    listen(root, "click", (e) => {
      const b = e.target.closest("[data-act]");
      if (b && !b.disabled) {
        feedback(b, [{ transform: "scale(0.94)" }, { transform: "scale(1)" }]);
        unlockAudio();
        audio.play("ui");
        action(b.dataset.act);
      }
    });
    listen(window, "keydown", (e) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.target.closest?.("input,select,textarea,[role=dialog],dialog")
      )
        return;
      const key = e.key.toLowerCase();
      if (
        ["a", "d", "arrowleft", "arrowright"].includes(key) &&
        phase === "play"
      ) {
        e.preventDefault();
        keys.add(key);
        hasMoved = true;
        $(".cg-instruct").hidden = true;
        return;
      }
      if (e.repeat) return;
      if (
        (key === "enter" || key === " ") &&
        phase === "title" &&
        ready &&
        !e.target.closest?.("button,a")
      ) {
        e.preventDefault();
        practice();
      }
      if (key === "escape" || key === "p") {
        if (phase === "play") {
          if (!active && !solo.active) pause();
          else $("[data-act=finish]").focus();
        } else resume();
      }
      if (key === "m") action("sound");
      if (key === "f") action("full");
    });
    listen(window, "keyup", (e) => {
      const key = e.key.toLowerCase();
      if (keys.delete(key) && !keys.size && phase === "play")
        game.move(game.s.x);
    });
    listen(document, "visibilitychange", () => {
      if (document.hidden) {
        resetPointer();
        if (phase === "play") {
          if (active) {
            game.end("quit");
            process();
            results();
          } else pause();
        }
        audio.stop();
      } else {
        previous = performance.now();
        schedule();
      }
    });
    function syncMotion() {
      renderer?.setReducedMotion(reducedMotion());
      if (reducedMotion()) {
        for (const animation of uiAnimations.values()) animation.cancel();
        uiAnimations.clear();
      }
    }
    listen(motionPreference, "change", syncMotion);
    const motionObserver = new MutationObserver(syncMotion);
    motionObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-motion"],
    });
    const checkpoint = () => {
      if (active && !game.s.end) {
        game.end("quit");
        persistRun(false);
      }
    };
    listen(window, "pagehide", checkpoint);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    listen(window, "storage", (e) => {
      if (e.key === pendingKey(user()) && !active) settle();
    });
    listen(window, "online", () => {
      if (!active) settle();
      if (phase === "online") service();
    });
    const off = on("reset", () => {
      if (active && owner !== user()) {
        persistRun();
        active = null;
        resetPointer();
        audio.stop();
        show("title");
      }
      if (!active) settle();
    });
    buttons();
    show("loading");
    boot();
    settle();
    return () => {
      disposed = true;
      perfObserver?.disconnect();
      if (debug) delete window.__chaosMetrics;
      abort.abort();
      observer.disconnect();
      motionObserver.disconnect();
      off();
      cancelAnimationFrame(raf);
      clearTimeout(recoveryTimer);
      for (const animation of uiAnimations.values()) animation.cancel();
      uiAnimations.clear();
      audio.dispose();
      renderer?.destroy();
      resetPointer();
      if (active) {
        if (!game.s.end) game.end("quit");
        persistRun();
        const run = active;
        active = null;
        settle(run, owner);
      }
      solo.destroy();
      duels.destroy();
      if (fullscreenOwned && document.fullscreenElement === root)
        document.exitFullscreen().catch(() => {});
      document.documentElement.classList.remove("chaos-open");
    };
  },
};
