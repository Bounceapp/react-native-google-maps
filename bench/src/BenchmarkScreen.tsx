import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { requireOptionalNativeModule } from 'expo';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import type MapView from 'react-native-maps';
import type { GoogleMapRef, MarkerData } from '@bounceapp/react-native-google-maps';

import { Button } from './Button';
import type { RootStackParamList } from './navigation';
import { LISBON, makeStores } from './stores';

/**
 * react-native-google-maps, react-native-maps with native `image` markers (its fast path) and react-native-maps
 * with a child view per marker (the common pattern, tracking view changes only for the markers
 * whose icon changes, as its docs recommend).
 */
export type BenchLib = 'react-native-google-maps' | 'rn-maps-image' | 'rn-maps-view';

/**
 * Fade-out scenarios (react-native-google-maps only), each six cycles with `disappearAnimation: 'fade'`:
 * pan: 50 markers fade out while the camera pans, then come back; single: one marker fades on an
 * idle map; readd: 50 markers are added back 60 ms into their fade. `none-*` runs the same with
 * instant removal, as the baseline. `fadein-*` removes at once and adds back with
 * `appearAnimation: 'fade'`.
 */
export type FadeScenario =
  | 'pan'
  | 'single'
  | 'readd'
  | 'none-pan'
  | 'none-single'
  | 'none-readd'
  | 'fadein-pan'
  | 'fadein-single';

// Android links both libraries. An iOS build links exactly one (see app.config.ts), and importing
// the other would throw at load time because its native module is missing, so find out which one
// is there and require lazily. Asked of the native side rather than the app config: the config
// expo-constants embeds is evaluated at xcodebuild time, where BENCH_IOS_LIB isn't set.
const hasRnGmaps = Platform.OS === 'android' || requireOptionalNativeModule('RNGoogleMaps') != null;
const hasRnMaps = Platform.OS === 'android' || !hasRnGmaps;
const RNG: typeof import('@bounceapp/react-native-google-maps') | null = hasRnGmaps ? require('@bounceapp/react-native-google-maps') : null;
const RNMaps: typeof import('react-native-maps') | null = hasRnMaps ? require('react-native-maps') : null;

export const BENCH_LIBS: BenchLib[] = [
  ...(hasRnGmaps ? (['react-native-google-maps'] as const) : []),
  ...(hasRnMaps ? (['rn-maps-image', 'rn-maps-view'] as const) : []),
];
export const BENCH_COUNTS = [300, 2000];

const PINS = {
  blue: require('../assets/pins/blue.png'),
  green: require('../assets/pins/green.png'),
  orange: require('../assets/pins/orange.png'),
};
/** The pins' intrinsic size in dp, so the child-view variant draws them the same size. */
const PIN_SIZE = 28;
const ANCHOR = { x: 0.5, y: 0.5 };
const ZOOMS = [13, 11, 14, 12];
const FOCUS_STEPS = 10;
// Where results go when no `report` param is given: the iOS harness's collector on the Mac (the
// simulator shares the host's network). Fails silently when nothing listens.
const DEFAULT_REPORT = Platform.OS === 'ios' ? 'http://localhost:8765/bench' : undefined;

type Phase = 'mounting' | 'ready' | 'running' | 'done';
type Metrics = {
  commit?: number;
  ready?: number;
  idle?: number;
  update?: number;
  /** requestAnimationFrame callbacks during the run that came more than two frames apart. */
  jsDrops?: number;
  jsFrames?: number;
};
type Props = NativeStackScreenProps<RootStackParamList, 'Benchmark'>;

/**
 * The same map with the same N markers through each library. Reports, in the status line:
 *
 * - commit: render + commit of the mount that created the markers (React work and, with Fabric,
 *   the shadow tree for every marker view)
 * - update: the same, averaged over the focus changes of the run (one icon swap each) or, in a
 *   fade run, over its removals and re-adds
 * - ready / idle: ms from mount to the library's map-ready and first camera-idle events
 *
 * "Run" plays a fixed sequence of focus changes and camera moves; e2e/run-android.py wraps it
 * with frame timing and memory from dumpsys, e2e/run-ios.py with the simulator's memory.
 */
