#!/usr/bin/env bash
set -euo pipefail
project=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$project"
out=${KINOTIX_FIRETV_QA_DIR:-dist/firetv-qa}
cache=dist/firetv-cache
signing=dist/firetv-test-signing
android="$ANDROID_SDK_ROOT/platforms/android-34/android.jar"
tools="$ANDROID_SDK_ROOT/build-tools/35.0.0"
if [[ "${1:-}" != --runner-only ]]; then
    KINOTIX_FIRETV_INSTRUMENT=1 KINOTIX_FIRETV_TEST_SIGNING_DIR="$PWD/$signing" \
        KINOTIX_FIRETV_CACHE_DIR="$PWD/$cache" KINOTIX_FIRETV_OUTPUT_DIR="$PWD/dist/firetv" firetv/build.sh --test
fi
mkdir -p "$out/assets"
work=$(mktemp -d "$out/work.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work"/{generated,app,classes,dex}
if [[ ! -s "$out/assets/clip.webm" ]]; then
    ffmpeg -nostdin -v error -f lavfi -i "testsrc2=s=320x180:r=15:d=90" \
        -f lavfi -i "sine=frequency=380:duration=90" -c:v libvpx -deadline realtime \
        -cpu-used 7 -threads 2 -g 15 -b:v 190k -c:a libopus -b:a 32k -y "$out/assets/clip.webm"
fi
if [[ ! -s "$out/assets/other.webm" ]]; then
    ffmpeg -nostdin -v error -i "$out/assets/clip.webm" -t 55 -c copy -y "$out/assets/other.webm"
fi
if [[ ! -s "$out/assets/clip.mp4" ]]; then
    ffmpeg -nostdin -v error -f lavfi -i "testsrc2=s=320x180:r=15:d=90" \
        -f lavfi -i "sine=frequency=380:duration=90" -c:v libx264 -preset ultrafast \
        -threads 2 -g 15 -b:v 190k -c:a aac -b:a 48k -y "$out/assets/clip.mp4"
fi
# The three streams differ only in which of the same original tracks they
# contain. Use real MP4 files, including one with no video track at all.
ffmpeg -nostdin -v error -threads 1 -i "$out/assets/clip.mp4" -map 0:a:0 -vn -c copy \
    -movflags +faststart -y "$out/assets/audio.mp4"
ffmpeg -nostdin -v error -threads 1 -i "$out/assets/clip.mp4" -map 0:v:0 -an -c copy \
    -movflags +faststart -y "$out/assets/muted.mp4"
python3 - "$out/assets" <<'PY'
import json, pathlib, subprocess, sys
for name, types in [('clip', ['video','audio']), ('audio',['audio']), ('muted',['video'])]:
    path = pathlib.Path(sys.argv[1]) / (name + '.mp4')
    media = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries',
        'stream=codec_type:format=duration','-of','json',str(path)]))
    if [track['codec_type'] for track in media['streams']] != types or float(media['format']['duration']) != 90:
        raise ValueError(f'Unexpected MP4 tracks or duration in {name}')
PY
if [[ ! -s "$out/assets/tvproof.m3u8" || ! -s "$out/assets/tvseg020.ts" ]]; then
    (cd "$out/assets" && ffmpeg -nostdin -v error -i clip.mp4 -t 42 -map 0 -codec copy \
        -f hls -hls_time 2 -hls_list_size 0 -hls_flags independent_segments \
        -hls_segment_filename 'tvseg%03d.ts' -y tvproof.m3u8)
fi
if [[ ! -s "$out/assets/optical.mp4" ]]; then
    # A white sentinel, a black sentinel and eleven binary digits encode each
    # displayed frame's index, independently of MediaPlayer.getCurrentPosition().
    code="drawbox=x=0:y=0:w=208:h=24:color=black:t=fill,drawbox=x=0:y=0:w=16:h=24:color=white:t=fill"
    for ((bit=0;bit<11;bit++)); do
        code+=",drawbox=x=$((32 + 16 * bit)):y=0:w=16:h=24:color=white:t=fill:enable='bitand(n,$((1 << bit)))'"
    done
    ffmpeg -nostdin -v error -f lavfi -i "testsrc2=s=320x180:r=15:d=90" \
        -f lavfi -i "sine=frequency=380:duration=90" -vf "$code" -c:v libx264 -preset ultrafast \
        -threads 2 -g 15 -b:v 240k -c:a aac -b:a 48k -y "$out/assets/optical.mp4"
fi
if [[ ! -s "$out/assets/tracks720.mp4" || ! -s "$out/assets/tracks360.mp4" ]]; then
    printf '1\n00:00:00,000 --> 00:00:10,000\nTest\n\n2\n00:00:10,000 --> 00:00:29,000\nKinoTix\n' > "$work/text.srt"
    for h in 360 720; do
        ffmpeg -nostdin -v error -f lavfi -i "color=c=0x251438:s=$((h * 16 / 9))x$h:r=15:d=30" \
            -f lavfi -i "sine=frequency=210:duration=30" -f lavfi -i "sine=frequency=460:duration=30" \
            -i "$work/text.srt" -map 0:v -map 1:a -map 2:a -map 3:s -c:v libx264 -preset ultrafast \
            -g 15 -threads 2 -c:a aac -b:a 48k -c:s mov_text -metadata:s:a:0 language=deu \
            -metadata:s:a:1 language=eng -metadata:s:s:0 language=deu -y "$out/assets/tracks$h.mp4"
    done
fi
"$tools/aapt2" link -I "$android" --manifest firetv/tests/AndroidManifest.xml \
    -A "$out/assets" -0 webm --min-sdk-version 25 --target-sdk-version 34 -o "$work/test.apk"
"$tools/aapt2" compile --dir firetv/app/src/main/res -o "$work/res.zip"
"$tools/aapt2" link -I "$android" --manifest firetv/app/src/main/AndroidManifest.xml \
    --java "$work/generated" --min-sdk-version 25 --target-sdk-version 34 -o "$work/app.apk" "$work/res.zip"
# R.raw.startup_intro is generated in the app build. Only a compile-time declaration is needed here.
sed 's/public final class R {/public final class R { public static final class raw { public static final int startup_intro=0; }/' \
    "$work/generated/de/kinotix/firetv/R.java" > "$work/R.java"
src=firetv/app/src/main/java/de/kinotix/firetv
"$JAVA_HOME/bin/javac" --release 8 -encoding UTF-8 -classpath "$android:$cache/*" -d "$work/app" "$work/R.java" "$src/"*.java
"$JAVA_HOME/bin/javac" --release 8 -encoding UTF-8 -classpath "$android:$cache/*:$work/app" \
    -d "$work/classes" firetv/tests/*.java
"$JAVA_HOME/bin/jar" cf "$work/test.jar" -C "$work/classes" .
"$tools/d8" --lib "$android" --classpath "$work/app" --min-api 25 --output "$work/dex" "$work/test.jar"
zip -q -j "$work/test.apk" "$work/dex/"*.dex
"$tools/zipalign" -f 4 "$work/test.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$signing/kinotix-test.p12" --ks-key-alias kinotix-test \
    --ks-pass "file:$signing/password" --out "$out/runner.apk" "$work/aligned.apk"
"$tools/apksigner" verify --min-sdk-version 25 "$out/runner.apk"
