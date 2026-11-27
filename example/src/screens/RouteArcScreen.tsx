import {
  GoogleMap,
  type GoogleMapRef,
  type LatLng,
  type MarkerData,
  type PolylineData,
} from '@bounceapp/react-native-google-maps';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import addressPin from '../../assets/pins/address.webp';
import originPin from '../../assets/pins/origin.webp';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';

const PINS = {
  origin: originPin,
  destination: addressPin,
};
// Twice as tall as the pin drawn in it: the image is empty below the pin's tip, which puts the
// tip in its middle, so a centre anchor lands the tip on the coordinate.
const ORIGIN_SIZE = { width: 40, height: 80 };
// The tip is at the bottom of the image: the default anchor, bottom centre, puts it there.
const DESTINATION_SIZE = { width: 36, height: 48 };
const MAP_HEIGHT = 260;
// Room for the pins, which stand above their coordinates, and for the line's ends.
const FIT_PADDING = { top: 56, right: 32, bottom: 24, left: 32 };

type Place = { name: string; coordinate: LatLng };
type Trip = { from: Place; to: Place };

const TRIPS: Trip[] = [
  {
    from: { name: 'Airport', coordinate: { latitude: 38.7742, longitude: -9.1342 } },
    to: { name: 'Cais do Sodré', coordinate: { latitude: 38.7061, longitude: -9.1446 } },
  },
  {
    from: { name: 'Rossio', coordinate: { latitude: 38.7139, longitude: -9.1394 } },
    to: { name: 'Belém', coordinate: { latitude: 38.6976, longitude: -9.2063 } },
  },
  {
    from: { name: 'Rossio', coordinate: { latitude: 38.7139, longitude: -9.1394 } },
    to: { name: 'Alfama', coordinate: { latitude: 38.7115, longitude: -9.13 } },
  },
];

const SEGMENTS = 48;
/** How far the middle of the arc is from the straight line, as a share of the line's length. */
const BEND = 0.2;

/**
 * A curve from `from` to `to`, bent to the right of the way it goes: a quadratic Bézier whose
 * control point is off the middle of the straight line. Not a road route, just a way to show that
 * two points are linked. Computed with longitude scaled by the cosine of the latitude, so the
 * curve keeps its shape away from the equator.
 */
export function arcCoordinates(from: LatLng, to: LatLng): LatLng[] {
  const scale = Math.cos((((from.latitude + to.latitude) / 2) * Math.PI) / 180);
  const x0 = from.longitude * scale;
  const y0 = from.latitude;
  const x1 = to.longitude * scale;
  const y1 = to.latitude;
  // The middle, moved along the line's right-hand normal (dy, -dx).
  const cx = (x0 + x1) / 2 + (y1 - y0) * BEND;
  const cy = (y0 + y1) / 2 - (x1 - x0) * BEND;
  const points: LatLng[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    points.push({
      latitude: a * y0 + b * cy + c * y1,
      longitude: (a * x0 + b * cx + c * x1) / scale,
    });
  }
  return points;
}

const km = (from: LatLng, to: LatLng) => {
  const rad = Math.PI / 180;
  const dLat = (to.latitude - from.latitude) * rad;
  const dLng = (to.longitude - from.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/**
 * A small map in a booking summary: a dashed curve from the origin to the destination, with a pin
 * at each end. It isn't a road route. The map is still, framed on the trip, and moves to the next
 * trip when the summary changes.
 */
export function RouteArcScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const trip = TRIPS[index]!;

  const arc = useMemo(() => arcCoordinates(trip.from.coordinate, trip.to.coordinate), [trip]);

  const polylines = useMemo<PolylineData[]>(
    () => [{ id: 'arc', coordinates: arc, color: '#4338ca', width: 3, dashPattern: [10, 8] }],
    [arc]
  );

  const markers = useMemo<MarkerData[]>(
    () => [
      {
        id: 'origin',
        coordinate: trip.from.coordinate,
        icon: PINS.origin,
        iconSize: ORIGIN_SIZE,
        anchor: CENTER_ANCHOR,
        tappable: false,
        accessibilityLabel: `From ${trip.from.name}`,
      },
      {
        id: 'destination',
        coordinate: trip.to.coordinate,
        icon: PINS.destination,
        iconSize: DESTINATION_SIZE,
        tappable: false,
        accessibilityLabel: `To ${trip.to.name}`,
      },
    ],
    [trip]
  );

  // The whole arc in view, its bulge included. Instant the first time, animated after.
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready) return;
    void mapRef.current
      ?.fitBounds(arc, { padding: FIT_PADDING, animated: fitted.current })
      .catch(() => {});
    fitted.current = true;
  }, [ready, arc]);

  return (
    <View style={styles.screen}>
      {/* A still picture of the trip: no gesture moves it. */}
      <GoogleMap
        ref={mapRef}
        testID="map"
        style={styles.map}
        initialCamera={{ center: trip.from.coordinate, zoom: 12 }}
        {...WEB_MAP}
        markers={markers}
        polylines={polylines}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        tiltEnabled={false}
        zoomControlsEnabled={false}
        gestureHandling="none"
        onMapReady={() => setReady(true)}
      />
      <Card
        title={`${trip.from.name} → ${trip.to.name}`}
        subtitle={`${km(trip.from.coordinate, trip.to.coordinate).toFixed(1)} km as the crow flies`}
        status={`status:${ready ? 'ready' : 'loading'} trip:${index} markers:${markers.length} polylines:${polylines.length} points:${arc.length}`}>
        <View style={styles.row}>
          <Button
            title="Next trip"
            testID="next-trip"
            onPress={() => setIndex((i) => (i + 1) % TRIPS.length)}
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f1f5f9' },
  map: { height: MAP_HEIGHT },
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
});
