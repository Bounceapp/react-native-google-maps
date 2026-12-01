# AGENTS.md

An Expo module that renders Google Maps on Android, iOS (Google's SDK, not Apple Maps) and web
(Maps JS API, with or without react-native-web) behind one TypeScript API. The design and its reasons are in
[docs/DESIGN.md](docs/DESIGN.md); setup and the script list are in the README's "Development".

## Principles

1. **Lightweight.** Only write code that adds what the SDKs don't do. No feature until a consumer
   needs it.
2. **Low overhead.** No React view per marker, only changed markers cross the bridge, no per-frame
   events.
3. **Platform parity.** It works on Android, iOS and web, or the difference is in the README's
   platform table.
4. **Tested.** Unit tests for the logic and an E2E flow for the behaviour, on every platform touched.
5. **Web first.** A component's entry file is its React DOM version; React Native and
   react-native-web are variants Metro picks by file extension. What `index.ts` gives a bundler
   without React Native (Next.js, Vite…) imports nothing from `react-native` or `react-native-web`
   but types. See "Component pattern".

## Layout

- `src/`: the public API is listed in `index.ts`. Data types shared across the API (`MarkerData`,
  `Camera`…) are in `types.ts`, the map in `components/GoogleMap/` (laid out as in "Component
  pattern", its props and ref types in its `types.ts`), exported helpers in `utils/`
  (`decodePolyline`, `arcCoordinates`…), and the consumers' test mock in `mock/`
  (published as `exports["./mock"]` in `package.json`; laid out web first, like a component).
- `app.plugin.js`: the Expo config plugin entry. `plugin/withGoogleMapsSdk.js` picks the Maps SDK
  versions.
- `android/src/main/java/com/usebounce/googlemaps/` and `ios/`: the native views
  (`RNGoogleMapsView.*`).
- `example/`: the app for development and E2E (`e2e/flows` Maestro, `e2e/web` Playwright,
  `e2e/memory`).
- `bench/`: the benchmark app, which also links react-native-maps.
- Never edit `build/`, `example/ios` or `example/android` (generated: change
  `app.json`/`app.config.ts` and re-prebuild).

**Wire format:** a new marker or shape field goes in `src/types.ts`,
`src/components/GoogleMap/helpers/wire.ts` (the only place for its default), `Records.kt`, `Records.swift`, the create/update code of both
native views, `webLayers.ts`, and tests. Fields with no default are `@Required` / `.required`.
`records.test.ts` fails on drift.

## Component pattern

Every component in `src/components/` follows this layout. There is one today, `GoogleMap`.

| File | Used by |
|---|---|
| `<Name>.tsx` | The entry point: re-exports `<Name>.react`. TypeScript and bundlers without React Native read it |
| `<Name>.react.tsx` | React DOM (Next.js, Vite…): no React Native at runtime |
| `<Name>.native.tsx` | iOS and Android (Metro) |
| `<Name>.web.tsx` | react-native-web (Metro on web). Re-exports `<Name>.react` when it adds nothing |

```
src/components/<Name>/
├── <Name>.tsx, <Name>.react.tsx, <Name>.native.tsx, <Name>.web.tsx
├── types.ts           # <Name>Props and the component's other public types
├── config.ts          # defaultProps, and constants the variants share
├── use<Name>.ts       # logic the variants share
├── helpers/           # pure modules; a single helpers.ts while one file is enough
├── contexts/          # optional: one <ContextName>.tsx per context
└── subcomponents/     # every other component: <SubName>.tsx, or <SubName>/ once it has 2+ files
```

- **Every variant exports the same names with the same types** (TypeScript only reads
  `<Name>.tsx`). Without platform-specific behaviour, ship a single `<Name>.tsx`.
- **React DOM imports nothing from React Native but types**, nor does anything it imports. A
  helper that needs React Native is split web first: `processColor.ts` (web) and
  `processColor.native.ts` (`resolveIcon` also has a `.web.ts` for react-native-web's asset
  registry). The `react` Jest project makes such an import throw.
- **One component per platform file.** Other JSX-returning functions are subcomponents named
  `<Parent><SubName>` (`GoogleMapMarker`, not `Marker`), props `<Parent><SubName>Props` in their own
  `types.ts`, following these same rules. Exported from `index.ts` only with a public API of their own.
- **Share logic instead of copying it.** `helpers/` holds pure code (no hooks, no JSX);
  `use<Name>.ts` the state and effects the variants share, so each variant only renders. A hook
  that must differ per platform splits into `.native.ts` / `.react.ts` with one signature. Logic
  one variant needs stays in it (`GoogleMap.native.tsx` shares helpers, not a hook).
- **Contexts:** `contexts/<ContextName>.tsx` holds the context, its provider and its hooks. Never
  a `context.ts`, a `<Name>Provider.tsx`, or a provider under `subcomponents/`.
- **Types:** props are `<Name>Props` in `types.ts`; types several modules use go in `src/types.ts`.
  XOR unions for props that exclude each other.
- **Defaults:** `config.ts` exports `defaultProps` with every JS default. Read one as
  `prop ?? defaultProps.prop`: never `= value` in a destructuring, nor `{ ...defaultProps, ...props }`
  (an explicit `undefined` beats a spread default). Native defaults live in Kotlin and Swift,
  marker and shape field defaults in `helpers/wire.ts`.
- **Styling:** inline `style` objects in `.react.tsx` (no CSS-in-JS, no Tailwind), a
  `StyleSheet.create({})` at the bottom of `.native.tsx` and `.web.tsx`.
- **Tests:** `*.test.ts(x)` run on native, `*.web.test.ts(x)` on react-native-web,
  `*.react.test.ts(x)` on React DOM.

## Commands

Use pnpm only, as `pnpm <script> <args>` (no `--`). In a shell without mise, put `mise exec --` in
front of every command. Never turn off `minimumReleaseAge`. Lint and format cover `src/` only;
format Markdown, Kotlin and Swift by hand. `example/` and `bench/` have their own `pnpm typecheck`.

```sh
pnpm typecheck && pnpm lint && pnpm test   # always before finishing; pnpm lint:fix fixes
pnpm test src/__tests__/diff.test.ts        # one file; --selectProjects web for one project
pnpm test:ios                               # SwiftPM, no simulator
pnpm test:android                           # needs example/android (prebuild first)
```

Native example builds, from `example/`:

```sh
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
CI=1 pnpm exec expo prebuild --platform android|ios
cd android && mise exec -- ./gradlew --no-daemon :app:assembleDebug -PreactNativeDevServerPort=8082
cd ios && mise exec -- xcodebuild -workspace RNGoogleMapsExample.xcworkspace -scheme RNGoogleMapsExample \
  -sdk iphonesimulator -destination "platform=iOS Simulator,name=iPhone 17 Pro" -derivedDataPath build
pnpm exec expo start --port 8082            # Metro; not with CI=1, which doesn't watch files
```

To check the library still builds against the older SDKs react-native-maps links, prebuild the
example with the config plugin's options set, run `pod install` and build as above. Then prebuild
again without them (the plugin removes its keys) to get the defaults back:

```sh
CI=1 EXAMPLE_PLAY_SERVICES_MAPS_VERSION=19.1.0 EXAMPLE_GOOGLE_MAPS_POD_VERSION=9.4.0 pnpm exec expo prebuild
```

E2E (app installed, Metro running for debug builds):

```sh
cd example/e2e && maestro --device <udid|emulator-5554> test -e APP_ID=com.usebounce.googlemaps.example flows/
cd example && pnpm exec playwright test
ANDROID_SERIAL=emulator-5554 ADB=~/Library/Android/sdk/platform-tools/adb example/e2e/memory/measure-android.sh
```

Benchmark (`bench/`, release builds, one run at a time on an idle machine):

```sh
cd bench && CI=1 pnpm exec expo prebuild --platform android
cd bench/android && mise exec -- ./gradlew --no-daemon :app:assembleRelease && adb -s emulator-5554 install -r app/build/outputs/apk/release/app-release.apk
ANDROID_SERIAL=emulator-5554 pnpm e2e:bench:android --count 300 2000 --rounds 3
ANDROID_SERIAL=emulator-5554 pnpm e2e:bench:android:fade --rounds 3   # disappearAnimation 'fade' vs instant removal

cd bench && CI=1 BENCH_IOS_LIB=react-native-google-maps pnpm exec expo prebuild --platform ios --clean   # or rn-maps
cd bench/ios && mise exec -- xcodebuild -workspace RNGoogleMapsBench.xcworkspace -scheme RNGoogleMapsBench -configuration Release \
  -sdk iphonesimulator -destination "platform=iOS Simulator,name=iPhone 17 Pro" -derivedDataPath build
xcrun simctl install <udid> bench/ios/build/Build/Products/Release-iphonesimulator/RNGoogleMapsBench.app
pnpm e2e:bench:ios --udid <udid> --lib react-native-google-maps --count 300 2000               # or --lib rn-maps
```

- iOS can't link both libraries, so `BENCH_IOS_LIB` picks one flavour per build (bundle ids
  `…bench` / `…bench.rnmaps`). Prebuild with `--clean` when switching.
- After changing `src/`, the Android release bundle is stale: run
  `./gradlew --no-daemon :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease`.
- **Known bug:** both scripts name the library `@bounceapp/react-native-google-maps`, but the app's
  buttons are `bench-react-native-google-maps-<count>`. Until the scripts are fixed, only the
  react-native-maps runs work (`--lib rn-maps`; Android `--libs rn-maps-image rn-maps-view`).

## Environment gotchas

- **Native builds call `node`.** Run them as `mise exec -- ./gradlew --no-daemon …` (a running
  daemon keeps its old PATH) or `mise exec -- xcodebuild …`. The same goes for `pod`.
- **Port 8081 is usually taken; use 8082.** Android: build with `-PreactNativeDevServerPort=8082`
  (`RCT_METRO_PORT` does nothing) and `adb reverse tcp:8082 tcp:8082`. iOS:
  `xcrun simctl spawn <udid> defaults write com.usebounce.googlemaps.example RCT_jsLocation localhost:8082`.
- **Target the emulator only** (`ANDROID_SERIAL=emulator-5554`, `maestro --device`). Never install
  on a plugged-in phone.
- **API keys live in `example/.env`** (gitignored). `.env.example` must stay blank. After changing
  keys, re-run `expo prebuild`, and restart Metro for `EXPO_PUBLIC_*` values.
- **Beige Android map, no tiles, no camera idle, but `onMapReady` fires:** a bad key (logcat
  `Authorization failure`), or, with a good key, the emulator after the machine slept (logcat
  `Timed out … status=PENDING`). For the second, `adb -s emulator-5554 reboot`; don't bisect.
- **Expo deletes `ios.infoPlist.GMSApiKey`.** Use `ios.config.googleMapsApiKey`, or a config plugin
  (`bench/plugins/withGMSApiKey.js`).
- **The memory script needs a debuggable app** (a debug build, or the example's release build).
- **Maestro** needs `JAVA_HOME` (as above). If its iOS driver fails to connect
  (`127.0.0.1:50051`), re-run. Screenshots are in `~/.maestro/tests/<run>/`.
- **Match marker labels as `"Store 7(\\. )?"`** in flows: older Google Play services append `. `.
- **A slow Android emulator turns Maestro's map taps into long presses.** The map reports nothing
  and logcat shows `Slow delivery took …ms … GestureDetector$GestureHandler`. Fix:
  `adb shell settings put secure long_press_timeout 1500`.
- **Maestro can't act during an animation on iOS** (XCTest waits for the app to be still). Have the
  app interrupt itself (`09-camera-interrupted.yaml`) and assert on timings the app measured. For
  an ad-hoc real gesture, use `axe tap|swipe|describe-ui --udid …`.
- **The iOS SDK is vendored** by `ios/RNGoogleMaps.podspec` into `ios/GoogleMaps/`, unless the
  config plugin's `ios.googleMapsPodVersion` is set (README, "Maps SDK version"). An app that also
  ships react-native-maps sets it, or it links the SDK twice. To upgrade,
  change the version and the checksum together, from the `binaryTarget` in
  https://github.com/googlemaps/ios-maps-sdk/blob/main/Package.swift. Delete `ios/GoogleMaps/` to
  force a re-download.

## Code gotchas

- **No `export *` in `src/`.** Name every export (`export type { … } from './types'`) so the public
  API is listed in `index.ts`. oxlint has no rule for it.
- **Don't call native view functions before `onMapReady`** (`ERR_VIEW_NOT_FOUND` on Android).
  `GoogleMap.native.tsx` holds diffs and ref commands until then.
- **Android: never call `MapView.onCreate` twice** (the CVR-13531 leak). All lifecycle changes go
  through `MapLifecycle`.
- **Android: `destroy()` must keep posting `onPause`/`onStop`/`onDestroy`.** Called straight from
  Fabric's drop of the view, they leak the `MapView`.
- **iOS: provide the API key in `RNGoogleMapsView.createMap`**, not in a module `OnCreate`, which
  may run after the first view; `GMSMapView` traps without a key.
- **iOS: the unmount hook is Fabric's `invalidate`** (`ios/ExpoFabricViewObjC+Invalidate.h`), not
  `deinit`. Re-run `pod install` after adding a header.
- **iOS: `deinit` must not touch the `lazy var` feature layers** (fatal error). It only calls
  `mapView?.clear()`.
- **Keep our marker hit testing** (`nearestHit` in `MarkerHitTest.kt`, `nearestMarker` on iOS). Both
  SDKs give taps to the wrong one of overlapping markers. Ours gives the tap to the marker whose
  anchor is nearest the finger, then the higher zIndex. `02-marker-press.yaml` fails without it,
  `11-nearest-marker.yaml` checks the nearest-anchor rule, and synthetic overlaps don't show the
  SDK bug.
- **A file that uses the `google` namespace starts with `/// <reference types="google.maps" />`.**
  `index.ts` resolves to the web map, so the example and bench apps type-check those files, and
  their tsconfigs don't load the Maps JS types.
- **Web: Maps JS swallows a second click within about 300 ms.** Tests wait 400 ms between taps on
  the same marker.
- **Android records need `@OptimizedRecord`.**
- **The hooks lint forbids reading or writing refs during render.** Use `useState(() => …)` for
  instances and update "latest props" refs in a `useLayoutEffect`.
- **Every component and hook must pass the React Compiler.** `pnpm build` (and so publishing) and
  `pnpm test` fail otherwise; the lint doesn't catch everything. Compiler 1.0 rejects a `try`
  without a `catch`, and `?.`, `??` or `?:` inside a `try`: compute those values before it (see
  `animateOn` in `useGoogleMap.ts`).
- **`@testing-library/react-native` 14:** `await` `render`/`rerender`, and wrap native event calls
  in `await act(async () => …)`.
- **Swift unit tests only cover SDK-free files** (no UIKit or GoogleMaps import), listed in
  `ios/Package.swift`.
- **The iOS pod compiles in Swift 6 mode.** In `AsyncFunction` closures, call the view inside
  `MainActor.assumeIsolated` and return `Sendable` values. Re-run `pod install` after changing
  `swift_version`.

## Commits and PRs

- Don't commit or push unless asked. Never use `--no-verify`; without mise on PATH, use
  `mise exec -- git commit …`.
- [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, checked by
  commitlint (`commitlint.config.ts`). Scopes: `android`, `ios`, `web`, `js`, `example`, `bench`,
  `deps`; none when a change spans platforms. A breaking change gets a `!` and a
  `BREAKING CHANGE:` paragraph.
- The summary says what changes for a user of the library, in the imperative:
  `fix(android): show a marker switched from a loading icon to a cached one`. Issue references go
  in the body (`Closes #12`).
- PRs are squash-merged: the title becomes the commit on `main`, the description its body. `main`
  only takes PRs with green CI; a direct push is for an admin's hotfix only.

## Before you finish

- `pnpm typecheck && pnpm lint && pnpm test` pass, plus the Kotlin and Swift tests if you touched
  native code.
- Run the E2E suites for the platforms you touched, and say which ones you couldn't run.
- Update the doc comments in `src/types.ts` and `src/components/GoogleMap/types.ts`, the README's
  platform table and `docs/DESIGN.md` if behaviour or design changed.
