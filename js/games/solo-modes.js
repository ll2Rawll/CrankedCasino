import { engine, errorText, MODE } from '../engine.js?v=4aaa06f6ea9c';
import { store, on } from '../store.js?v=4aaa06f6ea9c';
import { betInput, toast } from '../ui.js?v=4aaa06f6ea9c';
import { needAccount } from '../account.js?v=4aaa06f6ea9c';
import { esc, fmt, storage } from '../util.js?v=4aaa06f6ea9c';
import { sfx, unlockAudio } from '../sound.js?v=4aaa06f6ea9c';

const memory = new Map();
const read = (key) => storage.get(key, null) ?? memory.get(key);
const write = (key, value) => {
  memory.set(key, value);
  storage.set(key, value);
};
const remove = (key) => {
  memory.delete(key);
  storage.remove(key);
};
const done = (s) => s && !['ready', 'playing'].includes(s.state);
export function blitzReturn(terms, score, bet) {
  let x = 0,
    y = 0;
  if (!(score > 0) || !Number.isFinite(bet) || bet < 0) return 0;
  const cents = BigInt(Math.round(bet * 100));
  for (const next of terms.ladder) {
    if (score <= next.score) {
      const span = BigInt(next.score - x);
      const halfUnits = BigInt(y * 2) * span + BigInt((next.mult - y) * 2) * BigInt(score - x);
      return Number((cents * halfUnits) / (span * 2n)) / 100;
    }
    x = next.score;
    y = next.mult;
  }
  return Number((cents * BigInt(y * 2)) / 2n) / 100;
}

