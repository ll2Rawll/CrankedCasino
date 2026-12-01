# Beat Bloom music and effects

The current soundtrack is version 2. Each original song is performed from `supabase/functions/beat-score/score-v2.js`. The Python composer and JavaScript chart builder read the same event IDs, pitches, swung beat positions, durations, and arrangement sections. Notes follow performed attacks; holds follow lead sustains. Groove and Rush retain over 95% of the main melodic hook. Chill simplifies the phrases without inventing silent attacks.

| Track | Sound | Playable phrases |
| --- | --- | --- |
| Bloom Current | F♯ minor, 128 BPM. Layered detuned lead, pumping synth chords, syncopated bass, four-on-the-floor drums. | A four-bar hook, octave answers, snare builds, a sustained breakdown, and a returning final drop. |
| Chrome Bounce | C minor, 96 BPM. Expressive electric-piano-style FM lead, ninth chords, low bass, swung hats and layered snares. | Syncopated call-and-response, a half-time breakdown, and drum variations. Offbeat eighths land at 0.58 of the beat in both the recording and chart. |
| Sugar Circuit | D major, 120 BPM. Warm triangle/FM pluck lead, clean guitar, moving bass, bright drums and an upper answering line. | A four-bar melodic hook, anticipation notes, a quieter sustained section, and lifted chorus endings. |

The dry lead remains prominent while the accompaniment ducks under the kick. Controlled stereo delays add depth. Masters target −14.5 LUFS with headroom for gameplay effects. The main audio uses 48 kHz Ogg Opus, under 2 MB per song. A decoder that cannot read Opus loads a lossless FLAC of the same master. Both have identical sample counts and a downbeat at sample zero; lossy waveform correlation may differ by a few samples without an audible timing offset. Only the selected song is decoded in memory.

The mono `sfx-v2.flac` bank has three short, unpitched hit variations per world and a quiet seamless hold texture. These support touch feedback without adding unrelated musical notes. Result and record cues use the selected song's key. `cue-map-v2.json` gives each cue's start and duration in seconds. The audio engine fades hold feedback at press/release and keeps music timing independent of animation.

To rebuild, install Python with NumPy and SciPy, Node, FFmpeg with Opus/FLAC encoders, libfluidsynth 3, and TimGM6mb. Run `python tools/bake-beat-audio-v2.py`, optionally with `--song garden`, `--song chrome`, or `--song sugar`. Set `BEAT_SOUNDFONT` if the font is outside the standard system path. The composer uses helpers from `bake-beat-audio.py`, exports scratch stems for mix inspection, and records score/master SHA-256 hashes in `tracks-v2.json`. Run `node tools/stamp-versions.mjs` afterward.

`tools/test-beat-musical.mjs` verifies score/master provenance, every chart attack and hold endpoint, melodic coverage, and legacy replay compatibility. `tools/test-beat-audio.mjs` verifies actual browser decoding, sample counts, downbeat alignment, and effect boundaries in Chromium or WebKit.

Version 1 assets, manifests, and rules are retained for cached clients and existing battles. New files use `-v2` names and new chart IDs; their competitive records are separate. The original soundtrack can still be rebuilt with `python tools/bake-beat-audio.py`.

Clean guitar uses Tim Brechbill's [TimGM6mb soundfont](https://packages.debian.org/trixie/timgm6mb-soundfont). Leads, bass, chords, percussion, and effects are synthesized by the scripts. The soundfont is an external build dependency distributed under GPL-2; the soundfont itself is not included here. The music contains no excerpts from existing songs.
