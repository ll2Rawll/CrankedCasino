import { soloModes } from './solo-modes.js?v=fa1a2ba55a1e';
import { pulseCourse, W, H, HZ } from './pulse-course.js?v=fa1a2ba55a1e';
import { loadPulseArt, pulseRenderer } from './pulse-renderer.js?v=fa1a2ba55a1e';
import { spring } from './pulse-motion.js?v=fa1a2ba55a1e';
import { createPulseAudio } from './pulse-audio.js?v=fa1a2ba55a1e';
import { unlockAudio, soundOn, setSound, musicOn, setMusic } from '../sound.js?v=fa1a2ba55a1e';
import { store, on } from '../store.js?v=fa1a2ba55a1e';
import { engine, MODE } from '../engine.js?v=fa1a2ba55a1e';
import { storage, reducedMotion } from '../util.js?v=fa1a2ba55a1e';
import { betInput } from '../ui.js?v=fa1a2ba55a1e';
import { duelPanel, duelOutcome } from './duels.js?v=fa1a2ba55a1e';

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
const freshRun = () => ({ version: 1, ticks: 0, points: [], reason: 'quit' });
export default {
  title: 'Pulse Cut',
  mount(view) {
    document.documentElement.classList.add('pulse-open');
    view.innerHTML = `<section class="pc" data-phase="loading" aria-label="Pulse Cut">
    <header class="pc-nav"><a href="#/">‹ Lobby</a><div><button data-act="sound"></button><button data-act="music"></button><button data-act="full" aria-label="Fullscreen">⛶</button></div></header>
    <div class="pc-field"><canvas aria-label="Swipe across the targets. Avoid the bombs."></canvas>
      <div class="pc-hud" hidden><button data-act="pause" aria-label="Pause practice"><i aria-hidden="true"></i></button><div class="pc-score"><small>SCORE</small><b data-score>0</b></div><div class="pc-time"><small>TIME LEFT</small><span data-clock>0:45</span></div></div>
      <span class="pc-instruct" hidden>Swipe through the targets</span>
    </div>
    <aside class="pc-side"><b>PULSE <i>CUT</i></b><p>Hold and drag to slice. Aim through the center to earn time.</p><dl><dt>Pause practice</dt><dd>Esc</dd><dt>Sound</dt><dd>M</dd><dt>Fullscreen</dt><dd>F</dd></dl></aside>
    <section class="pc-panel" aria-label="Game menu"><div class="pc-intro"><p class="pc-kicker">High-voltage arcade</p><h1>Pulse <em>Cut</em></h1>
      <div class="pc-keyart" aria-hidden="true"><span>CHARGE THE BLADE. CUT THE CURRENT.</span></div><div class="pc-tags"><span>45 SECOND RUN</span><span>4-CUT PULSE MODE</span></div><p>Slice the targets. Chain a single swipe through a formation for bonus points. Touch a bomb and the run ends.</p>
      <div class="pc-record"><span>Personal best</span><strong data-best>0</strong></div>
      <button class="pc-primary" data-act="play" disabled>Preparing arena…</button><button data-act="online" disabled>Online 1v1</button><button class="pc-link" data-act="help">How to play</button></div>
      <div class="pc-help" hidden><h2>How to play</h2><p>Swipe on the arena, or hold the left mouse button and drag. Slice through the center for a Perfect and half a second. A continuous stroke through three or more targets earns a combo.</p><p>Six consecutive cuts earn streak time. A four-target combo ignites Pulse Mode: neon lighting and electric equalizers for 4.8 seconds. Further four-target combos refresh it. This visual overdrive adds no multiplier. Cut the gold Pulse X for five seconds, then cross it six more times to start Rush. Let bombs fall untouched.</p><button data-act="menu">Back to game</button></div>
      <div class="pc-online" hidden><h2>Online 1v1</h2><p>Play the same course as your opponent. The higher score wins. Leaving a challenge submits your current score.</p><div data-bet></div><p data-service role="status"></p><div data-duels></div><button data-act="menu">Back</button></div>
      <div class="pc-break" hidden><h2>Paused</h2><button class="pc-primary" data-act="resume">Resume practice</button><button data-act="quit">End run</button></div>
      <div class="pc-result" hidden><p class="pc-kicker" data-reason></p><h2 data-total></h2><p>Final score</p><div class="pc-stats"><div><b data-hits></b>Cuts</div><div><b data-perfect></b>Perfect</div><div><b data-chain></b>Best chain</div></div><p data-status role="status"></p><button data-act="retry" hidden>Retry saving result</button><button class="pc-primary" data-act="again">Play again</button><button data-act="menu">Back to menu</button></div>
    </section></section>`;
    const $ = (q) => view.querySelector(q),
      root = $('.pc'),
      canvas = $('canvas'),
      audio = createPulseAudio(),
      scoreNode = $('[data-score]'),
      clockNode = $('[data-clock]'),
      motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
    const uiAnimations = new Map();
    const abort = new AbortController(),
      listen = (el, type, fn, options = {}) => el.addEventListener(type, fn, { ...options, signal: abort.signal });
    let phase = 'loading',
      ready = false,
      online = false,
      disposed = false,
      renderer,
      game = pulseCourse(),
      raf = 0,
      previous = 0,
      acc = 0;
    let pointer = null,
      rect = null,
      lastPoint = { x: 0, y: 0 },
      active = null,
      owner = null,
      saving = false,
      rush = false,
      endAt = 0,
      hasSlashed = false;
    let audioReady = false,
      writtenAt = 0,
      wasOnline = false,
      wasSolo = false;
    const tabStorage = 'cc:pulse:tab';
    let tabId = crypto.randomUUID();
    try {
      tabId = sessionStorage.getItem(tabStorage) || tabId;
      sessionStorage.setItem(tabStorage, tabId);
    } catch {}
    let shownScore = -1,
      shownClock = -1,
      fullscreenOwned = false,
      bootId = 0;
    const user = () => store.username || 'guest',
      bestKey = () => `cc:pulse:best:${user()}`,
      pendingKey = (name) => `cc:pulse:pending:${name}`;
    const bet = betInput('pulse', { rack: false, defaultValue: 10 });
    $('[data-bet]').append(bet.el);
    const duels = duelPanel({
      game: 'pulse',
      unit: 'points',
      bet,
      label: 'slice',
      canStart: () =>
        online && ready && !saving && !active && phase === 'online' && !pendingStore.get(pendingKey(user())),
      onAbandon: (run) => {
        const name = user();
        pendingStore.set(pendingKey(name), { id: run.duel.id, run: freshRun() });
        settle(run, name);
      },
      onStart: (run) => {
        active = run;
        owner = user();
        pendingStore.set(pendingKey(owner), { id: run.duel.id, run: freshRun(), tabId, liveUntil: Date.now() + 25000 });
        begin(run.duel.seed);
      },
    });
    $('[data-duels]').append(duels.el);
    const solo = soloModes({
      game: 'pulse',
      title: 'Pulse Cut',
      host: root,
      canStart: () => ready && !active && !saving && ['title', 'over', 'online', 'help'].includes(phase),
      onStart: (seed) => {
        wasSolo = true;
        begin(seed);
      },
      getRun: () => game.run(),
      onStop: () => {
        game.end('quit');
        resetPointer();
        audio.stop();
        results();
      },
    });
    $('[data-act=online]').before(solo.el);
    function show(next) {
      phase = next;
      root.dataset.phase = next;
      renderer?.setPaused(next === 'pause');
      for (const [q, visible] of [
        ['.pc-intro', ['title', 'loading'].includes(next)],
        ['.pc-help', next === 'help'],
        ['.pc-online', next === 'online'],
        ['.pc-break', next === 'pause'],
        ['.pc-result', next === 'over'],
        ['.pc-panel', !['play', 'ending'].includes(next)],
        ['.pc-hud', ['play', 'ending', 'pause'].includes(next)],
      ]) {
        $(q).hidden = !visible;
      }
      $('[data-act=pause]').hidden = !!active || solo.active;
      duels.show(next === 'online' && online);
      $('.pc-instruct').hidden = next !== 'play' || hasSlashed || game.s.tick > 180;
      $('[data-best]').textContent = storage.get(bestKey(), 0);
    }
    function buttons() {
      for (const [key, value] of [
        ['sound', soundOn()],
        ['music', musicOn()],
      ]) {
        const b = $('[data-act=' + key + ']');
        b.textContent = (key === 'music' ? 'Music' : 'Sound') + (value ? ' on' : ' off');
        b.setAttribute('aria-pressed', String(value));
      }
      $('[data-act=full]').hidden = !root.requestFullscreen;
    }
    async function boot() {
      const id = ++bootId;
      try {
        const [[atlas, arena], decoded] = await Promise.all([loadPulseArt(), audio.prepare()]);
        if (disposed || id !== bootId) return;
        audioReady = decoded;
        renderer?.destroy();
        renderer = pulseRenderer(canvas, atlas, reducedMotion(), arena);
        await renderer.ready;
        if (disposed || id !== bootId) return;
        resize();
        ready = true;
        $('[data-act=play]').disabled = false;
        $('[data-act=play]').textContent = 'Start practice';
        $('[data-act=online]').disabled = false;
        show('title');
      } catch {
        if (disposed) return;
        $('[data-act=play]').disabled = false;
        $('[data-act=play]').textContent = 'Retry loading arena';
      }
    }
    function resize() {
      if (pointer !== null) finishStroke();
      rect = canvas.parentElement.getBoundingClientRect();
      renderer?.resize();
      if (phase === 'pause') renderer?.draw(game.s, performance.now());
    }
    function feedback(node, keyframes, duration = 420) {
      uiAnimations.get(node)?.cancel();
      if (reducedMotion() || !node.animate) return;
      const from = Number(keyframes[0].transform.match(/scale\(([.\d]+)\)/)?.[1] || 1);
      const to = Number(keyframes.at(-1).transform.match(/scale\(([.\d]+)\)/)?.[1] || 1);
      const frames = Array.from({ length: 25 }, (_, i) => ({
        transform: `scale(${from + (to - from) * spring(i / 24)})`,
        offset: i / 24,
      }));
      if (keyframes[0].color) frames[0].color = keyframes[0].color;
      if (keyframes.at(-1).color) frames.at(-1).color = keyframes.at(-1).color;
      const animation = node.animate(frames, { duration, easing: 'linear' });
      uiAnimations.set(node, animation);
      animation.onfinish = () => {
        if (uiAnimations.get(node) === animation) uiAnimations.delete(node);
      };
    }
    function hud() {
      solo.update(game.s.score);
      if (shownScore !== game.s.score) {
        const increased = shownScore >= 0 && game.s.score > shownScore;
        shownScore = game.s.score;
        scoreNode.textContent = shownScore;
        if (increased)
          feedback(scoreNode, [
            { transform: 'scale(1.16)', color: '#b8fff0' },
            { transform: 'scale(1)', color: '#fff' },
          ]);
      }
      const secs = Math.ceil(game.s.time / HZ);
      if (secs !== shownClock) {
        const increased = shownClock >= 0 && secs > shownClock;
        shownClock = secs;
        clockNode.textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
        clockNode.dataset.urgent = String(secs <= 10);
        if (increased)
          feedback(
            clockNode,
            [
              { transform: 'scale(1.12)', color: '#fff1bb' },
              { transform: 'scale(1)', color: '#b9fffa' },
            ],
            340,
          );
      }
    }
    function begin(seed) {
      unlockAudio();
      if (!audioReady)
        audio.prepare().then((ok) => {
          audioReady = ok;
        });
      game = pulseCourse(seed);
      for (const animation of uiAnimations.values()) animation.cancel();
      uiAnimations.clear();
      renderer.reset();
      resetPointer();
      acc = 0;
      previous = performance.now();
      hasSlashed = false;
      shownScore = shownClock = -1;
      rush = false;
      root.dataset.rush = 'false';
      hud();
      show('play');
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
        if (e.kind === 'slice') {
          audio.play(e.target.skin < 4 ? 'pulse' : 'x');
          if (e.grade === 'perfect') audio.play('perfect');
        } else if (['gold', 'rush', 'combo', 'bomb', 'treasure'].includes(e.kind)) audio.play(e.kind);
      }
      game.s.events.length = 0;
      hud();
      if (game.s.end && phase === 'play') {
        show('ending');
        endAt = performance.now();
        audio.music(false, false);
        resetPointer();
        if (active) persistRun();
      }
    }
    function frame(now) {
      raf = 0;
      if (phase === 'play') {
        acc += Math.max(0, now - previous);
        previous = now;
        while (acc >= 1000 / HZ && !game.s.end) {
          acc -= 1000 / HZ;
          game.step();
          process();
        }
        const nextRush = game.s.rushUntil > game.s.tick;
        if (nextRush !== rush) {
          rush = nextRush;
          root.dataset.rush = String(rush);
          audio.music(musicOn(), rush);
        }
        if (active && !game.s.end && now - writtenAt > 12000) {
          writtenAt = now;
          persistRun(true);
        }
        if (!hasSlashed && game.s.tick >= 180) {
          hasSlashed = true;
          $('.pc-instruct').hidden = true;
        }
      }
      if (phase === 'play' || phase === 'ending') {
        renderer.draw(game.s, now, phase === 'play' ? acc / (1000 / HZ) : 0);
        if (phase === 'ending' && now - endAt > 670) results();
        else schedule();
      }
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
      if (saved?.liveUntil > Date.now() && saved.tabId !== tabId) return;
      if (!saved || saving || !store.signedIn || name !== user()) return;
      saving = true;
      let duel = null;
      try {
        if (ticket) duel = await duels.finish(ticket, saved.run);
        else {
          const r = await engine.pulseFinish(saved.id, saved.run);
          if (r?.ok) {
            duel = r.duel;
            store.sync(r);
          }
        }
        if (duel) {
          if (pendingStore.get(key)?.id === saved.id) pendingStore.remove(key);
          await store.refresh();
        }
        if (!disposed && name === user()) {
          const outcome = duel && duelOutcome(duel, 'points');
          $('[data-status]').textContent = outcome
            ? outcome.title + ' · ' + outcome.line
            : 'Run saved on this device. Reconnect to submit it.';
          $('[data-act=retry]').hidden = !!duel;
          if (phase === 'online' && duel) service();
        }
      } finally {
        saving = false;
      }
    }
    function results() {
      wasOnline = !!active;
      wasSolo = solo.active;
      const oldBest = Number(storage.get(bestKey(), 0)) || 0,
        record = game.s.score > oldBest;
      if (record) storage.set(bestKey(), game.s.score);
      audio.play(record ? 'record' : 'result');
      show('over');
      $('[data-reason]').textContent =
        game.s.end === 'bomb' ? 'Bomb hit' : game.s.end === 'clock' ? 'Time up' : 'Run ended';
      for (const [key, value] of [
        ['total', game.s.score],
        ['hits', game.s.hits],
        ['perfect', game.s.perfect],
        ['chain', game.s.bestCombo],
      ])
        $('[data-' + key + ']').textContent = value;
      $('[data-act=again]').textContent = wasSolo ? 'Blitz & Streak' : wasOnline ? 'Back to challenges' : 'Play again';
      $('[data-status]').textContent = wasSolo
        ? 'Open Blitz & Streak for your verified result.'
        : wasOnline
          ? 'Submitting your score…'
          : record
            ? 'New personal best'
            : 'Personal best · ' + oldBest;
      $('[data-act=retry]').hidden = true;
      if (solo.active) solo.finish(game.run());
      if (active) {
        const run = active;
        active = null;
        settle(run, owner);
      }
    }
    function resetPointer() {
      if (pointer !== null) {
        const id = pointer;
        pointer = null;
        if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      }
    }
    function finishStroke() {
      if (pointer === null) return;
      game.point(2, lastPoint.x, lastPoint.y);
      resetPointer();
      process();
    }
    function pointerPoint(e, type) {
      const point = renderer.inputPoint(
        ((e.clientX - rect.left) * W) / rect.width,
        ((e.clientY - rect.top) * H) / rect.height,
      );
      const x = Math.round(Math.max(0, Math.min(W, point.x)));
      const y = Math.round(Math.max(0, Math.min(H, point.y)));
      if (game.point(type, x, y)) {
        renderer.addTrail(x, y, type === 0);
        if (type === 1) {
          const distance = Math.hypot(x - lastPoint.x, y - lastPoint.y);
          if (distance > 6) audio.play('swipe', Math.min(1, distance / 55));
          if (!hasSlashed) {
            hasSlashed = true;
            $('.pc-instruct').hidden = true;
          }
        }
        lastPoint = { x, y };
        process();
      }
    }
    listen(canvas, 'pointerdown', (e) => {
      if (phase !== 'play' || pointer !== null || e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      rect = canvas.parentElement.getBoundingClientRect();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      pointerPoint(e, 0);
    });
    listen(canvas, 'pointermove', (e) => {
      if (e.pointerId !== pointer || phase !== 'play') return;
      const samples = e.getCoalescedEvents?.() || [];
      for (const sample of samples) {
        if (phase !== 'play') break;
        pointerPoint(sample, 1);
      }
      if (phase === 'play') pointerPoint(e, 1);
    });
    listen(canvas, 'pointerup', (e) => {
      if (e.pointerId === pointer) {
        pointerPoint(e, 1);
        finishStroke();
      }
    });
    for (const type of ['pointercancel', 'lostpointercapture'])
      listen(canvas, type, (e) => {
        if (e.pointerId === pointer) finishStroke();
      });
    listen(canvas, 'contextmenu', (e) => e.preventDefault());
    function pause() {
      if (phase !== 'play' || active || solo.active) return;
      finishStroke();
      show('pause');
      audio.stop();
    }
    function resume() {
      if (phase !== 'pause') return;
      previous = performance.now();
      show('play');
      audio.music(musicOn(), rush);
      schedule();
    }
    async function service() {
      online = false;
      duels.show(false);
      $('[data-service]').textContent = 'Connecting…';
      const r = MODE === 'server' ? await engine.pulseInfo() : null;
      if (disposed || phase !== 'online') return;
      online = r?.ok && r.version === 1;
      $('[data-service]').textContent = online
        ? pendingStore.get(pendingKey(user()))
          ? 'A previous challenge is pending. Finish it in its tab, or return here to retry.'
          : ''
        : 'Challenges are temporarily unavailable. Practice is ready.';
      duels.show(online);
      if (online && pendingStore.get(pendingKey(user())) && !saving) settle();
    }
    function action(act) {
      if (act === 'play') {
        if (!ready) {
          boot();
          return;
        }
        practice();
      }
      if (act === 'online') {
        show('online');
        service();
      }
      if (act === 'again') {
        if (wasSolo) {
          solo.open();
          return;
        }
        if (!wasOnline) practice();
        else {
          show('online');
          service();
        }
      }
      if (act === 'help') show('help');
      if (act === 'menu') show('title');
      if (act === 'pause') pause();
      if (act === 'resume') resume();
      if (act === 'quit') {
        game.end('quit');
        results();
      }
      if (act === 'retry') settle();
      if (act === 'sound') {
        setSound(!soundOn());
        buttons();
      }
      if (act === 'music') {
        setMusic(!musicOn());
        audio.music(phase === 'play' && musicOn(), rush);
        buttons();
      }
      if (act === 'full') {
        if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
        else
          root
            .requestFullscreen?.()
            .then(() => {
              fullscreenOwned = true;
            })
            .catch(() => {});
      }
    }
    listen(root, 'click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) {
        feedback(b, [{ transform: 'scale(0.94)' }, { transform: 'scale(1)' }]);
        unlockAudio();
        action(b.dataset.act);
      }
    });
    listen(window, 'keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input,select,textarea,[role=dialog]'))
        return;
      const key = e.key.toLowerCase();
      if (key === 'enter' && phase === 'title' && ready && !e.target.closest?.('a,button')) {
        e.preventDefault();
        practice();
      }
      if (key === 'escape' || key === 'p') {
        if (phase === 'play') pause();
        else resume();
      }
      if (key === 'm') action('sound');
      if (key === 'f') action('full');
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        finishStroke();
        if (phase === 'play') {
          if (active) {
            game.end('quit');
            process();
            results();
          } else pause();
        }
        audio.stop();
      }
    });
    function syncMotion() {
      renderer?.setReducedMotion(reducedMotion());
      if (reducedMotion()) {
        for (const animation of uiAnimations.values()) animation.cancel();
        uiAnimations.clear();
      }
    }
    listen(motionPreference, 'change', syncMotion);
    const motionObserver = new MutationObserver(syncMotion);
    motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    const checkpoint = () => {
      if (active) persistRun(false);
    };
    listen(window, 'pagehide', checkpoint);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    listen(window, 'online', () => {
      if (!active) settle();
      if (phase === 'online') service();
    });
    const off = on('reset', () => {
      if (active && owner !== user()) {
        persistRun();
        active = null;
        resetPointer();
        audio.stop();
        show('title');
      }
      if (!active) settle();
    });
    buttons();
    show('loading');
    boot();
    settle();
    return () => {
      disposed = true;
      abort.abort();
      observer.disconnect();
      motionObserver.disconnect();
      off();
      cancelAnimationFrame(raf);
      for (const animation of uiAnimations.values()) animation.cancel();
      uiAnimations.clear();
      audio.dispose();
      renderer?.destroy();
      resetPointer();
      if (active) {
        persistRun();
        const run = active;
        active = null;
        settle(run, owner);
      }
      solo.destroy();
      duels.destroy();
      if (fullscreenOwned && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
      document.documentElement.classList.remove('pulse-open');
    };
  },
};
