import { soloModes } from './solo-modes.js?v=de7aa588939f';
import { HS, hoopCourse } from './hoop-course.js?v=de7aa588939f';
import { HoopRenderer, loadHoopArt } from './hoop-renderer.js?v=de7aa588939f';
import { icon } from '../icons.js?v=de7aa588939f';
import { engine, MODE } from '../engine.js?v=de7aa588939f';
import { store, on } from '../store.js?v=de7aa588939f';
import { betInput, modal, toast } from '../ui.js?v=de7aa588939f';
import { storage, reducedMotion, fmt } from '../util.js?v=de7aa588939f';
import { soundOn, setSound, unlockAudio } from '../sound.js?v=de7aa588939f';
import { duelPanel, duelOutcome } from './duels.js?v=de7aa588939f';

import { createHoopAudio } from './hoop-audio.js?v=de7aa588939f';

const STEP = 1000 / HS.FPS;
const emptyRun = (version = 1) => ({ version, frames: 0, taps: [] });
const pauseIcon = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const segPaths = {
  a: '4,1 22,1 25,4 22,7 4,7 1,4',
  b: '23,6 26,3 26,25 23,28 20,25 20,9',
  c: '23,30 26,33 26,55 23,52 20,49 20,33',
  d: '4,51 22,51 25,54 22,57 4,57 1,54',
  e: '1,30 4,33 4,49 1,52 -2,55 -2,33',
  f: '1,6 4,9 4,25 1,28 -2,25 -2,3',
  g: '4,26 22,26 25,29 22,32 4,32 1,29',
};
const digit = () =>
  `<svg viewBox="-3 0 31 58" aria-hidden="true">${Object.entries(segPaths)
    .map(([s, p]) => `<polygon data-seg="${s}" points="${p}"/>`)
    .join('')}</svg>`;
