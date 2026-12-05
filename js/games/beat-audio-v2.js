import { gameAudioContext, unlockAudio, soundOn, musicOn } from '../sound.js?v=036f6822449d';

const base = new URL('../../assets/beat/', import.meta.url);
let manifestPromise;
export const beatTracks = () =>
  (manifestPromise ??= fetch(new URL('../../assets/beat/tracks-v2.json?v=de55b28dcdf2', import.meta.url))
    .then((r) => {
      if (!r.ok) throw Error('Track list unavailable');
      return r.json();
    })
    .catch((e) => {
      manifestPromise = null;
      throw e;
    }));
async function decode(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw Error('Audio download failed');
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoder = new Offline(2, 1, 48000);
  return decoder.decodeAudioData(await r.arrayBuffer());
}
export function createBeatAudio(onInterrupt = () => {}) {
  let buffer = null,
    selected = '',
    meta = null,
    bank = null,
    map = null,
    loading = null,
    loadAbort = null,
    disposed = false,
    source = null,
    musicGain = null,
    context = null;
  let anchor = 0,
    offset = 0,
    running = false,
    preview = false,
    previewEnd = 0,
    generation = 0;
  const voices = new Set(),
    holds = new Map(),
    variations = new Map();
  let lastEffect = 0;
  function acquire() {
    unlockAudio();
    const c = gameAudioContext();
    if (!c) throw Error('Audio is unavailable in this browser');
    if (context !== c) {
      context?.removeEventListener('statechange', interruption);
      context = c;
      context.addEventListener('statechange', interruption);
    }
    return c;
  }
  function interruption() {
    if (running && !preview && context.state !== 'running') onInterrupt();
  }
  function outputClock(at = performance.now()) {
    const c = context;
    if (!c) return 0;
    const stamp = c.getOutputTimestamp?.();
    if (
      stamp &&
      stamp.contextTime > 0 &&
      Number.isFinite(stamp.performanceTime) &&
      Math.abs(performance.now() - stamp.performanceTime) < 500
    )
      return stamp.contextTime + (at - stamp.performanceTime) / 1000;
    const latency = Number.isFinite(c.outputLatency)
      ? c.outputLatency
      : Number.isFinite(c.baseLatency)
        ? c.baseLatency
        : 0;
    return c.currentTime - latency + (at - performance.now()) / 1000;
  }
  async function prepare(track) {
    if (disposed) throw Error('Audio closed');
    if (selected === track.slug && buffer && bank)
      return { meta, warnings: bank ? [] : ['Effects are unavailable; music is ready.'] };
    const id = ++generation;
    loadAbort?.abort();
    stop();
    buffer = null;
    selected = '';
    const abort = new AbortController();
    loadAbort = abort;
    const run = async () => {
      const list = await beatTracks(),
        info = list.find((t) => t.id === track.slug);
      if (!info) throw Error('Track missing');
      let decoded;
      try {
        decoded = await decode(new URL(info.file, base), abort.signal);
      } catch (e) {
        if (abort.signal.aborted) throw e;
        decoded = await decode(new URL(info.fallback, base), abort.signal);
      }
      if (Math.abs(decoded.duration - info.duration) > 0.025) throw Error('Audio timing validation failed');
      if (disposed || id !== generation) throw new DOMException('Track changed', 'AbortError');
      buffer = decoded;
      selected = track.slug;
      meta = info;
      if (!bank)
        try {
          const [cueMap, cues] = await Promise.all([
            fetch(new URL('../../assets/beat/cue-map-v2.json?v=1fb9b4885b7f', import.meta.url), {
              signal: abort.signal,
            }).then((r) => {
              if (!r.ok) throw Error('Effects unavailable');
              return r.json();
            }),
            decode(new URL('../../assets/beat/sfx-v2.flac?v=59231da8bc70', import.meta.url), abort.signal),
          ]);
          if (!disposed && id === generation) {
            map = cueMap;
            bank = cues;
          }
        } catch (e) {
          if (abort.signal.aborted) throw e;
        }
      return { meta, warnings: bank ? [] : ['Effects are unavailable; music is ready.'] };
    };
    // Serialize decoding so rapid song selection cannot retain several 90-second buffers.
    const previous = loading;
    loading = (async () => {
      if (previous) await previous.catch(() => {});
      return run();
    })();
    return loading;
  }
  function fadeVoice(v, when = context?.currentTime || 0) {
    if (v.stopped) return;
    v.stopped = true;
    v.gain.gain.cancelScheduledValues(when);
    v.gain.gain.setTargetAtTime(0, when, 0.006);
    try {
      v.node.stop(when + 0.035);
    } catch {}
  }
  function cue(key, { at, volume = 0.38, rate = 1, loop = false } = {}) {
    if (map?.[selected + '-' + key]) key = selected + '-' + key;
    if (!bank || !map?.[key] || !soundOn() || disposed) return null;
    const c = acquire();
    const variants = map[key],
      index = variations.get(key) || 0;
    variations.set(key, index + 1);
    const [from, duration] = variants[index % variants.length];
    while (voices.size >= 12) {
      const first = voices.values().next().value;
      fadeVoice(first);
      voices.delete(first);
    }
    const node = c.createBufferSource(),
      gain = c.createGain();
    node.buffer = bank;
    node.playbackRate.value = rate;
    gain.gain.value = volume;
    node.connect(gain).connect(c.destination);
    const v = { node, gain, stopped: false };
    voices.add(v);
    node.onended = () => {
      voices.delete(v);
      node.disconnect();
      gain.disconnect();
    };
    if (loop) {
      node.loop = true;
      node.loopStart = from;
      node.loopEnd = from + duration;
      node.start(at ?? c.currentTime, from);
    } else node.start(at ?? c.currentTime, from, duration);
    return v;
  }
  function hit(lane, grade, held = false) {
    if (!selected) return;
    // Paired hits share one accent to avoid doubling the music transient.
    const now = performance.now();
    if (now - lastEffect > 14) {
      cue(selected + '-hit', { volume: grade === 'perfect' ? 0.28 : 0.2 });
      lastEffect = now;
    }
    if (held) {
      release(lane);
      const v = cue(selected + '-hold', { volume: 0.07, loop: true });
      if (v) holds.set(lane, v);
    }
  }
  function release(lane) {
    const v = holds.get(lane);
    if (v) {
      fadeVoice(v);
      holds.delete(lane);
    }
  }
  function stopMusic() {
    const node = source,
      gain = musicGain;
    source = musicGain = null;
    running = false;
    preview = false;
    if (node) {
      const clean = () => {
        node.disconnect();
        gain?.disconnect();
      };
      node.onended = clean;
      try {
        if (context?.state === 'running' && gain) {
          gain.gain.cancelScheduledValues(context.currentTime);
          gain.gain.setTargetAtTime(0, context.currentTime, 0.008);
          node.stop(context.currentTime + 0.04);
        } else {
          node.stop();
          clean();
        }
      } catch {
        clean();
      }
    }
  }
  function stop() {
    stopMusic();
    for (const v of voices) fadeVoice(v);
    holds.clear();
  }
  async function start(track, { from = 0, count = 4, isPreview = false } = {}) {
    if (!buffer || selected !== track.slug) throw Error('Prepare the selected song first');
    const c = acquire();
    await c.resume();
    if (disposed) throw Error('Audio closed');
    if (c.state !== 'running') throw Error('Your device paused the audio. Check the audio output and try again.');
    stopMusic();
    for (const v of voices) fadeVoice(v);
    holds.clear();
    const beat = 60 / track.bpm;
    offset = from;
    anchor = c.currentTime + 0.08 + count * beat;
    source = c.createBufferSource();
    source.buffer = buffer;
    musicGain = c.createGain();
    musicGain.gain.value = musicOn() ? 0.68 : 0;
    source.connect(musicGain).connect(c.destination);
    source.start(anchor, from / 1000);
    running = true;
    preview = isPreview;
    previewEnd = isPreview ? from + 10000 : 0;
    if (count)
      for (let i = 0; i < count; i++)
        cue(i === count - 1 ? 'go' : 'count', { at: anchor - (count - i) * beat, volume: 0.28 });
  }
  function time(at = performance.now()) {
    return running ? (outputClock(at) - anchor) * 1000 + offset : offset;
  }
  function inputTime(event, adjust = 0) {
    let at = Number(event?.timeStamp);
    if (!Number.isFinite(at) || Math.abs(at - performance.now()) > 60000) at = performance.now();
    return time(at) - adjust;
  }
  function pause() {
    offset = Math.max(0, time());
    stop();
    return offset;
  }
  function sync() {
    if (musicGain) musicGain.gain.setTargetAtTime(musicOn() ? 0.68 : 0, context.currentTime, 0.03);
    if (!soundOn()) {
      for (const v of voices) fadeVoice(v);
      holds.clear();
    }
  }
  function update() {
    if (preview && time() >= previewEnd) stopMusic();
  }
  async function calibrate() {
    if (!bank) throw Error('Sound effects are unavailable. Return to songs and retry the download before calibrating.');
    const c = acquire();
    await c.resume();
    if (disposed || c.state !== 'running') throw Error('Your device paused the audio. Try calibration again.');
    stop();
    const start = c.currentTime + 0.4;
    for (let i = 0; i < 12; i++) cue('count', { at: start + i * 0.5, volume: 0.45 });
    return { time: (at) => (outputClock(at) - start) * 1000, duration: 6000 };
  }
  function dispose() {
    disposed = true;
    ++generation;
    loadAbort?.abort();
    stop();
    context?.removeEventListener('statechange', interruption);
    buffer = bank = map = null;
  }
  return {
    prepare,
    start,
    stop,
    pause,
    time,
    inputTime,
    hit,
    release,
    cue,
    sync,
    update,
    calibrate,
    dispose,
    get ready() {
      return !!buffer;
    },
    get selected() {
      return selected;
    },
    get metadata() {
      return meta;
    },
    get running() {
      return running;
    },
  };
}
