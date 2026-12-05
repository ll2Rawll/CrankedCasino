// The soundtrack and every chart are performed from this same musical score.
// Beat values include the authored swing before either renderer sees them.
import { TRACKS as ORIGINAL_TRACKS } from './charts.js?v=6f6f8d391474';
export const MUSIC_VERSION = 2;
export const TRACKS = ORIGINAL_TRACKS.map((t) => ({ ...t, musicVersion: MUSIC_VERSION }));
const melodic = {
  garden: [
    [
      [0, 78, 0.52],
      [0.75, 73, 0.52],
      [1.5, 76, 0.7],
      [2.5, 78, 0.36],
      [3, 81, 0.3],
      [3.5, 78, 0.36],
    ],
    [
      [0, 78, 0.8],
      [1, 76, 0.5],
      [1.75, 74, 0.5],
      [2.5, 73, 0.6],
      [3.5, 69, 0.36],
    ],
    [
      [0, 76, 0.36],
      [0.5, 73, 0.7],
      [1.5, 69, 0.7],
      [2.5, 73, 0.36],
      [3, 76, 0.3],
      [3.5, 81, 0.36],
    ],
    [
      [0, 80, 0.52],
      [0.75, 78, 0.52],
      [1.5, 76, 0.3],
      [2, 73, 0.5],
      [2.75, 71, 0.52],
      [3.5, 73, 0.36],
    ],
  ],
  chrome: [
    [
      [0, 67, 0.5],
      [0.75, 63, 0.45],
      [1.5, 60, 0.65],
      [2.5, 63, 0.55],
      [3.5, 67, 0.35],
    ],
    [
      [0, 70, 0.6],
      [1, 72, 0.35],
      [1.75, 67, 0.5],
      [2.5, 63, 0.65],
      [3.5, 60, 0.35],
    ],
    [
      [0, 63, 0.5],
      [0.75, 65, 0.5],
      [1.5, 67, 0.65],
      [2.5, 70, 0.55],
      [3.5, 67, 0.35],
    ],
    [
      [0, 67, 0.6],
      [1, 63, 0.35],
      [1.75, 60, 0.5],
      [2.5, 74, 0.5],
      [3.25, 70, 0.55],
    ],
  ],
  sugar: [
    [
      [0, 78, 0.35],
      [0.5, 81, 0.65],
      [1.5, 83, 0.55],
      [2.25, 81, 0.3],
      [2.75, 78, 0.5],
      [3.5, 76, 0.35],
    ],
    [
      [0, 76, 0.65],
      [0.75, 81, 0.5],
      [1.5, 85, 0.55],
      [2.25, 83, 0.3],
      [2.75, 81, 0.5],
      [3.5, 76, 0.35],
    ],
    [
      [0, 78, 0.35],
      [0.5, 83, 0.65],
      [1.5, 86, 0.55],
      [2.25, 85, 0.3],
      [2.75, 83, 0.5],
      [3.5, 81, 0.35],
    ],
    [
      [0, 81, 0.65],
      [0.75, 78, 0.5],
      [1.5, 76, 0.3],
      [2, 74, 0.5],
      [2.75, 76, 0.5],
      [3.5, 78, 0.35],
    ],
  ],
};
const harmony = {
  garden: [
    [42, [54, 57, 61, 66]],
    [38, [50, 54, 57, 61]],
    [45, [57, 61, 64, 69]],
    [40, [52, 56, 59, 64]],
  ],
  chrome: [
    [36, [60, 63, 67, 70, 74]],
    [32, [56, 60, 63, 67, 70]],
    [41, [53, 56, 60, 63, 67]],
    [43, [55, 59, 62, 65, 68]],
  ],
  sugar: [
    [38, [62, 66, 69, 73]],
    [45, [57, 61, 64, 71]],
    [47, [59, 62, 66, 69]],
    [43, [55, 59, 62, 69]],
  ],
};
export function performanceFor(id) {
  const track = TRACKS.find((t) => t.id === id);
  if (!track) throw Error('Unknown performance');
  const events = [];
  const add = (bar, pos, voice, pitches, length, gain, extra = {}) => {
    const swung = Math.abs((pos % 1) - 0.5) < 1e-5 ? track.swing : 0;
    const beat = bar * 4 + pos + swung;
    events.push({
      id: events.length,
      beat,
      voice,
      pitches: Array.isArray(pitches) ? pitches : [pitches],
      length,
      gain,
      bar,
      ...extra,
    });
  };
  for (let bar = 0; bar < track.bars; bar++) {
    const phrase = bar % 4,
      section = track.sections.findLast((s) => bar >= s[0])[2],
      loud = ['drop', 'final'].includes(section),
      quiet = section === 'break',
      intro = section === 'intro',
      build = section === 'build',
      last = bar === track.bars - 1,
      [root, chord] = harmony[id][phrase];
    if (last) {
      add(bar, 0, 'kick', 0, 0.25, 0.9, { rank: 1, lane: 0 });
      add(bar, 0, 'lead', track.id === 'garden' ? 78 : track.id === 'chrome' ? 72 : 86, 2.25, 0.95, {
        rank: 0,
        lane: 1,
        hold: true,
      });
      add(bar, 0, 'pad', harmony[id][0][1], 3.4, 0.7);
      add(bar, 0, 'bass', harmony[id][0][0], 2.4, 0.8);
      add(bar, 0, 'crash', 0, 1.4, 0.35);
      continue;
    }
    let hook = melodic[id][phrase].map((n) => [...n]);
    if (intro && bar < 2)
      hook =
        bar === 0
          ? [[2, hook[0][1], 1.2]]
          : [
              [0, hook[0][1], 1.3],
              [2, hook[2][1], 1.3],
            ];
    if (quiet)
      hook = [
        [0, hook[0][1] - 12, 1.5],
        [2, hook[2][1] - 12, 1.5],
      ];
    if (build && phrase === 3) hook = hook.map((n, i) => [n[0], n[1] + (i >= 3 ? 12 : 0), n[2]]);
    if (loud && bar % 8 >= 4) {
      // Answer the first four-bar hook with an octave lift and a new ending.
      hook = hook.map((n, i) => [n[0], n[1] + (i === hook.length - 2 ? 12 : 0), n[2]]);
    }
    hook.forEach(([pos, pitch, length], i) => {
      const lane =
        quiet || (intro && bar < 2)
          ? (bar + i) % 2
          : pitch >= (id === 'garden' ? 77 : id === 'chrome' ? 66 : 80)
            ? 1
            : 0;
      add(bar, pos, 'lead', pitch, length, loud ? 1.05 : quiet ? 0.88 : 0.94, {
        lane,
        rank: i === 0 || i === Math.floor(hook.length / 2) ? 0 : 1,
        hold: length >= 1,
        bright: loud,
        phrase: i,
      });
    });
    // Chord voicing and arrangement change with the song sections; the lead stays dry and legible.
    if (id === 'garden') {
      if (loud) for (const p of [0.5, 1.5, 2.5, 3.5]) add(bar, p, 'chord', chord, 0.35, 0.58);
      else add(bar, 0, 'pad', chord, 3.8, quiet ? 0.5 : 0.6);
    } else if (id === 'chrome') {
      for (const p of quiet ? [0, 2.5] : [0, 1.75, 2.5])
        add(bar, p, 'keys', chord, p === 1.75 ? 0.25 : 0.75, quiet ? 0.45 : 0.6);
    } else {
      for (const p of quiet ? [0, 2.5] : [0, 0.75, 1.5, 2.5, 3.5])
        add(bar, p, 'guitar', chord, quiet ? 0.7 : 0.22, 0.48);
      if (loud || build) add(bar, 0, 'pad', chord, 3.8, 0.4);
    }
    const bassPattern =
      id === 'garden'
        ? [0.5, 1.5, 2.5, 3.5]
        : id === 'chrome'
          ? phrase % 2
            ? [0, 1.75, 2.5, 3.25]
            : [0, 1.5, 2.75, 3.5]
          : [0, 0.75, 1.5, 2, 2.75, 3.5];
    bassPattern.forEach((pos, i) => {
      if ((!quiet || i % 2 === 0) && (!intro || bar >= 2))
        add(
          bar,
          pos,
          'bass',
          root + (id === 'sugar' ? [0, 12, 7, 0, 12, 7][i] : i === 3 && phrase % 2 ? 7 : 0),
          quiet ? 0.8 : 0.42,
          0.8,
        );
    });
    const kicks = quiet
      ? [0, 2]
      : id === 'garden'
        ? [0, 1, 2, 3]
        : id === 'chrome'
          ? [
              [0, 1.5, 2.75],
              [0, 1.75, 2.5, 3.5],
              [0, 0.75, 2.25, 2.75],
              [0, 1.5, 2.5, 3.25],
            ][phrase]
          : [0, 1.5, 2, 3.5];
    for (const pos of kicks) {
      if (build && phrase === 3 && pos >= 3) continue;
      add(bar, pos, 'kick', 0, 0.3, intro ? 0.64 : 0.92, { rank: pos === 0 || pos === 2 ? 0 : 2, lane: 0 });
    }
    if (!quiet && bar >= 1) for (const pos of [1, 3]) add(bar, pos, 'snare', 0, 0.22, 0.78, { rank: 0, lane: 1 });
    if (!intro || bar >= 2)
      for (let j = 0; j < 8; j++) {
        if (quiet && j % 2) continue;
        add(bar, j * 0.5, j % 2 && id === 'garden' ? 'openhat' : 'hat', 0, 0.12, j % 2 ? 0.26 : 0.17, {
          pan: j % 2 ? 0.32 : -0.28,
          rank: 3,
          lane: j % 2,
        });
      }
    if (loud)
      for (let j = 0; j < 4; j++)
        add(bar, 0.25 + j, 'pluck', chord[(j + bar) % chord.length] + 12, 0.2, 0.29, { pan: j % 2 ? 0.45 : -0.45 });
    if (build && phrase >= 2) {
      for (let j = 0; j < (phrase === 3 ? 8 : 4); j++)
        add(bar, 2 + j * (phrase === 3 ? 0.25 : 0.5), 'fill', 0, 0.12, 0.24 + j * 0.055, { lane: j % 2, rank: 2 });
    }
    if (loud && phrase === 3) {
      for (const [i, pos] of [3.25, 3.5, 3.75].entries())
        add(bar, pos, 'fill', 0, 0.12, 0.35 + i * 0.12, { lane: i % 2, rank: 2 });
    }
    if (track.sections.some((s) => s[0] === bar) && bar > 0) add(bar, 0, 'crash', 0, 1.2, loud ? 0.4 : 0.22);
    if (track.sections.some((s) => s[0] === bar + 1) && bar > 0) add(bar, 1, 'riser', 0, 3, 0.33);
  }
  events.sort((a, b) => a.beat - b.beat || a.id - b.id);
  return { track, events };
}
export const PERFORMANCES = Object.fromEntries(TRACKS.map((t) => [t.id, performanceFor(t.id)]));
