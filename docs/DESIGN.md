# react-native-google-maps design

A thin React Native binding over the official Google Maps SDKs: Maps SDK for Android,
Maps SDK for iOS and the Maps JavaScript API on web. One TypeScript interface, three
implementations.

## Goals

1. **Lightweight.** The SDKs do the work. We only write code for things the SDKs don't do
   (diffing, icon loading, lifecycle wiring, prop mapping).
2. **Low overhead.** No RN view per marker, no view snapshots on the hot path, only changed
   markers cross the JS/native boundary.
3. **iOS, Android and web from one API.**
4. **Tested.** Unit tests (JS, Kotlin, Swift), E2E on all three platforms, and memory and
   performance regression tests.

## Non-goals

Not a react-native-maps replacement. Callouts, heatmaps, KML/GeoJSON, overlays, Apple
Maps and clustering are out of scope until a consumer needs them.

## Public API

```tsx
<GoogleMap
  ref={mapRef}
  style={{ flex: 1 }}
  initialCamera={{ center: { latitude: 38.72, longitude: -9.14 }, zoom: 13 }}
  markers={markers}          // MarkerData[] — plain objects, diffed by id
  polylines={polylines}      // PolylineData[] — plain objects, diffed by id
  polygons={polygons}        // PolygonData[]  — same
  circles={circles}          // CircleData[]   — same
  mapType="normal" | "satellite" | "hybrid" | "terrain"
  mapId="…" / mapStyle={[…]}
  padding={{ top, right, bottom, left }}
  onMarkerPress={({ id }) => …}
  onCameraIdle={({ camera, bounds, gesture }) => …}
/>

mapRef.current.animateCamera({ center, zoom }, { duration, padding })
mapRef.current.fitBounds(coordinates, { padding, animated })
mapRef.current.getCamera() / getBounds()
```

Shapes follow the marker pattern: a `Differ` per type in JS, a `FeatureLayer` per type natively
(`WebShapeLayer` on web), one `apply…` view function each. They aren't tappable on any platform.

### Why markers are data, not components

react-native-maps renders every marker as an RN view. On Android each one is snapshotted to a
bitmap and kept in sync, which is the main reason it is slow with hundreds of pins. Here markers
are plain objects:

- JS diffs the list by `id` (shallow field compare) and sends **only upserts and removes** to
  native in one call. Items are immutable, like React state: an edit in place goes unnoticed (dev
  builds warn). If native rejects a call, the next change re-sends the whole list.
- Native keeps `id → SDK marker`, updates only the fields that changed and caches one bitmap per
  icon key, so 300 pins with three icon variants mean three decoded bitmaps.
- A tap sends back only the marker's `id`. The SDKs' info window and camera centering are off.

Icons are `ImageSourcePropType` (`require('./pin.png')` or `{ uri }`), loaded natively, scaled
and cached.

### Why `iconView` is a description, not React views

Some markers need more than an image (an icon with a distance label, a ring around a dot).
Taking React children would bring back the react-native-maps model, so `iconView` is a small tree
of plain objects (`view`, `text`, `image`) with a few style props. It is diffed with the marker,
laid out natively (`MarkerViewLayout.kt` / `.swift`), drawn once into a bitmap and used as the
marker's icon. Equal trees share a bitmap, taps and hit testing work as for any icon, and nothing
exists per marker or redraws per frame.

### Marker animations

