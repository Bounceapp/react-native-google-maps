import {
  GoogleMap,
  type EdgeInsets,
  type GoogleMapRef,
  type LatLng,
  type MarkerData,
  type MarkerViewNode,
} from '@bounceapp/react-native-google-maps';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';

const NO_PADDING: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

const PRESETS = {
  none: NO_PADDING,
  sheet: { top: 16, right: 16, bottom: 200, left: 16 },
  even: { top: 16, right: 16, bottom: 16, left: 16 },
} satisfies Record<string, EdgeInsets>;
type Preset = keyof typeof PRESETS;

// A rectangle over central Lisbon, and its middle.
const NORTH = 38.75;
const SOUTH = 38.7;
const WEST = -9.18;
const EAST = -9.1;
const CENTRE: LatLng = { latitude: (NORTH + SOUTH) / 2, longitude: (WEST + EAST) / 2 };
const CORNERS: { id: string; coordinate: LatLng }[] = [
  { id: 'north-west', coordinate: { latitude: NORTH, longitude: WEST } },
  { id: 'north-east', coordinate: { latitude: NORTH, longitude: EAST } },
  { id: 'south-east', coordinate: { latitude: SOUTH, longitude: EAST } },
  { id: 'south-west', coordinate: { latitude: SOUTH, longitude: WEST } },
];

// A dot centred on its coordinate, so it can be lined up with the padded box by eye.
const dot = (color: string): MarkerViewNode => ({
  type: 'view',
  style: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: color,
  },
});

const MARKERS: MarkerData[] = [
  ...CORNERS.map(({ id, coordinate }) => ({
    id,
    coordinate,
    iconView: dot('#dc2626'),
    anchor: CENTER_ANCHOR,
    tappable: false,
    accessibilityLabel: `Corner ${id}`,
  })),
  {
    id: 'centre',
    coordinate: CENTRE,
    iconView: dot('#2563eb'),
    anchor: CENTER_ANCHOR,
    tappable: false,
    accessibilityLabel: 'Centre',
  },
];

/**
 * Checks camera padding by eye. The dashed box is the view minus the padding. Each preset fits the
 * four red corners into it, so they touch its edges, and the blue centre lands on its crosshair.
 * "Centre, zoom in" animates to the centre with the padding: the blue dot stays on the crosshair.
 * "Via" passes the padding to the moves, or sets it as the map's `padding` prop and moves without
 * it; every platform looks the same both ways.
 */
export function PaddingScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [ready, setReady] = useState(false);
  const [preset, setPreset] = useState<Preset>('none');
  const [via, setVia] = useState<'options' | 'prop'>('options');
  const [moves, setMoves] = useState(0);
  const [zoom, setZoom] = useState('-');

  const padding = PRESETS[preset];
  const optionPadding = via === 'options' ? padding : undefined;

  // Fit the corners again whenever the padding or the way it is passed changes.
  useEffect(() => {
    if (!ready) return;
    void mapRef.current
      ?.fitBounds(
        CORNERS.map((c) => c.coordinate),
        { padding: via === 'options' ? padding : undefined }
      )
      .then(() => setMoves((n) => n + 1))
      .catch(() => {});
  }, [ready, padding, via]);

  const zoomIn = async () => {
    const map = mapRef.current;
    if (!map) return;
    const camera = await map.getCamera();
    await map.animateCamera({ center: CENTRE, zoom: camera.zoom + 1 }, { padding: optionPadding });
    setMoves((n) => n + 1);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.mapArea}>
        <GoogleMap
          ref={mapRef}
          testID="map"
          style={StyleSheet.absoluteFill}
          initialCamera={{ center: CENTRE, zoom: 12 }}
          {...WEB_MAP}
          markers={MARKERS}
          padding={via === 'prop' ? padding : undefined}
          onMapReady={() => setReady(true)}
          onCameraIdle={({ camera }) => setZoom(camera.zoom.toFixed(2))}
        />
        {/* The view minus the padding, with a crosshair in its middle. */}
        <View pointerEvents="none" style={[styles.box, padding]}>
          <View style={styles.crossH} />
          <View style={styles.crossV} />
        </View>
      </View>

      <View style={styles.panel}>
        <Text testID="status" style={styles.status}>
          {`status:${ready ? 'ready' : 'loading'} padding:${preset} via:${via} moves:${moves} zoom:${zoom}`}
        </Text>
        <View style={styles.row}>
          <Button title="Remove padding" testID="padding-none" onPress={() => setPreset('none')} />
          <Button
            title="16 sides/top, 200 bottom"
            testID="padding-sheet"
            onPress={() => setPreset('sheet')}
          />
          <Button title="16 everywhere" testID="padding-even" onPress={() => setPreset('even')} />
        </View>
        <View style={styles.row}>
          <Button title="Centre, zoom in" testID="zoom-in" onPress={() => void zoomIn()} />
          <Button
            title={`Via: ${via === 'options' ? 'move options' : 'map prop'}`}
            testID="via"
            onPress={() => setVia((v) => (v === 'options' ? 'prop' : 'options'))}
          />
        </View>
      </View>
    </View>
  );
}

const CROSS = 24;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f1f5f9' },
  mapArea: { flex: 1 },
  box: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#2563eb',
  },
  crossH: { position: 'absolute', width: CROSS, height: 1, backgroundColor: '#2563eb' },
  crossV: { position: 'absolute', width: 1, height: CROSS, backgroundColor: '#2563eb' },
  panel: { padding: 12, paddingBottom: 32, gap: 8, backgroundColor: 'white' },
  status: { fontSize: 12, fontFamily: 'monospace' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
