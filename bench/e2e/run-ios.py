#!/usr/bin/env python3
"""Runs the bench app's Benchmark screen on the iOS simulator and collects the numbers.

Maestro drives the screen (ios-run.yaml, ios-loop.yaml); the app POSTs its metrics to a small
HTTP server started here when a run is done. Memory is the simulator process's resident size as
seen from the host. There is no CLI access to UI-thread frame timing on the simulator, so only
the JS-thread frame drops the screen counts itself are reported.

An iOS build links one library (see ../app.config.ts), so say which flavour is installed:
--lib react-native-google-maps (default) measures react-native-google-maps, --lib rn-maps measures react-native-maps' `image`
and child-view markers. For a comparison install both flavours and run twice.

    python3 bench/e2e/run-ios.py --udid <simulator udid> --count 300 2000
    python3 bench/e2e/run-ios.py --udid <simulator udid> --lib rn-maps --count 300 2000

Needs a Release build of that flavour installed on the simulator (see AGENTS.md).
"""
import argparse
import json
import os
import statistics
import subprocess
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

# Bundle ids as app.config.ts derives them, and the libraries each flavour links.
FLAVOURS = {
    "@bounceapp/react-native-google-maps": {"app_id": "com.usebounce.googlemaps.bench", "libs": ["@bounceapp/react-native-google-maps"]},
    "rn-maps": {"app_id": "com.usebounce.googlemaps.bench.rnmaps", "libs": ["rn-maps-image", "rn-maps-view"]},
}
FLOWS = Path(__file__).resolve().parent


class Collector:
    """Receives one JSON result per run from the app."""

    def __init__(self, port):
        self.results = []
        collector = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                collector.results.append(json.loads(body))
                self.send_response(204)
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", port), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def wait(self, seen, timeout):
        deadline = time.time() + timeout
        while time.time() < deadline:
            if len(self.results) > seen:
                return self.results[-1]
            time.sleep(0.5)
        raise TimeoutError(f"the app did not report within {timeout}s")


class Simulator:
    def __init__(self, udid, app_id):
        self.udid = udid
        self.app_id = app_id
        self.env = dict(os.environ)
        # Maestro needs a JDK; Android Studio's is the one this repo's docs assume.
        self.env.setdefault("JAVA_HOME", "/Applications/Android Studio.app/Contents/jbr/Contents/Home")

    def maestro(self, flow, **env):
        env = {"APP_ID": self.app_id, **env}
        cmd = ["maestro", "--device", self.udid, "test", *[f"-e{k}={v}" for k, v in env.items()], str(FLOWS / flow)]
        # Maestro's iOS driver sometimes fails to connect on the first try; a re-run fixes it.
        for attempt in range(3):
            run = subprocess.run(cmd, capture_output=True, text=True, env=self.env)
            if run.returncode == 0:
                return
            print(f"maestro attempt {attempt + 1} failed, retrying", file=sys.stderr)
            time.sleep(3)
        raise RuntimeError(f"maestro failed:\n{run.stdout[-2000:]}\n{run.stderr[-2000:]}")

    def pid(self):
        """The app's pid, from the simulator's launchd: both flavours share a process name, so
        look the bundle id up rather than pgrep a name. Labels read `UIKitApplication:<id>[…]`."""
        out = subprocess.run(["xcrun", "simctl", "spawn", self.udid, "launchctl", "list"], capture_output=True, text=True).stdout
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 3 and parts[0].isdigit() and parts[2].startswith(f"UIKitApplication:{self.app_id}["):
                return parts[0]
        return None

    def rss_mb(self):
        pid = self.pid()
        if not pid:
            return None
        # Simulator apps are host processes, so ps on the Mac sees them.
        rss = subprocess.run(["ps", "-o", "rss=", "-p", pid], capture_output=True, text=True).stdout.strip()
        return int(rss) / 1024 if rss else None

    def model(self):
        out = subprocess.run(["xcrun", "simctl", "list", "devices", "-j"], capture_output=True, text=True).stdout
        for devices in json.loads(out)["devices"].values():
            for d in devices:
                if d["udid"] == self.udid:
                    return d["name"]
        return self.udid


def scenario(sim, collector, lib, count):
    """One measured run from a fresh process."""
    seen = len(collector.results)
    sim.maestro("ios-run.yaml", LIB=lib, COUNT=count)
    result = collector.wait(seen, timeout=30)
    time.sleep(2)
    return {**result, "rss_mb": sim.rss_mb()}