`appearAnimation` (`'pop'`, `'fade'`) and `disappearAnimation` (`'fade'`) are opt-in and use what
each platform already has: Core Animation on the marker layer on iOS (and the SDK's own pop), a
`ValueAnimator` on the marker's alpha on Android, the Web Animations API on web. Fades last 150 ms.
Android's pop animates only alpha and anchor, since a new bitmap per frame flickers.

A removed marker leaves its `FeatureLayer` at once, so taps and hit tests skip it while it fades;
re-adding its `id` mid-fade keeps it. `none` stays the default because a fade redraws the whole
map every frame on an idle map, where an instant removal redraws once.

### Why diffs go through a view function, not props

The diff is sent with an imperative `applyMarkers(diff)` call. A prop is state, not an event, so
it would have to carry the whole array (what we're avoiding) or a diff that native must not
re-apply on an unrelated re-render. The cost is that JS has to wait for `onMapReady`.

### Why the package ships React-Compiler output

The build runs the React Compiler over tsc's output (`internal/module_scripts/react-compiler.js`),
so `GoogleMap` reuses its JSX, callbacks and derived values while their inputs don't change, with
no `useMemo` in the source. An
app's own compiler can't do it for us: Expo's skips `node_modules`. The output imports
`react/compiler-runtime`, which needs React 19, as `ref` as a prop already does. Jest compiles
`src/` the same way, and the example and bench apps turn on Expo's compiler, which compiles `../src`
like app code, so tests and E2E run what ships.

### Compared with other map libraries

- **react-native-maps**: a native view per marker, snapshotted on Android. That is the root cause
  of its slowness with many pins and much of its bug tracker.
- **@rnmapbox/maps**: the fast path is markers as GeoJSON rendered by the engine. Google's SDKs
  have no data-driven layer API, so per-marker SDK objects behind an id-keyed diff is the
  equivalent for them.
- **expo-maps**: markers as data too, but Apple Maps on iOS, the whole array through props on
  every render, and labelled alpha.

### Readiness

`GoogleMap.tsx` holds marker diffs and ref commands until `onMapReady`: on Android, Fabric mounts
the native view after the JS commit, so even layout effects can run too early.

`onMapReady` means the same on every platform: the map exists **and** has a non-zero size, so
`getBounds`/`fitBounds` work from the handler. The SDKs' own ready callbacks don't wait for
layout, so the views check the size themselves. On web, Maps JS also fires `idle` and camera
events in a 0×0 container; those are dropped until the container has a size. The event carries
the size, because `fitBounds` does its maths in JS.

`fitBounds` works out the zoom in JS (`components/lib/fitBounds.ts`, Web Mercator, 256 px
tiles), since it needs the map's size, then moves to the centre of the coordinates with its
insets as the move's padding. A padded move puts its `center` in the middle of the view minus that
padding, so `fitBounds` and `animateCamera` with `padding` share one shift. It is rotated by the
bearing the map will show and ignores tilt. Only a `center` the caller gives is shifted: the
current target is already shifted, so shifting it again would move the map on every call.

On native, the shift is done by the native view (`CameraPadding.kt`, `Geometry.swift`), which
already fills a move's missing `zoom` and `bearing` from the current camera. Doing it there reads
the camera as the move starts, so nothing can change it in between and a move is still one call,
and it clamps the zoom to the map's own limits and the zoom props: the shift must be worked out at
the zoom the SDK will show. The SDKs already offset the target by the map's `padding` prop, so only
the move's padding shifts it. `fitBounds` doesn't clamp its zoom: the move does, on every platform.
It only caps a single point, which fits at any zoom, at 22.

Android's `minZoomLevel` can't be trusted for this. It says 2, but some views show no less than 3,
depending on their size and density (on a Pixel emulator: 3 at 411×813 dp, 2 at 274×501 dp), and
the SDK raises a zoom about the view's centre, not the padded one: a padded move asked below that
floor landed 270 dp from the centre instead of 100 for 200 dp of padding. The map's own `padding`
prop has the same problem, so every move given padding (`fitBounds` always is), and every move on
a map with a `padding` prop, has its zoom clamped, even when no padding shifts the target. No API
reports the floor, so before a padded move below `floorBound` the view asks for zoom 0 and reads the zoom the SDK shows instead,
then puts the camera back, in the same main-thread task (`zoomFloor`). The bound is
`minZoomLevel + 3`, raised for a view so large that one more than the zoom whose world spans its
longest side, in pixels, is higher. Moves further in skip the probe, so most moves don't pay for
it. Measuring it once doesn't work: it follows the view's size, and reads 2 until the map has
drawn. The probe's move-start is the padded move's own, and the SDK reports one idle, after the
move. On iOS, `minZoom` is the zoom the map shows (2 on an iPhone 17 Pro simulator).
`19-padded-camera.yaml` checks a padded move at both ends.

On web, the same maths runs in JS (`padCenter`). Maps JS has no padding, so the component keeps
the camera's target in the middle of the view minus the map's `padding` prop, as the SDKs do: the
initial camera and every move are shifted (a move without a `center` keeps the current target
there through a new zoom or bearing), and the camera it reports is shifted back (`readCamera`), so
passing `getCamera()` back to `animateCamera` doesn't move the map. A move's own padding adds to
the prop's. Changing the prop doesn't move the map: the target it reports changes instead. Every
zoom is clamped to `minZoom`/`maxZoom` and to 0–22 (what Maps JS clamps to), padded or
not. A raster map ignores `bearing`, so the shift is north-up there.

An animated move resolves once the camera has arrived, so `getCamera` then reads the target. Android
resolves from the SDK's `onFinish`, and web from its own last animation frame. On web, a later
move or a drag stops the animation, as on Android: the drag's move is then reported as a gesture.
Moves take their turn in the order they were called, so `fitBounds` awaits the map once, as
`animateCamera` does. On iOS, the
`CATransaction` completion is too early: it fires when Core Animation's timing ends, before the SDK
has drawn the last frames, and `mapView.camera` still reads short of the target (4.54 for 4.5).
So it resolves the move only if `mapView.camera` already reads the target. Otherwise it arms the
move, which resolves on the next `idleAt` (about 35 ms later), or after 500 ms if none comes: after
an interrupted animation the idle can be over a second late. An idle before the completion is the
previous move's, and doesn't count. `03-camera.yaml` checks it. Web animates longitude the short
way round, as the SDKs do: a padded target can cross the antimeridian, where all three platforms
wrap it to [-180, 180).

A later command replaces a running animation on every platform: the SDKs cancel theirs, and on web
each frame of the JS animation first checks that no later move has started, and stops if one has.
The replaced move resolves, and only the latest move lowers the flag that marks programmatic moves.

Unmounting rejects pending and later ref commands, and any running camera animation, with "the
map was unmounted" rather than leaving them hanging.

## Native lifecycle (Android)

The bug that started this project (CVR-13531) was the Android `MapView` being re-created on
every re-attach, leaking a ~4 MB renderer each time. The rules:

- The `MapView` is created **once per RN view**, on the first props update, because
  `GoogleMapOptions` takes `mapId`, `liteMode` and `initialCamera` only at construction.
- An attached map follows the lifecycle of its window (the Activity, or a dialog like an RN
  `<Modal>`). Detach → `onPause` + `onStop`. Never `onCreate` again.
- When the view is dropped → `onDestroy`, posted to the main thread rather than run inside
  Fabric's frame callback, where it leaves the SDK renderer queued and leaks the `MapView`.

A memory test pushes and pops a map screen with 300 markers in a loop and asserts the heap stays
flat.

## Marker taps

Both SDKs can give a tap to the wrong one of several overlapping markers (the focused pin in
`02-marker-press.yaml` loses its second tap to a neighbour). So on native the views pick the
marker themselves: of the markers under the finger, the one whose anchor is nearest wins, then
the higher zIndex. Nearest, not topmost, because with dense pins a tap aimed at one often lands
on a neighbour's icon. Web keeps Maps JS's choice (the topmost element).

## Platform notes

| | Android | iOS | Web |
|---|---|---|---|
| SDK | play-services-maps 20.1.0 by default | GoogleMaps 11.x xcframework, vendored by the podspec (Google dropped CocoaPods after 10.15), or the `GoogleMaps` pod (see below) | Maps JS API via `@googlemaps/js-api-loader` |
| API key | `com.google.android.geo.API_KEY` manifest meta-data | `GMSApiKey` in Info.plist | `apiKey` prop |
| Markers | `Marker` | `GMSMarker` | `AdvancedMarkerElement` (needs `mapId`) |
| `mapStyle` | `MapStyleOptions` | `GMSMapStyle` | `styles` (only without `mapId`) |
| Shapes | `Polyline`, `Polygon`, `Circle` | `GMSPolyline`, `GMSPolygon`, `GMSCircle` | `google.maps.Polyline`, `Polygon`, `Circle` |
| `mapType` | `GoogleMap.mapType` | `GMSMapView.mapType` | `mapTypeId` (`normal` → `roadmap`) |

Maps JS doesn't say what moved the camera, so on web `gesture` is `true` unless the library
started the move or the container was resized. A drag (`dragstart`) is always the user's, even
when it joins a move a resize started, which then ends as a gesture.

Expo's built-in config (`ios.config.googleMapsApiKey`, `android.config.googleMaps.apiKey`) writes
both native keys, so the config plugin doesn't touch them.

**The SDK version is an option because an app holds one copy of each SDK.** The Bounce app ships
this library next to react-native-maps, which links play-services-maps 19.x and the `GoogleMaps`
pod 9.4.0. So the config plugin takes `android.playServicesMapsVersion` and
`ios.googleMapsPodVersion`, written to `gradle.properties` and `Podfile.properties.json`. The
defaults stay the newest SDKs, and the code uses no API newer than play-services-maps 19.1.0 or
GoogleMaps 9.4.0.

## Testing

| Layer | Tool | Covers |
|---|---|---|
| JS unit | Jest | diffing, normalisation, prop mapping, web adapter (mocked `google.maps`) |
| Consumer mock | `src/mock.ts`, published as `@bounceapp/react-native-google-maps/mock` (`mock/package.json` points into `build/`, since the package has no `exports` map) | a `View` with pressable markers and a fake camera, importing nothing native and nothing from Jest, so it runs in Vitest too; written without JSX, which Vitest doesn't parse in a dependency's `.js`. `mock.test.tsx` fails when it stops exporting what `index.ts` does |
| Android unit | JUnit (plain JVM) | marker registry, hit testing, icon sizes, lifecycle |
| iOS unit | XCTest | marker registry, icon cache keys |
| E2E native | Maestro on the example app | render, marker tap, camera commands, navigation push/pop |
| E2E web | Playwright on the example app | same scenarios |
| Memory | scripted push/pop + `dumpsys meminfo` / `vmmap` | regression for CVR-13531 |
| Benchmark | `bench/e2e/run-{android,ios}.py` on the bench app (`bench/`) | commit time, frame times and memory for N markers, vs react-native-maps |

## Benchmark

The bench app (`bench/`) mounts the same N markers through react-native-google-maps,
react-native-maps with `image` markers (its fast path) and react-native-maps with a child
`<Image>` per marker (the common pattern). A run is ten icon swaps then four camera zooms.
Release builds, warm tile cache, three rounds, medians.

- **update commit**: JS render + commit of one icon swap.
- **ready**: ms from mount to map ready. Noisy (±300 ms).
- **UI p90 / p99**: UI-thread frame times during the run (Android only).
- **PSS / RSS**: after the run. **+MB**: growth over eight more open/back cycles.

Android, Pixel emulator (Android 16), react-native-maps 1.29.11, React Native 0.86.3, 2026-10-17:

| library | markers | update commit | ready | UI p90 | UI p99 | PSS | +MB after 8 open/back |
|---|---|---|---|---|---|---|---|
| react-native-google-maps | 300 | **6 ms** | 928 ms | 31 ms | **46 ms** | **175 MB** | **+79** |
| react-native-maps `image` | 300 | 23 ms | 794 ms | 26 ms | 97 ms | 191 MB | +95 |
| react-native-maps view | 300 | 56 ms | 941 ms | 26 ms | 42 ms | 207 MB | +114 |
| react-native-google-maps | 2000 | **26 ms** | **700 ms** | **17 ms** | **32 ms** | **187 MB** | **+85** |
| react-native-maps `image` | 2000 | 185 ms | 1127 ms | 250 ms | 400 ms | 337 MB | +103 |
| react-native-maps view | 2000 | 291 ms | 1481 ms | 57 ms | 4400 ms | 525 MB | +133 |

At 300 markers nothing is slow; the win is memory over navigation. At 2000, react-native-maps'
UI thread freezes (a 250 ms p90 with `image` markers, a 4.4 s stall with views) while
react-native-google-maps stays where it was at 300, with 150–340 MB less memory.

iOS, iPhone 17 Pro simulator (iOS 26.5), react-native-maps 1.29.11 on GoogleMaps 9.4.0 vs
react-native-google-maps on GoogleMaps 11.2.0, 2026-10-18. One library per build, so separate
runs; only differences in RSS mean anything:

| library | markers | mount commit | update commit | ready | first idle | JS frames dropped | RSS | +MB after 8 open/back |
|---|---|---|---|---|---|---|---|---|
| react-native-google-maps | 300 | 16 ms | 3.8 ms | 196 ms | 309 ms | 0 / 381 | 495 MB | +17 |
| react-native-maps `image` | 300 | 5 ms | 3.7 ms | 185 ms | 190 ms | 0 / 377 | 498 MB | +14 |
| react-native-maps view | 300 | 5 ms | 8.1 ms | 223 ms | 243 ms | 0 / 376 | 687 MB | +19 |
| react-native-google-maps | 2000 | 18 ms | 24.0 ms | 288 ms | 290 ms | 4 / 360 | **571 MB** | **+29** |
| react-native-maps `image` | 2000 | 8 ms | 21.5 ms | 201 ms | 222 ms | 0 / 376 | 600 MB | +93 |
| react-native-maps view | 2000 | 9 ms | **53.9 ms** | 302 ms | 351 ms | **11 / 352** | 740 MB | +135 |

On iOS, `image` markers keep up on the JS thread, and the simulator can't measure the UI thread.
Memory over navigation is where they separate: at 2000 markers, +29 MB against +93 and +135 MB.
Our mount commit is higher because the first diff converts every marker in one call; it is paid
once and doesn't show in ready time.

An emulator on a laptop is not a low-end phone: relative numbers are what count.
