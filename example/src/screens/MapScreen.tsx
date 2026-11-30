import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import {
  GoogleMap,
  type CircleData,
  type GoogleMapRef,
  type MapType,
  type MarkerData,
  type MarkerViewNode,
  type PolygonData,
  type PolylineData,
} from '@bounceapp/react-native-google-maps';

import bluePin from '../../assets/pins/blue.png';
import greenPin from '../../assets/pins/green.png';
import orangePin from '../../assets/pins/orange.png';
import { Button } from '../components/Button';
import { lastAnimation } from '../helpers/lastAnimation';
import { AREA, LISBON, makeStores, RADIUS } from '../helpers/stores';
import type { RootStackParamList } from '../navigation';

const PINS = {
  blue: bluePin,
  green: greenPin,
  orange: orangePin,
};

const MAP_TYPES: MapType[] = ['normal', 'satellite', 'hybrid', 'terrain'];

// TEST-NET-1 (RFC 5737): nothing answers there, so this icon stays loading until the timeout.
const NEVER_LOADS = { uri: 'https://192.0.2.1/pin.png' };

// For the tap tests, north of every store: "Ghost" isn't tappable, and neither is "Cover", which
// lies on top of the tappable "Base". "Wide" is drawn over all of "Near" (its anchor 0.01° east,
// about 30 dp at zoom 12), so a tap on Near's anchor is on both and goes to the nearer anchor, Near,
// although Wide has the higher zIndex.
const TAP_PINS: MarkerData[] = [
  {
    id: 'ghost',
    coordinate: { latitude: 38.77, longitude: -9.12 },
    icon: PINS.blue,
    tappable: false,
    accessibilityLabel: 'Ghost pin',
  },
  {
    id: 'cover',
    coordinate: { latitude: 38.77, longitude: -9.1 },
    icon: PINS.orange,
    zIndex: 5,
    tappable: false,
    accessibilityLabel: 'Cover pin',
  },
  {
    id: 'base',
    coordinate: { latitude: 38.77, longitude: -9.1 },
    icon: PINS.green,
    accessibilityLabel: 'Base pin',
  },
  {
    id: 'near',
    coordinate: { latitude: 38.77, longitude: -9.17 },
    icon: PINS.green,
    anchor: { x: 0.5, y: 0.5 },
    accessibilityLabel: 'Near pin',
  },
  {
    id: 'wide',
    coordinate: { latitude: 38.77, longitude: -9.16 },
    icon: PINS.orange,
    iconSize: { width: 100, height: 40 },
    anchor: { x: 0.5, y: 0.5 },
    zIndex: 5,
    accessibilityLabel: 'Wide pin',
  },
];

// iconViews, north of every store: a distance label that pops in above a point, built like the
// Bounce delivery map's (room for its shadow around it, and below it for the pin it labels), and
// a meeting point ring drawn without images.
const LABEL_TEXT = { walk: '5 min walk', drive: '12 min drive' } as const;

function labelView(text: string): MarkerViewNode {
  return {
    type: 'view',
    style: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: 21 },
    children: [
      {
        type: 'view',
        style: {
          flexDirection: 'row',
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 999,
          backgroundColor: '#1e1b4b',
          shadowColor: '#1e1b4b',
          shadowOpacity: 0.06,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 8 },
        },
        children: [
          {
            type: 'image',
            source: PINS.blue,
            style: { width: 16, height: 16, tintColor: '#ffffff' },
          },
          { type: 'text', text, style: { color: '#ffffff', fontSize: 14, lineHeight: 21 } },
        ],
      },
    ],
  };
}

const RING: MarkerViewNode = {
  type: 'view',
  style: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: '#4338ca',
    backgroundColor: '#4f46e5',
  },
  children: [
    { type: 'view', style: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#ffffff' } },
  ],
};

const POP = { appearAnimation: 'pop', disappearAnimation: 'none' } as const;
const FADE = { appearAnimation: 'fade', disappearAnimation: 'fade' } as const;

type Props = NativeStackScreenProps<RootStackParamList, 'Map'>;