export function BenchmarkScreen({ route, navigation }: Props) {
  const { lib, count, autorun, report = DEFAULT_REPORT, fade } = route.params;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [mountedAt] = useState(() => performance.now());
  const started = useRef(false);
  const renderStartedAt = performance.now();
  const stores = useMemo(() => makeStores(count), [count]);
  // Previous focus is kept so that marker tracks one more render and drops its focused icon.
  const [focus, setFocus] = useState<{ current: string | null; previous: string | null }>({
    current: null,
    previous: null,
  });
  const [phase, setPhase] = useState<Phase>('mounting');
  const [metrics, setMetrics] = useState<Metrics>({});
  // Read at the end of a run, which outlives the render that started it.
  const latestMetrics = useRef(metrics);
  useLayoutEffect(() => {
    latestMetrics.current = metrics;
  }, [metrics]);
  const mountCommit = useRef<number | null>(null);
  const updateCommits = useRef<number[]>([]);
  const rnGmaps = useRef<GoogleMapRef>(null);
  const rnMaps = useRef<MapView>(null);

  useLayoutEffect(() => {
    const ms = performance.now() - renderStartedAt;
    if (mountCommit.current === null) {
      mountCommit.current = ms;
      setMetrics((m) => ({ ...m, commit: ms }));
    } else {
      updateCommits.current.push(ms);
    }
    // oxlint-disable-next-line react-hooks-js/exhaustive-deps -- Runs once per marker set, i.e. per mount, focus change, and removal or re-add of a fade run.
  }, [stores, focus, hidden]);

  const markReady = () => {
    setMetrics((m) => (m.ready === undefined ? { ...m, ready: performance.now() - mountedAt } : m));
    setPhase((p) => (p === 'mounting' ? 'ready' : p));
    // Same settle time the Android harness waits before tapping Run.
    if (autorun && !started.current) setTimeout(run, 2000);
  };
  const markIdle = () =>
    setMetrics((m) => (m.idle === undefined ? { ...m, idle: performance.now() - mountedAt } : m));

  const run = async () => {
    if (started.current) return;
    started.current = true;
    setPhase('running');
    updateCommits.current = [];
    // JS-thread frame health for the whole run: a callback more than two frames late is a drop.
    const frames = { count: 0, dropped: 0, last: performance.now(), active: true };
    const tick = (now: number) => {
      if (!frames.active) return;
      frames.count++;
      if (now - frames.last > 2 * (1000 / 60)) frames.dropped++;
      frames.last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (fade) await runFade(fade);
    else await runFocusAndZoom();
    frames.active = false;
    const commits = updateCommits.current;
    const final: Metrics = {
      ...latestMetrics.current,
      update: commits.reduce((a, b) => a + b, 0) / commits.length,
      jsDrops: frames.dropped,
      jsFrames: frames.count,
    };
    setMetrics(final);
    setPhase('done');
    if (report) {
      fetch(report, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lib, count, ...final }),
      }).catch(() => {});
    }
  };

  const runFocusAndZoom = async () => {
    for (let i = 0; i < FOCUS_STEPS; i++) {
      const id = stores[(i * 7) % stores.length].id;
      setFocus((f) => ({ current: id, previous: f.current }));
      await sleep(300);
    }
    setFocus((f) => ({ current: null, previous: f.current }));
    await sleep(300);
    for (const zoom of ZOOMS) {
      // Both libraries animate; waiting a fixed time keeps the two runs the same length.
      if (lib === 'react-native-google-maps') rnGmaps.current?.animateCamera({ zoom }, { duration: 500 });
      else rnMaps.current?.animateCamera({ zoom }, { duration: 500 });
      await sleep(700);
    }
  };

  const runFade = async (scenario: FadeScenario) => {
    const kind = scenario.replace(/^(none|fadein)-/, '');
    const pick = (cycle: number, n: number) =>
      new Set(Array.from({ length: n }, (_, j) => stores[(cycle * 37 + j * 3) % stores.length].id));
    const pan = (cycle: number) =>
      rnGmaps.current?.animateCamera(
        { center: { latitude: LISBON.latitude, longitude: LISBON.longitude + (cycle % 2 ? -0.02 : 0.02) } },
        { duration: 1000 }
      );
    for (let cycle = 0; cycle < 6; cycle++) {
      if (kind !== 'single') pan(cycle);
      setHidden(pick(cycle, kind === 'single' ? 1 : 50));
      await sleep(kind === 'readd' ? 60 : kind === 'single' ? 400 : 700);
      setHidden(new Set());
      await sleep(kind === 'readd' ? 1140 : kind === 'single' ? 300 : 500);
    }
  };

  const icon = (index: number, focused: boolean) =>
    focused ? PINS.orange : index % 2 ? PINS.green : PINS.blue;

  const markers = useMemo<MarkerData[]>(
    () =>
      stores.flatMap((store, i) => {
        if (hidden.has(store.id)) return [];
        const focused = store.id === focus.current;
        const marker: MarkerData = {
          id: store.id,
          coordinate: store.coordinate,
          icon: icon(i, focused),
          anchor: ANCHOR,
          zIndex: focused ? 10 : 0,
          disappearAnimation: fade && !fade.startsWith('none') && !fade.startsWith('fadein') ? 'fade' : 'none',
          appearAnimation: fade?.startsWith('fadein') ? 'fade' : 'none',
        };
        return [marker];
      }),
    [stores, focus, hidden, fade]
  );

  return (
    <View style={styles.screen}>
      {lib === 'react-native-google-maps' && RNG ? (
        <RNG.GoogleMap
          ref={rnGmaps}
          style={styles.map}
          initialCamera={{ center: LISBON, zoom: 12 }}
          markers={markers}
          onMapReady={markReady}
          onCameraIdle={markIdle}
        />
      ) : lib !== 'react-native-google-maps' && RNMaps ? (
        <RNMaps.default
          ref={rnMaps}
          style={styles.map}
          provider={RNMaps.PROVIDER_GOOGLE}
          initialCamera={{ center: LISBON, zoom: 12, heading: 0, pitch: 0 }}
          toolbarEnabled={false}
          moveOnMarkerPress={false}
          onMapReady={markReady}
          onRegionChangeComplete={markIdle}>
          {stores.map((store, i) => {
            const focused = store.id === focus.current;
            const source = icon(i, focused);
            return lib === 'rn-maps-image' ? (
              <RNMaps.Marker
                key={store.id}
                coordinate={store.coordinate}
                image={source}
                anchor={ANCHOR}
                zIndex={focused ? 10 : 0}
                tracksViewChanges={false}
              />
            ) : (
              <RNMaps.Marker
                key={store.id}
                coordinate={store.coordinate}
                anchor={ANCHOR}
                zIndex={focused ? 10 : 0}
                tracksViewChanges={focused || store.id === focus.previous}>
                <Image source={source} style={styles.pin} />
              </RNMaps.Marker>
            );
          })}
        </RNMaps.default>
      ) : (
        <Text style={styles.status}>{`${lib} is not linked in this build (BENCH_IOS_LIB).`}</Text>
      )}

      <View style={styles.panel}>
        <Text testID="bench" style={styles.status}>
          {`lib:${lib} n:${count} phase:${phase} commit:${ms(metrics.commit)} update:${ms(metrics.update)} ready:${ms(metrics.ready)} idle:${ms(metrics.idle)} jsdrops:${metrics.jsFrames === undefined ? '-' : `${metrics.jsDrops}/${metrics.jsFrames}`}`}
        </Text>
        <View style={styles.row}>
          <Button title="Run" testID="run" onPress={run} />
          <Button title="Back" testID="bench-back" onPress={() => navigation.goBack()} />
        </View>
      </View>
    </View>
  );
}

const ms = (value: number | undefined) => (value === undefined ? '-' : Math.round(value));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
  pin: { width: PIN_SIZE, height: PIN_SIZE },
  panel: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 24,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.95)',
    gap: 8,
  },
  status: { fontSize: 12, fontFamily: 'monospace' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
