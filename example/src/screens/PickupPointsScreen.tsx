import {
  GoogleMap,
  type GoogleMapRef,
  type LatLng,
  type MarkerData,
  type MarkerViewNode,
} from '@bounceapp/react-native-google-maps';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import originPin from '../../assets/pins/origin.webp';
import hotelSelectedPin from '../../assets/pins/point-hotel-selected.webp';
import hotelPin from '../../assets/pins/point-hotel.webp';
import otherSelectedPin from '../../assets/pins/point-other-selected.webp';
import otherPin from '../../assets/pins/point-other.webp';
import { Card, CARD_INSET } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';
import { LISBON } from '../helpers/stores';

const PINS = {
  hotel: hotelPin,
  hotelSelected: hotelSelectedPin,
  other: otherPin,
  otherSelected: otherSelectedPin,
  origin: originPin,
};
const PIN = 38;
const PIN_SIZE = { width: PIN, height: PIN };
// Twice as tall as the pin drawn in it: the image is empty below the pin's tip, which puts the
// tip in its middle, so a centre anchor lands the tip on the coordinate.
const ORIGIN_SIZE = { width: 40, height: 80 };

type Point = {
  id: string;
  name: string;
  kind: 'hotel' | 'other';
  coordinate: LatLng;
  walkMinutes: number;
  open: boolean;
};

/** Where the search started; the walking times are from here. */
const ORIGIN = LISBON;

const at = (north: number, east: number): LatLng => ({
  latitude: ORIGIN.latitude + north,
  longitude: ORIGIN.longitude + east,
});

// Spread out so that no two pins overlap once the map has fitted them all.
const POINTS: Point[] = [
  {
    id: 'p0',
    name: 'Hotel Aurora',
    kind: 'hotel',
    coordinate: at(0.006, -0.005),
    walkMinutes: 9,
    open: true,
  },
  {
    id: 'p1',
    name: 'Corner Kiosk',
    kind: 'other',
    coordinate: at(0.006, 0.001),
    walkMinutes: 8,
    open: true,
  },
  {
    id: 'p2',
    name: 'Hotel Miradouro',
    kind: 'hotel',
    coordinate: at(0.005, 0.006),
    walkMinutes: 10,
    open: true,
  },
  {
    id: 'p3',
    name: 'Bike Shop',
    kind: 'other',
    coordinate: at(0.002, -0.006),
    walkMinutes: 7,
    open: true,
  },
  {
    id: 'p4',
    name: 'Hotel Central',
    kind: 'hotel',
    coordinate: at(0.002, 0.004),
    walkMinutes: 5,
    open: true,
  },
  {
    id: 'p5',
    name: 'News Stand',
    kind: 'other',
    coordinate: at(-0.002, -0.003),
    walkMinutes: 4,
    open: true,
  },
  {
    id: 'p6',
    name: 'Hotel Rossio',
    kind: 'hotel',
    coordinate: at(-0.002, 0.006),
    walkMinutes: 8,
    open: false,
  },
  {
    id: 'p7',
    name: 'Bakery',
    kind: 'other',
    coordinate: at(-0.005, -0.006),
    walkMinutes: 11,
    open: true,
  },
  {
    id: 'p8',
    name: 'Hotel Baixa',
    kind: 'hotel',
    coordinate: at(-0.005, 0.001),
    walkMinutes: 6,
    open: true,
  },
  {
    id: 'p9',
    name: 'Souvenir Shop',
    kind: 'other',
    coordinate: at(-0.006, 0.006),
    walkMinutes: 12,
    open: true,
  },
];

const walk = (point: Point) => `${point.walkMinutes} min walk`;

/**
 * A pill drawn by the library, without a React view. The padding around it leaves room for its
 * shadow, and the padding under it for the top half of the pin: anchored at its bottom centre
 * (the default) on the pin's coordinate, the pill sits just above the pin.
 */
function distanceLabel(text: string): MarkerViewNode {
  return {
    type: 'view',
    style: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: PIN / 2 + 2 },
    children: [
      {
        type: 'view',
        style: {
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
          { type: 'text', text, style: { color: '#ffffff', fontSize: 14, lineHeight: 21 } },
        ],
      },
    ],
  };
}

/** A few pins of two kinds: selecting one shows how far it is, in a label above it. */
export function PickupPointsScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [status, setStatus] = useState('loading');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = POINTS.find((point) => point.id === selectedId);

  const markers = useMemo(() => {
    const result: MarkerData[] = [
      {
        id: 'origin',
        coordinate: ORIGIN,
        icon: PINS.origin,
        iconSize: ORIGIN_SIZE,
        anchor: CENTER_ANCHOR,
        tappable: false,
        zIndex: 0,
        accessibilityLabel: 'Search location',
      },
      ...POINTS.map((point): MarkerData => {
        const isSelected = point.id === selectedId;
        return {
          id: point.id,
          coordinate: point.coordinate,
          icon: isSelected ? PINS[`${point.kind}Selected`] : PINS[point.kind],
          iconSize: PIN_SIZE,
          anchor: CENTER_ANCHOR,
          zIndex: isSelected ? 200 : point.open ? 3 : 2,
          opacity: isSelected || point.open ? 1 : 0.5,
          accessibilityLabel: point.name,
        };
      }),
    ];
    const point = POINTS.find((p) => p.id === selectedId);
    if (point) {
      result.push({
        // One id per point, so selecting another point fades this label out and pops a new one in.
        id: `${point.id}-distance`,
        coordinate: point.coordinate,
        iconView: distanceLabel(walk(point)),
        appearAnimation: 'pop',
        disappearAnimation: 'fade',
        // Drawn over every pin, and never in the way of a tap on one of them.
        zIndex: 250,
        tappable: false,
        accessibilityLabel: `${point.name}, ${walk(point)}`,
      });
    }
    return result;
  }, [selectedId]);

  return (
    <View style={styles.screen}>
      <GoogleMap
        ref={mapRef}
        testID="map"
        style={styles.map}
        initialCamera={{ center: ORIGIN, zoom: 14 }}
        {...WEB_MAP}
        markers={markers}
        padding={{ top: 0, right: 0, bottom: CARD_INSET, left: 0 }}
        onMapReady={() => {
          setStatus('ready');
          // Every point in view, clear of the card: the map's padding is added to this one.
          void mapRef.current?.fitBounds([ORIGIN, ...POINTS.map((point) => point.coordinate)], {
            padding: 48,
            animated: false,
          });
        }}
        onMarkerPress={({ id }) => {
          if (POINTS.some((point) => point.id === id)) setSelectedId(id);
        }}
        onPress={() => setSelectedId(null)}
      />
      <Card
        floating
        title={selected ? selected.name : 'Pick a point'}
        subtitle={
          selected
            ? `${selected.kind === 'hotel' ? 'Hotel' : 'Shop'} · ${walk(selected)}${selected.open ? '' : ' · Closed'}`
            : `${POINTS.length} pickup points near you`
        }
        status={`status:${status} markers:${markers.length} selected:${selectedId ?? '-'}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
});
