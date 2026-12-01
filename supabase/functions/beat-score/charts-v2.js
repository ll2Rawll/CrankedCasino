// Versioned charts follow the actual recorded instrumental score, not an unrelated grid.
import { TRACKS, PERFORMANCES } from './score-v2.js?v=deccc945738e';
import { LEVELS, chartFor as legacyChart, sectionAt } from './charts.js?v=deccc945738e';
export { TRACKS, LEVELS, sectionAt };
export const VERSION = 2;
const cache = new Map();
export function chartFor(trackId = 'garden', levelId = 'groove') {
  const key = 'v2-' + trackId + '-' + levelId;
  if (cache.has(key)) return cache.get(key);
  const track = TRACKS.find((t) => t.id === trackId),
    level = LEVELS.find((l) => l.id === levelId);
  if (!track || !level) throw Error('Unknown Beat Bloom chart');
  const tier = LEVELS.indexOf(level),
    beatMs = 60000 / track.bpm,
    events = PERFORMANCES[trackId].events;
  const candidates = events
    .filter(
      (e) =>
        e.beat >= 2 && e.lane !== undefined && (tier === 0 ? e.rank === 0 : tier === 1 ? e.rank <= 1 : e.rank <= 2),
    )
    .map((e) => {
      const hold = e.voice === 'lead' && e.hold;
      return {
        lane: e.lane,
        at: Math.round(e.beat * beatMs),
        end: Math.round((e.beat + (hold ? e.length : 0)) * beatMs),
        hold,
        bar: e.bar,
        source: e.id,
        voice: e.voice,
        pitch: e.pitches[0],
        priority:
          (e.voice === 'lead' ? 100 : e.voice === 'snare' ? 55 : e.voice === 'kick' ? 50 : 30) +
          (e.rank === 0 ? 20 : 0),
      };
    });
  // Preserve melody first, then fill the musical gaps with percussion. Each chart
  // is a subset of real attacks. Reserves protect held tails and two-thumb spacing.
  candidates.sort((a, b) => b.priority - a.priority || a.at - b.at || a.lane - b.lane);
  const notes = [],
    gap = [0.72, 0.34, 0.24][tier] * beatMs;
  for (const n of candidates) {
    const conflict = notes.some((p) => {
      if (tier === 0 && Math.abs(n.at - p.at) < gap) return true;
      if (n.lane !== p.lane) return false;
      return n.at >= p.at ? n.at - p.end < gap : p.at - n.end < gap;
    });
    if (!conflict) notes.push(n);
  }
  notes.sort((a, b) => a.at - b.at || a.lane - b.lane);
  notes.forEach((n, i) => {
    delete n.priority;
    n.id = i;
    Object.freeze(n);
  });
  const chart = Object.freeze({
    id: key,
    version: VERSION,
    track,
    level,
    beatMs,
    duration: Math.round(track.bars * 4 * beatMs),
    notes: Object.freeze(notes),
    maxWeight: notes.reduce((v, n) => v + (n.hold ? 2 : 1), 0),
  });
  cache.set(key, chart);
  return chart;
}
export function parseRoom(room) {
  const m = /^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$/.exec(room || '');
  return m ? (m[1] ? chartFor : legacyChart)(m[2], m[3]) : null;
}
export function dailyChart(day = new Date().toISOString().slice(0, 10)) {
  const ms = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day) throw Error('Invalid day');
  const d = Math.floor(ms / 86400000);
  return chartFor(TRACKS[((d % 3) + 3) % 3].id, LEVELS[((Math.floor(d / 3) % 3) + 3) % 3].id);
}
