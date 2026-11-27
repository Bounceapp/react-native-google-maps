#!/usr/bin/env python3
"""Measures marker disappearAnimation 'fade' against instant removal on the bench app (release build).

    ANDROID_SERIAL=emulator-5554 python3 bench/e2e/run-fade-android.py --rounds 3

Each run opens the Benchmark screen with a fade scenario (see FadeScenario in BenchmarkScreen.tsx)
and reads, over the run: the map's own frames (SurfaceFlinger latency of its SurfaceView; gfxinfo
doesn't see the map's GL surface), CPU time per thread (schedstat), and GC lines in logcat.
Emulator numbers say little about a low-end phone: run this on a real device before relying on it.
"""
import argparse
import importlib.util
import json
import os
import re
import statistics
import threading
import time

_spec = importlib.util.spec_from_file_location("run_android", os.path.join(os.path.dirname(__file__), "run-android.py"))
run_android = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(run_android)

SCENARIOS = ["none-pan", "pan", "fadein-pan", "none-single", "single", "fadein-single", "none-readd", "readd"]


def thread_cpu_ms(device, pid):
    """Thread name → ms on CPU so far."""
    out = device.shell(f"for t in /proc/{pid}/task/*; do echo $(cat $t/schedstat) $(cat $t/comm | tr ' ' _); done 2>/dev/null; true")
    totals = {}
    for line in out.splitlines():
        fields = line.split()
        if len(fields) >= 4 and fields[0].isdigit():
            name = re.sub(r"\d+$", "", fields[3]).rstrip("_")
            totals[name] = totals.get(name, 0) + int(fields[0]) / 1e6
    return totals


class MapFrames(threading.Thread):
    """Polls SurfaceFlinger's last-128-frames buffer for the map's surface while a run plays."""

    def __init__(self, device, layer):
        super().__init__(daemon=True)
        self.device, self.layer, self.stop, self.presents, self.period = device, layer, False, set(), None

    def run(self):
        while not self.stop:
            lines = self.device.shell(f"dumpsys SurfaceFlinger --latency '{self.layer}'").splitlines()
            if lines and lines[0].strip().isdigit():
                self.period = int(lines[0]) / 1e6
            for line in lines[1:]:
                fields = line.split()
                if len(fields) == 3 and fields[1] != "0" and not fields[1].startswith("92233720"):
                    self.presents.add(int(fields[1]))
            time.sleep(0.8)

    def summary(self):
        presents = sorted(self.presents)
        gaps = sorted((b - a) / 1e6 for a, b in zip(presents, presents[1:]) if b - a < 5e8)
        if not gaps:
            return {}
        pick = lambda p: gaps[min(len(gaps) - 1, int(p * len(gaps)))]
        return {"map_frames": len(gaps), "map_p90": pick(0.9), "map_p99": pick(0.99)}


def scenario(device, scenario, count):
    device.restart()
    device.shell("am", "start", "-W", "-a", "android.intent.action.VIEW", "-d",
                 f"'rngooglemapsbench://bench/react-native-google-maps/{count}?fade={scenario}'")
    device.wait_for("bench", r"phase:ready", timeout=120)
    time.sleep(3)
    pid = device.shell("pidof", device.app_id).strip()
    layer = re.search(r"SurfaceView\[" + re.escape(device.app_id) + r"/[^\]]*\]\(BLAST\)#\d+",
                      device.shell("dumpsys", "SurfaceFlinger", "--list"))
    frames = MapFrames(device, layer.group(0)) if layer else None
    device.adb("logcat", "-c")
    before = thread_cpu_ms(device, pid)
    if frames:
        frames.start()
    device.tap("run")
    device.wait_for("bench", r"phase:done", timeout=120)
    after = thread_cpu_ms(device, pid)
    if frames:
        frames.stop = True
        frames.join()
    cpu = {name: after[name] - before.get(name, 0) for name in after}
    gc = sum("GC freed" in line for line in device.adb("logcat", "-d", f"--pid={pid}").splitlines())
    return {
        **(frames.summary() if frames else {}),
        "main_cpu_ms": cpu.get(device.app_id[-15:], 0),
        "gl_cpu_ms": cpu.get("GLThread", 0),
        "process_cpu_ms": sum(cpu.values()),
        "gc": gc,
        "pss_mb": device.pss_mb(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serial", default=os.environ.get("ANDROID_SERIAL", "emulator-5554"))
    parser.add_argument("--adb", default=os.environ.get("ADB", os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")))
    parser.add_argument("--app-id", default="com.usebounce.googlemaps.bench")
    parser.add_argument("--scenarios", nargs="+", default=SCENARIOS, choices=SCENARIOS)
    parser.add_argument("--count", type=int, default=200)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--out", default=None, help="JSON file for every sample")
    args = parser.parse_args()

    device = run_android.Device(args.adb, args.serial, args.app_id)
    scenario(device, "none-pan", args.count)  # warm-up: fills the tile cache
    samples = {}
    for _ in range(args.rounds):
        # Interleaved, so thermal state and tile cache don't favour whichever ran last.
        for name in args.scenarios:
            samples.setdefault(name, []).append(scenario(device, name, args.count))
            if args.out:
                with open(args.out, "w") as f:
                    json.dump(samples, f, indent=2)

    keys = ["map_frames", "map_p90", "map_p99", "main_cpu_ms", "gl_cpu_ms", "process_cpu_ms", "gc", "pss_mb"]
    print(f"\nAndroid, {device.shell('getprop', 'ro.product.model').strip()}, {args.count} markers, medians of {args.rounds} rounds\n")
    print("| scenario | " + " | ".join(keys) + " |")
    print("|---" * (len(keys) + 1) + "|")
    for name, runs in samples.items():
        medians = [statistics.median([r[k] for r in runs if r.get(k) is not None] or [0]) for k in keys]
        print(f"| {name} | " + " | ".join(f"{m:.1f}" for m in medians) + " |")


if __name__ == "__main__":
    main()
