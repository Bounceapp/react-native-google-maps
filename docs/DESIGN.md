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

mapRef.current.animateCamera({ center, zoom }, { duration })
mapRef.current.fitBounds(coordinates, { padding, animated })
mapRef.current.getCamera() / getBounds()
```

Shapes follow the marker pattern exactly: a `Differ` per type in JS, a `FeatureLayer` per type
natively (`WebShapeLayer` on web), one `apply…` view function each. They aren't tappable, the
SDKs' default on native, so web turns `clickable` off to match. On web, polygons and circles go
through the wire shapes too, because `processColor`'s ARGB is the easiest way to split an
`rgba(…)` into the colour and opacity the JS API wants.

### Why markers are data, not components

react-native-maps renders every marker as an RN view. On Android each one is a view in the
hierarchy that gets snapshotted to a bitmap and kept in sync, and that is the main reason
it is slow with hundreds of pins. Here markers are plain objects:

- JS keeps the previous list, diffs it by `id` (shallow field compare) and sends **only
  upserts and removes** to native in one call. Items are immutable, like React state: an object
  seen before isn't converted again, so an edit in place goes unnoticed (dev builds warn).
- If native rejects a call (one bad item fails the whole batch), JS no longer knows what native
  holds, so the next change of that list re-sends every item and repeats the failed removes.
- Native keeps `id → SDK marker`. It updates only the fields that changed and caches one
  bitmap per icon key, so 300 pins with three icon variants mean three decoded bitmaps.
- Tapping a marker sends back only its `id`. The SDK's default info window and
  camera-centering behaviour are disabled on all platforms.

Icons are `ImageSourcePropType` (`require('./pin.png')` or `{ uri }`) resolved through
`Image.resolveAssetSource`. They are loaded natively, scaled to the given size and cached.

### Why `iconView` is a description, not React views

Some markers need more than an image: a distance label with an icon and text, a ring around a
dot. The SDKs' answer is `iconView` (Android `AdvancedMarkerOptions.iconView`, iOS
`GMSMarker.iconView`), a live native view. Taking React children for it would bring back the
react-native-maps model this library exists to avoid, so `iconView` is a small tree of plain
objects (`view`, `text`, `image`) with a handful of style props:

- It crosses the bridge as a flat pre-order list of one record type, like every other field,
  and is diffed with the marker.
- Native lays it out with a few lines of its own (children in a line, centred on both axes,
  `MarkerViewLayout.kt` / `.swift`, unit tested), draws it once with a `Canvas` / Core Graphics
  into a bitmap and hands that to the classic marker as its icon. The bitmap goes into the icon
  cache under the tree's content, so equal trees share it, and taps, anchors and hit testing
  work as for any icon. No view exists per marker and nothing redraws per frame.
- Its images load through the icon loader, so the marker stays hidden (or on its previous look)
  until they have, exactly as with `icon`.
- Text uses fonts by their React Native name: `ReactFontManager` on Android (what `<Text>` and
  expo-font use), `UIFont(name:)` on iOS.

`appearAnimation: 'pop'` uses what each platform has, so it looks different on each. iOS sets the
SDK's own `kGMSMarkerAnimationPop` (the marker grows from its anchor, with no fade); it replaced a
hand-rolled pop that showed the bitmap in a live `iconView` for 150 ms, which cost about 20% more
CPU during a pan with 200 popping markers in the simulator. The SDK plays its pop even with
reduce motion on, so the view skips it then, as the other platforms do. Android has no
`iconView` on classic markers, and a new bitmap per frame was tried and dropped: the SDK draws
nothing until each one is uploaded, so the marker flickers. There the pop animates only alpha
and the anchor (from the centre to rest), which are cheap; it loses the growth. While it plays
the marker's anchor differs from the record's, so hit testing reads the record's. Web grows,
fades and moves the content element with the Web Animations API. `appearAnimation: 'fade'` is the
same on all three: 150 ms, ease-out, on the `GMSMarkerLayer` opacity with Core Animation on iOS,
the marker's alpha from 0 with a `ValueAnimator` on Android, and the content's opacity on web.
iOS doesn't use the SDK's own `kGMSMarkerAnimationFadeIn` here: the SDK draws it over the layer's
opacity, with no way to read or stop it, so a marker removed while it played finished appearing,
dropped part of the way, and only then faded out. The layer's own opacity is 0 from before the
marker lands until the fade-in ends, because the SDK draws a new marker a frame or two before a
Core Animation added to it starts. An update that changes what an appear animation drives (its
opacity, or the pop's anchor) ends the animation, so the new value lands at once; any other
update, such as a new position, leaves it running.

`disappearAnimation: 'fade'` fades a removed marker out over 150 ms, with what each platform
already has for it: iOS animates the `GMSMarkerLayer` opacity with Core Animation (the SDK renders
it), Android runs a `ValueAnimator` on the marker's alpha like the pop (an `ObjectAnimator` would
find no `setAlpha` once R8 has renamed it, and never fade), and web animates the content element's
opacity with the Web Animations API (no `will-change`: promoting every marker to a layer measured
worse). The lifecycle lives in `FeatureLayer` (unit tested on both platforms): a fading marker
leaves the layer at once, so hit tests, late icon loads and presses skip it; adding its `id` back
stops the fade and keeps the marker, in its place in the layer's order and with any look that
finished loading meanwhile (read from the icon cache); unmounting removes fading markers at once.

A marker removed while it is still appearing fades from the opacity it has reached: the fade-out
takes over from the fade-in, or from the Android pop, which stops where it is. The iOS pop is the
SDK's and leaves the layer's opacity alone, so the marker fades while it finishes growing.

It is opt-in, and `none` stays the default, because a fade is not free on an idle map: every
frame of it redraws the whole map (about nine extra map frames per fade on an Android emulator),
where an instant removal redraws once. During a pan, when the map redraws every frame anyway, 50
markers fading at once measured within noise of an instant removal on all three platforms. Those
numbers come from an Android emulator, the iOS simulator and CPU-throttled desktop Chrome only;
run `pnpm e2e:bench:android:fade` on a real low-end phone before turning it on in an app.

### Why diffs go through a view function, not props

The diff is sent with an imperative `applyMarkers(diff)` call rather than as a prop. Props would
land in the same Fabric commit as the layout, so markers could never trail a screen by a frame;
but a prop is state, not an event, so it would have to carry the whole array (what we're
avoiding) or a diff that native must not re-apply on an unrelated re-render. The call is
simpler, and it is the reason JS has to wait for `onMapReady` (see Readiness).

### Compared with other map libraries

- **react-native-maps**: each marker is a React component backed by a native view, which Android
  snapshots to a bitmap and keeps in sync. That model is the root cause of its slowness with many
  pins and of a good share of its bug tracker. It also carries two map providers, callouts and
  overlays that the Bounce apps don't use.
- **@rnmapbox/maps**: the fast way to show many markers is `ShapeSource` + `SymbolLayer`, i.e.
  markers as GeoJSON data rendered by the engine; its view-per-marker `MarkerView` is documented as
  slow. Google's SDKs have no data-driven layer API, so per-marker SDK objects behind an id-keyed
  diff is the equivalent floor for them.
- **expo-maps**: the closest in shape (`markers={[…]}` as data). It uses Apple Maps on iOS, sends
  the whole marker array through props on every render, and is labelled alpha.

### Readiness

Nothing reaches a native map before it exists: on Android, Fabric mounts the native view after
the JS commit, so even layout effects can run too early. `GoogleMap.tsx` holds marker diffs and
ref commands until `onMapReady`, and that is the only gate; the native views assume the map is
there when a call arrives.

`onMapReady` means the same on every platform: the map object exists **and** the view has been
laid out, so the projection works and `getBounds`/`fitBounds` can be called from the handler.
Web fires it on the first `idle`; Android and iOS fire it once `getMapAsync` / construction has
finished and the view has a non-zero size (the SDKs' own ready callbacks don't wait for layout).
The event carries that size, because `fitBounds` runs its maths in JS and React's own `onLayout`
event is not guaranteed to have arrived first.

Unmounting closes the gate: ref commands still waiting, and any made afterwards, reject with
"the map was unmounted" rather than hanging. A camera animation already running natively is
rejected the same way (`ERR_MAP_UNMOUNTED`) by the view as it goes: Android in `OnViewDestroys`,
iOS in Fabric's `invalidate`, where it also stops the animation, since a running one keeps the
map view alive until it ends and its CATransaction completion would only then resolve the promise.
(E2E drivers on iOS wait for animations to end before they tap, so the flow that checks this has
the app leave the screen itself.) The gate reopens if React re-runs the effects
(strict mode), so the same component instance can go on to become ready.

## Native lifecycle (Android)

The bug that started this project (CVR-13531) was the Android `MapView` being re-created on
every re-attach, leaking a ~4 MB renderer each time. The rules here:

- The `MapView` is created **once per RN view**, lazily on the first props update. That is
  when `mapId`, `liteMode` and `initialCamera` are known, because `GoogleMapOptions` only
  accepts them at construction.
- An attached map follows its host: the lifecycle of the window it is in (the Activity, or a
  dialog with an owner, like an RN `<Modal>`), read with `findViewTreeLifecycleOwner`, else the
  current Activity. A paused host (permission dialog, in-app review, multi-window) pauses the map
  but leaves it started; a stopped host stops it. Detach → `onPause` + `onStop`. Never `onCreate`
  again.
- Each resume of the host re-applies the props, so `showsUserLocation` picks up a location
  permission granted in a dialog over the map.
- Only `onLowMemory` reaches the maps, as MapView asks. Trim levels don't: `TRIM_MEMORY_UI_HIDDEN`
  comes every time the user leaves the app, and flushing the caches then reloads the tiles.
- When the view is dropped → `onDestroy`, and all marker and icon references are cleared. The
  `MapView`'s `onPause`/`onStop`/`onDestroy` then run from a posted main-thread message, not
  from the drop itself: Fabric drops views inside a `Choreographer` frame callback, and those
  calls made there can leave the SDK renderer's own frame callback queued for good, holding the
  whole `MapView` (play-services-maps 20.1.0; reproduced in a plain Android app, so an SDK bug).
  In the example, about 60% of maps unmounted 200 ms after mounting stayed in memory; with the
  posted teardown, none.

A memory regression test pushes and pops a map screen with 300 markers in a loop and
asserts the heap stays flat.

## Marker taps

Both SDKs can give a tap to the wrong one of several overlapping markers: in the example's
focus flow (`02-marker-press.yaml`) the focused pin, raised to zIndex 10 with a bigger icon, loses
the second tap to a neighbour underneath. Checked on 2026-10-19 with play-services-maps 20.1.0 and
the iOS SDK 11.2.0, with our resolution switched off: the flow fails on both. Simpler overlaps
(zIndex set at creation, or raised later) went to the right marker, so the SDKs' rule isn't plain
creation order, but the focus case is the one Bounce has.

So on a marker tap the views pick the marker themselves. Of the tappable markers whose icon,
anchored and rotated as drawn, contains the finger, the one whose anchor point (the marker's
position on screen) is nearest to it wins; on equal distance, the higher zIndex; then the SDK's
choice, else the most recently added marker. Nearest, not topmost: with dense pins (Bounce's store
map) a tap aimed at one pin often lands on a neighbour whose icon overlaps it, and "topmost" gives
it to the neighbour. The focus case still works, since the focused pin was the nearest one when it
was tapped and its anchor doesn't move. The cost is one squared distance per marker under the
finger, from the screen point the hit test computes anyway. Since the SDK's choice wins a full tie,
a second tap on two markers at the same spot with the same zIndex can switch between them (the
Android SDK cycles through overlapping markers). Web doesn't do this: Maps JS gives a click to the
topmost marker element, and resolving it ourselves would mean catching clicks on the whole map. iOS
already skips untappable markers (`isTappable`); Android's SDK has no such setting, so a tap the
SDK gives to an untappable marker goes to a tappable one underneath, or else to `onPress` with the
touched coordinate. Flat markers turn with the map's bearing; tilt is ignored, so on a tilted map a
flat marker's tap area is approximate.

Reading a marker and projecting it to the screen are calls into the SDK, and testing every marker
that way took 20 to 40 ms a tap on Android and 50 ms on iOS on a 300-pin map (debug builds,
emulator and simulator, 2026-11-27; on iOS half of it was asking the map for a new projection per
marker). So the hit test first leaves out, from the records alone, the markers whose icon can't
reach the finger: it turns a square around the touch, as wide as the largest icon so far reaches
from its anchor, into a latitude/longitude box (`GeoBox`, eight projections) and only tests the
markers inside it. That brought a tap to 2 to 7 ms on Android and 1 to 4 ms on iOS, with the same
pins picked. When the box can't be trusted (a corner off the map, or a box that is a large part of
the world at a low zoom), every marker is tested as before.

Both SDKs also hold a tap for about 300 ms, until they know it isn't the first half of a double
tap, so a selected pin changed visibly late (checked on 2026-11-27 on an Android emulator and the
iOS simulator: a double tap on a pin zoomed the map without pressing the pin). So the views
follow the touches themselves (`TapTracker`: one finger, within the touch slop, lifted before a
long press) and run the hit test above as the finger lifts. If it finds a marker, `onMarkerPress`
fires then, and the SDK's own callback for that tap, when it comes, is dropped; with no SDK choice
to fall back on, a full tie goes to the most recently added marker. A double tap on a pin so
presses it, then zooms, as on web, where Maps JS clicks at once. A tap the hit test puts on no
marker still waits for the SDK, and `onPress` keeps the SDK's timing: a map tap, unlike a pin's,
has a double tap to make way for.

## Platform notes

| | Android | iOS | Web |
|---|---|---|---|
| SDK | play-services-maps 20.1.0 by default | GoogleMaps 11.x xcframework, vendored by the podspec (Google dropped CocoaPods after 10.15), or the `GoogleMaps` pod (see below) | Maps JS API via `@googlemaps/js-api-loader` |
| API key | `com.google.android.geo.API_KEY` manifest meta-data | `GMSApiKey` in Info.plist | `apiKey` prop |
| Markers | `Marker` | `GMSMarker` | `AdvancedMarkerElement` (needs `mapId`; no fallback to the deprecated `google.maps.Marker`) |
| `mapStyle` | `MapStyleOptions` | `GMSMapStyle` | `styles` (only without `mapId`) |
| Shapes | `Polyline`, `Polygon`, `Circle` | `GMSPolyline`, `GMSPolygon`, `GMSCircle` | `google.maps.Polyline`, `Polygon`, `Circle` |
| `mapType` | `GoogleMap.mapType` | `GMSMapView.mapType` | `mapTypeId` (`normal` → `roadmap`) |

Expo's built-in config (`ios.config.googleMapsApiKey`, `android.config.googleMaps.apiKey`)
writes both native keys, so the config plugin doesn't touch them. On iOS the library hands
`GMSApiKey` to `GMSServices` itself, right before the first map is created, so an app that writes
the Info.plist key by other means works too; it doesn't depend on the AppDelegate patch Expo's config adds.

**The SDK version is an option because an app holds one copy of each SDK.** The Bounce app ships
this library next to react-native-maps, whose Google provider links play-services-maps 19.x and
the `GoogleMaps` pod 9.4.0. Two copies of the iOS SDK can't share one binary, and Gradle would
silently resolve two Android versions to the newer one under react-native-maps' feet. So
the config plugin (`app.plugin.js`) takes `android.playServicesMapsVersion` and
`ios.googleMapsPodVersion`, and writes them where the native build files can read them, the
standard Expo places:

- Android: the Gradle property `rnGoogleMaps.playServicesMapsVersion` in `gradle.properties`.
  `android/build.gradle` reads it after a root `ext.googlePlayServicesMapsVersion`, which stays
  the first choice for apps that already set it.
- iOS: `rnGoogleMaps.googleMapsPodVersion` in `Podfile.properties.json`, which the podspec reads
  from the installation root, as expo-modules-autolinking does. When it is set, the podspec
  depends on `GoogleMaps` at that version and skips the download and the vendored files; when it
  isn't, nothing changes.

The defaults stay the newest SDKs; the option only exists to match another library. The code uses
no API newer than play-services-maps 19.1.0 or GoogleMaps 9.4.0: the example builds with both
(`EXAMPLE_PLAY_SERVICES_MAPS_VERSION` / `EXAMPLE_GOOGLE_MAPS_POD_VERSION` at prebuild, see
AGENTS.md), with no availability checks needed, in Swift 6 mode too.

## Testing

| Layer | Tool | Covers |
|---|---|---|
| JS unit | Jest | diffing, normalisation, prop mapping, web adapter (mocked `google.maps`) |
| Android unit | JUnit (plain JVM) | marker registry, hit testing, icon sizes, lifecycle state machine, lifecycle wiring (`MapHostWiring`: detach debounce, host observer, drop) |
| iOS unit | XCTest | marker registry, icon cache keys |
| E2E native | Maestro on the example app | render, marker tap, camera commands, navigation push/pop |
| E2E web | Playwright on the example app | same scenarios |
| Memory | scripted push/pop + `dumpsys meminfo` / `vmmap` | regression for CVR-13531 |
| Benchmark | `bench/e2e/run-{android,ios}.py` on the bench app (`bench/`) | commit time, frame times and memory for N markers, vs react-native-maps (`image` markers and child-view markers) |

## Benchmark

The bench app (`bench/`, separate from the example so the demo stays small and free of
react-native-maps) mounts the same N markers through react-native-google-maps, react-native-maps
with native `image` markers (its fast path, `tracksViewChanges={false}`) and react-native-maps
with a child `<Image>` per marker (the common pattern, tracking view changes only for the two
markers whose icon changes, as its docs recommend). "Run" plays a fixed sequence: ten icon
swaps 300 ms apart, then four camera zooms. Release builds, JS bundled; a warm-up pass fills
the tile cache so the network plays no part; three rounds, libraries interleaved, medians.

- **update commit**: render + commit of one icon swap on the JS thread (React work plus, with
  Fabric, the shadow tree for every marker view).
- **ready**: ms from mount to the library's map-ready event. Noisy (±300 ms) on the emulator.
- **UI p90 / p99**: frame times of the app's UI thread during the run, from `dumpsys gfxinfo`.
  This is where react-native-maps' cost shows: its JS commit is small because marker views are
  created on the UI thread afterwards, and that is what freezes.
- **PSS**: after the run. **+MB**: growth over eight more open/back cycles after a first,
  baseline cycle (the first map pays once for the SDK's renderer and tile cache).

Android, Pixel emulator (`sdk_gphone16k_arm64`, Android 16), react-native-maps 1.29.11,
React Native 0.86.3, 2026-10-17:

| library | markers | update commit | ready | UI p90 | UI p99 | PSS | +MB after 8 open/back |
|---|---|---|---|---|---|---|---|
| react-native-google-maps | 300 | **6 ms** | 928 ms | 31 ms | **46 ms** | **175 MB** | **+79** |
| react-native-maps `image` | 300 | 23 ms | 794 ms | 26 ms | 97 ms | 191 MB | +95 |
| react-native-maps view | 300 | 56 ms | 941 ms | 26 ms | 42 ms | 207 MB | +114 |
| react-native-google-maps | 2000 | **26 ms** | **700 ms** | **17 ms** | **32 ms** | **187 MB** | **+85** |
| react-native-maps `image` | 2000 | 185 ms | 1127 ms | 250 ms | 400 ms | 337 MB | +103 |
| react-native-maps view | 2000 | 291 ms | 1481 ms | 57 ms | 4400 ms | 525 MB | +133 |

How to read it:

- **At 300 markers nothing is slow.** Ready time and p90 are indistinguishable (the
  differences are inside the emulator's noise); react-native-maps pays 4–9× more JS per icon
  swap and has worse p99 frames, and view markers cost +30 MB. For a 300-pin map the win is
  memory behaviour over navigation (CVR-13531), not frame rate.
- **At 2000 markers react-native-maps' UI thread freezes and react-native-google-maps' doesn't.** `image`
  markers: a 250 ms p90 means the whole run is a slideshow. View markers: a 4.4 s stall. react-native-google-maps
  sits at 17 / 32 ms, the same as at 300, with 150–340 MB less memory.
- **The benchmark already paid for itself**: the first run showed react-native-google-maps' own icon swap at
  2000 markers costing 71 ms, all of it `Image.resolveAssetSource` once per marker. Caching the
  resolution per (asset, size) in `wire.ts` brought it to 26 ms.
iOS, iPhone 17 Pro simulator (iOS 26.5), react-native-maps 1.29.11 on Google Maps (its `Google`
subspec, GoogleMaps pod 9.4.0) vs react-native-google-maps on GoogleMaps 11.2.0, 2026-10-18. The two can't share
a binary (the subspec needs the CocoaPods SDK, last published at 10.15), so the bench app builds
one flavour at a time (`BENCH_IOS_LIB`) and each flavour is a separate run on the same simulator,
back to back. No UI-thread frame timing is available from the simulator, and RSS is the simulator
process as the host sees it, so only differences mean anything:

| library | markers | mount commit | update commit | ready | first idle | JS frames dropped | RSS | +MB after 8 open/back |
|---|---|---|---|---|---|---|---|---|
| react-native-google-maps | 300 | 16 ms | 3.8 ms | 196 ms | 309 ms | 0 / 381 | 495 MB | +17 |
| react-native-maps `image` | 300 | 5 ms | 3.7 ms | 185 ms | 190 ms | 0 / 377 | 498 MB | +14 |
| react-native-maps view | 300 | 5 ms | 8.1 ms | 223 ms | 243 ms | 0 / 376 | 687 MB | +19 |
| react-native-google-maps | 2000 | 18 ms | 24.0 ms | 288 ms | 290 ms | 4 / 360 | **571 MB** | **+29** |
| react-native-maps `image` | 2000 | 8 ms | 21.5 ms | 201 ms | 222 ms | 0 / 376 | 600 MB | +93 |
| react-native-maps view | 2000 | 9 ms | **53.9 ms** | 302 ms | 351 ms | **11 / 352** | 740 MB | +135 |

How to read it:

- **On iOS, react-native-maps' `image` markers keep up with react-native-google-maps on the JS thread.** Commit
  times are within noise at both sizes (the 2000-marker icon swap is 21.5 vs 24.0 ms; both are
  the consumer's 2000-item render, see the Android note above), and ready times are similar. The
  iOS SDK's own marker handling is good, and the UI-thread stall that separates the libraries on
  Android can't be measured on the simulator, so this table can't show it either way.
- **Memory over navigation is where iOS separates them.** Eight open/back cycles at 2000 markers
  grow react-native-google-maps by 29 MB, react-native-maps by 93 (`image`) and 135 MB (view markers), and the
  view variant sits 170 MB higher to begin with.
- **View markers are the slow path on iOS too**: 54 ms per icon swap and the only dropped frames
  in the table.
- **react-native-google-maps' mount commit is higher (16–18 vs 5–9 ms)** because the first diff converts every
  marker and sends them in one call, while react-native-maps creates its marker views natively
  after the commit. It is paid once per map and does not show in ready time.

- **Caveats.** An emulator on a laptop is not a low-end phone; relative numbers are what count.
  The memory loop reads PSS without forcing a GC, and its ~10 MB per cycle slope is the same for
  all three libraries, so it is the SDK's caching, not the wrapper; the dedicated memory script
  is the leak regression test. JS-thread frame drops were similar for all three libraries and
  are not a differentiator, so they are left out of the table.
