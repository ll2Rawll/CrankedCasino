import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRACKS, LEVELS, chartFor, parseRoom } from '../supabase/functions/beat-score/charts-v2.js';
import { PERFORMANCES } from '../supabase/functions/beat-score/score-v2.js';
import { replayBeat } from '../supabase/functions/beat-score/rules-v2.js';
const manifest = JSON.parse(readFileSync(new URL('../assets/beat/tracks-v2.json', import.meta.url)));
let matched = 0;
for (const t of TRACKS) {
  const score = PERFORMANCES[t.id],
    music = manifest.find((s) => s.id === t.slug);
  assert.equal(music.version, 2);
  assert.equal(music.duration, (t.bars * 240) / t.bpm);
  assert.equal(
    createHash('sha256').update(JSON.stringify(score)).digest('hex'),
    music.scoreSha256,
    'Music was rendered from this exact score',
  );
  assert.equal(
    createHash('sha256')
      .update(readFileSync(new URL('../assets/beat/' + music.fallback.split('?')[0], import.meta.url)))
      .digest('hex'),
    music.masterSha256,
  );
  const onsets = score.events.map((e) => ({
    source: e.id,
    sample: Math.round(((e.beat * 60) / t.bpm) * music.sampleRate),
    offSample: Math.round((((e.beat + e.length) * 60) / t.bpm) * music.sampleRate),
  }));
  for (const l of LEVELS) {
    const chart = chartFor(t.id, l.id);
    for (const n of chart.notes) {
      const event = score.events.find((e) => e.id === n.source),
        rendered = onsets.find((e) => e.source === n.source);
      assert(event && rendered, 'Every note has a performed sound');
      assert(['lead', 'kick', 'snare', 'fill'].includes(event.voice));
      assert(Math.abs(n.at - rendered.sample / 48) <= 0.51, 'Chart and rendered attack share the same sample time');
      if (n.hold) {
        assert.equal(event.voice, 'lead');
        assert(Math.abs(n.end - rendered.offSample / 48) <= 0.51);
      }
      matched++;
    }
    if (l.id !== 'chill') {
      const hooks = score.events.filter((e) => e.voice === 'lead' && e.beat >= 2);
      const coverage = chart.notes.filter((n) => n.voice === 'lead').length / hooks.length;
      assert(coverage > 0.95, 'The full melodic hook must remain playable');
    }
    const old = parseRoom('beat-' + t.id + '-' + l.id);
    const inputs = old.notes
      .flatMap((n) => [
        [n.at, n.lane, 0],
        [n.hold ? n.end : n.at + 20, n.lane, 1],
      ])
      .sort((a, b) => a[0] - b[0] || b[2] - a[2]);
    const legacy = { version: 1, track: t.id, level: l.id, endMs: old.duration, reason: 'complete', inputs };
    assert.equal(replayBeat(legacy, old).score, 1000000);
    assert.equal(replayBeat(legacy, chart), null, 'An old chart cannot score a new room');
    assert.equal(replayBeat({ ...legacy, version: 2 }, old), null);
  }
}
console.log(
  matched +
    ' notes match rendered attacks; all holds follow musical sustains, melody coverage >95%, and all v1 replays remain compatible without crossing versions.',
);
