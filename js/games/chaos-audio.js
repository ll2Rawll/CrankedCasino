import {
  decodeSample,
  gameAudioContext,
  soundOn,
} from "../sound.js?v=6f6f8d391474";
const effectURL = new URL(
    "../../assets/chaos/effects.flac?v=48f8a0af73b0",
    import.meta.url,
  ),
  musicURL = new URL(
    "../../assets/chaos/music.flac?v=e37817d7f056",
    import.meta.url,
  ),
  mapURL = new URL(
    "../../assets/chaos/cue-map.json?v=87184a0d871d",
    import.meta.url,
  );
let effectsPromise, musicPromise;
function loadEffects() {
  return (effectsPromise ??= Promise.all([
    decodeSample(effectURL),
    fetch(mapURL).then((r) => {
      if (!r.ok) throw Error("Audio cues unavailable");
      return r.json();
    }),
  ]).catch((e) => {
    effectsPromise = null;
    throw e;
  }));
}
function loadMusic() {
  return (musicPromise ??= decodeSample(musicURL).catch((e) => {
    musicPromise = null;
    throw e;
  }));
}
export function createChaosAudio() {
  let bank,
    map,
    musicBuffer,
    musicVoice,
    laserVoice,
    bus,
    limiter,
    disposed = false,
    wanted = false,
    context;
  const voices = new Set(),
    last = new Map(),
    variation = new Map();
  function connect() {
    context = gameAudioContext();
    if (!context) return false;
    if (!bus) {
      bus = context.createGain();
      bus.gain.value = 0.68;
      limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -7;
      limiter.knee.value = 8;
      limiter.ratio.value = 10;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.1;
      bus.connect(limiter);
      limiter.connect(context.destination);
    }
    return context.state !== "closed";
  }
  function voice(buffer, offset, duration, gain, rate = 1, loop = false) {
    if (!connect() || (!loop && context.state !== "running")) return null;
    while (voices.size >= 24)
      (
        [...voices].find((v) => v !== musicVoice) ||
        voices.values().next().value
      ).stop();
    const source = context.createBufferSource(),
      volume = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.loop = loop;
    volume.gain.setValueAtTime(0, context.currentTime);
    volume.gain.linearRampToValueAtTime(gain, context.currentTime + 0.003);
    source.connect(volume);
    volume.connect(bus);
    let stopped = false;
    const v = {
      stop() {
        if (stopped) return;
        stopped = true;
        voices.delete(v);
        const t = context.currentTime;
        volume.gain.cancelScheduledValues(t);
        volume.gain.setTargetAtTime(0, t, 0.006);
        try {
          source.stop(t + 0.035);
        } catch {}
      },
      source,
    };
    source.onended = () => {
      voices.delete(v);
      source.disconnect();
      volume.disconnect();
    };
    voices.add(v);
    if (loop) {
      source.loopStart = offset;
      if (duration) source.loopEnd = offset + duration;
      source.start(0, offset);
    } else source.start(0, offset, duration);
    return v;
  }
  function syncMusic() {
    if (disposed || !wanted) {
      musicVoice?.stop();
      musicVoice = null;
    } else if (!musicVoice && musicBuffer)
      musicVoice = voice(musicBuffer, 0, 0, 0.22, 1, true);
  }
  function stopEffects() {
    for (const v of [...voices]) if (v !== musicVoice) v.stop();
    laserVoice = null;
    last.clear();
  }
  return {
    async prepare() {
      const [e, m] = await Promise.allSettled([loadEffects(), loadMusic()]);
      if (disposed) return false;
      if (e.status === "fulfilled") [bank, map] = e.value;
      if (m.status === "fulfilled") musicBuffer = m.value;
      syncMusic();
      return !!bank;
    },
    play(name, force = 1) {
      if (disposed || !soundOn() || !bank || !map[name]) return;
      const interval =
        name === "shot"
          ? 43
          : name === "hit"
            ? 32
            : name === "bounce"
              ? 90
              : name === "block"
                ? 100
                : 35;
      const now = performance.now(),
        group = ["small", "medium", "large"].includes(name) ? "pop" : name;
      if (now - (last.get(group) ?? -Infinity) < interval) return;
      const i = variation.get(name) || 0,
        [offset, duration] = map[name][i % map[name].length];
      const gain =
        name === "shot"
          ? 0.27
          : name === "hit"
            ? 0.35
            : name === "bounce"
              ? 0.25
              : 0.65;
      voice(
        bank,
        offset,
        duration,
        gain * Math.max(0.1, Math.min(1, force)),
        name === "shot" ? 1 + ((i % 3) - 1) * 0.015 : 1,
      );
      variation.set(name, i + 1);
      last.set(group, now);
    },
    music(on) {
      wanted = !!on;
      syncMusic();
    },
    powers(laser) {
      if (disposed || !soundOn() || !laser) {
        laserVoice?.stop();
        laserVoice = null;
        return;
      }
      if (!laserVoice && bank && map.laserLoop) {
        const [at, len] = map.laserLoop[0];
        laserVoice = voice(bank, at, len, 0.12, 1, true);
      }
    },
    stopEffects,
    stop() {
      wanted = false;
      syncMusic();
      stopEffects();
    },
    dispose() {
      disposed = true;
      wanted = false;
      syncMusic();
      stopEffects();
      if (bus) {
        setTimeout(() => {
          bus?.disconnect();
          limiter?.disconnect();
        }, 60);
      }
    },
    get voiceCount() {
      return voices.size;
    },
  };
}
