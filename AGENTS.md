# AGENTS.md

Guide for agents working on react-native-google-maps. Read [docs/DESIGN.md](docs/DESIGN.md) for the reasons
behind the design. This file covers how to work in the repo.

## What this is

An Expo module that renders Google Maps on Android (Maps SDK), iOS (Maps SDK, **not** Apple
Maps) and web (Maps JS API) behind one TypeScript API. It replaces react-native-maps in the
Bounce apps (`@bounce/map` in the Bounce monorepo), mainly because of an Android memory leak
(CVR-13531) and slowness with hundreds of markers.

## Principles: check every change against these

1. **Lightweight.** Use what the SDKs already do. Only write code that adds something the SDKs
   don't (diffing, lifecycle wiring, fixing an SDK bug). Don't add features until a consumer
   needs them.
2. **Low overhead.** No React view per marker. Only changed markers cross the bridge. No
   per-frame events (`onCameraIdle` fires once per move, on purpose).
3. **Platform parity.** A feature isn't done until it works on Android, iOS and web, or the
   difference is documented in the README's platform table.
4. **Tested.** Every change needs unit tests for its logic and an E2E flow for its behaviour, on
   all platforms it touches.

## Layout

```
src/
  types.ts              public API: props, ref, data types (keep the docs on these current)
  GoogleMap.tsx         native component: diffs markers/shapes, waits for onMapReady, ref commands
  GoogleMap.web.tsx     web component on the Maps JS API (same props and behaviour)
  internal/diff.ts      Differ: id-keyed diff, shared by all platforms
  internal/wire.ts      flat shapes sent to native (WireMarker, WirePolyline, WirePolygon, WireCircle)
  internal/fitBounds.ts fitBounds in Web Mercator maths (SDK helpers can't do per-side padding)
  internal/webLayers.ts web marker and shape layers
android/src/main/java/com/usebounce/googlemaps/
  RNGoogleMapsView.kt        MapView host: props, markers, camera, events, hit testing
  MapLifecycle.kt       MapView lifecycle state machine (onCreate runs exactly once)
  MapHostWiring.kt      feeds it: attach/detach debounce, host lifecycle, drop (unit tested)
  FeatureLayer.kt       id → SDK object registry (pure, unit tested)
  MarkerHitTest.kt      zIndex-aware tap resolution (pure, unit tested)
  IconLoader.kt         process-wide icon cache
  Records.kt            @OptimizedRecord types matching src/internal/wire.ts
ios/
  RNGoogleMapsView.swift     GMSMapView host (mirrors the Android view)
  FeatureLayer.swift, Geometry.swift   pure, unit tested via ios/Package.swift
example/                Expo app used for development and all E2E suites (depends on react-native-google-maps only)
  e2e/flows/*.yaml      Maestro (iOS + Android); e2e/subflows/ holds shared steps
  e2e/web/*.spec.ts     Playwright
  e2e/memory/           Android memory regression script
bench/                  separate Expo app for measurements; links react-native-maps as well
  src/BenchmarkScreen.tsx   N markers through each library, reports commit/ready/frame numbers
  e2e/run-android.py    drives it with uiautomator, reads dumpsys (frame times, memory)
  e2e/run-ios.py        drives it with the Maestro flows next to it; the app POSTs its numbers
build/                  `pnpm build` output (gitignored, published): never edit it
.tool-versions, pnpm-workspace.yaml, lefthook.yml  toolchain, workspace and git hooks
.oxlintrc.json, .oxfmtrc.json                   oxlint and oxfmt, both run on src/ only
jest.config.ts, commitlint.config.ts, tsconfig.config.json   config files in TypeScript (see Commands)
```

**Keeping the wire format in sync:** a field added to a marker or shape must be added in
`src/types.ts`, `src/internal/wire.ts`, `android/.../Records.kt`, `ios/Records.swift`, the
create/update code on both native views and `webLayers.ts`, plus tests. Its default goes in
`wire.ts` only (it always sends every field); the native initialisers are placeholders. Fields
with no sensible default (ids, positions) are `@Required` / `.required` on both platforms.
`src/__tests__/records.test.ts` fails if the names or the required fields drift.

