import { decodeSample, playSample, soundOn } from '../sound.js?v=de7aa588939f';

const SLOT = 0.6;
const cues = {
  tap: { slots: [0, 1, 2], gain: 0.34, group: 'tap' },
  floor: { slots: [3, 4, 5], gain: 0.68, group: 'impact' },
  board: { slots: [6, 7], gain: 0.62, group: 'impact' },
  rim: { slots: [8, 9, 10], gain: 0.56, group: 'impact' },
  basket: { slots: [11], gain: 0.72, group: 'net' },
  clean: { slots: [12], gain: 0.8, group: 'net' },
  last: { slots: [13], gain: 0.24, group: 'scoreboard' },
  over: { slots: [14], gain: 0.32, group: 'scoreboard' },
};
let samples, loading;
function load() {
  loading ??= decodeSample(new URL('../../assets/hoop/court-sounds.wav?v=580fe3c77a03', import.meta.url))
    .then((buffer) => {
      samples = buffer;
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

export function createHoopAudio() {
  const next = new Map();
  const voices = new Map();
  return {
    prepare: load,
    play(event) {
      if (!samples || !soundOn()) return;
      const name = event.clean ? 'clean' : event.type;
      const cue = cues[name];
      if (!cue) return;
      const index = next.get(name) || 0;
      const slot = cue.slots[index % cue.slots.length];
      next.set(name, index + 1);
      const force = Math.max(0, Math.min(1, event.force ?? 1));
      const gain = cue.gain * (0.12 + 0.88 * Math.sqrt(force));
      const rate = cue.group === 'scoreboard' ? 1 : 0.99 + Math.random() * 0.02;
      // Crossfade repeated contacts to prevent a pile-up of tails during fast taps.
      voices.get(cue.group)?.();
      voices.set(cue.group, playSample(samples, slot * SLOT, SLOT, gain, rate));
    },
    stop() {
      for (const stop of voices.values()) stop?.();
      voices.clear();
    },
  };
}
