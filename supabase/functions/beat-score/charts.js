// Authored beat charts. Timing, chart identity and judging are shared by browser and verifier.
export const VERSION = 1;
export const TRACKS = [
  {
    id: 'garden',
    slug: 'bloom-current',
    title: 'Bloom Current',
    world: 'Electric Garden',
    genre: 'Melodic EDM',
    bpm: 128,
    bars: 48,
    key: 'F# minor',
    swing: 0,
    sections: [
      [0, 'Awakening', 'intro'],
      [4, 'Find your groove', 'groove'],
      [16, 'Feed the bloom', 'build'],
      [24, 'Drop Bloom', 'drop'],
      [32, 'Afterglow', 'break'],
      [40, 'Full bloom', 'final'],
    ],
  },
  {
    id: 'chrome',
    slug: 'chrome-bounce',
    title: 'Chrome Bounce',
    world: 'Chrome Groove',
    genre: 'Hip-hop',
    bpm: 96,
    bars: 32,
    key: 'C minor',
    swing: 0.08,
    sections: [
      [0, 'Needle down', 'intro'],
      [4, 'In the pocket', 'groove'],
      [12, 'Chrome bloom', 'drop'],
      [16, 'Low orbit', 'break'],
      [20, 'Flip the groove', 'build'],
      [24, 'Golden hour', 'final'],
      [30, 'Last spin', 'tag'],
    ],
  },
  {
    id: 'sugar',
    slug: 'sugar-circuit',
    title: 'Sugar Circuit',
    world: 'Sugar Sky',
    genre: 'Electronic pop',
    bpm: 120,
    bars: 40,
    key: 'D major',
    swing: 0,
    sections: [
      [0, 'Cloud nine', 'intro'],
      [4, 'Color the sky', 'groove'],
      [12, 'Lift off', 'build'],
      [16, 'Rainbow bloom', 'drop'],
      [24, 'Cloud drift', 'break'],
      [28, 'Sky parade', 'final'],
      [36, 'Sweet finish', 'tag'],
    ],
  },
];
export const LEVELS = [
  { id: 'chill', name: 'Chill', windows: [60, 105, 160], lead: 2100 },
  { id: 'groove', name: 'Groove', windows: [45, 90, 140], lead: 1750 },
  { id: 'rush', name: 'Rush', windows: [35, 70, 110], lead: 1550 },
];
// Tuples are [beat within bar, side (0 left / 1 right), hold length in beats].
// Patterns were composed for the kick, snare and lead phrases, including 58% swing.
const PATTERNS = {
  a: [
    [0, 0],
    [2, 1],
  ],
  b: [
    [0, 1],
    [2, 0],
  ],
  c: [
    [0, 0],
    [1, 1],
    [2, 0],
    [3, 1],
  ],
  d: [
    [0, 1],
    [1, 0],
    [2, 1],
    [3, 0],
  ],
  e: [
    [0, 0],
    [1.5, 1],
    [2, 0],
    [3, 1],
  ],
  f: [
    [0, 1],
    [1, 0],
    [2.5, 1],
    [3.5, 0],
  ],
  g: [
    [0, 0],
    [0.5, 1],
    [1, 0],
    [2, 1],
    [2.5, 0],
    [3, 1],
  ],
  h: [
    [0, 0, 1.5],
    [2, 1, 1.5],
  ],
  i: [
    [0, 1, 1],
    [1.5, 0],
    [2, 1],
    [3, 0],
  ],
  j: [
    [0, 0],
    [0, 1],
    [1.5, 0],
    [2, 1],
    [3, 0],
    [3, 1],
  ],
  k: [
    [0, 0],
    [0.5, 1],
    [1, 0],
    [1.5, 1],
    [2, 0],
    [2.5, 1],
    [3, 0],
    [3.5, 1],
  ],
  l: [
    [0, 0, 2.5],
    [0.5, 1],
    [1.5, 1],
    [2.5, 1],
    [3.5, 0],
  ],
  m: [
    [0, 1, 2.5],
    [0.5, 0],
    [1.5, 0],
    [2.5, 0],
    [3.5, 1],
  ],
  n: [
    [0, 0],
    [0, 1],
    [1, 0],
    [1.5, 1],
    [2, 0],
    [2, 1],
    [3, 1],
    [3.5, 0],
  ],
  o: [
    [0, 0],
    [0.5, 1],
    [1.5, 0],
    [2, 1],
    [2.5, 0],
    [3.5, 1],
  ],
  p: [
    [0, 1],
    [0.5, 0],
    [1, 1],
    [2, 0],
    [3, 0],
    [3.5, 1],
  ],
  q: [
    [0, 0, 1.5],
    [2, 1],
  ],
  r: [
    [0, 1, 1.5],
    [2, 0],
  ],
  s: [
    [0, 0],
    [1, 1],
    [2, 0],
  ],
  t: [
    [0, 1],
    [1.5, 0],
    [3, 1],
  ],
  u: [
    [0, 0],
    [2, 1, 1.5],
  ],
  v: [
    [0, 1],
    [2, 0, 1.5],
  ],
  x: [[0, 0]],
  y: [[0, 1]],
  z: [
    [0, 0],
    [0, 1],
  ],
};
// Each token is one explicitly arranged bar. The last bar leaves room for the cadence.
const ARRANGEMENTS = {
  garden: {
    chill: 'x y a b a b a b c a d b a b q r c d c d q r a b c d c d q r c d a b q r a b a b c d c d q r a x',
    groove: 'a b c d c d e f c d e f h i c d e f g i h i g j g j g j h i g j a b h i e f c d g j g j l m j z',
    rush: 'a b c d e f g i e f g i l m g j g o k p l m n j k n k o l m n j e f l m g o g j k n k n l m n z',
  },
  chrome: {
    chill: 'x y a b a t b s a t b s c t d s a b q r t s t s c t d s q r a x',
    groove: 'a b t s e f t i e f t i j e j f h i e f o p o p j e j f l m c z',
    rush: 'a t e f o p e f o p l m n o n p l m e f k o k p n o n p l m j z',
  },
  sugar: {
    chill: 'x y a b a b c a b a d b c d q r c d c d u v c d a b q r c d c d u v c d q r a x',
    groove: 'a b c d c d e f c d e f h i g j g j g j h i g j a b h i g j g j l m g j h i c z',
    rush: 'a b c d e f g o e f g o l m n j k n k o l m n j e f l m k n k o l m n j h i j z',
  },
};
const cache = new Map();
export function chartFor(trackId = 'garden', levelId = 'chill') {
  const key = trackId + '-' + levelId;
  if (cache.has(key)) return cache.get(key);
  const track = TRACKS.find((t) => t.id === trackId),
    level = LEVELS.find((l) => l.id === levelId);
  if (!track || !level) throw Error('Unknown Beat Bloom chart');
  const beatMs = 60000 / track.bpm,
    sequence = ARRANGEMENTS[trackId][levelId].split(' '),
    notes = [];
  if (sequence.length !== track.bars) throw Error('Chart bar count');
  for (let bar = 0; bar < sequence.length; bar++)
    for (const [beat, lane, length = 0] of bar === 0 ? [[2, 0]] : PATTERNS[sequence[bar]]) {
      const swing = beat % 1 === 0.5 ? track.swing : 0;
      const at = Math.round((bar * 4 + beat + swing) * beatMs);
      notes.push({ id: notes.length, lane, at, end: Math.round(at + length * beatMs), hold: length > 0, bar });
    }
  notes.sort((a, b) => a.at - b.at || a.lane - b.lane);
  notes.forEach((n, i) => (n.id = i));
  for (const n of notes) Object.freeze(n);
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
  const m = /^beat-(garden|chrome|sugar)-(chill|groove|rush)$/.exec(room || '');
  return m ? chartFor(m[1], m[2]) : null;
}
export function dailyChart(day = new Date().toISOString().slice(0, 10)) {
  const ms = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day) throw Error('Invalid day');
  const d = Math.floor(ms / 86400000);
  return chartFor(TRACKS[((d % 3) + 3) % 3].id, LEVELS[((Math.floor(d / 3) % 3) + 3) % 3].id);
}
export function sectionAt(chart, ms) {
  const bar = Math.max(0, ms / chart.beatMs / 4);
  let section = chart.track.sections[0];
  for (const item of chart.track.sections) if (item[0] <= bar) section = item;
  return {
    bar,
    start: section[0] * 4 * chart.beatMs,
    name: section[1],
    kind: section[2],
    index: chart.track.sections.indexOf(section),
  };
}
