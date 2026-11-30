#!/usr/bin/env bash
set -euo pipefail
ffmpeg -y -v warning -i MONEY_MACHINE_WORDS_512_RGBA.mkv -i soundtrack.m4a -map 0:v:0 -map 1:a:0 -c:v libvpx-vp9 -pix_fmt yuva420p -crf 22 -b:v 0 -deadline good -cpu-used 4 -row-mt 1 -tile-columns 1 -threads 4 -auto-alt-ref 0 -c:a libopus -b:a 192k COLOR_ENCODE.webm
ffmpeg -y -v warning -i MONEY_MACHINE_WORDS_512_RGBA.mkv -an -vf 'alphaextract,scale=in_range=pc:out_range=pc,format=yuv420p' -c:v libvpx-vp9 -lossless 1 -b:v 0 -deadline good -cpu-used 2 -threads 4 -row-mt 1 -lag-in-frames 0 -g 128 -force_key_frames 'expr:eq(mod(n,128),0)' -auto-alt-ref 0 -color_range pc ALPHA_PLANE_LOSSLESS.webm
python replace_alpha.py COLOR_ENCODE.webm ALPHA_PLANE_LOSSLESS.webm combined-unindexed.webm
ffmpeg -y -v warning -i combined-unindexed.webm -map 0 -c copy MONEY_MACHINE_WORDS_ONLY_512.webm
ffmpeg -y -v warning -i MONEY_MACHINE_WORDS_512_RGBA.mkv -i soundtrack.m4a -map 0:v:0 -map 1:a:0 -c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le -alpha_bits 16 -qscale:v 5 -threads 2 -c:a copy -movflags +faststart MONEY_MACHINE_WORDS_ONLY_512_ALPHA.mov
python verify_alpha.py