def open_back_loop(sim, lib, count, loops):
    """Memory growth from opening and leaving the screen `loops` times after a first, baseline
    cycle: the first map pays for the SDK's renderer and tile cache once."""
    sim.maestro("ios-launch.yaml")
    sim.maestro("ios-loop.yaml", LIB=lib, COUNT=count, LOOPS=1)
    time.sleep(3)
    before = sim.rss_mb()
    sim.maestro("ios-loop.yaml", LIB=lib, COUNT=count, LOOPS=loops)
    time.sleep(3)
    return {"loop_before_mb": before, "loop_after_mb": sim.rss_mb()}


def median(samples, key):
    values = [s[key] for s in samples if s.get(key) is not None]
    return statistics.median(values) if values else None


def fmt(value, digits=0):
    return "–" if value is None else f"{value:.{digits}f}"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--udid", required=True)
    parser.add_argument("--lib", choices=FLAVOURS, default="@bounceapp/react-native-google-maps", help="the installed flavour (BENCH_IOS_LIB)")
    parser.add_argument("--app-id", default=None, help="overrides the flavour's bundle id (BENCH_IOS_BUNDLE_ID)")
    parser.add_argument("--port", type=int, default=8765, help="must match DEFAULT_REPORT in BenchmarkScreen.tsx")
    parser.add_argument("--libs", nargs="+", default=None, help="defaults to what the flavour links")
    parser.add_argument("--count", nargs="+", type=int, default=[300, 2000])
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--loops", type=int, default=8)
    parser.add_argument("--warmup", type=int, default=1)
    parser.add_argument("--out", default=None)
    args = parser.parse_args()

    flavour = FLAVOURS[args.lib]
    libs = args.libs or flavour["libs"]
    sim = Simulator(args.udid, args.app_id or flavour["app_id"])
    collector = Collector(args.port)
    results = {}

    def save():
        # Every sample is written as it comes in, so a failed step late in the run loses nothing.
        if args.out:
            with open(args.out, "w") as f:
                json.dump({"when": datetime.now().isoformat(), "args": vars(args), "results": {f"{l}:{c}": s for (l, c), s in results.items()}}, f, indent=2)

    for count in args.count:
        for _ in range(args.warmup):
            print(f"warm-up ×{count}", file=sys.stderr)
            scenario(sim, collector, libs[0], count)
        for round_ in range(args.rounds):
            for lib in libs:
                print(f"round {round_ + 1}/{args.rounds} {lib} ×{count}", file=sys.stderr)
                results.setdefault((lib, count), []).append(scenario(sim, collector, lib, count))
                save()
        if args.loops:
            for lib in libs:
                print(f"open/back loop {lib} ×{count}", file=sys.stderr)
                try:
                    results.setdefault((lib, count), []).append(open_back_loop(sim, lib, count, args.loops))
                except RuntimeError as error:
                    # Maestro's XCUITest driver gives up snapshotting a view hierarchy with
                    # thousands of accessible markers; the measured rounds above still stand.
                    print(f"open/back loop {lib} ×{count} not measured: {str(error).splitlines()[0]}", file=sys.stderr)
                save()

    print(f"\niOS simulator ({sim.model()}), {args.lib} build, medians of {args.rounds} rounds\n")
    print(f"| library | markers | mount commit ms | update commit ms | ready ms | first idle ms | JS frames dropped | RSS MB | +MB after open/back ×{args.loops} |")
    print("|---|---|---|---|---|---|---|---|---|")
    for (lib, count), samples in results.items():
        loop = next((s for s in samples if "loop_after_mb" in s), None)
        growth = loop["loop_after_mb"] - loop["loop_before_mb"] if loop and None not in (loop["loop_after_mb"], loop["loop_before_mb"]) else None
        print(
            f"| {lib} | {count} | {fmt(median(samples, 'commit'))} | {fmt(median(samples, 'update'), 1)} | "
            f"{fmt(median(samples, 'ready'))} | {fmt(median(samples, 'idle'))} | {fmt(median(samples, 'jsDrops'))}/{fmt(median(samples, 'jsFrames'))} | "
            f"{fmt(median(samples, 'rss_mb'))} | {fmt(growth, 1)} |"
        )

    if args.out:
        print(f"\nsamples: {args.out}")


if __name__ == "__main__":
    main()
