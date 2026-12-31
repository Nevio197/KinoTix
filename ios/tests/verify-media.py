#!/usr/bin/env python3
"""Check AVPlayer rendition switches, track preservation and adaptive HLS in a test simulator."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time


def sim(*arguments):
    return subprocess.check_output(["xcrun", "simctl", *arguments], text=True).strip()


class LocalMedia(SimpleHTTPRequestHandler):
    gate = threading.Event()

    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == "/resume":
            self.gate.set()
            self.send_response(204)
            self.end_headers()
            return
        if self.path.startswith("/delayed/") and self.path.endswith(".ts"):
            part = Path(self.path).stem.removeprefix("list")
            if part.isdigit() and int(part) >= 3:
                # Withhold every segment after six seconds until the actual player reports a stall.
                self.gate.wait(timeout=24)
        # Keep the stream delayed without changing the Mac's or iPhone's network settings.
        if self.path.endswith(".ts"):
            time.sleep(0.15)
        super().do_GET()


def generate(directory):
    caption = directory / "words.srt"
    caption.write_text("1\n00:00:00,000 --> 00:00:15,000\nKinoTix · Untertitel\n", encoding="utf-8")
    playlist = ["#EXTM3U", "#EXT-X-VERSION:3"]
    for height, bandwidth in [(360, 800000), (720, 2500000)]:
        width = height * 16 // 9
        movie = directory / f"{height}.mp4"
        parts = directory / str(height)
        parts.mkdir()
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc2=size={width}x{height}:rate=24",
            "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100", "-i", str(caption),
            "-map", "0:v:0", "-map", "1:a:0", "-map", "1:a:0", "-map", "2:s:0", "-threads", "2",
            "-t", "20", "-g", "48", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
            "-metadata:s:a:0", "language=deu", "-metadata:s:a:1", "language=eng", "-c:s", "mov_text",
            "-metadata:s:s:0", "language=deu", "-movflags", "+faststart", str(movie)
        ], check=True)
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-i", str(movie), "-map", "0:v:0", "-map", "0:a:0",
            "-c", "copy", "-hls_time", "2", "-hls_list_size", "0", "-f", "hls", str(parts / "list.m3u8")
        ], check=True)
        playlist.extend([f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth},RESOLUTION={width}x{height}", f"{height}/list.m3u8"])
    (directory / "main.m3u8").write_text("\n".join(playlist) + "\n", encoding="ascii")
    shutil.copytree(directory / "360", directory / "delayed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", required=True, help="UDID of an isolated booted iPhone simulator")
    parser.add_argument("--derived", default=None, help="Optional Xcode DerivedData location")
    parser.add_argument("--packages", default=None, help="Optional directory containing Swift package checkouts")
    args = parser.parse_args()
    devices = json.loads(sim("list", "devices", "booted", "--json"))["devices"]
    assert any(d["udid"] == args.device for runtime in devices.values() for d in runtime), "Boot test simulator first"
    with tempfile.TemporaryDirectory(prefix="KinoTix-AV-") as work:
        directory = Path(work)
        media = directory / "fixtures"
        media.mkdir()
        generate(media)
        derived = Path(args.derived) if args.derived else directory / "DerivedData"
        project = Path(__file__).resolve().parents[1] / "KinoTix.xcodeproj"
        command = ["xcodebuild", "-project", str(project), "-scheme", "KinoTix", "-configuration", "Debug",
                   "-destination", "id=" + args.device, "-parallel-testing-enabled", "NO", "-jobs", "3",
                   "-derivedDataPath", str(derived), "ONLY_ACTIVE_ARCH=YES"]
        if args.packages:
            command.extend(["-clonedSourcePackagesDirPath", args.packages])
        subprocess.run(command + ["build-for-testing"], check=True)
        sim("install", args.device, str(derived / "Build/Products/Debug-iphonesimulator/KinoTix.app"))
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(LocalMedia, directory=str(media))) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            data = Path(sim("get_app_container", args.device, "de.kinotix.ios", "data"))
            dest = data / "Library/Caches/KinoTix-QA/adaptive"
            dest.mkdir(parents=True, exist_ok=True)
            for movie in media.glob("*.mp4"):
                shutil.copyfile(movie, dest / movie.name)
            (dest / "port").write_text(str(server.server_port), encoding="ascii")
            try:
                subprocess.run(command + ["test-without-building", "-only-testing:KinoTixTests/KinoTixTests/testLocalRenditionsTracksAndHLS"], check=True)
            finally:
                server.shutdown()
                after = Path(sim("get_app_container", args.device, "de.kinotix.ios", "data"))
                for file in ("360.mp4", "720.mp4", "port"):
                    (after / "Library/Caches/KinoTix-QA/adaptive" / file).unlink(missing_ok=True)


if __name__ == "__main__":
    main()
