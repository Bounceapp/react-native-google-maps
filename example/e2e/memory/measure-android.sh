#!/usr/bin/env bash
# Memory regression test for CVR-13531: react-native-maps leaked a Google Maps renderer (~4 MB)
# on every store open → back, until the app ran out of Java heap after about a minute.
#
# Opens the 300-marker map, runs BATCHES × CYCLES open/back cycles and samples the app's memory
# after each batch. Fails if memory keeps growing past the allowed budget.
#
# The app must be debuggable (debug builds are; the example's release build is made debuggable by
# plugins/withDebuggableRelease.js): forcing a GC goes through `run-as`.
#
#   ANDROID_SERIAL=emulator-5554 APP_ID=com.usebounce.googlemaps.example ./measure-android.sh
set -euo pipefail

APP_ID=${APP_ID:-com.usebounce.googlemaps.example}
BATCHES=${BATCHES:-6}
CYCLES=${CYCLES:-10}
# Allowed growth between the first and last sample (after warm-up), in MB.
BUDGET_MB=${BUDGET_MB:-15}
DIR=$(cd "$(dirname "$0")" && pwd)
# adb reads ANDROID_SERIAL itself; Maestro needs it passed, or it may pick a plugged-in phone.
ADB=${ADB:-adb}
MAESTRO=(maestro)
if [ -n "${ANDROID_SERIAL:-}" ]; then MAESTRO+=(--device "$ANDROID_SERIAL"); fi

if ! $ADB shell run-as "$APP_ID" true >/dev/null 2>&1; then
  echo "FAIL: $APP_ID is not debuggable, so the script can't force a GC (see the header)" >&2
  exit 1
fi

sample() {
  # Force a GC so we measure retained memory, not garbage. SIGUSR1 makes ART collect, but only the
  # app's own uid may send it: `adb shell kill` gets "Operation not permitted".
  local pid
  pid=$($ADB shell pidof "$APP_ID" | tr -d '\r')
  for _ in 1 2; do
    $ADB shell run-as "$APP_ID" kill -10 "$pid" || return 1
    sleep 2
  done
  $ADB shell dumpsys meminfo "$APP_ID" | awk '
    /Java Heap:/ { java = $3 }
    /Native Heap:/ && !native { native = $3 }
    /Code:/ { code = $2 }
    /Private Other:/ { other = $3 }
    /TOTAL PSS:/ { total = $3 }
    /^ *Views:/ { views = $2 }
    END { printf "%d %d %d %d %d %d\n", java / 1024, native / 1024, code / 1024, other / 1024, total / 1024, views }'
}

# Runs a Maestro flow, showing its output only if it fails. On CI, the runner's adb connection to
# the emulator sometimes drops for a moment (logcat: `adbd: host-N: read failed`), which kills
# Maestro's driver mid-flow ("Device server died"), so a failed flow is run once more. A retried
# batch adds a few open/back cycles, which only makes a leak easier to see.
run_flow() {
  local out attempt
  for attempt in 1 2; do
    if out=$("${MAESTRO[@]}" test "$@" 2>&1); then return 0; fi
    echo "Maestro failed (attempt $attempt of 2):" >&2
    printf '%s\n' "$out" >&2
    $ADB wait-for-device
  done
  return 1
}

echo "Opening the map…"
run_flow -e APP_ID="$APP_ID" "$DIR/../subflows/open-map.yaml"

row() { printf "%-8s %8s %8s %8s %8s %8s %8s\n" "$@"; }
row cycles java_mb native_mb code_mb other_mb total_mb views
# Plain assignments, not `< <(sample)`: set -e ignores failures inside process substitutions.
s=$(sample)
read -r java native code other total views <<<"$s"
row 0 "$java" "$native" "$code" "$other" "$total" "$views"

baseline=""
for batch in $(seq 1 "$BATCHES"); do
  run_flow -e APP_ID="$APP_ID" -e CYCLES="$CYCLES" "$DIR/open-back-batch.yaml"
  s=$(sample)
  read -r java native code other total views <<<"$s"
  row $((batch * CYCLES)) "$java" "$native" "$code" "$other" "$total" "$views"
  # The first batch warms caches (icons, tiles, JIT); measure growth from there.
  if [ "$batch" -eq 1 ]; then baseline=$total; fi
done

growth=$((total - baseline))
echo "Growth after warm-up: ${growth} MB over $(((BATCHES - 1) * CYCLES)) cycles (budget ${BUDGET_MB} MB)"
if [ "$growth" -gt "$BUDGET_MB" ]; then
  echo "FAIL: memory keeps growing across store open/back cycles"
  exit 1
fi
echo "PASS"