## Commands

Node comes from `.tool-versions` (`mise install`) and packages from pnpm, pinned in `packageManager`
(`corepack enable` once). The root, `example/` and `bench/` are one pnpm workspace with one
`pnpm-lock.yaml`; `pnpm install` at the root installs all three (and switches on the git hooks).
Dependency build scripts are allowlisted in `pnpm-workspace.yaml` (`allowBuilds`), and a package
published less than 24 h ago is refused (`minimumReleaseAge`); never turn that check off. Use
pnpm only, and write `pnpm <script> <args>`, not `pnpm <script> -- <args>` (pnpm passes the `--`
on). The commands below assume `mise activate` in your shell; in a shell without it (an agent's,
usually) put `mise exec --` in front of each.

```sh
pnpm typecheck && pnpm lint && pnpm test   # always run before finishing
pnpm lint:fix                               # oxlint --fix + oxfmt on src/
pnpm test src/__tests__/diff.test.ts        # one file; `pnpm test --selectProjects web` for one platform project
pnpm build                                  # tsc into build/
pnpm test:ios                               # SwiftPM, runs on the Mac, no simulator
pnpm test:android                           # needs example/android (prebuild first)
```

`pnpm typecheck` checks `src/` and, with `tsconfig.config.json`, the config files in the repo root;
`example/` and `bench/` have their own `pnpm typecheck` (CI runs all three), which also covers their
`metro.config.ts` and, in the example, the Playwright specs.
Lint is oxlint (`.oxlintrc.json`, with `eslint-plugin-react` and `eslint-plugin-react-hooks` loaded
as JS plugins) plus oxfmt (`.oxfmtrc.json`); both cover `src/` only, so Markdown, Kotlin and Swift are
formatted by hand. `lefthook.yml` runs oxlint and oxfmt on the staged `src/` files at commit and
commitlint on the message. The config files are TypeScript (`jest.config.ts`, `commitlint.config.ts`,
`example/metro.config.ts`, `bench/metro.config.ts`; Node runs them by type stripping); the
`babel.config.js` files stay JavaScript because babel-jest and Metro read them.

The example app's scripts run from the root as `pnpm example web|ios|android|start` (`expo start --web`,
`expo run:ios|android`, `expo start`); `web` needs the web keys from `example/.env`. Native example
builds by hand (run from `example/`):

```sh
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
CI=1 pnpm exec expo prebuild --platform android|ios        # writes keys from .env into native config
cd android && mise exec -- ./gradlew --no-daemon :app:assembleDebug -PreactNativeDevServerPort=8082
cd ios && mise exec -- xcodebuild -workspace RNGoogleMapsExample.xcworkspace -scheme RNGoogleMapsExample \
  -sdk iphonesimulator -destination "platform=iOS Simulator,name=iPhone 17 Pro" -derivedDataPath build
pnpm exec expo start --port 8082                            # Metro (not in CI mode, which doesn't watch files)
```

E2E (the app must be installed, with Metro running for debug builds):

```sh
cd example/e2e && maestro --device <udid|emulator-5554> test -e APP_ID=com.usebounce.googlemaps.example flows/
cd example && pnpm exec playwright test
ANDROID_SERIAL=emulator-5554 ADB=~/Library/Android/sdk/platform-tools/adb example/e2e/memory/measure-android.sh
```

Benchmark: the `bench/` app (own `package.json`, `.env` like the example's), in release builds,
so the JS bundle is embedded and React runs without dev checks; the scripts' warm-up pass fills
the tile cache, so the network plays no part. Android links react-native-google-maps and react-native-maps in one
app and `run-android.py` drives it through `uiautomator`. iOS can't link both (react-native-maps'
Google variant needs the `GoogleMaps` CocoaPod ≤ 10.15, react-native-google-maps vendors 11.x), so
`BENCH_IOS_LIB=react-native-google-maps|rn-maps` at prebuild picks one flavour with its own bundle id
(`…bench` / `…bench.rnmaps`), and `run-ios.py --lib` measures the one that is installed; the
Maestro flows next to it drive the screen and the app POSTs its numbers to the script (port
8765). The screen also takes `autorun` and `report` params through the
`rngooglemapsbench://bench/<lib>/<count>` deep link, but `simctl openurl` shows an "Open in …?" prompt
for custom schemes, so the harness taps instead. Run the benchmarks one at a time on an otherwise
idle machine.

