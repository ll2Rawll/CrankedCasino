# Money Machine — The Machine Dreams

A 60-second portrait lyric film with native 2160×3840 geometry rendering at 60 fps. The supplied stereo audio is copied unchanged into the final master.

This implementation replaces flat text distance fields with extruded, bevelled letter meshes, perspective cameras, shared depth, surface lighting, animated mechanisms and independently moving fragments. All 54 supplied phrase cues are represented, including connecting words. The phrase geometry bends and articulates between vocal accents; its legibility increases near the recorded cue accents.

Eight timed constructions: articulated jaw; mechanical convoy; opening chrome flower; nested frames; branching/checkered optical growth; clock room; reversed room and isolated ALONE; a return combining earlier mechanisms. Letter copies are distributed through these structures, with smaller details moving at different rates.

The companion production treatment is an aspirational design document and original concept storyboard, made before this implementation. Its illustrations are not captured video frames. The renderer uses original procedural geometry and does not literally reproduce those illustrations. It approximates several proposed organic transformations with articulated surfaces, branching structures, spatial type and camera transitions.

Revisions made after visual review: larger main words; tighter multiline spacing; clearer accent timing; reduced letter breakup during accents; stronger highlight contrast and limited color; additional small gears, chains and surface etching; spatial bending and timed camera dives. Three short motion studies and a full review export were used to examine continuity and readability.

## Reproduce

Install `moderngl glcontext numpy pillow`, FFmpeg and Mesa EGL. Run:

```sh
python render.py --width 2160 --fps 60 --duration 60 --output master.mp4
```

`type-meshes.npz` is the precomputed font geometry. Rebuild it with Blender using `blender -b --python build_type.py`. The Anton font license is included.

The GitHub workflow renders 12 separate 5-second sections, concatenates without recompressing, copies the soundtrack, checks all 3,600 frames and color metadata, confirms audio bitstream identity, decodes the entire master while making a smaller playback copy, and publishes both downloads with checksums.
