#!/bin/bash
# Synthetic H.264 and AAC variants. Generate in an empty directory for
# scripts/quality.electron.cjs, optionally gzip for transport to a test runner.
set -euo pipefail
out="${1:?Output directory required}"
mkdir "$out"
cd "$out"
printf 'WEBVTT\n\n00:00:00.500 --> 00:01:05.000\nGuten Abend\n' >de.vtt
make_video() {
  local width=$1 height=$2 seconds=$3 bitrate=$4 file=$5
  ffmpeg -nostdin -loglevel error -f lavfi -i "color=color=0x284568:s=${width}x${height}:r=15:d=${seconds}" \
    -f lavfi -i 'anullsrc=r=44100:cl=stereo' -map 0:v -map 1:a -map 1:a \
    -filter:v "drawbox=x=20:y=20:w=96:h=72:color=0x81d6a1:t=fill:enable='lt(mod(t,2),1)'" \
    -t "$seconds" -metadata:s:a:0 language=deu -metadata:s:a:1 language=eng \
    -c:v libx264 -preset ultrafast -threads 3 -pix_fmt yuv420p -g 30 -keyint_min 30 -sc_threshold 0 \
    -x264-params 'nal-hrd=cbr:force-cfr=1' -b:v "${bitrate}k" -maxrate "${bitrate}k" -bufsize "${bitrate}k" \
    -c:a aac -b:a 64k -movflags +faststart -map_metadata -1 "$file"
}
make_video 1280 720 240 1750 720.mp4
make_video 640 360 240 540 360.mp4
make_video 640 360 25 340 wrong.mp4
for level in 360 720; do
  ffmpeg -nostdin -loglevel error -i "$level.mp4" -t 38 -map 0:v:0 -map 0:a:0 -c copy \
    -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename "$level-%03d.ts" "$level.m3u8"
done
cat > small.m3u8 <<'M3U'
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=620000,RESOLUTION=640x360,CODECS="avc1.42c01e,mp4a.40.2"
360.m3u8
M3U
cp small.m3u8 index.m3u8
cat >> index.m3u8 <<'M3U'
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720,CODECS="avc1.42c01f,mp4a.40.2"
720.m3u8
M3U
