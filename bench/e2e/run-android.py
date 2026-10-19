#!/usr/bin/env python3
"""Runs the bench app's Benchmark screen for each library and collects the numbers.

Drives the app through adb + uiautomator (no Maestro, no extra dependencies) and reads
frame timing (dumpsys gfxinfo) and memory (dumpsys meminfo) around each run. Everything the
runs need is on the device beforehand: a release build with the JS bundle embedded, and map
tiles cached by a warm-up pass, so the network is out of the picture.

    ANDROID_SERIAL=emulator-5554 python3 bench/e2e/run-android.py --count 300 2000

Prints a markdown table of medians over --rounds, and writes every sample as JSON to --out.
"""
import argparse
import json
import os
import re
import statistics
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime

LIBS = ["@bounceapp/react-native-google-maps", "rn-maps-image", "rn-maps-view"]


class Device:
    def __init__(self, adb, serial, app_id):
        self.adb_path = adb
        self.serial = serial
        self.app_id = app_id

    def adb(self, *args, check=True):
        cmd = [self.adb_path, "-s", self.serial, *args]
        return subprocess.run(cmd, capture_output=True, text=True, check=check).stdout

    def shell(self, *args):
        return self.adb("shell", *args)

    # --- UI -------------------------------------------------------------------------------

    def dump(self):
        """The current view hierarchy as XML nodes."""
        out = self.adb("exec-out", "uiautomator", "dump", "/dev/tty", check=False)
        start, end = out.find("<?xml"), out.rfind("</hierarchy>")
        if start < 0 or end < 0:
            return []
        return list(ET.fromstring(out[start : end + len("</hierarchy>")]).iter("node"))

    def find(self, test_id):
        # React Native exposes testID as the resource-id; older versions as content-desc.
        for node in self.dump():
            if node.get("resource-id") == test_id or node.get("content-desc") == test_id:
                return node
        return None

    def wait_for(self, test_id=None, text=None, timeout=60):
        """Waits until a node with `test_id` exists (and its text matches `text`, if given)."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            node = self.find(test_id)
            if node is not None and (text is None or re.search(text, node.get("text") or "")):
                return node.get("text") or ""
            time.sleep(0.5)
        raise TimeoutError(f"{test_id} {text or ''} not seen within {timeout}s")

    def tap(self, test_id, timeout=60):
        self.wait_for(test_id, timeout=timeout)
        node = self.find(test_id)
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        self.shell("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))

    def back(self):
        self.shell("input", "keyevent", "4")

    # --- App ------------------------------------------------------------------------------

    def restart(self):
        """A fresh process for every measurement, so memory starts from the same baseline."""
        self.shell("am", "force-stop", self.app_id)
        time.sleep(1)
        self.shell("am", "start", "-W", "-n", f"{self.app_id}/.MainActivity")
        self.wait_for("bench-home", timeout=90)

    # --- Metrics --------------------------------------------------------------------------

    def gfx_reset(self):
        self.shell("dumpsys", "gfxinfo", self.app_id, "reset")

    def gfx(self):
        out = self.shell("dumpsys", "gfxinfo", self.app_id)
        pick = lambda pattern: float(m.group(1)) if (m := re.search(pattern, out)) else None
        return {
            "frames": pick(r"Total frames rendered: (\d+)"),
            "janky_pct": pick(r"Janky frames: \d+ \(([\d.]+)%\)"),
            "p50": pick(r"50th percentile: (\d+)ms"),
            "p90": pick(r"90th percentile: (\d+)ms"),
            "p99": pick(r"99th percentile: (\d+)ms"),
        }

    def pss_mb(self):
        out = self.shell("dumpsys", "meminfo", self.app_id)
        m = re.search(r"TOTAL PSS:\s+(\d+)", out) or re.search(r"^\s*TOTAL\s+(\d+)", out, re.M)
        return int(m.group(1)) / 1024 if m else None


def parse_status(text):
    """`lib:react-native-google-maps n:300 phase:done commit:12 update:3 ready:400 idle:900` → numbers."""
    values = dict(re.findall(r"(\w+):([\w./-]+)", text))
    number = lambda key: float(values[key]) if values.get(key, "-") != "-" else None
    metrics = {k: number(k) for k in ("commit", "update", "ready", "idle")}
    if "/" in values.get("jsdrops", ""):
        drops, frames = values["jsdrops"].split("/")
        metrics.update(jsDrops=float(drops), jsFrames=float(frames))
    return metrics


def scenario(device, lib, count):
    """One measured run: open the screen, let it settle, run the sequence, read everything."""
    device.restart()
    device.tap(f"bench-{lib}-{count}")
    device.wait_for("bench", r"phase:ready", timeout=120)
    time.sleep(2)
    device.gfx_reset()
    device.tap("run")
    status = device.wait_for("bench", r"phase:done", timeout=120)
    gfx = device.gfx()
    time.sleep(2)
    return {**parse_status(status), **gfx, "pss_mb": device.pss_mb()}


def open_back_loop(device, lib, count, loops):
    """Memory growth from opening and leaving the screen `loops` times.

    The baseline is taken after the first cycle, not before any map existed: the first map pays
    for the SDK's renderer and tile cache once, and only growth after that points at a leak.
    """
    device.restart()
    before = None
    for i in range(loops + 1):
        device.tap(f"bench-{lib}-{count}")
        device.wait_for("bench", r"phase:ready", timeout=120)
        time.sleep(1)
        device.back()
        device.wait_for("bench-home")
        if i == 0:
            time.sleep(3)
            before = device.pss_mb()
    time.sleep(3)
    return {"loop_before_mb": before, "loop_after_mb": device.pss_mb()}


def median(samples, key):
    values = [s[key] for s in samples if s.get(key) is not None]
    return statistics.median(values) if values else None


def fmt(value, digits=0):
    if value is None:
        return "–"
    return f"{value:.{digits}f}"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serial", default=os.environ.get("ANDROID_SERIAL", "emulator-5554"))
    parser.add_argument("--adb", default=os.environ.get("ADB", os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")))
    parser.add_argument("--app-id", default="com.usebounce.googlemaps.bench", help="BENCH_ANDROID_PACKAGE if you set it")
    parser.add_argument("--libs", nargs="+", default=LIBS, choices=LIBS)
    parser.add_argument("--count", nargs="+", type=int, default=[300, 2000])
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--loops", type=int, default=8, help="open/back iterations for the memory test; 0 skips it")
    parser.add_argument("--warmup", type=int, default=1, help="discarded runs that fill the tile cache")
    parser.add_argument("--out", default=None, help="JSON file for every sample")
    args = parser.parse_args()

    device = Device(args.adb, args.serial, args.app_id)
    results = {}

    def save():
        # Every sample is written as it comes in, so a failed step late in the run loses nothing.
        if args.out:
            with open(args.out, "w") as f:
                json.dump({"when": datetime.now().isoformat(), "args": vars(args), "results": {f"{l}:{c}": s for (l, c), s in results.items()}}, f, indent=2)

    for count in args.count:
        for _ in range(args.warmup):
            print(f"warm-up ×{count}", file=sys.stderr)
            scenario(device, args.libs[0], count)
        for round_ in range(args.rounds):
            # Interleave libraries so thermal state and tile cache don't favour whichever ran last.
            for lib in args.libs:
                print(f"round {round_ + 1}/{args.rounds} {lib} ×{count}", file=sys.stderr)
                results.setdefault((lib, count), []).append(scenario(device, lib, count))
                save()
        if args.loops:
            for lib in args.libs:
                print(f"open/back loop {lib} ×{count}", file=sys.stderr)
                results.setdefault((lib, count), []).append(open_back_loop(device, lib, count, args.loops))
                save()

    print(f"\nAndroid, {device.shell('getprop', 'ro.product.model').strip()}, medians of {args.rounds} rounds\n")
    print("| library | markers | mount commit ms | update commit ms | ready ms | first idle ms | JS frames dropped | UI p90 ms | UI p99 ms | PSS MB | +MB after open/back ×" + str(args.loops) + " |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for (lib, count), samples in results.items():
        growth = None
        loop = next((s for s in samples if "loop_after_mb" in s), None)
        if loop and loop["loop_after_mb"] is not None and loop["loop_before_mb"] is not None:
            growth = loop["loop_after_mb"] - loop["loop_before_mb"]
        print(
            f"| {lib} | {count} | {fmt(median(samples, 'commit'))} | {fmt(median(samples, 'update'), 1)} | "
            f"{fmt(median(samples, 'ready'))} | {fmt(median(samples, 'idle'))} | {fmt(median(samples, 'jsDrops'))}/{fmt(median(samples, 'jsFrames'))} | "
            f"{fmt(median(samples, 'p90'))} | {fmt(median(samples, 'p99'))} | {fmt(median(samples, 'pss_mb'))} | {fmt(growth, 1)} |"
        )

    if args.out:
        print(f"\nsamples: {args.out}")


if __name__ == "__main__":
    main()