```sh
cd bench && CI=1 pnpm exec expo prebuild --platform android
cd bench/android && mise exec -- ./gradlew --no-daemon :app:assembleRelease && adb -s emulator-5554 install -r app/build/outputs/apk/release/app-release.apk
ANDROID_SERIAL=emulator-5554 pnpm e2e:bench:android --count 300 2000 --rounds 3

cd bench && CI=1 BENCH_IOS_LIB=react-native-google-maps pnpm exec expo prebuild --platform ios --clean   # or rn-maps
cd bench/ios && mise exec -- xcodebuild -workspace RNGoogleMapsBench.xcworkspace -scheme RNGoogleMapsBench -configuration Release \
  -sdk iphonesimulator -destination "platform=iOS Simulator,name=iPhone 17 Pro" -derivedDataPath build
xcrun simctl install <udid> bench/ios/build/Build/Products/Release-iphonesimulator/RNGoogleMapsBench.app
pnpm e2e:bench:ios --udid <udid> --lib react-native-google-maps --count 300 2000               # or --lib rn-maps
```

Known bug: the bench scripts name the library `@bounceapp/react-native-google-maps` (`run-ios.py`'s
`--lib` choices and default, `run-android.py`'s `LIBS`), but the app's buttons and the Maestro flows use
`bench-react-native-google-maps-<count>`. So `--lib react-native-google-maps` is rejected ("invalid
choice"), the iOS default (`--lib` omitted) and Android's default `--libs` look for a button that
doesn't exist, and only the react-native-maps runs work today (`--lib rn-maps`; Android
`--libs rn-maps-image rn-maps-view`). The commands above show the value the app uses. It needs a
follow-up fix in both scripts.

Gotchas: Gradle's release bundling task doesn't see library sources in `..`, so after changing
`src/` run `mise exec -- ./gradlew --no-daemon :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease`. Both
iOS flavours share `bench/ios/`, so prebuild `--clean` when switching, and the two apps can be
installed side by side.

## Environment gotchas (learned the hard way)

- **Native builds call `node`** (Gradle's `settings.gradle`, the Xcode build phases). Where Node
  comes only from mise, they fail unless run as `mise exec -- ./gradlew …` (or `xcodebuild`), and a
  Gradle daemon started earlier keeps its old PATH: use `--no-daemon` or `./gradlew --stop`. The
  same goes for `pod` if it isn't on PATH (`expo prebuild --platform ios` fails at its CocoaPods
  step).
- **Port 8081 is often taken** by the Bounce customer app's Metro. Run the example on **8082**.
  Android: build with `-PreactNativeDevServerPort=8082` (the `RCT_METRO_PORT` env var does
  nothing) and `adb reverse tcp:8082 tcp:8082`. iOS simulator:
  `xcrun simctl spawn <udid> defaults write com.usebounce.googlemaps.example RCT_jsLocation localhost:8082`.
- **The memory script needs a debuggable app.** It forces a GC with `run-as <app> kill -10`;
  a plain `adb shell kill` gets "Operation not permitted" for any app. Debug builds are
  debuggable, and `example/plugins/withDebuggableRelease.js` makes the example's release build
  debuggable too (it is never shipped). The script fails up front if `run-as` doesn't work.
- **A physical phone may be plugged in.** Always target the emulator with
  `ANDROID_SERIAL=emulator-5554` / `maestro --device`. Don't install onto the user's device.
- **API keys live in `example/.env` (gitignored).** `.env.example` is committed and must stay
  blank, so check it before committing. After changing keys, re-run `expo prebuild`, and restart
  Metro for `EXPO_PUBLIC_*` (web) values.
- **A bad Android key fails silently**: the map is beige, no tiles, no camera idle events, but
  `onMapReady` still fires. Check logcat for `Authorization failure`. A missing key throws
  instead.
- **The same beige map with a good key is the emulator, not the code**: it happens after the
  machine slept, flows that passed minutes earlier fail from then on, and logcat shows the Maps
  SDK's requests `Timed out … status=PENDING` / `unexpected end of stream`. Don't bisect;
  `adb -s emulator-5554 reboot` and re-run. (`adb shell ping` reports an absurd RTT on this
  emulator even when healthy, so that is no evidence either way.)
- **Expo deletes `GMSApiKey` from Info.plist** unless `ios.config.googleMapsApiKey` is set, so
  `ios.infoPlist.GMSApiKey` in an app config silently does nothing and the first map traps in
  `GMSServices`. Use `ios.config.googleMapsApiKey` (the example), or write the key from a config
  plugin (`bench/plugins/withGMSApiKey.js`), whose mods run after Expo's built-in ones.
- **Maestro** needs `JAVA_HOME` set as above. Its iOS driver sometimes fails to connect
  (`127.0.0.1:50051`); just re-run. Screenshots land in `~/.maestro/tests/<run>/`.
- **Match marker labels with an optional `. ` suffix in flows:** `"Store 7(\\. )?"`. Older Google
  Play services (CI's API 35 emulator image) report a marker's accessibility text as
  `title. snippet`, so the label is `Store 7. `, and Maestro matches text as a full regex.
- **Maestro can't interrupt an animation on iOS.** Its driver is XCTest, which waits for the app
  to be still before a tap or swipe lands, so a step "during" an 8 s camera animation runs after
  it. Have the app interrupt itself (`09-camera-interrupted.yaml` uses buttons that go back or
  send another command 500 ms in) and assert on timings the app measured, not on Maestro's. For
  an ad-hoc real gesture, `axe` (`brew install cameroncooke/axe/axe`) sends HID events at once:
  `axe tap --label "Slow zoom" --udid …`, `axe swipe --start-x … --udid …`, and `axe describe-ui`
  reads the status line.
- **Native folders in `example/` are generated** (`ios/`, `android/` are gitignored). Don't edit
  them; change `app.json`/`app.config.ts` and re-prebuild.
- **The iOS SDK is vendored, not a pod dependency.** Google stopped publishing GoogleMaps to
  CocoaPods at 10.15, so `ios/RNGoogleMaps.podspec` downloads the xcframework and resources bundle
  behind Google's Swift package into `ios/GoogleMaps/` (gitignored) at `pod install`. To upgrade,
  change the version and the checksum together, from the `binaryTarget` in
  https://github.com/googlemaps/ios-maps-sdk/blob/main/Package.swift. Delete `ios/GoogleMaps/`
  to force a re-download. A consumer app with another pod that depends on the `GoogleMaps` pod
  (react-native-maps does) would link the SDK twice.

## Code gotchas

- **Don't call native view functions before `onMapReady`.** On Android, Fabric mounts the native
  view after the JS commit, so even `useLayoutEffect` can run first (`ERR_VIEW_NOT_FOUND`).
  `GoogleMap.tsx` holds diffs and ref commands until ready. Keep it that way.
- **Don't call `MapView` lifecycle methods from Fabric's drop of the view** on Android. It runs
  inside a `Choreographer` frame callback, and `onPause`/`onStop`/`onDestroy` there can leak the
  whole `MapView` through the SDK's renderer (an SDK bug). `destroy()` posts them; keep it so.
- **Never call `MapView.onCreate` twice** on Android. That is the CVR-13531 leak. All lifecycle
  changes go through `MapLifecycle` and its tests.
- **Provide the iOS API key in `RNGoogleMapsView.createMap`, not in a module `OnCreate`.** A module's
  `OnCreate` isn't guaranteed to run before the first view, and `GMSMapView` traps without a key.
  The example never showed this because Expo's `ios.config.googleMapsApiKey` also patches the
  AppDelegate; the bench app (plain `GMSApiKey` in Info.plist) crashed on its first map.
- **The iOS unmount hook is Fabric's `invalidate`, not `deinit`.** Expo has no `OnViewDestroys`
  on iOS, and a running camera animation keeps the view alive until it ends, so `deinit` comes
  too late to settle anything. `ios/ExpoFabricViewObjC+Invalidate.h` declares the method so
  Swift can override it; re-run `pod install` after adding a header, or the umbrella misses it.
- **Never touch the `lazy var` feature layers in `RNGoogleMapsView.swift`'s `deinit`.** A layer that
  was never used (no polygons on this map, say) would be created right there, and its
  `[unowned self]` capture can't be formed on an object that is deallocating: ObjC fatal error,
  app gone. `deinit` only calls `mapView?.clear()`, which releases every overlay.
- **Both native SDKs can give a tap to the wrong one of overlapping markers.** Our hit testing in
  `MarkerHitTest.kt` / `topmostMarker` (iOS) fixes this, and on Android also lets taps through
  untappable markers. Don't remove it: `02-marker-press.yaml` fails without it (see DESIGN.md,
  "Marker taps"). Synthetic overlaps don't show the bug, so don't conclude from those.
- **Maps JS swallows a second click within the double-click window** (about 300 ms). Web tests
  wait 400 ms between taps on the same marker.
- **Android records need `@OptimizedRecord`**, otherwise Expo converts them by reflection (slow,
  and it logs "Introspectable data is missing").
- **The React hooks lint forbids reading or writing refs during render** (the React Compiler rules of
  `eslint-plugin-react-hooks`, loaded as an oxlint JS plugin in `.oxlintrc.json`). Use `useState(() => …)`
  for instances and update "latest props" refs in a `useLayoutEffect`.
- **`@testing-library/react-native` 14 has async `render`/`rerender`.** Await them, and wrap
  native event calls in `await act(async () => …)`.
- **Jest has two projects** (`native` = jest-expo/ios, `web` = jest-expo/web). Web-only tests
  are named `*.web.test.ts`.
- **Swift unit tests only cover SDK-free files** (`FeatureLayer.swift`, `Geometry.swift`). Keep
  testable logic in files that don't import UIKit or GoogleMaps, and list them in
  `ios/Package.swift`.
- **The iOS pod compiles in Swift 6 language mode** (podspec and `ios/Package.swift`), so data
  races are compile errors. Expo's `AsyncFunction` closures are nonisolated even with
  `runOnQueue(.main)`: call the view inside `MainActor.assumeIsolated`, and return `Sendable`
  values (`CameraValues`, not `[String: Any]`). After changing `swift_version`, re-run
  `pod install` in `example/ios`, or the Pods project keeps the old mode.

## Commits and PRs

Commit messages and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(scope): summary`. PRs are squash-merged with the title as the commit on `main` and the
description as its body. The rules live in `commitlint.config.ts`; the `commit-msg` hook in
`lefthook.yml` (switched on by `pnpm install`) checks each commit, and CI's "Conventional commits"
job checks the PR title and every commit the PR adds.

- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `ci`, `build`, `chore`, `revert`.
  A breaking change gets a `!` (`feat(js)!: …`) and a `BREAKING CHANGE:` paragraph in the body.
- Scopes (optional): `android`, `ios`, `web`, `js` (the shared TypeScript), `example`, `bench`,
  `deps`. Leave the scope out when a change spans platforms.
- The summary says what changes for a user of the library, in the imperative:
  `fix(android): show a marker switched from a loading icon to a cached one`.
- Reference the issue in the body (`Closes #12`), not in the title.
- Merge commits (`Merge branch 'main' into …`) are fine; commitlint skips them.
- `main` only takes squash-merged PRs whose required CI checks pass (the "main: PRs with green
  CI" ruleset). Repo admins can push to `main` directly, but only for a hotfix: a conventional
  `fix(...)` commit, then check the CI run the push starts on `main`, and open a follow-up PR or
  issue for anything that still needs review.

## Before you finish

- `pnpm typecheck && pnpm lint && pnpm test` pass (lint includes the oxfmt format check). Kotlin and
  Swift tests pass if you touched native code.
- Run the E2E suites for the platforms you touched, and say which ones you couldn't run.
- Update the docs comments in `src/types.ts`, the README's platform table and `docs/DESIGN.md`
  if behaviour or design changed.
- Don't commit or push unless asked. When you do commit, let the lefthook hooks run (never
  `--no-verify`); in a shell without mise on PATH use `mise exec -- git commit …`.
