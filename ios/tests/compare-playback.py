#!/usr/bin/env python3
"""Compare the players' measured positions relative to a shared countdown, without account or room data."""
import argparse
import csv
import json
import math
from pathlib import Path
import statistics

# The tested commands are pause at 3 s, seek at 6 s, play at 9 s and reconnection at 19 s.
STABLE = [(1.5, 3), (4.75, 6), (7.7, 9), (10.8, 16), (21, 24)]
CONNECTED = [(0, 16), (19, 24)]
COLUMNS = ["role", "t", "local", "target", "playing", "connected", "rev", "rtt"]


def load(path):
    data = json.loads(path.read_text())
    rows = []
    for sample in data:
        row = {key: float(sample[key]) for key in COLUMNS[1:]}
        if not all(math.isfinite(value) for value in row.values()) or abs(row["t"]) > 60:
            raise ValueError("Invalid sample")
        rows.append(row)
    return rows


def compare(host, guest, windows):
    skew, drift, target = [], [], []
    for x in host:
        if not any(a <= x["t"] < b for a, b in windows):
            continue
        y = min(guest, key=lambda sample: abs(sample["t"] - x["t"]))
        distance = abs(x["t"] - y["t"])
        if distance > 0.18 or not x["connected"] or not y["connected"]:
            continue
        skew.append(distance)
        drift.append(abs(x["local"] - y["local"]))
        target.extend(abs(row["target"] - row["local"]) for row in (x, y))
    if not drift:
        raise ValueError("No matching online pairs")
    print(f"n={len(drift)}  maxSampleOffset={max(skew):.3f}s  median={statistics.median(drift):.3f}s  "
          f"p95={sorted(drift)[int(len(drift)*0.95)]:.3f}s  max={max(drift):.3f}s  maxServerDelta={max(target):.3f}s")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", type=Path)
    parser.add_argument("--guest", type=Path)
    parser.add_argument("--csv", type=Path, default=Path(__file__).with_name("together-samples.csv"))
    args = parser.parse_args()
    if args.host and args.guest:
        host, guest = load(args.host), load(args.guest)
        with args.csv.open("w", newline="") as output:
            writer = csv.DictWriter(output, fieldnames=COLUMNS, lineterminator="\n")
            writer.writeheader()
            for group, samples in (("A", host), ("B", guest)):
                for sample in samples:
                    writer.writerow({"role": group, **{key: round(value, 6) for key, value in sample.items()}})
    elif args.host or args.guest:
        parser.error("Pass both AVPlayer sample files")
    else:
        samples = {"A": [], "B": []}
        with args.csv.open(newline="") as source:
            for row in csv.DictReader(source):
                samples[row["role"]].append({key: float(row[key]) for key in COLUMNS[1:]})
        host, guest = samples["A"], samples["B"]
    for label, windows in (("Steady state", STABLE), ("Including transitions", CONNECTED)):
        print(label)
        compare(host, guest, windows)


if __name__ == "__main__":
    main()
