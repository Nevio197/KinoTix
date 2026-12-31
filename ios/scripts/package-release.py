#!/usr/bin/env python3
"""Build a public, unsigned iPhone archive and an ad hoc signed iOS Simulator bundle."""
import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import re
import subprocess
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[2]
IOS = ROOT / "ios"
OUTPUT = ROOT / "dist/ios"


def checked(*args):
    subprocess.run([str(x) for x in args], check=True)


def check_app(app, simulator):
    info = plistlib.loads((app / "Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != "de.kinotix.ios" or "TeamIdentifier" in info:
        raise ValueError("This is not the public iPhone target")
    if not any("kinotix" in row["CFBundleURLSchemes"] for row in info["CFBundleURLTypes"]):
        raise ValueError("Together invitation scheme missing")
    if (app / "embedded.mobileprovision").exists() or (not simulator and (app / "_CodeSignature").exists()):
        raise ValueError("A signed device build or personal profile cannot be published")
    account = json.loads((app / "Supabase.json").read_text())
    if (set(account) != {"url", "publishableKey"} or
            not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co/?", account["url"]) or
            not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", account["publishableKey"])):
        raise ValueError("Missing or invalid public account settings")
    for name in ("film-data.json", "film-model.json", "FILM-NOTICES.txt", "startup-intro.mp4"):
        source = (ROOT / "assets" if name.endswith(".mp4") else IOS / "KinoTix") / name
        if source.read_bytes() != (app / name).read_bytes():
            raise ValueError("Incorrect bundled resource " + name)
    for file in app.rglob("*"):
        if file.suffix in {".xctest", ".mobileconfig", ".pem", ".p12", ".mobileprovision"}:
            raise ValueError("Private or test-only file in app")
        if file.is_file() and file.suffix not in {".mp4", ".car"}:
            payload = file.read_bytes()
            if any(value in payload for value in (b"/Users/", b"sb_secret_", b"KinoTix-QA", b"qa@example.invalid")):
                raise ValueError("Private or test-only data in " + file.name)
    checked("xcrun", "lipo", "-verify_arch", "arm64", app / "KinoTix")
    if simulator:
        checked("codesign", "--verify", "--deep", "--strict", app)
    return info["CFBundleShortVersionString"]


def build(derived_root, packages, simulator):
    platform = "iphonesimulator" if simulator else "iphoneos"
    title = "iOS Simulator" if simulator else "iOS"
    derived = derived_root / ("PublicSim" if simulator else "PublicDevice")
    settings = ["ONLY_ACTIVE_ARCH=NO"] if simulator else ["CODE_SIGNING_REQUIRED=NO", "CODE_SIGNING_ALLOWED=NO"]
    checked("xcodebuild", "-project", IOS / "KinoTix.xcodeproj", "-scheme", "KinoTix",
            "-configuration", "Release", "-destination", "generic/platform=" + title,
            "-derivedDataPath", derived, "-clonedSourcePackagesDirPath", packages, "-jobs", "3",
            *settings, "build")
    product = derived / "Build/Products" / ("Release-" + platform) / "KinoTix.app"
    with tempfile.TemporaryDirectory(prefix="stage.", dir=derived) as temp:
        staging = Path(temp)
        parent = staging if simulator else staging / "Payload"
        parent.mkdir(exist_ok=True)
        app = parent / "KinoTix.app"
        checked("ditto", "--norsrc", "--noextattr", "--noacl", product, app)
        # Exclude debug symbols containing absolute local paths, even for Xcode's non-archive builds.
        checked("xcrun", "strip", "-S", "-x", app / "KinoTix")
        if simulator:
            checked("codesign", "--force", "--sign", "-", "--timestamp=none", app)
        version = check_app(app, simulator)
        archive = staging / "package.zip"
        checked("ditto", "-c", "-k", "--norsrc", "--noextattr", "--noacl", "--keepParent",
                app if simulator else parent, archive)
        with zipfile.ZipFile(archive) as contents:
            if contents.testzip() is not None:
                raise ValueError("Archive verification failed")
        unpack = staging / "checked"
        checked("ditto", "-x", "-k", archive, unpack)
        check_app((unpack if simulator else unpack / "Payload") / "KinoTix.app", simulator)
        name = "iOS-Simulator.zip" if simulator else "iPhone-unsigned.ipa"
        dest = OUTPUT / f"KinoTix-{version}-{name}"
        archive.replace(dest)
        print(hashlib.sha256(dest.read_bytes()).hexdigest(), dest.name, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--derived", type=Path, default=ROOT / "dist/ios-work")
    parser.add_argument("--packages", type=Path, default=ROOT / "dist/ios-work/Dependencies")
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for simulator in (False, True):
        build(args.derived.resolve(), args.packages.resolve(), simulator)
