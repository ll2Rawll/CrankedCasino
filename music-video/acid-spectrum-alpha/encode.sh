#!/usr/bin/env bash
set -euo pipefail
ffmpeg -y -v warning -i MONEY_MACHINE_WORDS_512_RGBA.mkv -i soundtrack.m4a -map 0:v:0 -map 1:a:0 -c:v libvpx-vp9 -pix_fmt yuva420p -lossless 1 -b:v 0 -deadline good -cpu-used 4 -row-mt 1 -tile-columns 1 -threads 3 -auto-alt-ref 0 -c:a libopus -b:a 192k MONEY_MACHINE_WORDS_ONLY_512.webm
ffmpeg -y -v warning -i MONEY_MACHINE_WORDS_512_RGBA.mkv -i soundtrack.m4a -map 0:v:0 -map 1:a:0 -c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le -alpha_bits 16 -qscale:v 5 -threads 2 -c:a copy -movflags +faststart MONEY_MACHINE_WORDS_ONLY_512_ALPHA.mov
