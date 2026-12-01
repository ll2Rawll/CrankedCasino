import {
  TRACKS,
  LEVELS,
  chartFor,
  dailyChart,
  parseRoom,
  VERSION,
} from '../../supabase/functions/beat-score/charts-v2.js?v=deccc945738e';
import { beatRun, replayBeat } from '../../supabase/functions/beat-score/rules-v2.js?v=deccc945738e';
import { beatRenderer, loadBeatArt, beatCovers } from './beat-renderer-v2.js?v=deccc945738e';
import { createBeatAudio } from './beat-audio-v2.js?v=deccc945738e';
import { unlockAudio, soundOn, setSound, musicOn, setMusic } from '../sound.js?v=deccc945738e';
import { engine, MODE, errorText } from '../engine.js?v=deccc945738e';
import { store } from '../store.js?v=deccc945738e';
import { storage, esc, reducedMotion, clamp } from '../util.js?v=deccc945738e';
import { betInput } from '../ui.js?v=deccc945738e';
import { needAccount } from '../account.js?v=deccc945738e';
import { duelPanel, duelOutcome } from './duels.js?v=deccc945738e';

const memory = new Map();
const saved = {
  get: (key, fallback = null) => (memory.has(key) ? memory.get(key) : storage.get(key, fallback)),
  set: (key, value) => {
    memory.set(key, value);
    storage.set(key, value);
  },
  remove: (key) => {
    memory.delete(key);
    storage.remove(key);
  },
};
const defaults = { input: 0, visual: 0, keys: ['KeyD', 'KeyK'], motion: false, style: 'classic' };
const label = (code) =>
  code === 'Space'
    ? 'SPACE'
    : code.replace('Key', '').replace('Digit', '').replace('ArrowLeft', '←').replace('ArrowRight', '→');