export default {
  title: 'Hoop Shoot',
  mount(view) {
    const audio = createHoopAudio();
    document.documentElement.classList.add('hoop-open');
    view.innerHTML = `<section class="hs" data-phase="loading" data-mode="free" aria-label="Hoop Shoot basketball game">
      <aside class="hs-desktop" aria-label="Desktop controls">
        <div class="hs-desktop-heading"></div>
        <div class="hs-desktop-record"></div>
        <div class="hs-desktop-stats"><div><b data-live-baskets>0</b><span>Baskets</span></div><div><b data-live-clean>0</b><span>Clean shots</span></div></div>
        <div class="hs-desktop-menu"></div>
        <div class="hs-desktop-actions">
          <button class="hs-play" data-shoot>Shoot <kbd>Space</kbd></button>
          <button class="hs-text-btn" data-restart>Restart free run <kbd>R</kbd></button>
        </div>
        <dl class="hs-keyboard">
          <div><dt>Shoot</dt><dd><kbd>Space</kbd> <span>or click court</span></dd></div>
          <div><dt>Pause</dt><dd><kbd>P</kbd> <span>or</span> <kbd>Esc</kbd></dd></div>
          <div><dt>Sound</dt><dd><kbd>M</kbd></dd></div>
          <div data-fullscreen-hint><dt>Fullscreen</dt><dd><kbd>F</kbd></dd></div>
        </dl>
      </aside>
      <div class="hs-stage">
        <div class="hs-court" aria-hidden="true"></div>
        <div class="hs-clock" role="timer" aria-label="20 seconds remaining"><span>SHOT CLOCK</span><div class="hs-digits">${digit()}<i></i>${digit()}</div><small data-time-add>+2 SEC</small></div>
        <canvas class="hs-canvas" aria-label="Basketball court. Tap to lift the ball toward the hoop."></canvas>
        <div class="hs-score" hidden><b>0</b><span>POINTS</span></div>
        <div class="hs-callout" aria-hidden="true"></div>
        <div class="hs-hint" hidden><span class="hs-tap-mark">↑</span><b>Tap anywhere to shoot</b><span>Keep tapping to lift the ball toward the hoop</span></div>
        <div class="hs-last" hidden>LAST SHOT<span>Let it fly.</span></div>
        <div class="hs-title"><span class="hs-eyebrow">CRANKED · STREET SERIES</span><h1>HOOP<span>SHOOT</span></h1><p>ONE BALL. OWN THE NIGHT.</p></div>
      </div>
      <nav class="hs-nav" aria-label="Game controls"><a class="hs-pill" href="#/"><span>‹</span><span>Lobby</span></a><div>
        <button class="hs-pill hs-fullscreen" data-fullscreen aria-label="Enter fullscreen" aria-pressed="false">Fullscreen <kbd>F</kbd></button>
        <button class="hs-icon" data-help aria-label="How to play Hoop Shoot">?</button>
        <button class="hs-icon" data-sound aria-label="Mute sound"></button>
        <button class="hs-icon" data-pause aria-label="Pause game" hidden>${pauseIcon}</button>
      </div></nav>
      <div class="hs-menu">
        <div class="hs-record"><span>COURT RECORD</span><b data-best>0</b><small>ON THIS DEVICE</small></div>
        <div class="hs-modes" role="group" aria-label="Game mode"><button data-mode="free" aria-pressed="true">Free play</button><button data-mode="duel" aria-pressed="false">Online 1v1 ${icon('arrowUpRight')}</button></div>
        <button class="hs-play" data-play disabled><span>Preparing the court…</span>${icon('arrowRight')}</button>
        <p class="hs-menu-foot">Tap to rise · Swish for double points</p>
      </div>
      <section class="hs-online" hidden aria-label="Online Hoop Shoot challenges"><button class="hs-text-btn" data-back>← Back to court</button><span class="hs-eyebrow">SAME COURT. YOUR SHOT.</span><h2>Go head to head.</h2><p class="hs-wallet">Your stack <b data-balance></b></p><div data-bet></div><p data-connection>Checking the court…</p><div data-duels></div></section>
      <section class="hs-results" hidden aria-label="Run results"><div class="hs-result-card"><span class="hs-eyebrow" data-result-kicker>FINAL BUZZER</span><h2 data-result-title>Nice shooting.</h2><div class="hs-total"><b data-total>0</b><span>POINTS</span></div><div class="hs-result-stats"><div><b data-baskets>0</b><span>Baskets</span></div><div><b data-clean>0</b><span>Clean shots</span></div><div><b data-result-best>0</b><span>Best</span></div></div><p data-result-note></p><button class="hs-play" data-again>Run it back ${icon('arrowRight')}</button><button class="hs-text-btn" data-retry hidden>Retry saving result</button><button class="hs-text-btn" data-court>Back to court</button></div></section>
      <section class="hs-pause" hidden aria-label="Game paused"><div><span class="hs-eyebrow">TAKE A BREATHER</span><h2>On the bench.</h2><button class="hs-play" data-resume>Back in the game ${icon('play')}</button><button class="hs-text-btn" data-quit>End this run</button></div></section>
      <span class="sr-only" data-status role="status" aria-live="polite"></span>
    </section>`;
    const $ = (s) => view.querySelector(s),
      field = $('.hs'),
      stage = $('.hs-stage'),
      canvas = $('canvas');
    const listeners = new AbortController(),
      listen = (el, e, fn, opts = {}) => el.addEventListener(e, fn, { ...opts, signal: listeners.signal });
    let phase = 'loading',
      game = hoopCourse(),
      renderer = null,
      dead = false,
      raf = 0,
      last = 0,
      acc = 0;
    let pauseFrom = 'playing',
      active = null,
      pending = null,
      mode = 'free',
      ready = false,
      onlineReady = false;
    let scoreShown = -1,
      clockShown = '',
      lastSecond = -1,
      calloutUntil = 0,
      addUntil = 0,
      settling = false;
    let closeHelp = null;
    const quiet = reducedMotion();
    const desktopQuery = matchMedia('(min-width: 960px) and (min-height: 620px) and (pointer: fine)');
    let desktop = false,
      fullscreenOwned = false;
    const parts = { title: $('.hs-title'), score: $('.hs-score'), menu: $('.hs-menu'), record: $('.hs-record') };
    const profileKey = () => store.username || 'guest';
    const bestKey = () => `cc:hoop:best:${profileKey()}`;
    const pendingKey = () => `cc:hoop:pending:${profileKey()}`;
    const activeKey = () => `cc:hoop:active:${profileKey()}`;
    const best = () => Number(storage.get(bestKey(), 0)) || 0;
    const bet = betInput('hoop', { rack: false, defaultValue: 10 });
    $('[data-bet]').append(bet.el);
    const duels = duelPanel({
      game: 'hoop',
      roomGame: 'hoop2',
      bet,
      unit: 'points',
      label: 'shoot',
      canStart: () => ready && onlineReady && !active && !settling && phase === 'title',
      onStart: (run) => {
        active = run;
        const version = run.duel.game === 'hoop2' ? 2 : 1;
        storage.set(activeKey(), { id: run.duel.id, version });
        begin(run.duel.seed, version);
      },
    });
    $('[data-duels]').append(duels.el);
    duels.show(false);
    const solo = soloModes({
      game: 'hoop',
      title: 'Hoop Shoot',
      host: field,
      canStart: () => ready && !active && !settling && ['title', 'over'].includes(phase),
      onStart: (seed, version) => {
        mode = 'solo';
        field.dataset.mode = mode;
        begin(seed, version);
      },
      getRun: () => game.run(),
      onStop: () => {
        audio.stop();
        results();
      },
    });
    $('.hs-modes').after(solo.el);
    function balance() {
      $('[data-balance]').textContent = fmt(store.balance);
      $('[data-best]').textContent = best();
    }
    const offBalance = on('balance', balance);
    const offAccount = on('reset', () => {
      balance();
      if (mode === 'duel') duels.refresh();
      recover();
    });
    balance();
    function soundButton() {
      const b = $('[data-sound]');
      b.innerHTML = icon(soundOn() ? 'volume' : 'volumeOff');
      b.setAttribute('aria-label', soundOn() ? 'Mute sound' : 'Enable sound');
      b.setAttribute('aria-pressed', String(soundOn()));
    }
    soundButton();
    function show(next) {
      phase = next;
      field.dataset.phase = next;
      $('.hs-menu').hidden = !['title', 'loading', 'error'].includes(next) || mode === 'duel';
      $('.hs-online').hidden = next !== 'title' || mode !== 'duel';
      $('.hs-title').hidden = !['title', 'loading', 'error'].includes(next) || (mode === 'duel' && !desktop);
      $('.hs-results').hidden = next !== 'over';
      $('.hs-pause').hidden = next !== 'paused';
      $('.hs-score').hidden = !['ready', 'playing', 'last', 'paused', 'ending'].includes(next);
      $('.hs-hint').hidden = next !== 'ready';
      $('.hs-last').hidden = next !== 'last';
      $('[data-pause]').hidden = solo.active || !['ready', 'playing', 'last'].includes(next);
      $('.hs-desktop-actions').hidden = !['ready', 'playing', 'last', 'paused', 'over'].includes(next);
      $('[data-shoot]').disabled = !['ready', 'playing'].includes(next);
      $('[data-restart]').hidden = mode !== 'free';
      $('.hs-desktop-stats').hidden = ['title', 'loading', 'error'].includes(next);
      duels.show(next === 'title' && mode === 'duel' && onlineReady);
      acc = 0;
      last = performance.now();
    }
    function updateHUD() {
      const s = game.state;
      solo.update(s.score);
      if (scoreShown !== s.score) {
        scoreShown = s.score;
        $('.hs-score b').textContent = s.score;
        $('[data-live-baskets]').textContent = s.baskets;
        $('[data-live-clean]').textContent = s.clean;
        if (!quiet && s.score)
          $('.hs-score b').animate(
            [{ transform: 'scale(1.19) rotate(-4deg)' }, { transform: 'scale(1) rotate(-4deg)' }],
            { duration: 200, easing: 'ease-out' },
          );
      }
      const seconds = s.time / HS.FPS;
      const text =
        seconds >= 10 ? String(Math.ceil(seconds)).padStart(2, '0') : (Math.floor(seconds * 10) / 10).toFixed(1);
      if (text !== clockShown) {
        clockShown = text;
        const digits = text.replace('.', '').slice(-2);
        $('.hs-digits').classList.toggle('decimal', text.includes('.'));
        $('.hs-digits')
          .querySelectorAll('svg')
          .forEach((svg, i) =>
            svg
              .querySelectorAll('polygon')
              .forEach((p) => p.classList.toggle('lit', DIGITS[+digits[i]].includes(p.dataset.seg))),
          );
        $('.hs-clock').classList.toggle('urgent', seconds < 5);
      }
      const sec = Math.ceil(seconds);
      if (lastSecond !== sec) {
        lastSecond = sec;
        $('.hs-clock').setAttribute('aria-label', `${sec} seconds remaining`);
      }
    }
    function resize() {
      const b = field.getBoundingClientRect();
      const nextDesktop = desktopQuery.matches;
      if (desktop !== nextDesktop) {
        desktop = nextDesktop;
        field.classList.toggle('is-desktop', desktop);
        parts.title.hidden = !['title', 'loading', 'error'].includes(phase) || (mode === 'duel' && !desktop);
        (desktop ? $('.hs-desktop-heading') : stage).append(parts.title, parts.score);
        (desktop ? $('.hs-desktop-menu') : field).append(parts.menu);
        (desktop ? $('.hs-desktop-record') : parts.menu).prepend(parts.record);
        $('.hs-hint b').textContent = desktop ? 'Press Space or click to shoot' : 'Tap anywhere to shoot';
        $('.hs-hint > span:last-child').textContent = desktop
          ? 'Press again to rise. Release to drop through the hoop.'
          : 'Keep tapping to lift the ball toward the hoop';
        $('.hs-menu-foot').textContent = desktop
          ? 'Enter to start · Swish for double points'
          : 'Tap to rise · Swish for double points';
      }
      const availableHeight = desktop ? b.height - 88 : b.height;
      const w = Math.min(desktop ? b.width - 480 : b.width, (availableHeight * HS.W) / HS.H);
      const h = (w * HS.H) / HS.W;
      if (desktop) {
        const left = (b.width - 340 - 64 - w) / 2;
        field.style.setProperty('--hs-panel-left', left + 'px');
        field.style.setProperty('--hs-court-center', left + 404 + w / 2 + 'px');
      }
      stage.style.width = w + 'px';
      stage.style.height = h + 'px';
      renderer?.resize(w, h);
      if (renderer) renderer.draw(game.state, performance.now(), phase === 'title');
    }
    listen(desktopQuery, 'change', resize);
    const observer = new ResizeObserver(resize);
    observer.observe(field);
    function begin(seed, version = HS.VERSION) {
      if (!ready) return;
      game = hoopCourse(seed ?? (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483646) + 1, version);
      audio.stop();
      audio.prepare();
      renderer.reset();
      scoreShown = -1;
      clockShown = '';
      calloutUntil = 0;
      addUntil = 0;
      $('.hs-callout').textContent = '';
      $('[data-time-add]').classList.remove('show');
      updateHUD();
      show('ready');
      field.focus({ preventScroll: true });
    }
    function primary() {
      if (!['ready', 'playing'].includes(phase) || document.querySelector('.modal-root')) return;
      unlockAudio();
      if (game.tap() && phase === 'ready') show('playing');
    }
    function hold(reason = 'user') {
      if (solo.active) return;
      if (!['ready', 'playing', 'last'].includes(phase)) return;
      audio.stop();
      field.dataset.pauseReason = typeof reason === 'string' ? reason : 'user';
      pauseFrom = phase;
      show('paused');
      $('[data-resume]').focus({ preventScroll: true });
    }
    function resume() {
      show(pauseFrom);
      field.focus({ preventScroll: true });
    }
    function results() {
      const s = game.state,
        oldBest = best();
      if (s.score > oldBest) storage.set(bestKey(), s.score);
      balance();
      $('[data-total]').textContent = s.score;
      $('[data-baskets]').textContent = s.baskets;
      $('[data-clean]').textContent = s.clean;
      $('[data-result-best]').textContent = best();
      $('[data-result-kicker]').textContent = s.score > oldBest ? 'NEW COURT RECORD' : 'FINAL BUZZER';
      $('[data-result-title]').textContent =
        s.score >= 20
          ? 'Court royalty.'
          : s.score >= 10
            ? 'Nice shooting.'
            : s.score
              ? 'Keep that rhythm.'
              : 'Your next shot awaits.';
      $('[data-result-note]').textContent =
        mode === 'solo'
          ? 'Open Blitz & Streak for your verified result.'
          : active
            ? 'Verifying your shots…'
            : s.score
              ? 'Every swish counts. Ready for another run?'
              : 'Tap repeatedly to rise, then let the ball drop into the hoop.';
      $('[data-again]').textContent =
        mode === 'solo' ? 'Blitz & Streak' : mode === 'duel' ? 'Back to challenges' : 'Run it back →';
      $('[data-again]').disabled = !!active;
      show('over');
      $('[data-status]').textContent = `Run complete. ${s.score} points, ${s.clean} clean shots.`;
      if (solo.active) solo.finish(game.run());
      if (active) finishOnline();
    }
    async function finishOnline() {
      const run = active;
      if (!run) return;
      active = null;
      settling = true;
      pending = { id: run.duel.id, run: game.run() };
      storage.set(pendingKey(), pending);
      storage.remove(activeKey());
      const d = await duels.finish(run, pending.run);
      settling = false;
      if (d) {
        storage.remove(pendingKey());
        pending = null;
      }
      if (dead) return;
      $('[data-again]').disabled = false;
      $('[data-retry]').hidden = !!d;
      if (d) {
        const o = duelOutcome(d, 'points');
        $('[data-result-note]').textContent = `${o.title} · ${o.line}`;
      } else
        $('[data-result-note]').textContent = 'Your run is saved on this device. Retry to confirm it with the casino.';
    }
    async function recover() {
      if (!store.signedIn || MODE !== 'server' || active || settling) return;
      const saved = storage.get(pendingKey(), null),
        abandoned = storage.get(activeKey(), null);
      if (!saved && !abandoned) return;
      const r = await engine.duelFinish((saved || abandoned).id, saved ? saved.run : emptyRun(abandoned.version));
      if (r?.ok) {
        storage.remove(saved ? pendingKey() : activeKey());
        pending = null;
        store.sync(r);
        await store.refresh();
        if (!dead) {
          $('[data-retry]').hidden = true;
          if (saved && phase === 'over') {
            const o = duelOutcome(r.duel, 'points');
            $('[data-result-note]').textContent = `${o.title} · ${o.line}`;
          }
        }
      } else if (!dead && phase === 'over')
        $('[data-result-note]').textContent = 'Still unable to save. Your shots are kept for the next retry.';
    }
    function frame(now) {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      if (!renderer || document.hidden) return;
      if (['playing', 'last'].includes(phase)) {
        const gap = Math.max(0, now - last);
        // A long interruption opens a pause, instead of skipping physics or fast-forwarding shots.
        if (gap > 250) {
          hold(`frame-gap:${Math.round(gap)}`);
          last = now;
          return;
        }
        acc += gap;
        while (acc >= STEP) {
          acc -= STEP;
          for (const e of game.step()) {
            audio.play(e);
            renderer.event(e, now);
            if (e.type === 'basket') {
              $('.hs-callout').textContent = e.clean ? 'CLEAN!' : 'BUCKET!';
              $('.hs-callout').classList.toggle('clean', e.clean);
              calloutUntil = now + 760;
              if (!quiet)
                $('.hs-callout').animate(
                  [
                    { opacity: 0, transform: 'translate(-50%,10px) scale(.7) rotate(-7deg)' },
                    { opacity: 1, transform: 'translate(-50%,0) scale(1) rotate(-7deg)', offset: 0.2 },
                    { opacity: 1, offset: 0.8 },
                    { opacity: 0 },
                  ],
                  { duration: 760, easing: 'ease-out' },
                );
              $('[data-time-add]').classList.add('show');
              addUntil = now + 650;
            }
            if (e.type === 'over') {
              show('ending');
              setTimeout(() => !dead && phase === 'ending' && results(), 550);
            }
          }
          if (phase === 'ending') break;
          if (game.state.phase === 'last' && phase !== 'last') {
            phase = 'last';
            field.dataset.phase = 'last';
            $('.hs-last').hidden = false;
            $('[data-shoot]').disabled = true;
          }
          if (game.state.phase === 'playing' && phase === 'last') {
            phase = 'playing';
            field.dataset.phase = 'playing';
            $('.hs-last').hidden = true;
            $('[data-shoot]').disabled = false;
          }
        }
        updateHUD();
      }
      last = now;
      if (calloutUntil && now > calloutUntil) {
        $('.hs-callout').textContent = '';
        calloutUntil = 0;
      }
      if (addUntil && now > addUntil) {
        $('[data-time-add]').classList.remove('show');
        addUntil = 0;
      }
      // Menus and paused screens are static; animate only the active court/ready ball.
      if (['ready', 'playing', 'last', 'ending'].includes(phase)) renderer.draw(game.state, now, phase === 'ready');
    }
    function title() {
      if (solo.active) return;
      mode = 'free';
      field.dataset.mode = mode;
      field
        .querySelectorAll('.hs-modes button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
      show('title');
      renderer?.draw(game.state, performance.now(), true);
    }
    async function online() {
      if (solo.busy) return;
      mode = 'duel';
      field.dataset.mode = mode;
      show('title');
      if (MODE !== 'server') {
        $('[data-connection]').textContent = 'Online challenges need an internet connection to the casino.';
        return;
      }
      const r = await engine.hoopInfo();
      if (dead) return;
      onlineReady = !!r?.ok && r.versions?.includes(HS.VERSION);
      $('[data-connection]').hidden = onlineReady;
      if (!onlineReady)
        $('[data-connection]').textContent =
          'The online court is unavailable right now. Free play is ready; try online again shortly.';
      duels.show(mode === 'duel' && phase === 'title' && onlineReady);
    }
    listen(field, 'pointerdown', (e) => {
      if (
        e.button !== 0 ||
        !e.isPrimary ||
        e.target.closest('button,a,input,.hs-online,.hs-menu,.hs-results,.hs-pause,.hs-desktop')
      )
        return;
      if (['ready', 'playing', 'last'].includes(phase)) {
        e.preventDefault();
        primary();
      }
    });
    for (const event of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu'])
      listen(stage, event, (e) => e.preventDefault(), { passive: false });
    function toggleSound() {
      unlockAudio();
      setSound(!soundOn());
      if (!soundOn()) audio.stop();
      soundButton();
    }
    async function toggleFullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (document.fullscreenEnabled) {
          await document.documentElement.requestFullscreen();
          if (dead) await document.exitFullscreen();
          else fullscreenOwned = true;
        }
      } catch {
        toast('Fullscreen is unavailable in this browser window.');
      }
    }
    function fullscreenState() {
      const button = $('[data-fullscreen]');
      const full = !!document.fullscreenElement;
      button.hidden = !document.fullscreenEnabled;
      $('[data-fullscreen-hint]').hidden = !document.fullscreenEnabled;
      button.firstChild.textContent = full ? 'Exit fullscreen ' : 'Fullscreen ';
      button.setAttribute('aria-label', full ? 'Exit fullscreen' : 'Enter fullscreen');
      button.setAttribute('aria-pressed', String(full));
      if (!full) fullscreenOwned = false;
      resize();
    }
    listen(document, 'fullscreenchange', fullscreenState);
    listen($('[data-fullscreen]'), 'click', toggleFullscreen);
    listen($('[data-shoot]'), 'click', () => {
      primary();
      field.focus({ preventScroll: true });
    });
    function restartFree() {
      if (mode === 'free' && !active && !settling && ready) begin();
    }
    listen($('[data-restart]'), 'click', restartFree);
    fullscreenState();
    listen(document, 'keydown', (e) => {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target.closest('input,textarea,select,[contenteditable]') ||
        document.querySelector('.modal-root')
      )
        return;
      if (e.repeat) {
        if (['Space', 'ArrowUp', 'KeyP', 'Escape'].includes(e.code)) e.preventDefault();
        return;
      }
      if (e.code === 'KeyF' && desktop) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (e.code === 'KeyM') {
        e.preventDefault();
        toggleSound();
        return;
      }
      if (e.code === 'KeyR' && desktop && ['ready', 'playing', 'last', 'paused', 'over'].includes(phase)) {
        e.preventDefault();
        restartFree();
        return;
      }
      if (e.code === 'Enter' && !e.target.closest('button,a') && mode === 'free' && ['title', 'over'].includes(phase)) {
        e.preventDefault();
        unlockAudio();
        restartFree();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (phase === 'paused') resume();
        else hold();
        return;
      }
      if (
        ['Space', 'ArrowUp'].includes(e.code) &&
        !e.target.closest('button,a') &&
        ['ready', 'playing', 'last'].includes(phase)
      ) {
        e.preventDefault();
        if (!e.repeat) primary();
      }
    });
    listen($('[data-play]'), 'click', () => {
      unlockAudio();
      phase === 'error' ? load() : begin();
    });
    listen($('[data-again]'), 'click', () => (mode === 'solo' ? solo.open() : mode === 'duel' ? online() : begin()));
    listen($('[data-court]'), 'click', title);
    listen($('[data-back]'), 'click', title);
    listen($('[data-retry]'), 'click', recover);
    for (const b of field.querySelectorAll('.hs-modes button'))
      listen(b, 'click', () => (b.dataset.mode === 'duel' ? online() : title()));
    listen($('[data-sound]'), 'click', toggleSound);
    listen($('[data-pause]'), 'click', hold);
    listen($('[data-resume]'), 'click', resume);
    listen($('[data-quit]'), 'click', results);
    listen($('[data-help]'), 'click', () => {
      hold();
      closeHelp = modal({
        title: 'Own the court',
        body: '<p><strong>Tap anywhere</strong> to lift the ball toward the active hoop. Stop tapping to let it fall through. Space or ↑ works on a keyboard.</p><p>A basket scores <strong>1 point</strong>. A clean shot without rim, board or floor contact scores <strong>2</strong>. After your opening basket, the 20-second clock starts. Each following basket adds 2 seconds, up to 20.</p><p>At zero, taps stop—but your ball can still score and bring time back. Miss that final shot and the run ends. Runs have a ten-minute limit.</p><p>Online 1v1 uses the same hoop sequence for both players. Higher score wins 2× their own chip bet; a tie refunds both. Chips have no cash value.</p><p>Net sound by <a href="https://freesound.org/people/designerschoice/sounds/847042/" target="_blank" rel="noopener">Nicholas Judy / designerschoice</a>, edited under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. <a href="https://github.com/ll2Rawll/CrankedCasino/blob/claude/crankedcasino-website-tkxsgz/assets/hoop/audio-credits.md" target="_blank" rel="noopener">All audio credits</a>.</p>',
        onClose: () => {
          closeHelp = null;
        },
      });
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) hold('hidden');
      last = performance.now();
    });
    listen(window, 'blur', () => hold('blur'));
    async function load() {
      show('loading');
      $('[data-play]').disabled = true;
      try {
        const art = await loadHoopArt();
        if (dead) return;
        renderer = new HoopRenderer(canvas, art, quiet);
        ready = true;
        resize();
        updateHUD();
        title();
        $('[data-play]').disabled = false;
        $('[data-play] span').textContent = 'Hit the court';
        recover();
      } catch (e) {
        if (dead) return;
        show('error');
        $('[data-play]').disabled = false;
        $('[data-play] span').textContent = 'Retry loading court';
        $('[data-status]').textContent = 'The court could not load. Check your connection and retry.';
        console.warn('Hoop artwork failed to load', e);
      }
    }
    field.tabIndex = -1;
    audio.prepare();
    load();
    raf = requestAnimationFrame(frame);
    const inspect = () => ({
      phase,
      ...game.state,
      taps: game.state.taps.slice(),
      phaseUI: phase,
      renderReady: ready,
      onlineReady,
    });
    window.__ccHoop = inspect;
    return () => {
      dead = true;
      audio.stop();
      if (fullscreenOwned && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      cancelAnimationFrame(raf);
      observer.disconnect();
      listeners.abort();
      closeHelp?.();
      offBalance();
      offAccount();
      if (active) {
        const run = active;
        active = null;
        storage.remove(activeKey());
        duels.finish(run, emptyRun(game.state.version));
      }
      solo.destroy();
      duels.destroy();
      document.documentElement.classList.remove('hoop-open');
      if (window.__ccHoop === inspect) delete window.__ccHoop;
    };
  },
};
