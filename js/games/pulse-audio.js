// Predecoded Foley and two synchronized original score stems. There is no timing
// dependency between a sound finishing and the next input being accepted.
import { decodeSample, gameAudioContext, playSample, soundOn } from '../sound.js?v=036f6822449d';

const mapUrl = new URL('../../assets/pulse/cue-map.json?v=ca559ffebf8e', import.meta.url);
const cutsUrl = new URL('../../assets/pulse/cuts.flac?v=3651ef5d3e64', import.meta.url);
const musicUrl = new URL('../../assets/pulse/music.flac?v=d47cc573fba0', import.meta.url);

// Cache the two banks independently. A failed music request must not silence
// the cuts. A later prepare() retries only the failed resource.
function cached(load) {
  let pending;
  return () =>
    (pending ??= load().catch((error) => {
      pending = null;
      throw error;
    }));
}
const loadEffects = cached(async () => {
  const [map, cuts] = await Promise.all([
    fetch(mapUrl).then((response) => {
      if (!response.ok) throw new Error('Pulse Cut cue map unavailable');
      return response.json();
    }),
    decodeSample(cutsUrl),
  ]);
  return { map, cuts };
});
const loadMusic = cached(() => decodeSample(musicUrl));

const mix = {
  swipe: ['air', 0.28, 85],
  pulse: ['contact', 0.68, 17],
  x: ['contact', 0.64, 17],
  perfect: ['grade', 0.46, 70],
  combo: ['chain', 0.66, 100],
  gold: ['charge', 0.62, 40],
  treasure: ['wave', 0.66, 250],
  rush: ['wave', 0.78, 250],
  bomb: ['finish', 0.94, 500],
  result: ['finish', 0.7, 150],
  record: ['award', 0.72, 300],
};

function startScore(buffer, rush) {
  const context = gameAudioContext();
  if (!context) return null;
  // Channel one is the eight second base loop. Channel two contains the extra
  // instruments, which share the clock and enter on beat wherever Rush begins.
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const split = context.createChannelSplitter(2);
  const base = context.createGain();
  const extra = context.createGain();
  const bus = context.createGain();
  base.gain.value = 0.13;
  extra.gain.value = rush ? 0.13 : 0;
  source.connect(split);
  split.connect(base, 0);
  split.connect(extra, 1);
  base.connect(bus);
  extra.connect(bus);
  bus.connect(context.destination);
  bus.gain.value = 0;
  bus.gain.setTargetAtTime(1, context.currentTime, 0.055);
  source.onended = () => {
    for (const node of [source, split, base, extra, bus]) node.disconnect();
  };
  source.start();
  return {
    setRush(on) {
      extra.gain.setTargetAtTime(on ? 0.13 : 0, context.currentTime, 0.075);
    },
    stop() {
      const at = context.currentTime;
      bus.gain.cancelScheduledValues(at);
      bus.gain.setTargetAtTime(0, at, 0.012);
      source.stop(at + 0.065);
    },
  };
}

export function createPulseAudio() {
  const voices = new Map();
  const variation = new Map();
  const last = new Map();
  let bank,
    stems,
    score,
    disposed = false,
    wanted = false,
    rushing = false;
  function syncMusic() {
    if (!wanted || disposed) {
      score?.stop();
      score = null;
    } else if (!score && stems) {
      score = startScore(stems, rushing);
    }
  }
  function stop() {
    wanted = false;
    syncMusic();
    for (const voice of voices.values()) voice?.();
    voices.clear();
    last.clear();
    variation.clear();
  }
  return {
    async prepare() {
      if (disposed) return false;
      const [effects, music] = await Promise.allSettled([loadEffects(), loadMusic()]);
      if (disposed) return false;
      if (effects.status === 'fulfilled') bank = effects.value;
      if (music.status === 'fulfilled') stems = music.value;
      syncMusic();
      return Boolean(bank && stems);
    },
    play(name, force = 1) {
      if (disposed || !soundOn() || !bank || !mix[name]) return;
      const [group, gain, interval] = mix[name];
      const now = performance.now();
      if (now - (last.get(group) ?? -Infinity) < interval) return;
      const slots = bank.map[name];
      const index = variation.get(name) || 0;
      const [start, duration] = slots[index % slots.length];
      const strength = Number.isFinite(force) ? Math.max(0, Math.min(1, force)) : 1;
      // Repeated gold crossings climb as they charge. Swipes track hand speed.
      const rate = name === 'swipe' ? 0.89 + strength * 0.28 : name === 'gold' ? 1 + Math.min(5, index) * 0.024 : 1;
      const level = gain * (0.42 + 0.58 * Math.sqrt(strength));
      voices.get(group)?.();
      voices.set(group, playSample(bank.cuts, start, duration, level, rate));
      last.set(group, now);
      variation.set(name, index + 1);
      if (name === 'rush') variation.delete('gold');
    },
    music(enabled, rush = false) {
      if (disposed) return;
      wanted = Boolean(enabled);
      if (rushing !== Boolean(rush)) {
        rushing = Boolean(rush);
        score?.setRush(rushing);
      }
      syncMusic();
    },
    stop,
    dispose() {
      stop();
      disposed = true;
    },
  };
}
