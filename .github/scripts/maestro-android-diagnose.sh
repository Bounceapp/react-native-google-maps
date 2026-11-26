#!/bin/sh
# Runs each flow on its own; on a failure, dumps what Maestro and UiAutomator see right then.
set -u
out="$GITHUB_WORKSPACE/diag"
mkdir -p "$out"
status=0
cd example/e2e
for i in 1 2 3 4 5 6; do for flow in flows/08-marker-taps.yaml flows/11-nearest-marker.yaml; do
  name=$(basename "$flow" .yaml)-$i
  if ! maestro test -e APP_ID=com.usebounce.googlemaps.example "$flow"; then
    status=1
    maestro hierarchy > "$out/$name.maestro.json" 2>&1 || true
    adb shell uiautomator dump --compressed /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$out/$name.uiautomator-compressed.xml" >/dev/null 2>&1
    adb shell uiautomator dump /sdcard/ui-full.xml >/dev/null 2>&1 && adb pull /sdcard/ui-full.xml "$out/$name.uiautomator.xml" >/dev/null 2>&1
    adb exec-out screencap -p > "$out/$name.png"
    adb shell dumpsys activity top > "$out/$name.activity-top.txt" 2>&1
  fi
done; done
exit $status
