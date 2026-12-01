# Beat Bloom music and effects

Each song is an original four-beat arrangement composed for its playfield. The audio begins on bar zero. `tracks.json` carries the tempo, sections, and timed accents from the same performance that was rendered to the music file. Accent positions are measured in quarter-note beats from the beginning. Chrome Bounce includes its swing in those positions.

| Track | Ensemble | Musical cues |
| --- | --- | --- |
| Bloom Current | F♯ minor, 128 BPM. Glass mallets, layers of detuned synth chords, syncopated bass, four-on-the-floor drums. | Follow the mallet phrase in the opening, the snare builds approaching bar 24, and the returning lead at bar 40. |
| Chrome Bounce | C minor, 96 BPM. Electric piano ninth chords, muted guitar, staccato horns, sliding low bass, swung hats and ghost snares. | Every second eighth of a pair lands at 0.58 of the beat. The horn answers the backbeat in the hook. |
| Sugar Circuit | D major, 120 BPM. Strummed electric guitar, picked bass, a bright lead, doubled bells, shakers and tambourine. | The guitar anticipates the beat during the verse. The chorus uses a six-note lead phrase, with an answering upper octave in the finale. |

The main audio file uses 48 kHz Ogg Opus. A decoder that cannot read Opus can load the lossless FLAC of the same master. The first downbeat occupies sample zero in both formats. Only one music file needs to be decoded per playthrough.

The left and right channels carry a stereo mix of each complete performance. The accompanying mono effects bank includes three short hit variations and one continuous pitched hold texture per world. `cue-map.json` gives start and duration in seconds. Fade the hold gain at press and release.

To rebuild, install Python with NumPy and SciPy, FFmpeg with its Opus and FLAC encoders, libfluidsynth 3, and TimGM6mb. Run `python tools/bake-beat-audio.py`. The script can also render one arrangement with `--song`. Set `BEAT_SOUNDFONT` if the soundfont lives outside the standard system path.

Selected instruments and percussion are performed with Tim Brechbill's [TimGM6mb soundfont](https://packages.debian.org/trixie/timgm6mb-soundfont). The script also synthesizes and mixes its own bass, chords, percussion and effects. The soundfont is an external build dependency distributed under GPL-2. Its samples are not included here as a soundfont. The music contains no excerpts from existing songs.
