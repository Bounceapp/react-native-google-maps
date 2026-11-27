import {
  GoogleMap,
  type GoogleMapRef,
  type LatLng,
  type MarkerData,
  type MarkerViewNode,
} from '@bounceapp/react-native-google-maps';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import PIN from '../../assets/pins/address.webp';
import { Card } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';
import { LISBON } from '../helpers/stores';

const PIN_SIZE = 48;
const ZOOM = 16;

type Spot = { id: string; name: string; coordinate: LatLng };

const SPOTS: Spot[] = [
  {
    id: 'entrance',
    name: 'Main entrance',
    coordinate: { latitude: 38.72353, longitude: -9.13817 },
  },
  { id: 'taxi', name: 'Taxi rank', coordinate: { latitude: 38.72117, longitude: -9.13773 } },
  { id: 'car-park', name: 'Car park', coordinate: { latitude: 38.72293, longitude: -9.14123 } },
  { id: 'gate', name: 'Side gate', coordinate: { latitude: 38.72077, longitude: -9.14053 } },
];

/** A ring with a dot in it, drawn by the library without an image. */
function ring(selected: boolean): MarkerViewNode {
  return {
    type: 'view',
    style: selected
      ? {
          width: 36,
          height: 36,
          borderRadius: 18,
          borderWidth: 3,
          borderColor: '#4338ca',
          backgroundColor: '#4f46e5',
        }
      : {
          width: 28,
          height: 28,
          borderRadius: 14,
          borderWidth: 2,
          borderColor: '#4f46e5',
          backgroundColor: '#e0e7ff',
        },
    children: [
      {
        type: 'view',
        style: {
          width: 12,
          height: 12,
          borderRadius: 6,
          backgroundColor: selected ? '#ffffff' : '#4f46e5',
        },
      },
    ],
  };
}
// Built once: markers showing the same tree share one bitmap.
const RING = ring(false);
const RING_SELECTED = ring(true);

const format = ({ latitude, longitude }: LatLng) =>
  `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

/**
 * The address is wherever the middle of the map is: the pin is a view over the map, not a marker,
 * so it stays put while the map moves under it. It lifts while the user drags and settles when
 * the camera does. Suggested spots are markers; a tap moves the camera onto one.
 */
export function AddressPickerScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [status, setStatus] = useState('loading');
  const [center, setCenter] = useState(LISBON);
  const [lifted, setLifted] = useState(false);
  // Counts the lifts: an E2E driver only sees the screen once the map is still again.
  const [lifts, setLifts] = useState(0);
  const [spotId, setSpotId] = useState<string | null>(null);
  const spot = SPOTS.find((s) => s.id === spotId);

  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(lift, {
      toValue: lifted ? 1 : 0,
      duration: 300,
      easing: Easing.bezier(0.5, 1.2, 0.5, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [lift, lifted]);

  const markers = useMemo(
    () =>
      SPOTS.map((s): MarkerData => ({
        id: s.id,
        coordinate: s.coordinate,
        iconView: s.id === spotId ? RING_SELECTED : RING,
        anchor: CENTER_ANCHOR,
        accessibilityLabel: s.name,
      })),
    [spotId]
  );

  return (
    <View style={styles.screen}>
      {/* The card is under the map, not over it: with no map padding, the camera's centre is the
          middle of this view on every platform, which is where the pin points. */}
      <View style={styles.map}>
        <GoogleMap
          ref={mapRef}
          testID="map"
          style={styles.map}
          initialCamera={{ center: LISBON, zoom: ZOOM }}
          {...WEB_MAP}
          markers={markers}
          onMapReady={() => setStatus('ready')}
          onCameraMoveStart={({ gesture }) => {
            // Moves started by animateCamera below keep the pin down and the spot selected.
            if (!gesture) return;
            setLifted(true);
            setLifts((n) => n + 1);
            setSpotId(null);
          }}
          onCameraIdle={({ camera }) => {
            setLifted(false);
            setCenter(camera.center);
          }}
          onMarkerPress={({ id }) => {
            const pressed = SPOTS.find((s) => s.id === id);
            if (!pressed) return;
            setSpotId(id);
            mapRef.current
              ?.animateCamera({ center: pressed.coordinate, zoom: ZOOM }, { duration: 300 })
              .catch(() => {});
          }}
        />
        <View style={styles.pinLayer} pointerEvents="none">
          <Animated.Image
            source={PIN}
            resizeMode="contain"
            style={[
              styles.pin,
              {
                transform: [
                  // Up by half its height, so its tip, not its middle, is on the centre.
                  {
                    translateY: lift.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-PIN_SIZE / 2, -PIN_SIZE / 2 - 10],
                    }),
                  },
                  { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) },
                ],
              },
            ]}
          />
        </View>
      </View>
      <Card
        title={lifted ? 'Release to set the address' : spot ? spot.name : format(center)}
        subtitle={spot ? 'Suggested spot' : 'Move the map, or tap a suggested spot'}
        status={`status:${status} pin:${lifted ? 'lifted' : 'down'} center:${format(center)} spot:${spotId ?? '-'} lifts:${lifts}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
  pinLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pin: { width: PIN_SIZE, height: PIN_SIZE },
});
