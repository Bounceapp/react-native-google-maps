#!/usr/bin/env bash
# Memory regression test for CVR-13531: react-native-maps leaked a Google Maps renderer (~4 MB)
# on every store open → back, until the app ran out of Java heap after about a minute.
#
# Opens the 300-marker map, runs BATCHES × CYCLES open/back cycles and samples the app's memory
# after each batch. Fails if memory keeps growing past the allowed budget.
#
#   APP_ID=com.usebounce.googlemaps.example ./measure-android.sh
set -euo pipefail

APP_ID=${APP_ID:-com.usebounce.googlemaps.example}
BATCHES=${BATCHES:-6}
CYCLES=${CYCLES:-10}
# Allowed growth between the first and last sample (after warm-up), in MB.
BUDGET_MB=${BUDGET_MB:-15}
DIR=$(cd "$(dirname "$0")" && pwd)
ADB=${ADB:-adb}

sample() {
  # Force a GC so we measure retained memory, not garbage.
  local pid
  pid=$($ADB shell pidof "$APP_ID" | tr -d '\r')
  $ADB shell kill -10 "$pid" >/dev/null 2>&1 || true # SIGUSR1: ART runs a GC
  sleep 2
  $ADB shell dumpsys meminfo "$APP_ID" | awk '
    /Java Heap:/ { java = $3 }
    /Native Heap:/ && !native { native = $3 }
    /Code:/ { code = $2 }
    /Private Other:/ { other = $3 }
    /TOTAL PSS:/ { total = $3 }
    END { printf "%d %d %d %d %d\n", java / 1024, native / 1024, code / 1024, other / 1024, total / 1024 }'
}

echo "Opening the map…"
maestro test -e APP_ID="$APP_ID" "$DIR/../subflows/open-map.yaml" >/dev/null 2>&1

printf "%-8s %8s %8s %8s %8s %8s\n" cycles java_mb native_mb code_mb other_mb total_mb
read -r java native code other total < <(sample)
printf "%-8s %8s %8s %8s %8s %8s\n" 0 "$java" "$native" "$code" "$other" "$total"

baseline=""
for batch in $(seq 1 "$BATCHES"); do
  maestro test -e APP_ID="$APP_ID" -e CYCLES="$CYCLES" "$DIR/open-back-batch.yaml" >/dev/null 2>&1
  read -r java native code other total < <(sample)
  printf "%-8s %8s %8s %8s %8s %8s\n" $((batch * CYCLES)) "$java" "$native" "$code" "$other" "$total"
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