/** Shared solo wager flow. Physics and replay construction stay in each game. */
export function soloModes({ game, title, unit = 'points', host, canStart, onStart, onStop, getRun }) {
  const el = document.createElement('div');
  el.className = 'solo-launchers';
  el.innerHTML =
    '<button type="button" data-solo="blitz"><i aria-hidden="true">ϟ</i><span><b>Blitz</b><small>One run. Build your return.</small></span><em>↗</em></button><button type="button" data-solo="streak"><i aria-hidden="true">♨</i><span><b>Streak</b><small>Three targets. One prize.</small></span><em>↗</em></button>';
  const dialog = document.createElement('dialog');
  dialog.className = 'solo-dialog';
  dialog.setAttribute('aria-label', `${title} solo modes`);
  dialog.innerHTML = `<div class="solo-shell"><header><span>${esc(title)} · SOLO</span><button type="button" data-close aria-label="Close solo modes">×</button></header><div class="solo-body"></div><p class="solo-status" role="status" aria-live="polite"></p></div>`;
  const hud = document.createElement('aside');
  hud.className = 'solo-hud';
  hud.hidden = true;
  hud.innerHTML =
    '<div><small data-hud-mode></small><b data-hud-value></b><span data-hud-goal></span><div class="solo-track"><i></i></div></div><button type="button" data-end>Finish run</button>';
  host.append(dialog, hud);
  const body = dialog.querySelector('.solo-body'),
    status = dialog.querySelector('.solo-status');
  const wager = betInput(`${game}:solo`, { rack: false, defaultValue: 10 });
  const events = new AbortController();
  const listen = (node, type, fn) => node.addEventListener(type, fn, { signal: events.signal });
  let kind = 'blitz',
    offers = null,
    series = null,
    active = null,
    busy = false,
    dead = false,
    owner = null;
  let shown = -1,
    finishing = null,
    request = null,
    requestOwner = null,
    selected = null;
  const tab = crypto.randomUUID();
  const key = (name = store.username) => `cc:solo:${game}:${name}`;
  const requestKey = (name = store.username) => `cc:solo-entry:${game}:${name}`;
  const message = (s = '') => {
    if (!dead) status.textContent = s;
  };
  const failure = (r) =>
    ({
      offer_expired: 'This offer expired. Refresh targets before betting.',
      solo_active: 'You already have an entry in this game. Reopen this panel to continue it.',
      solo_missing: 'This entry is unavailable for the signed-in account.',
      bad_round: 'This round changed in another tab. Reopen the mode to refresh it.',
      bad_run:
        'The server could not verify this replay. Your chips have not been settled. Retry saving or end the interrupted entry.',
    })[r?.error] || errorText(r);
  function lock(value) {
    busy = value;
    dialog.querySelectorAll('button:not([data-close])').forEach((b) => (b.disabled = value));
    wager.disable(value);
  }
  function close() {
    dialog.close();
  }
  function display() {
    if (!dead && !dialog.open) dialog.showModal();
  }
  function targets(terms, amount, scores = []) {
    if (kind === 'blitz')
      return `<div class="solo-ladder">${terms.ladder.map((t, i) => `<div><small>${['BUILD', 'BREAK EVEN', 'DOUBLE', 'MAX RETURN'][i]}</small><b>${t.score}<span> ${unit}</span></b><strong>${t.mult}×</strong><em>${fmt(blitzReturn(terms, t.score, amount))} chips</em></div>`).join('')}</div>`;
    return `<ol class="solo-steps">${terms.targets
      .map((target, i) => {
        const score = scores.find((r) => r.number === i + 1)?.score;
        const result = score == null ? '' : score >= target ? 'pass' : 'miss';
        return `<li class="${result}"><i>${result === 'pass' ? '✓' : result === 'miss' ? '×' : i + 1}</i><div><small>ROUND ${i + 1}</small><b>${target} <span>${unit}</span></b>${score == null ? '' : `<em>You scored ${score}</em>`}</div></li>`;
      })
      .join('')}</ol>`;
  }
  function renderOffer() {
    if (!offers || !offers[kind]) return;
    selected = offers[kind];
    const terms = selected.terms,
      amount = wager.value;
    dialog.dataset.mode = kind;
    body.innerHTML = `<div class="solo-switch"><button data-kind="blitz" aria-pressed="${kind === 'blitz'}">ϟ Blitz</button><button data-kind="streak" aria-pressed="${kind === 'streak'}">♨ Streak</button></div><p class="solo-eyebrow">${kind === 'blitz' ? 'EVERY POINT BUILDS YOUR RETURN' : 'THREE ROUNDS. KEEP THE STREAK ALIVE.'}</p><h2>${kind === 'blitz' ? 'Make it count.' : 'Go three for three.'}</h2><p class="solo-copy">${kind === 'blitz' ? 'One solo run. Earn chips with every point, up to 3× your bet.' : 'Meet all three score targets to win 3× your bet. Miss any target and the entry is lost.'}</p><div data-targets>${targets(terms, amount)}</div><div data-wager></div><div class="solo-prize"><span>Maximum total return<strong data-return>${fmt(amount * terms.maxMult)} chips</strong></span><b>3×</b></div><button class="solo-primary" data-enter>Bet ${fmt(amount)} · ${kind === 'blitz' ? 'Start Blitz' : 'Start Streak'}</button><details class="solo-rules"><summary>Targets, payouts &amp; connection rules</summary><p>Targets and payouts lock when you enter. Total return includes your stake; profit is the return minus your bet. Chips have no cash value.</p><p>${kind === 'blitz' ? 'Return increases linearly between the shown score milestones, starting at zero. It is rounded down to cents and capped at 3×. Dying keeps the return you earned. Finish run can submit your current score at any time.' : 'One bet covers all three rounds. There is no partial cash-out. You can leave between rounds and resume on any device; there is no expiry between rounds.'}</p><p>Reference score: ${terms.reference}. It is the higher of this game’s starting reference and the 75th percentile of your last 20 positive, verified Blitz/Streak round scores (${terms.samples} available). New offers refresh after 10 minutes; accepted entries never change.</p><p>Leaving an active run submits the score reached so far. Replays are kept on this device if the connection fails and can be retried for 24 hours. A run interrupted before a replay is saved can be ended for zero. An entry with no round started can be refunded. These are Cranked’s disclosed chip rules.</p></details>`;
    body.querySelector('[data-wager]').append(wager.el);
    lock(busy);
  }
  function renderSeries() {
    if (!series) return;
    kind = series.kind;
    dialog.dataset.mode = kind;
    const s = series,
      finished = done(s),
      success = s.state === 'won' || (s.state === 'paid' && s.payout >= s.bet);
    let heading = finished
      ? s.state === 'won'
        ? 'Streak complete.'
        : s.state === 'lost'
          ? 'Streak ended.'
          : s.state === 'cancelled'
            ? 'Entry closed.'
            : 'Blitz complete.'
      : s.state === 'playing'
        ? 'Run in progress.'
        : s.round
          ? 'Keep it going.'
          : 'Your entry is ready.';
    body.innerHTML = `<p class="solo-eyebrow">${esc(title)} · ${kind.toUpperCase()}</p><h2>${heading}</h2>${targets(s.terms, s.bet, s.rounds)}<div class="solo-prize ${success ? 'is-win' : ''}"><span>${finished ? 'Total returned' : 'Complete the entry to win'}<strong>${fmt(finished ? s.payout : s.bet * s.terms.maxMult)} chips</strong><small>${finished ? `Net ${s.payout - s.bet >= 0 ? '+' : ''}${fmt(s.payout - s.bet)} · Bet ${fmt(s.bet)}` : `Bet ${fmt(s.bet)} already placed`}</small></span><b>${finished ? (success ? '✓' : '—') : `${s.round}/${s.terms.rounds}`}</b></div>${finished ? '<button class="solo-primary" data-new>Back to offers</button>' : s.state === 'ready' ? `<p class="solo-copy">${s.round ? 'Round passed. Your targets and prize are locked. Continue now, or close this panel and come back later.' : 'No round has started yet. Continue when ready.'}</p><button class="solo-primary" data-next>Start round ${s.round + 1} · ${s.terms.targets[s.round] ?? 'Build your return'}${kind === 'streak' ? ' ' + unit : ''}</button><button class="solo-text" data-cancel-entry>${s.round ? 'Give up streak · lose entry' : 'Cancel entry · refund bet'}</button>` : '<p class="solo-copy">Finish in the tab where you started. If the run was interrupted, submit its saved replay from this device or end the entry below.</p><button class="solo-primary" data-retry>Retry saved result</button><button class="solo-text" data-cancel-entry>End interrupted entry · forfeit bet</button>'}`;
    lock(busy);
  }
  function absorb(r) {
    if (!r?.ok) {
      message(failure(r));
      return false;
    }
    series = r.series;
    store.sync(r);
    return true;
  }
  async function open(next = kind) {
    if (active || busy || dead || !canStart()) return;
    if (MODE !== 'server') return toast('Blitz and Streak need the online casino server.');
    if (!needAccount()) return;
    kind = next;
    display();
    body.innerHTML = '<h2>Finding your targets…</h2>';
    message();
    lock(true);
    const name = store.username;
    const r = await engine.soloLobby(game);
    if (dead || name !== store.username) return;
    lock(false);
    if (!r?.ok) {
      message(failure(r));
      body.innerHTML = '<h2>Couldn’t load modes.</h2><button class="solo-primary" data-refresh>Try again</button>';
      return;
    }
    offers = r.offers;
    series = r.active;
    // An entry request may have succeeded even if its response was lost.
    const admission = read(requestKey());
    if (admission) {
      const found = await engine.soloGet(admission.id);
      if (dead || name !== store.username) return;
      if (found?.ok) {
        absorb(found);
        remove(requestKey());
        request = null;
      } else if (found?.error === 'solo_missing') {
        request = admission;
        requestOwner = name;
        wager.value = admission.amount;
        kind = Object.keys(offers).find((k) => offers[k].id === admission.offer) || kind;
      } else {
        message(failure(found));
        return;
      }
    }
    if (series) renderSeries();
    else renderOffer();
    const pending = read(key());
    if (pending && (!pending.liveUntil || pending.liveUntil < Date.now()) && (!series || series.id === pending.id))
      await submit(pending);
  }
  async function enter() {
    if (busy || !selected || !canStart()) return;
    if (Date.now() >= selected.expires) {
      message('Offer expired. Reloading the current targets…');
      offers = null;
      await open(kind);
      return;
    }
    if (!needAccount()) return;
    const amount = wager.value;
    if (!(amount >= 0.01) || !store.canAfford(amount)) {
      wager.error();
      message('Enter a bet you can afford.');
      return;
    }
    const name = store.username;
    if (!request || requestOwner !== name) request = { id: crypto.randomUUID(), offer: selected.id, amount };
    requestOwner = name;
    write(requestKey(name), request);
    lock(true);
    message('Locking your targets and bet…');
    const r = await engine.soloEnter(request.offer, request.amount, request.id, game === 'chaos' ? 3 : undefined);
    if (dead || name !== store.username) return;
    lock(false);
    if (!absorb(r)) {
      if (!['network', 'server'].includes(r?.error)) {
        remove(requestKey(name));
        request = null;
      } else {
        wager.value = request.amount;
        wager.disable(true);
        body.querySelectorAll('[data-kind]').forEach((b) => (b.disabled = true));
        body.querySelector('[data-enter]').textContent = `Retry entry · ${fmt(request.amount)} chips`;
      }
      return;
    }
    remove(requestKey(name));
    request = null;
    renderSeries();
    if (series.state === 'ready' && series.round === 0) await nextRound();
  }
  async function nextRound() {
    if (busy || !series || series.state !== 'ready' || !canStart()) return;
    lock(true);
    message('Preparing your run…');
    const name = store.username;
    const round = series.round + 1;
    const r = await engine.soloNext(series.id, round, game === 'chaos' ? 3 : undefined);
    if (dead || name !== store.username) return;
    lock(false);
    if (!absorb(r)) return;
    if (series.state !== 'playing' || series.round !== round) {
      renderSeries();
      return;
    }
    active = { id: series.id, round, name };
    owner = name;
    shown = -1;
    close();
    hud.hidden = false;
    host.classList.add('solo-playing');
    unlockAudio();
    try {
      onStart(series.seed, series.terms.physics);
      checkpoint();
      update(0);
    } catch (error) {
      console.error('Solo run could not start', error);
      active = null;
      hud.hidden = true;
      host.classList.remove('solo-playing');
      display();
      renderSeries();
      message('The game could not start. End the interrupted entry, then reload the game.');
    }
  }
  function checkpoint() {
    if (!active) return;
    write(key(active.name), { ...active, run: structuredClone(getRun()), tab, liveUntil: Date.now() + 30000 });
  }
  function update(score) {
    if (!active || score === shown) return;
    shown = score;
    const t = series.terms;
    const target = kind === 'blitz' ? t.ladder.at(-1).score : t.targets[active.round - 1];
    hud.querySelector('[data-hud-mode]').textContent =
      kind === 'blitz' ? 'BLITZ · LIVE RETURN' : `STREAK · ROUND ${active.round}/${t.rounds}`;
    hud.querySelector('[data-hud-value]').textContent =
      kind === 'blitz' ? `${fmt(blitzReturn(t, score, series.bet))} chips` : `${score} / ${target} ${unit}`;
    hud.querySelector('[data-hud-goal]').textContent =
      kind === 'blitz'
        ? `${score} ${unit} · ${target} for max 3×`
        : score >= target
          ? 'Target reached · finish to bank this round'
          : `Complete all ${t.rounds} rounds for ${fmt(series.bet * t.maxMult)} chips`;
    hud.querySelector('.solo-track i').style.transform = `scaleX(${Math.min(1, score / target)})`;
    hud.querySelector('[data-end]').textContent = kind === 'streak' && score >= target ? 'Bank round' : 'Finish run';
  }
  async function submit(saved, silent = false) {
    if (finishing || !saved || saved.name !== store.username || !store.signedIn) return;
    if (saved.liveUntil > Date.now() && saved.tab !== tab) {
      message('This run is still open in another tab. Finish there first.');
      return;
    }
    lock(true);
    message('Verifying your run…');
    finishing = engine.soloFinish(game, saved.id, saved.round, saved.run);
    const r = await finishing;
    finishing = null;
    if (saved.name !== store.username) return;
    if (r?.ok) {
      const latest = read(key(saved.name));
      if (latest?.id === saved.id && latest.round === saved.round) remove(key(saved.name));
      absorb(r);
      if (done(series)) await store.refresh();
      if (!dead && !silent) {
        display();
        renderSeries();
        message('Score verified. Chips and progress saved.');
        if (series.state === 'won' || series.state === 'ready' || series.payout > series.bet) sfx.win?.(2);
      }
    } else if (!dead && !silent) {
      display();
      renderSeries();
      message(`${failure(r)} Your replay is saved on this device.`);
    }
    lock(false);
    return r;
  }
  function finish(run, silent = false) {
    if (!active) return finishing;
    const saved = { ...active, run, tab, liveUntil: 0 };
    write(key(active.name), saved);
    active = null;
    hud.hidden = true;
    host.classList.remove('solo-playing');
    return submit(saved, silent);
  }
  function stop() {
    if (active) {
      onStop();
      if (active) finish(getRun());
    }
  }
  async function cancelEntry() {
    if (!series || busy) return;
    const refund = series.round === 0;
    const button = body.querySelector('[data-cancel-entry]');
    if (button.dataset.confirm !== 'yes') {
      button.dataset.confirm = 'yes';
      button.textContent = refund ? 'Confirm refund and close entry' : 'Confirm: end entry and lose remaining stake';
      return;
    }
    lock(true);
    message();
    const name = store.username;
    const r = await engine.soloCancel(series.id);
    if (dead || name !== store.username) return;
    lock(false);
    if (absorb(r)) {
      remove(key(name));
      renderSeries();
      await store.refresh();
    }
  }
  listen(el, 'click', (e) => {
    const b = e.target.closest('[data-solo]');
    unlockAudio();
    if (b) open(b.dataset.solo);
  });
  listen(dialog, 'click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    unlockAudio();
    if (b.hasAttribute('data-close')) close();
    if (b.dataset.kind) {
      kind = b.dataset.kind;
      message();
      renderOffer();
    }
    if (b.hasAttribute('data-enter')) enter();
    if (b.hasAttribute('data-next')) nextRound();
    if (b.hasAttribute('data-new') || b.hasAttribute('data-refresh')) {
      series = null;
      open(kind);
    }
    if (b.hasAttribute('data-retry')) {
      const saved = read(key());
      if (saved) submit(saved);
      else message('No replay is saved on this device. Finish in the original tab, or end the interrupted entry.');
    }
    if (b.hasAttribute('data-cancel-entry')) cancelEntry();
  });
  listen(dialog, 'pointerdown', (e) => e.stopPropagation());
  listen(dialog, 'keydown', (e) => e.stopPropagation());
  listen(dialog, 'cancel', (e) => {
    e.preventDefault();
    close();
  });
  listen(wager.el, 'change', () => {
    if (!selected || series) return;
    body.querySelector('[data-targets]').innerHTML = targets(selected.terms, wager.value);
    body.querySelector('[data-return]').textContent = `${fmt(wager.value * selected.terms.maxMult)} chips`;
    body.querySelector('[data-enter]').textContent =
      `Bet ${fmt(wager.value)} · Start ${kind === 'blitz' ? 'Blitz' : 'Streak'}`;
  });
  listen(hud, 'pointerdown', (e) => e.stopPropagation());
  listen(hud, 'click', (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-end]')) stop();
  });
  listen(window, 'pagehide', () => {
    if (active) {
      checkpoint();
      const saved = read(key(active.name));
      if (saved) write(key(active.name), { ...saved, liveUntil: 0 });
    }
  });
  listen(document, 'visibilitychange', () => {
    if (document.hidden && active) stop();
  });
  listen(window, 'online', () => {
    const saved = read(key());
    if (!active && saved && !busy) submit(saved, !dialog.open);
  });
  let account = store.username;
  const off = on('reset', () => {
    if (account === store.username) return;
    account = store.username;
    lock(false);
    if (owner && owner !== store.username && active) {
      checkpoint();
      active = null;
      onStop();
      hud.hidden = true;
      host.classList.remove('solo-playing');
    }
    if (dialog.open) close();
    series = null;
    offers = null;
    request = null;
  });
  const timer = setInterval(checkpoint, 15000);
  return {
    el,
    open,
    update,
    finish,
    get active() {
      return !!active;
    },
    get busy() {
      return busy || !!active;
    },
    destroy() {
      if (active) finish(getRun(), true);
      dead = true;
      clearInterval(timer);
      events.abort();
      off();
      dialog.close();
      dialog.remove();
      hud.remove();
      el.remove();
    },
  };
}
