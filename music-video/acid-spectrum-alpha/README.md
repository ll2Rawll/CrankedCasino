# Acid Spectrum — transparent words, 512 × 512

This is the original Acid Spectrum animation with a per-letter alpha channel extracted directly from its signed-distance glyph geometry. All 14 animation systems retain their timing, warps, repeated phrases, original letter colors and compositional transitions. Contour fields, optical background patterns, ribbon fabric, orbit lines, cell rims and other non-letter elements are transparent.

The complete original portrait composition is contained inside a 512×512 square without distortion or cropping. Its image area is 288×512, with transparent side margins. The timeline is 60 seconds at 60 fps.

`render.py` creates a lossless RGBA FFV1 intermediate. `replace_alpha.py` combines timestamp-matched colour and lossless transparency packets, then FFmpeg remuxes the result to rebuild its seek index. Keyframe timing is matched between both streams. The two delivery formats are:

- WebM: VP9 CRF 22 colour in YUV 4:2:0 combined with a separately encoded lossless alpha plane, original soundtrack transcoded to Opus for WebM compatibility.
- MOV: ProRes 4444 with 16-bit alpha coding and the original AAC audio copied unchanged; intended for video editors.

Standard MP4 does not support this alpha delivery. WebM requires an alpha-capable player or compositor. FFmpeg's default native VP9 decoder may ignore the auxiliary alpha stream; use `-c:v libvpx-vp9` before `-i` when decoding or verifying it.

The alpha mask follows letter geometry through scene transitions. Edge antialiasing and transition opacity are retained. RGB outside zero alpha is cleared to black, with no visible background. Preview checkerboards are diagnostic composites and are not baked into either video.

To reproduce, install `moderngl glcontext numpy scipy pillow`, FFmpeg with libvpx and prores_ks, and Mesa EGL; run `python render.py` and the commands in `encode.sh`.
