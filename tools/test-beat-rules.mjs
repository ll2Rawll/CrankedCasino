import assert from 'node:assert/strict';
import { TRACKS, LEVELS, chartFor, dailyChart, parseRoom } from '../supabase/functions/beat-score/charts-v2.js';
import { beatRun, replayBeat } from '../supabase/functions/beat-score/rules-v2.js';
function perfectInputs(c) {
  return c.notes
    .flatMap((n) => [
      [n.at, n.lane, 0],
      [n.hold ? n.end : n.at + 20, n.lane, 1],
    ])
    .sort((a, b) => a[0] - b[0] || b[2] - a[2]);
}
let count = 0;
for (const t of TRACKS)
  for (const l of LEVELS) {
    const c = chartFor(t.id, l.id);
    assert.equal(c.duration, t.id === 'garden' ? 90000 : 80000);
    assert(c.notes.length > 60);
    for (let lane = 0; lane < 2; lane++) {
      let end = -1000;
      for (const n of c.notes.filter((n) => n.lane === lane)) {
        assert(n.at - end >= 90);
        end = n.end;
      }
    }
    if (l.id === 'chill')
      for (let i = 1; i < c.notes.length; i++)
        assert(c.notes[i].at !== c.notes[i - 1].at, 'Chill has no simultaneous notes');
    const run = {
      version: 2,
      track: t.id,
      level: l.id,
      endMs: c.duration,
      reason: 'complete',
      inputs: perfectInputs(c),
    };
    const r = replayBeat(run);
    assert.equal(r.score, 1000000);
    assert(r.allPerfect && r.fullCombo);
    assert.equal(r.hits, c.notes.length);
    count += c.notes.length;
    // Rendering frequency cannot change the authoritative score or hold progress.
    for (const hz of [30, 60, 120]) {
      const g = beatRun(t.id, l.id);
      let idx = 0;
      for (let ms = 0; ms <= c.duration; ms += 1000 / hz) {
        while (idx < run.inputs.length && run.inputs[idx][0] <= ms) {
          const [at, lane, type] = run.inputs[idx++];
          g.input(type, lane, at);
        }
        g.advance(ms);
      }
      g.advance(c.duration);
      assert.equal(g.state.score, 1000000);
      assert.deepEqual(replayBeat(g.run()), r);
    }
    const miss = replayBeat({ ...run, inputs: [] });
    assert.equal(miss.score, 0);
    assert.equal(miss.misses, c.notes.length);
    assert.equal(replayBeat({ ...run, version: 99 }), null);
    assert.equal(replayBeat(run, null, 5000), null);
    assert.equal(parseRoom('beat-' + c.id).id, c.id);
  }
const c = chartFor('garden', 'groove'),
  n = c.notes[0];
for (const [offset, grade] of [
  [-45, 'perfect'],
  [45, 'perfect'],
  [46, 'great'],
  [90, 'great'],
  [91, 'good'],
  [140, 'good'],
]) {
  const g = beatRun('garden', 'groove');
  g.input(0, 0, n.at + offset);
  assert.equal(g.state.notes[0].grade, grade);
}
const g = beatRun();
assert(!g.input(0, 3, 100));
g.input(0, 0, 100);
assert(!g.input(0, 0, 101));
g.input(1, 0, 102);
assert(!g.input(1, 0, 103));
assert.equal(g.state.stray, 1);
const hold = beatRun('garden', 'groove');
const h = hold.chart.notes.find((n) => n.hold);
hold.input(0, h.lane, h.at);
hold.input(1, h.lane, h.at + 100);
assert(hold.state.notes[h.id].earned < 2);
assert.equal(hold.state.misses > 0, true);
assert.equal(
  replayBeat({
    version: 2,
    track: 'garden',
    level: 'chill',
    reason: 'quit',
    endMs: 400,
    inputs: [
      [100, 0, 0],
      [90, 0, 1],
    ],
  }),
  null,
);
assert.equal(dailyChart('2026-12-01').id, dailyChart('2026-12-01').id);
assert.throws(() => dailyChart('2026-02-30'));
console.log(
  `${count} notes across nine charts passed scoring, frame-rate parity, timing boundaries, holds, misses, chords and replay validation.`,
);
