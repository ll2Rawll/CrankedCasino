# Acid Spectrum — true square, words only

The composition is rebuilt in a native square coordinate field. There is no portrait matte, contain-fit calculation, fixed side padding or stretched portrait image. Large phrases use the square directly. Repeated words on tunnels, globes, folded facets, ribbons and lens cells are enlarged and redistributed for readability at 512×512.

Deliverables are native 4096×4096 and 512×512 transparent WebM files, both 60 seconds at 60 fps. The 4K master is rendered directly at 4096×4096, not enlarged from the smaller file. Both use the same composition and timed lyrics. Colour is VP9; the separate full-range alpha plane is encoded losslessly and muxed into standard WebM AlphaMode 1. The supplied audio is preserved as musical content and converted to Opus for WebM compatibility.

Only the signed-distance glyph geometry contributes opacity. Non-letter backgrounds, optical contour fields, panel surfaces and rims have zero alpha. Antialiased letter edges and transitions remain smooth.

Each rendered frame's native alpha is hashed. Every encoded section is decoded and checked against those hashes. Final assembly copies the verified VP9 packets without re-encoding, checks all 3,600 colour/alpha packet hashes, verifies 1:1 dimensions and 60 fps, and confirms there are no fixed portrait margins across the animation.

The source uses larger 3072-pixel glyph fields and 4096×512 line fields to preserve curved letter contours at 4K. The original procedural shader style, lyric timing and palette are retained with square-specific layout changes.

Install Mesa EGL, FFmpeg with libvpx-vp9, and Python packages moderngl, glcontext, numpy, scipy and pillow. `render.py` makes a lossless RGBA intermediate and optional native-alpha reference hashes. `encode_part.py` produces and verifies one transparent section; `assemble.py` creates the final audio-synchronized file from those verified sections.