const number = (n) => Math.round(Number(n) || 0).toLocaleString();
const playable = ['play', 'count', 'resume'];
export default {
  title: 'Beat Bloom',
  mount(view) {
    document.documentElement.classList.add('beat-open');
    view.innerHTML = `<section class="bb" data-phase="title" aria-label="Beat Bloom">
      <header class="bb-nav"><a class="bb-button" href="#/">‹ Lobby</a><div><button data-act="sound"></button><button data-act="music"></button><button data-act="settings">Tune</button><button data-act="pause" hidden>Pause</button><button data-act="full" aria-label="Fullscreen">⛶</button></div></header>
      <div class="bb-field"><canvas tabindex="0" aria-label="Beat Bloom playfield. Tap the left or right half when a note reaches its matching receiver. D and K on keyboard."></canvas>
        <div class="bb-hud" hidden><div><small>SCORE</small><b data-score>0</b><br><span data-accuracy>0.00% accuracy</span></div><div><small>IN BLOOM</small><b data-combo>0</b><br><span data-time></span></div><div class="bb-progress"><i></i></div></div>
        <div class="bb-cue" hidden></div><div class="bb-hint" hidden><span class="bb-mobile-hint">Tap either half · hold glowing tails · pair both shapes</span><span class="bb-desktop-hint"><b data-hint-key-left>D</b> / <b data-hint-key-right>K</b> or ← / → · hold glowing tails · F fullscreen</span></div>
      </div>
      <aside class="bb-side"><p class="bb-kicker">A little rhythm. A lot of color.</p><h2>BEAT<br>BLOOM</h2><p data-side-track></p><p><kbd data-key-left>D</kbd> &nbsp; <kbd data-key-right>K</kbd></p><p>Catch the beat at the rings.<br>Keep long notes held to the end.</p><dl><dt>Pause practice</dt><dd>Esc</dd><dt>Fullscreen</dt><dd>F</dd></dl></aside>
      <div class="bb-menu"><div class="bb-sheet">
        <section data-panel="title"><div class="bb-heading"><div><p class="bb-kicker">Cranked originals / rhythm arcade</p><h1>BEAT <em>BLOOM</em></h1></div><div><button data-act="help">How to play</button><button data-act="settings">Make it yours</button></div></div>
          <p class="bb-sub">Two thumbs. Three worlds. Turn every beat into a burst of color.</p>
          <div class="bb-songs" role="group" aria-label="Choose a song">${TRACKS.map((t) => `<button class="bb-song" data-track="${t.id}" aria-pressed="${t.id === 'garden'}"><img src="${beatCovers[t.id]}" alt="${esc(t.world)} artwork"><mark data-medal="${t.id}" hidden></mark><span><small>${esc(t.world)}</small><strong>${esc(t.title)}</strong><i>${t.bpm} BPM · ${(t.bars * 240) / t.bpm}s</i><i class="bb-record" data-record="${t.id}">NEW</i></span></button>`).join('')}</div>
          <div class="bb-controls"><div><span class="bb-label">Find your rhythm</span><div class="bb-levels" role="group" aria-label="Difficulty">${LEVELS.map((l) => `<button data-level="${l.id}" aria-pressed="${l.id === 'groove'}">${l.name}</button>`).join('')}</div><p class="bb-note" data-chart-info></p></div>
            <div><div class="bb-playrow"><button class="bb-primary" data-act="play" disabled>Loading song…</button><button data-act="preview" disabled aria-label="Preview selected song">Preview</button></div><div class="bb-more"><button data-act="daily">Daily bloom</button><button data-act="online">Online 1v1</button><button data-act="settings">Settings</button></div><p class="bb-load" data-load role="status">Preparing music and artwork…</p><button class="bb-text" data-act="reload" hidden>Retry download</button></div></div>
        </section>
        <section class="bb-secondary" data-panel="help" hidden><p class="bb-kicker">Let the world bloom</p><h2>Follow the shapes.<br>Feel the music.</h2><div class="bb-help-grid"><div><b>○ Left / ◇ Right</b><p>Tap anywhere in that half of the stage as its note reaches the ring. Use D / K or ← / → on a keyboard. Two fingers can play together.</p></div><div><b>Hold the glow</b><p>Keep your finger or key down until the tail reaches the ring. Paired notes need both sides together. Chill has no paired notes.</p></div><div><b>Every beat counts</b><p>Perfect, Great and Good reward timing. Extra taps reduce accuracy. Holds award a fixed head and tail score; every chart tops out at 1,000,000.</p></div><div><b>Keep going</b><p>Misses never end the song. Complete a chart without misses or extra taps for Full Combo. Perfect every note for All Perfect.</p></div></div><p>Practice is free and can pause. Daily bloom uses one shared chart each UTC day. Online 1v1 uses the same song and difficulty for both players, with each player choosing their own stake. Leaving a ranked run submits the score earned so far.</p><p>Wired audio or your speaker is best for timing. Tune your input and visual offsets in Settings if your audio setup needs it.</p><button class="bb-primary" data-act="menu">Find my rhythm</button></section>
        <section class="bb-secondary" data-panel="settings" hidden><p class="bb-kicker">Your rhythm, your way</p><h2>The tuning room</h2><div class="bb-setting"><h3>Audio timing</h3><label>Input offset <input data-setting="input" type="range" min="-200" max="200" step="5"><output data-output="input"></output></label><label>Visual offset <input data-setting="visual" type="range" min="-200" max="200" step="5"><output data-output="visual"></output></label><p>Input offset subtracts milliseconds from your taps. Visual offset moves notes ahead or behind the music without changing scoring. Offsets lock during daily and 1v1 runs.</p><button data-act="calibrate">Calibrate to your sound</button><div class="bb-calibration" hidden role="button" tabindex="0" aria-label="Tap in time with the calibration clicks"></div><p class="bb-settings-status" data-tune-status role="status"></p></div>
          <div class="bb-setting"><h3>Controls & motion</h3><div class="bb-remap"><button data-remap="0"></button><button data-remap="1"></button></div><p>Choose a button, then press its new key. Arrow keys always work.</p><label>Gentle effects <input data-setting="motion" type="checkbox"></label></div>
          <div class="bb-setting"><h3>Your collection</h3><label>Style <select data-setting="style"><option value="classic">Original bloom</option><option value="prism">Prism trail · Full Combo</option><option value="halo">Orbit sculpture · all three songs</option></select></label><p data-collection></p></div><button data-act="reset">Reset timing & keys</button> <button class="bb-back" data-act="menu">Back to songs</button></section>
        <section class="bb-secondary" data-panel="daily" hidden><p class="bb-kicker">One chart. Everyone. Today.</p><h2>Daily bloom</h2><span class="bb-badge" data-daily-date></span><h3 data-daily-title></h3><p>Free entry. Your best completed score counts. The chart changes at midnight UTC; a run already started stays on its original day.</p><button class="bb-primary" data-act="daily-play" disabled>Preparing today’s chart…</button><p data-daily-status role="status"></p><ol class="bb-leaders" data-leaders></ol><button class="bb-back" data-act="menu">Back to songs</button></section>
        <section class="bb-secondary" data-panel="online" hidden><p class="bb-kicker">Same chart. Your own stake.</p><h2>Bloom battle</h2><p data-online-chart></p><p>Play the whole song. Your opponent’s score stays hidden until both runs finish. There is no pause in 1v1; leaving submits your current score.</p><div data-bet></div><p data-service role="status"></p><button data-act="recover" hidden>Retry previous result</button><div data-duels></div><button class="bb-back" data-act="menu">Back to songs</button></section>
        <section class="bb-secondary" data-panel="pause" hidden><p class="bb-kicker">Take a breath</p><h2>Practice paused</h2><p>Resume with a three-beat count-in. If you were holding a note, hold that side again during the count-in.</p><button class="bb-primary" data-act="resume">Back to the beat</button><button data-act="quit">Finish practice</button></section>
        <section class="bb-secondary" data-panel="over" hidden><div class="bb-result-hero"><p class="bb-kicker" data-result-title></p><h2 data-total>0</h2><div class="bb-result-track" data-result-track></div><div class="bb-medal" data-award hidden></div></div><div class="bb-stat-grid">${[
          ['accuracy', 'ACCURACY'],
          ['bestCombo', 'BEST COMBO'],
          ['perfect', 'PERFECT'],
          ['great', 'GREAT'],
          ['good', 'GOOD'],
          ['misses', 'MISSES'],
        ]
          .map(([key, title]) => `<div><b data-stat="${key}">0</b><small>${title}</small></div>`)
          .join(
            '',
          )}</div><div class="bb-timing" aria-label="Timing distribution"></div><div class="bb-timing-label"><span>Early</span><span>On beat</span><span>Late</span></div><p data-timing-summary></p><p data-result-status role="status"></p><button data-act="retry" hidden>Retry saving result</button><button class="bb-primary" data-act="again">Play again</button><button data-act="menu">Back to songs</button></section>
      </div></div></section>`;
    const $ = (q) => view.querySelector(q),
      root = $('.bb'),
      canvas = $('canvas'),
      field = $('.bb-field'),
      renderer = beatRenderer(canvas),
      audio = createBeatAudio(() => interrupt());
    const abort = new AbortController(),
      listen = (el, type, fn, options = {}) => el.addEventListener(type, fn, { ...options, signal: abort.signal });
    const user = () => store.username || 'guest',
      pendingKey = (name) => 'cc:beat:pending:' + name,
      progressKey = () => 'cc:beat:progress:' + user();
    const tabId = crypto.randomUUID(),
      pointerLanes = new Map(),
      sources = [new Set(), new Set()];
    let phase = 'title',
      track = TRACKS[0],
      level = LEVELS[1],
      game = beatRun(),
      ready = false,
      disposed = false,
      bootId = 0,
      raf = 0,
      lastFrame = 0,
      lastPersist = 0,
      lastUI = 0;
    let active = null,
      owner = null,
      saving = false,
      starting = false,
      ranked = false,
      wasRanked = false,
      duels = null,
      pausedAt = 0,
      resumeAt = 0;
    let previewing = false,
      remap = null,
      calibration = null,
      calibrationErrors = [],
      calibrationBeats = new Set(),
      daily = null,
      lastResult = null,
      fullscreenOwned = false;
    let prefs = readPrefs(),
      progress = readProgress();
    const bet = betInput('beat', { rack: false, defaultValue: 10 });
    $('[data-bet]').append(bet.el);
    function readPrefs() {
      const p = saved.get('cc:beat:prefs', {});
      return {
        input: clamp(Number(p?.input) || 0, -200, 200),
        visual: clamp(Number(p?.visual) || 0, -200, 200),
        keys:
          Array.isArray(p?.keys) &&
          p.keys.length === 2 &&
          p.keys[0] !== p.keys[1] &&
          p.keys.every((k) => k !== 'KeyF' && /^(Key[A-Z]|Digit[0-9]|Space)$/.test(k))
            ? p.keys
            : [...defaults.keys],
        motion: !!p?.motion,
        style: ['classic', 'prism', 'halo'].includes(p?.style) ? p.style : 'classic',
      };
    }
    function readProgress() {
      const raw = saved.get(progressKey(), {}),
        clean = {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
      for (const t of TRACKS)
        for (const l of LEVELS)
          for (const prefix of ['', 'v2-']) {
            const id = prefix + t.id + '-' + l.id,
              p = raw[id];
            if (!p || typeof p !== 'object') continue;
            clean[id] = {
              score: clamp(Math.round(Number(p.score) || 0), 0, 1000000),
              plays: clamp(Math.round(Number(p.plays) || 0), 0, 1000000),
              maxCombo: clamp(Math.round(Number(p.maxCombo) || 0), 0, 1000),
              fullCombo: p.fullCombo === true,
              allPerfect: p.allPerfect === true,
            };
          }
      return clean;
    }
    function writePrefs() {
      saved.set('cc:beat:prefs', prefs);
      settingsUI();
    }
    function completedSong(t) {
      return LEVELS.some((l) => ['', 'v2-'].some((prefix) => (progress[prefix + t.id + '-' + l.id]?.plays || 0) > 0));
    }
    function unlocked(style) {
      const values = Object.values(progress).filter((x) => x && typeof x === 'object');
      return (
        style === 'classic' ||
        (style === 'prism' && values.some((x) => x.fullCombo)) ||
        (style === 'halo' && TRACKS.every(completedSong))
      );
    }
    function settingsUI() {
      for (const key of ['input', 'visual']) {
        $('[data-setting=' + key + ']').value = prefs[key];
        $('[data-output=' + key + ']').textContent = (prefs[key] > 0 ? '+' : '') + prefs[key] + ' ms';
      }
      $('[data-setting=motion]').checked = prefs.motion;
      for (let lane = 0; lane < 2; lane++)
        $('[data-remap="' + lane + '"]').textContent = (lane ? 'Right ◇' : 'Left ○') + ' · ' + label(prefs.keys[lane]);
      for (const option of $('[data-setting=style]').options) option.disabled = !unlocked(option.value);
      if (!unlocked(prefs.style)) prefs.style = 'classic';
      $('[data-setting=style]').value = prefs.style;
      const completed = TRACKS.filter(completedSong).length;
      $('[data-collection]').textContent =
        `${completed}/3 songs completed. Finish a song to gild its cover. Full Combo unlocks the Prism trail; finish all three songs to unlock the Orbit sculpture. All Perfect earns the diamond seal.`;
      $('[data-key-left]').textContent = label(prefs.keys[0]);
      $('[data-key-right]').textContent = label(prefs.keys[1]);
      $('[data-hint-key-left]').textContent = label(prefs.keys[0]);
      $('[data-hint-key-right]').textContent = label(prefs.keys[1]);
    }
    function buttons() {
      for (const [key, on] of [
        ['sound', soundOn()],
        ['music', musicOn()],
      ]) {
        const b = $('[data-act=' + key + ']');
        b.textContent = (key === 'music' ? 'Music' : 'FX') + (on ? ' on' : ' off');
        b.setAttribute('aria-pressed', String(on));
      }
      const full = $('[data-act=full]'),
        expanded = document.fullscreenElement === root;
      full.hidden = !root.requestFullscreen;
      full.innerHTML = '⛶<span class="bb-full-label">' + (expanded ? 'Exit fullscreen' : 'Fullscreen') + ' · F</span>';
      full.setAttribute('aria-label', expanded ? 'Exit fullscreen' : 'Enter fullscreen');
      full.setAttribute('aria-pressed', String(expanded));
    }
    function records() {
      for (const t of TRACKS) {
        const p = progress[chartFor(t.id, level.id).id];
        $('[data-record=' + t.id + ']').textContent = p?.plays ? number(p.score) : 'NEW';
        const badge = $('[data-medal=' + t.id + ']');
        badge.hidden = !p?.plays;
        badge.textContent = p?.allPerfect ? '◆ ALL PERFECT' : p?.fullCombo ? '✦ FULL COMBO' : '✧ COMPLETE';
      }
      settingsUI();
    }
    let panelAnimation = null,
      cueAnimation = null,
      shownCue = '';
    function show(next) {
      if (disposed) return;
      phase = next;
      root.dataset.phase = next;
      for (const panel of root.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== next;
      $('.bb-menu').hidden = playable.includes(next);
      $('.bb-hud').hidden = !(playable.includes(next) || next === 'pause');
      $('.bb-hint').hidden = !playable.includes(next);
      $('[data-act=pause]').hidden = !playable.includes(next) || ranked;
      $$('.bb-nav [data-act=settings]').forEach((b) => (b.disabled = playable.includes(next) || next === 'pause'));
      $('.bb-cue').hidden = !['count', 'resume'].includes(next);
      duels?.show(next === 'online');
      if (!playable.includes(next) && next !== 'pause') clearPhysical();
      $('.bb-menu').scrollTop = 0;
      if (next === 'title') records();
      panelAnimation?.cancel();
      const panel = $('[data-panel=' + next + ']');
      if (panel && !prefs.motion && !reducedMotion())
        panelAnimation = panel.animate(
          [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 240, easing: 'cubic-bezier(.16,.8,.3,1)' },
        );
      shownCue = '';
    }
    const $$ = (q) => [...view.querySelectorAll(q)];
    function clearPhysical() {
      for (const id of pointerLanes.keys())
        try {
          canvas.releasePointerCapture(id);
        } catch {}
      pointerLanes.clear();
      sources.forEach((s) => s.clear());
    }
    async function prepare() {
      const id = ++bootId,
        chosen = track;
      ready = false;
      previewing = false;
      $('[data-act=preview]').textContent = 'Preview';
      $('[data-act=play]').disabled = $('[data-act=preview]').disabled = true;
      $('[data-act=play]').textContent = 'Loading song…';
      $('[data-act=reload]').hidden = true;
      $('[data-load]').textContent = 'Preparing ' + chosen.title + '…';
      $('[data-load]').setAttribute('role', 'status');
      try {
        const [art, result] = await Promise.all([loadBeatArt(chosen.id), audio.prepare(chosen)]);
        if (disposed || id !== bootId) return false;
        renderer.setWorld(chosen.id, art);
        renderer.resize();
        ready = true;
        $('[data-act=play]').disabled = $('[data-act=preview]').disabled = false;
        $('[data-act=play]').textContent = 'Play free';
        $('[data-act=reload]').hidden = !result.warnings.length;
        $('[data-load]').textContent =
          result.warnings.join(' ') ||
          'Ready · ' + chosen.genre + ' · ' + chosen.key + ' · new hook-driven arrangement';
        syncChart();
        return true;
      } catch (e) {
        if (disposed || id !== bootId) return false;
        $('[data-load]').textContent = e.message + ' · Retry when connected.';
        $('[data-load]').setAttribute('role', 'alert');
        $('[data-act=play]').textContent = 'Song unavailable';
        $('[data-act=reload]').hidden = false;
        return false;
      }
    }
    function syncChart() {
      const chart = chartFor(track.id, level.id);
      for (const b of $$('[data-track]')) b.setAttribute('aria-pressed', String(b.dataset.track === track.id));
      for (const b of $$('[data-level]')) b.setAttribute('aria-pressed', String(b.dataset.level === level.id));
      $('[data-chart-info]').textContent =
        level.id === 'chill'
          ? 'Follow the main hook. Single notes and musical holds.'
          : level.id === 'groove'
            ? 'Recommended. Play the melody, backbeat and paired accents.'
            : 'The full performance. Melody, drum fills and two-hand accents.';
      $('[data-side-track]').textContent = track.title + ' · ' + level.name;
      $('[data-online-chart]').textContent =
        track.title + ' / ' + level.name + ' · ' + Math.round(chart.duration / 1000) + ' seconds';
      records();
    }
    async function info() {
      if (MODE !== 'server') return null;
      const name = user(),
        r = await engine.beatInfo(VERSION);
      if (disposed || name !== user()) return null;
      if (r?.ok && r.version === VERSION) {
        for (const [key, p] of Object.entries(r.bests || {})) {
          const old = progress[key] || {};
          progress[key] = {
            score: Math.max(Number(old.score) || 0, Number(p.score) || 0),
            plays: Math.max(Number(old.plays) || 0, Number(p.plays) || 0),
            maxCombo: Math.max(old.maxCombo || 0, p.maxCombo || 0),
            fullCombo: !!(old.fullCombo || p.fullCombo),
            allPerfect: !!(old.allPerfect || p.allPerfect),
          };
        }
        saved.set(progressKey(), progress);
        records();
        return r;
      }
      return null;
    }
    async function openDaily() {
      audio.stop();
      show('daily');
      $('[data-daily-status]').textContent = 'Checking today’s chart…';
      $('[data-act=daily-play]').disabled = true;
      const r = await info();
      if (disposed || phase !== 'daily') return;
      daily = r ? parseRoom('beat-' + r.chart) : dailyChart();
      if (!daily) {
        $('[data-daily-status]').textContent = 'Today’s chart is unavailable. Try again shortly.';
        return;
      }
      track = daily.track;
      level = daily.level;
      syncChart();
      $('[data-daily-date]').textContent = (r?.day || new Date().toISOString().slice(0, 10)) + ' · UTC';
      $('[data-daily-title]').textContent = track.title + ' / ' + level.name;
      $('[data-leaders]').innerHTML =
        (r?.leaderboard || [])
          .map((p, i) => `<li><span>${i + 1}</span><span>${esc(p.username)}</span><b>${number(p.score)}</b></li>`)
          .join('') || '<li>No completed scores yet.</li>';
      const loaded = await prepare();
      if (disposed || phase !== 'daily') return;
      $('[data-act=daily-play]').disabled = !loaded || !r;
      $('[data-act=daily-play]').textContent = 'Play today’s bloom';
      $('[data-daily-status]').textContent =
        r && loaded
          ? 'Complete the song to enter today’s rankings.'
          : 'Rankings are temporarily unavailable. Free practice is still available.';
    }
    async function openOnline() {
      audio.stop();
      show('online');
      $('[data-act=recover]').hidden = !saved.get(pendingKey(user()));
      await settle();
      if (disposed || phase !== 'online') return;
      $('[data-service]').textContent = 'Checking the battle room…';
      const r = await info();
      if (disposed || phase !== 'online') return;
      if (!r) {
        $('[data-service]').textContent = 'Battles are temporarily unavailable. Your practice songs are ready.';
        return;
      }
      if (!ready && !(await prepare())) {
        $('[data-service]').textContent = 'This song could not load. Go back to songs and retry the download.';
        return;
      }
      if (disposed || phase !== 'online') return;
      duels?.destroy();
      const room = 'beat-' + chartFor(track.id, level.id).id;
      duels = duelPanel({
        game: 'beat',
        roomGame: room,
        bet,
        unit: 'points',
        label: 'play',
        canStart: () =>
          phase === 'online' && ready && !starting && !active && !saving && !saved.get(pendingKey(user())),
        onStart: (run) => begin('duel', run),
        onAbandon: (run) => {
          const chart = parseRoom(run.duel.game),
            g = beatRun(chart.track.id, chart.level.id);
          g.finish('quit');
          const name = user();
          saved.set(pendingKey(name), { kind: 'duel', id: run.duel.id, run: g.run(), liveUntil: 0 });
          settle(run, name);
        },
      });
      $('[data-duels]').replaceChildren(duels.el);
      duels.show(true);
      $('[data-act=recover]').hidden = !saved.get(pendingKey(user()));
      $('[data-service]').textContent = saved.get(pendingKey(user()))
        ? 'A previous result is waiting to save. Reconnect and retry before posting another battle.'
        : 'Chart v' + VERSION + ' · verified scores · custom stakes';
    }
    function persist(live = false) {
      if (!active || !owner) return;
      saved.set(pendingKey(owner), {
        kind: active.kind,
        id: active.id,
        run: game.run(),
        tabId,
        liveUntil: live ? Date.now() + 25000 : 0,
      });
      lastPersist = performance.now();
    }
    async function begin(kind = 'practice', duel = null) {
      if (starting || disposed || !ready || !['title', 'daily', 'online', 'over'].includes(phase)) return;
      unlockAudio();
      starting = true;
      previewing = false;
      audio.stop();
      clearPhysical();
      ranked = kind !== 'practice';
      wasRanked = ranked;
      owner = user();
      if (kind === 'daily' && !needAccount()) {
        starting = false;
        ranked = false;
        return;
      }
      if (saved.get(pendingKey(owner))) {
        await settle();
        if (saved.get(pendingKey(owner)) && kind !== 'practice') {
          starting = false;
          ranked = false;
          $('[data-' + (kind === 'daily' ? 'daily-status' : 'service') + ']').textContent =
            'A previous run still needs to save. Reconnect before starting another ranked run.';
          return;
        }
      }
      game = beatRun(track.id, level.id);
      active = null;
      lastResult = null;
      if (duel) {
        active = { kind: 'duel', id: duel.duel.id, ticket: duel.ticket, duel: duel.duel };
      } else if (store.signedIn && MODE === 'server' && !saved.get(pendingKey(owner))) {
        const id = crypto.randomUUID(),
          r = await engine.beatBegin(game.chart.id, kind, id);
        if (r?.ok) active = { kind: 'solo', id };
        else if (kind === 'daily') {
          starting = false;
          ranked = false;
          $('[data-daily-status]').textContent =
            r?.error === 'daily_changed'
              ? 'A new day began. Reopen Daily bloom for the new chart.'
              : errorText(r, 'Could not start a ranked run. Try again.');
          return;
        }
      }
      if (disposed) {
        if (active) {
          game.finish('quit');
          persist();
          settle(duel, owner);
        }
        starting = false;
        return;
      }
      if (owner !== user()) {
        game.finish('interrupted');
        persist();
        starting = false;
        active = null;
        ranked = false;
        return;
      }
      renderer.reset();
      pausedAt = 0;
      persist(true);
      show('count');
      try {
        await audio.start(track);
        if (disposed || phase !== 'count') {
          audio.stop();
          return;
        }
        canvas.focus({ preventScroll: true });
      } catch (e) {
        finish('interrupted', 'Audio could not start. Tap Play again after checking your audio output.');
      } finally {
        starting = false;
      }
    }
    async function settle(ticket = null, name = user()) {
      const key = pendingKey(name),
        pending = saved.get(key);
      if (
        !pending ||
        saving ||
        !store.signedIn ||
        name !== user() ||
        (pending.liveUntil > Date.now() && pending.tabId !== tabId)
      )
        return false;
      saving = true;
      let ok = false,
        retired = false,
        message = '';
      try {
        if (pending.kind === 'duel' && ticket && duels) {
          const d = await duels.finish(ticket, pending.run);
          if (d) {
            ok = true;
            const o = duelOutcome(d, 'points');
            message = o.title + ' · ' + o.line;
          }
        } else {
          const r = await (pending.kind === 'duel' ? engine.beatFinish : engine.beatSolo)(pending.id, pending.run);
          if (r?.ok) {
            ok = true;
            if (pending.kind === 'duel') {
              store.sync(r);
              const o = duelOutcome(r.duel, 'points');
              message = o.title + ' · ' + o.line;
            } else
              message = r.result?.complete
                ? 'Score verified and saved to your account.'
                : 'Run ended · current score saved.';
          } else if (r?.error === 'run_missing' && pending.kind === 'solo') {
            // Solo tickets are pruned after seven days; they hold no chip stake.
            // Retaining a deleted ticket would prevent every future ranked start.
            retired = true;
            if (saved.get(key)?.id === pending.id) saved.remove(key);
            message = 'This saved solo run has expired. Your local result is kept; you can start a new run.';
          } else if (['bad_run', 'chart_changed'].includes(r?.error)) {
            message = 'This run could not be verified. Your local practice result is kept.';
          }
        }
        if (ok) {
          if (saved.get(key)?.id === pending.id) saved.remove(key);
          if (pending.kind === 'duel') await store.refresh();
          if (!disposed) await info();
        }
        if (!disposed && name === user()) {
          $('[data-result-status]').textContent = message || 'Result saved on this device. Reconnect to submit it.';
          $('[data-act=retry]').hidden = ok || retired;
          if (ok && phase === 'online') $('[data-service]').textContent = 'Ready for your next battle.';
        }
      } finally {
        saving = false;
      }
      return ok;
    }
    function events(now) {
      for (const e of game.state.events) {
        renderer.event(e, now);
        if (e.kind === 'hit') audio.hit(e.lane, e.grade, e.hold);
        else if (e.kind === 'release') audio.release(e.lane);
        else if (e.kind === 'combo') audio.cue('combo', { volume: 0.22 });
        else if (e.kind === 'miss' || e.kind === 'stray') audio.cue('miss', { volume: 0.055 });
      }
      game.state.events.length = 0;
    }
    function input(type, lane, e) {
      if (phase === 'resume') return;
      if (phase !== 'play') return;
      const ms = Math.round(clamp(audio.inputTime(e, prefs.input), game.state.ms, game.chart.duration));
      game.input(type, lane, ms);
      events(performance.now());
      if (game.state.end) finish('complete');
    }
    function down(lane, key, e) {
      if (!playable.includes(phase)) return;
      if (sources[lane].has(key)) return;
      const empty = !sources[lane].size;
      sources[lane].add(key);
      if (empty) input(0, lane, e);
    }
    function up(lane, key, e) {
      if (!sources[lane].delete(key)) return;
      if (!sources[lane].size) input(1, lane, e);
    }
    function pause() {
      if (!playable.includes(phase)) return;
      if (ranked) {
        finish('interrupted');
        return;
      }
      pausedAt = clamp(audio.pause(), 0, game.chart.duration);
      game.advance(Math.round(clamp(pausedAt - prefs.input, game.state.ms, game.chart.duration)));
      events(performance.now());
      if (game.state.end) {
        finish('complete');
        return;
      }
      for (let lane = 0; lane < 2; lane++)
        if (game.state.down[lane] && !game.state.holding[lane]) game.input(1, lane, Math.round(game.state.ms));
      clearPhysical();
      show('pause');
      persist(true);
    }
    async function resume() {
      if (phase !== 'pause' || starting) return;
      starting = true;
      clearPhysical();
      resumeAt = pausedAt;
      show('resume');
      try {
        await audio.start(track, { from: resumeAt, count: 3 });
        if (disposed || phase !== 'resume') {
          audio.stop();
          return;
        }
        canvas.focus({ preventScroll: true });
      } catch {
        finish('interrupted');
      } finally {
        starting = false;
      }
    }
    function interrupt() {
      if (playable.includes(phase)) pause();
      else if (previewing) {
        audio.stop();
        previewing = false;
        $('[data-act=preview]').textContent = 'Preview';
      }
      if (calibration) {
        audio.stop();
        calibration = null;
        $('.bb-calibration').hidden = true;
        $('[data-tune-status]').textContent = 'Calibration stopped. Start again when your audio output is ready.';
      }
    }
    function finish(reason = 'quit', message = '') {
      if (!playable.includes(phase) && phase !== 'pause') return;
      if (!game.state.end) {
        const ms = audio.running
          ? Math.round(clamp(audio.time() - prefs.input, game.state.ms, game.chart.duration))
          : Math.round(game.state.ms);
        game.advance(ms);
        if (!game.state.end) game.finish(reason);
      }
      audio.stop();
      clearPhysical();
      persist();
      lastResult = replayBeat(game.run());
      const result = lastResult || { score: game.state.score, accuracy: game.state.accuracy * 100, ...game.state };
      const key = game.chart.id,
        old = progress[key] || {},
        record = result.complete && result.score > (old.score || 0);
      if (result.complete) {
        progress[key] = {
          score: Math.max(old.score || 0, result.score),
          plays: (Number(old.plays) || 0) + 1,
          maxCombo: Math.max(old.maxCombo || 0, result.bestCombo),
          fullCombo: !!(old.fullCombo || result.fullCombo),
          allPerfect: !!(old.allPerfect || result.allPerfect),
        };
        saved.set('cc:beat:progress:' + owner, progress);
      }
      show('over');
      $('[data-result-title]').textContent = result.complete
        ? record
          ? 'A new personal best'
          : 'You made it bloom'
        : reason === 'interrupted'
          ? 'Run interrupted'
          : 'Your session';
      $('[data-total]').textContent = number(result.score);
      $('[data-result-track]').textContent = track.title + ' / ' + level.name;
      for (const node of $$('[data-stat]'))
        node.textContent =
          node.dataset.stat === 'accuracy' ? result.accuracy.toFixed(2) + '%' : number(result[node.dataset.stat]);
      $('[data-award]').hidden = !result.fullCombo;
      $('[data-award]').textContent = result.allPerfect ? '◆ ALL PERFECT' : '✦ FULL COMBO';
      const bins = Array(15).fill(0);
      for (const err of game.state.errors) bins[clamp(Math.floor((err + 150) / 20), 0, 14)]++;
      const max = Math.max(1, ...bins);
      $('.bb-timing').innerHTML = bins.map((n) => `<i style="height:${Math.max(4, (n / max) * 100)}%"></i>`).join('');
      $('[data-timing-summary]').textContent =
        `${result.early} early · ${result.late} late · ${result.stray} extra taps. ` +
        (result.offset ? `Median timing: ${result.offset > 0 ? '+' : ''}${result.offset} ms.` : 'Right on the beat.');
      $('[data-result-status]').textContent =
        message ||
        (active
          ? 'Verifying your performance…'
          : result.complete
            ? 'Saved on this device.'
            : 'You can start fresh whenever you’re ready.');
      $('[data-act=retry]').hidden = true;
      $('[data-act=again]').textContent = wasRanked
        ? 'Back to ' + (active?.kind === 'duel' ? 'battles' : 'daily bloom')
        : 'Play again';
      audio.cue(record ? 'record' : 'result', { volume: 0.32 });
      if (active) {
        const a = active;
        active = null;
        settle(a.kind === 'duel' ? a : null, owner);
      }
      ranked = false;
      records();
    }
    function calibrationTap(e) {
      if (!calibration) return;
      const t = calibration.time(e.timeStamp),
        beat = Math.round(t / 500);
      if (beat < 2 || beat > 11 || calibrationBeats.has(beat)) return;
      const error = t - beat * 500;
      if (Math.abs(error) > 220) return;
      calibrationBeats.add(beat);
      calibrationErrors.push(error);
      $('.bb-calibration').textContent = '✓ ' + calibrationErrors.length + ' taps captured · keep the beat';
    }
    async function calibrate() {
      unlockAudio();
      if (!ready && !(await prepare())) return;
      if (disposed || phase !== 'settings') return;
      if (!soundOn()) {
        setSound(true);
        buttons();
      }
      calibrationErrors = [];
      calibrationBeats.clear();
      try {
        calibration = await audio.calibrate();
      } catch (e) {
        $('[data-tune-status]').textContent = e.message;
        return;
      }
      if (disposed || phase !== 'settings') {
        audio.stop();
        calibration = null;
        return;
      }
      $('.bb-calibration').hidden = false;
      $('.bb-calibration').textContent = 'Listen to two clicks, then tap here on every click';
      $('[data-tune-status]').textContent = '12 clicks · keep tapping in time';
    }
    function calibrateEnd() {
      calibration = null;
      $('.bb-calibration').hidden = true;
      const values = calibrationErrors.slice().sort((a, b) => a - b);
      if (values.length < 6) {
        $('[data-tune-status]').textContent = 'Not enough taps. Try again and tap along with at least six clicks.';
        return;
      }
      const median = values[Math.floor(values.length / 2)],
        spread = values[Math.floor(values.length * 0.8)] - values[Math.floor(values.length * 0.2)];
      if (spread > 80) {
        $('[data-tune-status]').textContent =
          'Those taps varied a lot. Try again with a steady beat; your offset is unchanged.';
        return;
      }
      prefs.input = clamp(Math.round(median / 5) * 5, -200, 200);
      writePrefs();
      $('[data-tune-status]').textContent = 'Input offset set to ' + prefs.input + ' ms. Play Chill to check the feel.';
    }
    let previousUI = '';
    function frame(now) {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      audio.update();
      if (previewing && !audio.running) {
        previewing = false;
        $('[data-act=preview]').textContent = 'Preview';
      }
      if (calibration && calibration.time(now) > 6200) calibrateEnd();
      let ms = game.state.ms;
      if (playable.includes(phase) && audio.running) {
        const raw = audio.time(),
          judge = Math.round(raw - prefs.input);
        if (phase === 'count' && raw >= 0) {
          show('play');
          clearPhysical();
        } else if (phase === 'resume' && raw >= resumeAt) {
          show('play');
          for (let lane = 0; lane < 2; lane++) {
            if (game.state.down[lane] && !sources[lane].size) game.input(1, lane, Math.round(game.state.ms));
            else if (!game.state.down[lane] && sources[lane].size) game.input(0, lane, Math.round(game.state.ms));
            if (game.state.holding[lane]) audio.hit(lane, 'great', true);
          }
        }
        if (phase === 'play') {
          game.advance(Math.max(game.state.ms, judge));
          events(now);
          if (game.state.end) {
            finish('complete');
            return;
          }
        }
        ms = raw + prefs.visual;
        if (phase === 'count' || phase === 'resume') {
          const until = (phase === 'resume' ? resumeAt : 0) - raw;
          const count = Math.max(1, Math.ceil(until / game.chart.beatMs));
          const cueContent =
            count +
            '<small>' +
            (phase === 'resume'
              ? game.state.holding.some(Boolean)
                ? 'Re-hold your glowing side'
                : 'Back to the beat'
              : 'Left ○ · Right ◇') +
            '</small>';
          if (cueContent !== shownCue) {
            shownCue = cueContent;
            $('.bb-cue').innerHTML = cueContent;
            cueAnimation?.cancel();
            if (!prefs.motion && !reducedMotion())
              cueAnimation = $('.bb-cue').animate(
                [
                  { transform: 'scale(1.08)', opacity: 0.6 },
                  { transform: 'scale(1)', opacity: 1 },
                ],
                { duration: 190, easing: 'ease-out' },
              );
          }
        }
        if (active && now - lastPersist > 10000) persist(true);
      }
      if (phase === 'pause' && active && now - lastPersist > 10000) persist(true);
      if (now - lastUI > 65) {
        lastUI = now;
        const s = game.state,
          key = [s.score, s.combo, Math.round(s.ms / 1000), s.accuracy].join('/');
        if (key !== previousUI) {
          previousUI = key;
          $('[data-score]').textContent = number(s.score);
          $('[data-combo]').textContent = s.combo;
          $('[data-accuracy]').textContent = (s.accuracy * 100).toFixed(2) + '% accuracy';
          $('[data-time]').textContent = Math.ceil((game.chart.duration - s.ms) / 1000) + 's left';
          $('.bb-progress i').style.transform = `scaleX(${s.ms / game.chart.duration})`;
        }
      }
      // Menus are painted at 20 Hz; active play always follows requestAnimationFrame.
      if (!playable.includes(phase) && now - lastFrame < 50) return;
      lastFrame = now;
      renderer.draw(
        game.state,
        playable.includes(phase) || phase === 'pause' ? game.chart : chartFor(track.id, level.id),
        ms,
        now,
        {
          playing: playable.includes(phase),
          paused: phase === 'pause',
          keys: prefs.keys.map(label),
          motion: prefs.motion || reducedMotion(),
          style: prefs.style,
          accents: audio.metadata?.accents || [],
        },
      );
    }
    listen(field, 'pointerdown', (e) => {
      if (!playable.includes(phase) || e.button > 0) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect(),
        lane = e.clientX - rect.left < rect.width / 2 ? 0 : 1;
      pointerLanes.set(e.pointerId, lane);
      canvas.setPointerCapture(e.pointerId);
      down(lane, 'p' + e.pointerId, e);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      listen(field, type, (e) => {
        if (!pointerLanes.has(e.pointerId)) return;
        const lane = pointerLanes.get(e.pointerId);
        pointerLanes.delete(e.pointerId);
        up(lane, 'p' + e.pointerId, e);
      });
    listen(field, 'contextmenu', (e) => e.preventDefault());
    listen(field, 'dblclick', (e) => e.preventDefault());
    listen(window, 'keydown', (e) => {
      if (remap !== null) {
        e.preventDefault();
        if (e.code === 'Escape') {
          remap = null;
          settingsUI();
          return;
        }
        if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(e.code) || e.code === 'KeyF' || e.code === prefs.keys[1 - remap]) {
          $('[data-tune-status]').textContent = 'Choose a different letter, number or Space. F is fullscreen.';
          return;
        }
        prefs.keys[remap] = e.code;
        remap = null;
        writePrefs();
        return;
      }
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.code === 'Escape') {
        if (playable.includes(phase)) {
          e.preventDefault();
          pause();
        } else if (phase === 'pause') resume();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey) {
        $('[data-act=full]').click();
        return;
      }
      const lane = e.code === 'ArrowLeft' ? 0 : e.code === 'ArrowRight' ? 1 : prefs.keys.indexOf(e.code);
      if (lane < 0 || !playable.includes(phase) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) down(lane, 'k' + e.code, e);
    });
    listen(window, 'keyup', (e) => {
      const lane = e.code === 'ArrowLeft' ? 0 : e.code === 'ArrowRight' ? 1 : prefs.keys.indexOf(e.code);
      if (lane >= 0) {
        if (playable.includes(phase)) e.preventDefault();
        up(lane, 'k' + e.code, e);
      }
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) interrupt();
      else if (!active) settle();
    });
    listen(window, 'blur', () => interrupt());
    if (navigator.mediaDevices?.addEventListener) listen(navigator.mediaDevices, 'devicechange', () => interrupt());
    listen(window, 'pagehide', () => {
      if (playable.includes(phase) || phase === 'pause') {
        game.advance(Math.max(game.state.ms, Math.round(audio.time() - prefs.input)));
        game.finish('interrupted');
        persist();
      }
    });
    listen(window, 'online', () => settle());
    let landscape = innerWidth > innerHeight;
    listen(window, 'resize', () => {
      renderer.resize();
      const next = innerWidth > innerHeight;
      if (next !== landscape && playable.includes(phase) && !ranked) pause();
      landscape = next;
    });
    listen(document, 'fullscreenchange', () => {
      renderer.resize();
      buttons();
    });
    listen($('.bb-calibration'), 'pointerdown', (e) => {
      e.preventDefault();
      calibrationTap(e);
    });
    listen($('.bb-calibration'), 'keydown', (e) => {
      if (['Space', 'Enter'].includes(e.code) && !e.repeat) {
        e.preventDefault();
        calibrationTap(e);
      }
    });
    listen(root, 'input', (e) => {
      const key = e.target.dataset.setting;
      if (!key) return;
      if (key === 'motion') prefs.motion = e.target.checked;
      else if (key === 'style') {
        if (unlocked(e.target.value)) prefs.style = e.target.value;
      } else prefs[key] = clamp(Number(e.target.value) || 0, -200, 200);
      writePrefs();
    });
    listen(root, 'click', async (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled || ((starting || duels?.busy) && !['sound', 'music'].includes(b.dataset.act))) return;
      if (b.dataset.track) {
        track = TRACKS.find((t) => t.id === b.dataset.track);
        game = beatRun(track.id, level.id);
        syncChart();
        prepare();
        return;
      }
      if (b.dataset.level) {
        level = LEVELS.find((l) => l.id === b.dataset.level);
        game = beatRun(track.id, level.id);
        syncChart();
        return;
      }
      if (b.dataset.remap !== undefined) {
        remap = Number(b.dataset.remap);
        b.textContent = 'Press a new key…';
        return;
      }
      const act = b.dataset.act;
      if (act === 'sound') {
        unlockAudio();
        setSound(!soundOn());
        buttons();
        audio.sync();
      } else if (act === 'music') {
        unlockAudio();
        setMusic(!musicOn());
        buttons();
        audio.sync();
      } else if (act === 'play') begin();
      else if (act === 'daily-play') begin('daily');
      else if (act === 'reload') prepare();
      else if (act === 'preview') {
        unlockAudio();
        if (previewing) {
          audio.stop();
          previewing = false;
        } else {
          try {
            await audio.start(track, {
              from: (track.sections.find((s) => s[2] === 'drop')[0] * 4 * 60000) / track.bpm,
              count: 0,
              isPreview: true,
            });
            previewing = true;
          } catch (err) {
            $('[data-load]').textContent = err.message;
          }
        }
        b.textContent = previewing ? '■ Stop' : 'Preview';
      } else if (act === 'daily') openDaily();
      else if (act === 'online') openOnline();
      else if (act === 'help') {
        audio.stop();
        show('help');
      } else if (act === 'settings') {
        if (playable.includes(phase)) return;
        audio.stop();
        settingsUI();
        show('settings');
      } else if (act === 'menu') {
        audio.stop();
        calibration = null;
        remap = null;
        $('.bb-calibration').hidden = true;
        previewing = false;
        $('[data-act=preview]').textContent = 'Preview';
        show('title');
        syncChart();
      } else if (act === 'pause') pause();
      else if (act === 'resume') resume();
      else if (act === 'quit') finish('quit');
      else if (act === 'again') {
        if (wasRanked) {
          if ($('[data-act=again]').textContent.includes('battles')) openOnline();
          else openDaily();
        } else begin();
      } else if (act === 'retry') settle();
      else if (act === 'calibrate') calibrate();
      else if (act === 'reset') {
        prefs = { ...defaults, keys: [...defaults.keys], style: prefs.style, motion: prefs.motion };
        writePrefs();
      } else if (act === 'full') {
        try {
          if (document.fullscreenElement === root) {
            await document.exitFullscreen();
            fullscreenOwned = false;
          } else {
            await root.requestFullscreen();
            fullscreenOwned = true;
          }
        } catch {
          $('[data-load]').textContent = 'Fullscreen is unavailable in this browser. The game already fills the page.';
        }
      }
    });
    const off = engine.on((type) => {
      if (type === 'signedin' || type === 'signedout') {
        if (playable.includes(phase) || phase === 'pause') finish('interrupted');
        progress = readProgress();
        records();
        if (type === 'signedin') {
          settle();
          info();
        }
      }
    });
    const resizeObserver = new ResizeObserver(() => renderer.resize());
    resizeObserver.observe(canvas);
    buttons();
    settingsUI();
    syncChart();
    show('title');
    prepare();
    info();
    settle();
    raf = requestAnimationFrame(frame);
    return () => {
      if (disposed) return;
      if (playable.includes(phase) || phase === 'pause') {
        game.advance(Math.max(game.state.ms, Math.round(audio.time() - prefs.input)));
        game.finish('interrupted');
        persist();
        if (active) {
          const a = active;
          active = null;
          settle(a.kind === 'duel' ? a : null, owner);
        }
      }
      disposed = true;
      ++bootId;
      cancelAnimationFrame(raf);
      panelAnimation?.cancel();
      cueAnimation?.cancel();
      abort.abort();
      resizeObserver.disconnect();
      off();
      duels?.destroy();
      audio.dispose();
      clearPhysical();
      if (fullscreenOwned && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
      document.documentElement.classList.remove('beat-open');
    };
  },
};