export function MapScreen({ navigation, route }: Props) {
  const count = route.params?.count ?? 300;
  const mapRef = useRef<GoogleMapRef>(null);
  const [stores, setStores] = useState(() => makeStores(count));
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [showRoute, setShowRoute] = useState(false);
  const [showAreas, setShowAreas] = useState(false);
  const [mapType, setMapType] = useState<MapType>('normal');
  const [status, setStatus] = useState('loading');
  const [lastEvent, setLastEvent] = useState('none');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // How far south of the asked centre a padded move put the camera target, in dp on screen.
  const [padded, setPadded] = useState('-');
  // Whether getCamera, read as soon as an animated move resolves, is where the move went.
  const [settled, setSettled] = useState('-');
  // Without `withPadding`, only the map's padding prop applies, so the target should land on the
  // centre itself (0).
  const paddedMove = async (zoom: number, duration: number, withPadding = true) => {
    const center = stores[0]!.coordinate;
    await mapRef.current!.animateCamera(
      { center, zoom, bearing: 0 },
      {
        duration,
        padding: withPadding ? { top: 0, right: 0, bottom: PADDED_BOTTOM, left: 0 } : undefined,
      }
    );
    const camera = await mapRef.current!.getCamera();
    const worldSize = 256 * 2 ** camera.zoom;
    const shift = (worldY(camera.center.latitude) - worldY(center.latitude)) * worldSize;
    setPadded(`${Math.round(shift)}@${camera.zoom.toFixed(2)}`);
  };
  const [tapPins, setTapPins] = useState(false);
  // "lean" turns off 3D buildings and the compass, like the react-native-maps arm in Bounce.
  const [mapUi, setMapUi] = useState<'full' | 'lean'>('full');
  // How the last slow animateCamera call settled; a gesture during it must not leave it hanging.
  const [animation, setAnimation] = useState('idle');
  // An extra pin created with an icon that never loads, then switched to a loaded one.
  const [latePin, setLatePin] = useState<'loading' | 'loaded' | null>(null);
  const [label, setLabel] = useState<keyof typeof LABEL_TEXT | null>(null);
  // Labels and tap pins fade in and out instead of popping in and vanishing.
  const [fade, setFade] = useState(false);
  const animations = fade ? FADE : POP;

  // An 8 s zoom-out whose outcome and timing land in the status line (and on the home screen,
  // for a flow that leaves mid-animation). `interrupt` runs 500 ms in: E2E drivers wait for the
  // app to be still before they tap, so an interruption has to come from here.
  const slowZoom = async (interrupt?: () => void) => {
    setAnimation('running');
    lastAnimation.set('running');
    const started = Date.now();
    if (interrupt) setTimeout(interrupt, 500);
    let outcome: string;
    try {
      const camera = await mapRef.current!.getCamera();
      await mapRef.current!.animateCamera({ zoom: camera.zoom - 3 }, { duration: 8000 });
      outcome = `done:${Date.now() - started}ms`;
    } catch (e) {
      outcome = `error:${(e as { code?: string }).code ?? String(e)}:${Date.now() - started}ms`;
    }
    setAnimation(outcome);
    lastAnimation.set(outcome);
  };

  const markers = useMemo<MarkerData[]>(
    () => [
      ...stores.map((store, i): MarkerData => {
        const focused = store.id === focusedId;
        return {
          id: store.id,
          coordinate: store.coordinate,
          icon: focused ? PINS.orange : i % 2 ? PINS.green : PINS.blue,
          iconSize: focused ? { width: 40, height: 40 } : undefined,
          anchor: { x: 0.5, y: 0.5 },
          zIndex: focused ? 10 : 0,
          accessibilityLabel: store.name,
          // Web only: the focused pin hides the map labels and markers underneath it.
          collisionBehavior: focused ? 'requiredAndHidesOptional' : undefined,
        };
      }),
      ...(latePin
        ? [
            {
              id: 'late',
              coordinate: LISBON,
              // The blue pin at its own size is already loaded: half the stores use it.
              icon: latePin === 'loading' ? NEVER_LOADS : PINS.blue,
              zIndex: 20,
              accessibilityLabel: 'Late pin',
            },
          ]
        : []),
      ...(tapPins
        ? TAP_PINS.map((pin) => (fade ? { ...pin, ...animations } : pin))
        : []),
      ...(label
        ? [
            {
              id: 'label',
              coordinate: { latitude: 38.768, longitude: -9.17 },
              iconView: labelView(LABEL_TEXT[label]),
              ...animations,
              tappable: false,
              accessibilityLabel: `Label ${LABEL_TEXT[label]}`,
            },
            {
              id: 'ring',
              coordinate: { latitude: 38.768, longitude: -9.15 },
              iconView: RING,
              anchor: { x: 0.5, y: 0.5 },
              ...animations,
              accessibilityLabel: 'Ring',
            },
          ]
        : []),
    ],
    [stores, focusedId, latePin, tapPins, label, fade, animations]
  );

  const polylines = useMemo<PolylineData[]>(
    () =>
      showRoute
        ? [
            {
              id: 'route',
              coordinates: stores.slice(0, 8).map((s) => s.coordinate),
              color: '#2563eb',
              width: 4,
              dashPattern: [8, 6],
            },
          ]
        : [],
    [showRoute, stores]
  );

  // A service area with a hole, and a radius north of the stores, where taps hit nothing but shapes.
  const polygons = useMemo<PolygonData[]>(
    () =>
      showAreas
        ? [
            {
              id: 'area',
              coordinates: AREA.outline,
              holes: [AREA.hole],
              fillColor: 'rgba(37, 99, 235, 0.25)',
              strokeColor: '#2563eb',
              strokeWidth: 2,
            },
          ]
        : [],
    [showAreas]
  );
  const circles = useMemo<CircleData[]>(
    () =>
      showAreas
        ? [
            {
              id: 'radius',
              center: RADIUS.center,
              radius: RADIUS.metres,
              fillColor: 'rgba(234, 88, 12, 0.25)',
              strokeColor: '#ea580c',
              strokeWidth: 2,
            },
          ]
        : [],
    [showAreas]
  );

  return (
    <View style={styles.screen}>
      <GoogleMap
        ref={mapRef}
        testID="map"
        style={styles.map}
        initialCamera={{ center: LISBON, zoom: 12 }}
        // Web only; native apps read their keys from the manifest / Info.plist.
        apiKey={process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY}
        mapId={Platform.OS === 'web' ? process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_MAP_ID : undefined}
        markers={markers}
        polylines={polylines}
        polygons={polygons}
        circles={circles}
        mapType={mapType}
        zoomControlsEnabled={Platform.OS === 'web'}
        zoomControlsPosition="topRight"
        buildingsEnabled={mapUi === 'full'}
        compassEnabled={mapUi === 'full'}
        padding={{ top: 0, right: 0, bottom: 240, left: 0 }}
        onMapReady={() => setStatus('ready')}
        onPress={() => {
          setLastEvent('press');
          setFocusedId(null);
        }}
        onMarkerPress={({ id }) => {
          setLastEvent(`marker:${id}`);
          // Same flow as the Bounce search map: first tap focuses, second tap opens the store.
          if (id === focusedId) navigation.push('Store', { id });
          else setFocusedId(id);
        }}
        // Web only: the mouse over a marker.
        onMarkerHover={({ id }) => setHoveredId(id)}
        onCameraIdle={({ camera, gesture }) =>
          setLastEvent(`idle:${camera.zoom.toFixed(1)}:${gesture ? 'gesture' : 'api'}`)
        }
      />

      <View style={styles.panel}>
        <Text testID="status" style={styles.status}>
          {`status:${status} markers:${markers.length} focused:${focusedId ?? '-'} event:${lastEvent} type:${mapType} shapes:${polygons.length + circles.length} animation:${animation} ui:${mapUi} hover:${hoveredId ?? '-'} padded:${padded} settled:${settled}`}
        </Text>
        <View style={styles.row}>
          <Button
            title="Fit all"
            testID="fit"
            onPress={() =>
              mapRef.current?.fitBounds(
                stores.map((s) => s.coordinate),
                { padding: 24 }
              )
            }
          />
          <Button
            title="Zoom in"
            testID="zoom-in"
            onPress={async () => {
              const camera = await mapRef.current!.getCamera();
              await mapRef.current!.animateCamera({ zoom: camera.zoom + 1 }, { duration: 300 });
            }}
          />
          <Button title="Slow zoom" testID="zoom-slow" onPress={() => slowZoom()} />
          <Button
            title="Slow zoom, back"
            testID="zoom-slow-back"
            onPress={() => slowZoom(() => navigation.goBack())}
          />
          <Button
            title="Slow zoom, again"
            testID="zoom-slow-again"
            onPress={() =>
              slowZoom(() => void mapRef.current!.animateCamera({ zoom: 13 }, { duration: 300 }))
            }
          />
          <Button
            title="Shuffle 10%"
            testID="shuffle"
            onPress={() => setStores((prev) => prev.map((s, i) => (i % 10 ? s : shift(s))))}
          />
          <Button
            title={showRoute ? 'Hide route' : 'Route'}
            testID="route"
            onPress={() => setShowRoute((v) => !v)}
          />
          <Button
            title={showAreas ? 'Hide areas' : 'Areas'}
            testID="areas"
            onPress={() => setShowAreas((v) => !v)}
          />
          <Button
            title={`Type: ${mapType}`}
            testID="map-type"
            onPress={() =>
              setMapType((t) => MAP_TYPES[(MAP_TYPES.indexOf(t) + 1) % MAP_TYPES.length])
            }
          />
          <Button
            title={`UI: ${mapUi}`}
            testID="map-ui"
            onPress={() => setMapUi((v) => (v === 'full' ? 'lean' : 'full'))}
          />
          {/* Zooms 0 and 25 are past every SDK's limits: the shift must be worked out at the zoom
              the map shows, or it is the wrong size. One animates, one jumps. */}
          <Button title="Padded out" testID="padded-out" onPress={() => void paddedMove(0, 300)} />
          <Button title="Padded in" testID="padded-in" onPress={() => void paddedMove(25, 0)} />
          <Button
            title="Prop out"
            testID="prop-out"
            onPress={() => void paddedMove(0, 300, false)}
          />
          <Button
            title="Settle"
            testID="settle"
            onPress={async () => {
              const target = { center: stores[1]!.coordinate, zoom: 4.5, bearing: 0 };
              await mapRef.current!.animateCamera(target, { duration: 300 });
              const { center, zoom } = await mapRef.current!.getCamera();
              const arrived =
                Math.abs(zoom - target.zoom) < 1e-3 &&
                Math.abs(center.latitude - target.center.latitude) < 1e-6 &&
                Math.abs(center.longitude - target.center.longitude) < 1e-6;
              setSettled(arrived ? 'ok' : `off@${zoom.toFixed(3)}`);
            }}
          />
          <Button
            title="Rotate"
            testID="rotate"
            onPress={() => void mapRef.current!.animateCamera({ bearing: 90 }, { duration: 0 })}
          />
          <Button title="Tap pins" testID="tap-pins" onPress={() => setTapPins((v) => !v)} />
          <Button
            title="Icon swap"
            testID="late-pin"
            onPress={() => {
              setLatePin('loading');
              setTimeout(() => setLatePin('loaded'), 1000);
            }}
          />
          <Button
            title="Labels"
            testID="labels"
            onPress={() => setLabel((v) => (v === null ? 'walk' : v === 'walk' ? 'drive' : null))}
          />
          <Button
            title={`Fade: ${fade ? 'on' : 'off'}`}
            testID="fade"
            onPress={() => setFade((v) => !v)}
          />
          <Button
            title="Open"
            testID="open-focused"
            onPress={() => navigation.push('Store', { id: focusedId ?? stores[0].id })}
          />
        </View>
      </View>
    </View>
  );
}

function shift<T extends { coordinate: { latitude: number; longitude: number } }>(store: T): T {
  return {
    ...store,
    coordinate: {
      latitude: store.coordinate.latitude + 0.002,
      longitude: store.coordinate.longitude - 0.002,
    },
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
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

/** Bottom padding of the padded moves: the target should land half of it south of the centre. */
const PADDED_BOTTOM = 200;

/** Web Mercator y, 0 at the north edge of the world and 1 at the south. */
function worldY(latitude: number): number {
  const sin = Math.sin((latitude * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}
