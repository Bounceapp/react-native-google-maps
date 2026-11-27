import {
  GoogleMap,
  type GoogleMapRef,
  type LatLng,
  type MarkerData,
  type MarkerViewNode,
  type PolylineData,
} from '@bounceapp/react-native-google-maps';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import PIN from '../../assets/pins/address.webp';
import { Button } from '../components/Button';
import { Card, CARD_INSET } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';

// The pin's tip is at the bottom of the image: the default anchor, bottom centre, puts it on the
// coordinate.
const PIN_SIZE = { width: 36, height: 48 };
// This screen's card is taller than the others': it has a row of buttons.
const BUTTON_ROW = 44;

const DESTINATION: LatLng = { latitude: 38.714, longitude: -9.1406 };

/** What a backend sends while the driver is on the way: `eta` is null once they have arrived. */
type DriverUpdate = {
  position: LatLng;
  eta: {
    minutes: number;
    /** The road route from the driver to the destination, in Google's encoded polyline format. */
    polyline: string;
  } | null;
};

// Canned updates stand in for the backend's, so every run sees the same route.
const UPDATES: DriverUpdate[] = [
  {
    position: { latitude: 38.7277, longitude: -9.1561 },
    eta: { minutes: 8, polyline: 'c_kkFrh{v@~C{J~CwLbBwGjCkCzE{EbGoFjHkHvGoFvGgEjHcGbGsDfEwBnAcB' },
  },
  {
    position: { latitude: 38.7249, longitude: -9.1499 },
    eta: { minutes: 5, polyline: 'smjkFzazv@zE{EbGoFjHkHvGoFvGgEjHcGbGsDfEwBnAcB' },
  },
  {
    position: { latitude: 38.7196, longitude: -9.1449 },
    eta: { minutes: 3, polyline: 'olikFrbyv@vGgEjHcGbGsDfEwBnAcB' },
  },
  {
    position: { latitude: 38.7154, longitude: -9.1417 },
    eta: { minutes: 1, polyline: 'grhkFrnxv@fEwBnAcB' },
  },
  { position: DESTINATION, eta: null },
];

/**
 * Decodes Google's encoded polyline format
 * (https://developers.google.com/maps/documentation/utilities/polylinealgorithm): each coordinate
 * is the difference from the previous one, in 1e-5 degrees, as 5-bit chunks offset by 63.
 */
export function decodePath(encoded: string): LatLng[] {
  const path: LatLng[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    latitude += next();
    longitude += next();
    path.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
  }
  return path;
}

/** A dark dot with a white ring, drawn by the library without an image. */
const DRIVER: MarkerViewNode = {
  type: 'view',
  style: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 4,
    borderColor: '#ffffff',
    backgroundColor: '#0f172a',
    shadowColor: '#0f172a',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
};

/**
 * The driver's road route to the destination, as the backend sends it: an encoded path, decoded
 * here and drawn as a polyline. Each update shortens it; it goes once the driver has arrived.
 */
export function DriverRouteScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [status, setStatus] = useState('loading');
  const [step, setStep] = useState(0);
  const update = UPDATES[step]!;

  // Decoded once per update, not on every render.
  const route = useMemo(() => (update.eta ? decodePath(update.eta.polyline) : null), [update]);

  const polylines = useMemo<PolylineData[]>(
    () => (route ? [{ id: 'route', coordinates: route, color: '#2563eb', width: 5 }] : []),
    [route]
  );

  const markers = useMemo<MarkerData[]>(
    () => [
      {
        id: 'destination',
        coordinate: DESTINATION,
        icon: PIN,
        iconSize: PIN_SIZE,
        tappable: false,
        accessibilityLabel: 'Destination',
      },
      {
        id: 'driver',
        coordinate: update.position,
        iconView: DRIVER,
        anchor: CENTER_ANCHOR,
        tappable: false,
        zIndex: 1,
        accessibilityLabel: 'Driver',
      },
    ],
    [update]
  );

  return (
    <View style={styles.screen}>
      <GoogleMap
        ref={mapRef}
        testID="map"
        style={styles.map}
        initialCamera={{ center: DESTINATION, zoom: 14 }}
        {...WEB_MAP}
        markers={markers}
        polylines={polylines}
        padding={{ top: 0, right: 0, bottom: CARD_INSET + BUTTON_ROW, left: 0 }}
        onMapReady={() => {
          setStatus('ready');
          // The whole route in view, clear of the card: the map's padding is added to this one.
          void mapRef.current?.fitBounds(decodePath(UPDATES[0]!.eta!.polyline), {
            padding: 48,
            animated: false,
          });
        }}
      />
      <Card
        floating
        title={
          update.eta ? `Driver arrives in ${update.eta.minutes} min` : 'Your driver has arrived'
        }
        subtitle={update.eta ? 'On the way to the destination' : 'The route is gone'}
        status={`status:${status} update:${step} polylines:${polylines.length} points:${route?.length ?? 0}`}>
        <View style={styles.row}>
          <Button
            title="Next update"
            testID="next-update"
            onPress={() => setStep((s) => Math.min(s + 1, UPDATES.length - 1))}
          />
          <Button title="Restart" testID="restart" onPress={() => setStep(0)} />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
});
