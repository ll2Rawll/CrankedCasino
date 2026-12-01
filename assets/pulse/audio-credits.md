# Pulse Cut audio

The shell cuts combine short knife, latch, wood, and glass recordings. The air layer uses edited cloth movements. The bomb combines a slowed impact, tin debris, and a low bass transient. [Kenney RPG Audio](https://kenney.nl/assets/rpg-audio) and [Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds) are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The accuracy chimes, score cues, and two synchronized music stems are original arrangements for Pulse Cut. The FLAC assets use lossless 48 kHz PCM. The music file carries the base arrangement in the left channel and the Rush instruments in the right channel. During play they are mixed together and heard in both ears.

Run `python tools/bake-pulse-audio.py` with NumPy, SciPy, and FFmpeg to rebuild the banks and cue offsets. The script uses pinned source revisions of both packs.
