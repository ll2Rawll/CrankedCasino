import { replayBeat as legacyReplay } from './rules.js?v=de7aa588939f';
import { chartFor, VERSION } from './charts-v2.js?v=de7aa588939f';
export const MAX_EVENTS = 6000;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const values = [1, 0.7, 0.4];
export function beatRun(track = 'garden', level = 'chill', record = true) {
  const chart = chartFor(track, level),
    windows = chart.level.windows;
  const notes = chart.notes.map((n) => ({
    ...n,
    status: 'waiting',
    grade: '',
    earned: 0,
    error: null,
    released: false,
  }));
  const state = {
    ms: 0,
    score: 0,
    accuracy: 0,
    combo: 0,
    bestCombo: 0,
    perfect: 0,
    great: 0,
    good: 0,
    misses: 0,
    stray: 0,
    hits: 0,
    earned: 0,
    judged: 0,
    early: 0,
    late: 0,
    errors: [],
    events: [],
    notes,
    down: [false, false],
    holding: [null, null],
    end: '',
    fullCombo: false,
    allPerfect: false,
  };
  const inputs = [];
  let lastEvent = -1,
    endedAt = 0;
  function emit(kind, fields = {}) {
    state.events.push({ kind, ...fields, ms: state.ms });
  }
  function score() {
    state.score = Math.round(1000000 * clamp((state.earned - state.stray * 0.25) / chart.maxWeight, 0, 1));
    state.accuracy = state.judged ? clamp((state.earned - state.stray * 0.25) / state.judged, 0, 1) : 0;
  }
  function lose(n) {
    n.status = 'miss';
    n.grade = 'miss';
    state.misses++;
    state.combo = 0;
    state.judged += n.hold ? 2 : 1;
    emit('miss', { id: n.id, lane: n.lane });
  }
  function closeHold(n, at) {
    const start = n.at,
      span = n.end - start;
    const fraction = clamp((Math.min(at, n.end) - Math.max(start, n.pressedAt)) / span, 0, 1);
    const tail = fraction >= 0.98 || at >= n.end - 65 ? 1 : fraction;
    n.earned += tail;
    state.earned += tail;
    state.judged += 1;
    n.status = tail === 1 ? 'hit' : 'broken';
    n.released = true;
    state.holding[n.lane] = null;
    if (tail < 1) {
      state.combo = 0;
      state.misses++;
      emit('release', { id: n.id, lane: n.lane, complete: false });
    } else emit('release', { id: n.id, lane: n.lane, complete: true });
  }
  function advance(ms) {
    if (state.end || !Number.isFinite(ms)) return;
    ms = clamp(ms, state.ms, chart.duration);
    state.ms = ms;
    for (const n of notes) {
      if (n.status === 'waiting' && ms > n.at + windows[2]) lose(n);
      if (n.status === 'holding' && ms >= n.end) closeHold(n, n.end);
    }
    score();
    if (ms >= chart.duration) finish('complete');
  }
  function input(type, lane, ms) {
    if (
      state.end ||
      ![0, 1].includes(lane) ||
      ![0, 1].includes(type) ||
      !Number.isInteger(ms) ||
      ms < 0 ||
      ms > chart.duration ||
      ms < lastEvent ||
      inputs.length >= MAX_EVENTS
    )
      return false;
    if (type === 0 && state.down[lane]) return false;
    if (type === 1 && !state.down[lane]) return false;
    // Process only up to the event time. Rendering may be up to one frame ahead;
    // waiting notes are finalized after the grace window by advance, never by rAF count.
    if (ms > state.ms) advance(ms);
    if (state.end) return false;
    lastEvent = ms;
    if (record) inputs.push([ms, lane, type]);
    state.down[lane] = type === 0;
    if (type === 1) {
      const n = state.holding[lane];
      if (n) closeHold(n, ms);
      score();
      return true;
    }
    let nearest = null,
      distance = Infinity;
    for (const n of notes)
      if (n.lane === lane && n.status === 'waiting') {
        const d = Math.abs(ms - n.at);
        if (d <= windows[2] && d < distance) {
          nearest = n;
          distance = d;
        }
      }
    if (!nearest) {
      state.stray++;
      state.combo = 0;
      emit('stray', { lane });
      score();
      return true;
    }
    const n = nearest,
      grade = distance <= windows[0] ? 0 : distance <= windows[1] ? 1 : 2;
    n.error = ms - n.at;
    n.grade = ['perfect', 'great', 'good'][grade];
    n.earned = values[grade];
    n.pressedAt = ms;
    state[n.grade]++;
    state.hits++;
    state.combo++;
    state.bestCombo = Math.max(state.combo, state.bestCombo);
    state.earned += n.earned;
    state.judged += 1;
    state.errors.push(n.error);
    if (n.error < -10) state.early++;
    if (n.error > 10) state.late++;
    n.status = n.hold ? 'holding' : 'hit';
    if (n.hold) state.holding[lane] = n;
    emit('hit', { id: n.id, lane, grade: n.grade, hold: n.hold, error: n.error });
    if ([10, 25, 50, 100, 150, 200, 250].includes(state.combo)) emit('combo', { count: state.combo });
    score();
    return true;
  }
  function finish(reason = 'quit') {
    if (state.end) return;
    for (const n of state.holding) if (n) closeHold(n, state.ms);
    if (reason === 'complete') for (const n of notes) if (n.status === 'waiting') lose(n);
    state.down = [false, false];
    state.end = reason;
    endedAt = Math.round(state.ms);
    state.fullCombo = reason === 'complete' && state.misses === 0 && state.stray === 0 && state.hits === notes.length;
    state.allPerfect = state.fullCombo && state.perfect === notes.length;
    score();
    emit('end', { reason });
  }
  return {
    chart,
    state,
    advance,
    input,
    finish,
    run: () => ({
      version: VERSION,
      track,
      level,
      endMs: state.end ? endedAt : Math.round(state.ms),
      reason: state.end || 'quit',
      inputs: inputs.map((p) => [...p]),
    }),
  };
}
export function replayBeat(run, expected = null, elapsed = Infinity) {
  if (run?.version === 1) return expected && expected.version !== 1 ? null : legacyReplay(run, expected, elapsed);
  if (expected && expected.version !== VERSION) return null;
  if (
    !run ||
    run.version !== VERSION ||
    !['complete', 'quit', 'interrupted'].includes(run.reason) ||
    !Array.isArray(run.inputs) ||
    run.inputs.length > MAX_EVENTS ||
    !Number.isInteger(run.endMs)
  )
    return null;
  let g;
  try {
    g = beatRun(run.track, run.level, false);
  } catch {
    return null;
  }
  if (expected && g.chart.id !== expected.id) return null;
  if (
    run.endMs < 0 ||
    run.endMs > g.chart.duration ||
    run.endMs > elapsed + 1500 ||
    (run.reason === 'complete' && run.endMs !== g.chart.duration)
  )
    return null;
  let last = -1;
  for (const point of run.inputs) {
    if (!Array.isArray(point) || point.length !== 3 || point.some((x) => !Number.isInteger(x))) return null;
    const [ms, lane, type] = point;
    if (ms < last || ms > run.endMs || !g.input(type, lane, ms)) return null;
    last = ms;
  }
  g.advance(run.endMs);
  if (!g.state.end) g.finish(run.reason);
  const s = g.state,
    sorted = s.errors.slice().sort((a, b) => a - b);
  return {
    score: s.score,
    accuracy: Math.round(s.accuracy * 10000) / 100,
    bestCombo: s.bestCombo,
    hits: s.hits,
    perfect: s.perfect,
    great: s.great,
    good: s.good,
    misses: s.misses,
    stray: s.stray,
    fullCombo: s.fullCombo,
    allPerfect: s.allPerfect,
    early: s.early,
    late: s.late,
    offset: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
    complete: run.reason === 'complete',
  };
}
