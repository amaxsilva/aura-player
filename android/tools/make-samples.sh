#!/usr/bin/env bash
# Gera amostras locais de mídia p/ testar os formatos do player nativo
# (HLS, MPEG-TS puro, MP4, MKV e HEVC) sem depender de servidor externo.
# Uso: ./make-samples.sh [pasta-de-saida]   (requer ffmpeg)
set -euo pipefail
OUT="${1:-$(cd "$(dirname "$0")" && pwd)/samples}"
mkdir -p "$OUT"
SRC=(-f lavfi -i "testsrc2=size=640x360:rate=25:duration=4"
     -f lavfi -i "sine=frequency=880:duration=4")
ffmpeg -y -v error "${SRC[@]}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$OUT/sample.mp4"
ffmpeg -y -v error "${SRC[@]}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$OUT/sample.mkv"
ffmpeg -y -v error "${SRC[@]}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -f mpegts "$OUT/sample.ts"
ffmpeg -y -v error "${SRC[@]}" -c:v libx265 -pix_fmt yuv420p -tag:v hvc1 -c:a aac -shortest "$OUT/sample-hevc.mp4"
ffmpeg -y -v error "${SRC[@]}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest \
  -f hls -hls_time 2 -hls_list_size 0 -hls_segment_filename "$OUT/seg%d.ts" "$OUT/sample.m3u8"
ls -lh "$OUT"
