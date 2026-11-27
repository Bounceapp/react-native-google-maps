import {
  GoogleMap,
  type GoogleMapRef,
  type MarkerData,
  type MarkerViewNode,
} from '@bounceapp/react-native-google-maps';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import DOT from '../../assets/pins/user-location.webp';
import { Button } from '../components/Button';
import { Card, CARD_INSET } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';
import { LISBON } from '../helpers/stores';

const DOT_SIZE = 28;
const ZOOM = 15;
// This screen's card is taller than the others': it has a row of buttons.
const BUTTON_ROW = 44;

// A fixed position stands in for the device's: the screen then looks the same on every run and on
// web, where the map has no dot of its own. An app would pass the position it gets from its
// location library instead.
const USER_LOCATION = LISBON;

/**
 * A white pill drawn by the library. The padding around it leaves room for its shadow, and the
 * padding under it for the top half of the dot: anchored at its bottom centre (the default) on
 * the dot's coordinate, the pill sits just above the dot.
 */
const LABEL: MarkerViewNode = {
  type: 'view',
  style: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: DOT_SIZE / 2 + 4 },
  children: [
    {
      type: 'view',
      style: {
        height: 25,
        paddingHorizontal: 10,
        borderRadius: 999,
        backgroundColor: '#ffffff',
        shadowColor: '#0f172a',
        shadowOpacity: 0.2,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      children: [{ type: 'text', text: 'You are here', style: { color: '#0f172a', fontSize: 12 } }],
    },
  ],
};

/** A label above the user's position that goes away the first time the user moves the map. */
export function UserLocationLabelScreen() {
  const mapRef = useRef<GoogleMapRef>(null);
  const [status, setStatus] = useState('loading');
  const [labelShown, setLabelShown] = useState(true);
  const [lastMove, setLastMove] = useState('none');

  const markers = useMemo<MarkerData[]>(
    () => [
      {
        id: 'user-location',
        coordinate: USER_LOCATION,
        icon: DOT,
        iconSize: { width: DOT_SIZE, height: DOT_SIZE },
        anchor: CENTER_ANCHOR,
        tappable: false,
        accessibilityLabel: 'Your location',
      },
      // Its own marker, so that removing it leaves the dot alone. Removed, it fades out.
      ...(labelShown
        ? [
            {
              id: 'user-location-label',
              coordinate: USER_LOCATION,
              iconView: LABEL,
              appearAnimation: 'pop',
              disappearAnimation: 'fade',
              tappable: false,
              zIndex: 1,
              accessibilityLabel: 'You are here',
            } satisfies MarkerData,
          ]
        : []),
    ],
    [labelShown]
  );

  return (
    <View style={styles.screen}>
      <GoogleMap
        ref={mapRef}
        testID="map"
        style={styles.map}
        initialCamera={{ center: USER_LOCATION, zoom: ZOOM }}
        {...WEB_MAP}
        markers={markers}
        padding={{ top: 0, right: 0, bottom: CARD_INSET + BUTTON_ROW, left: 0 }}
        onMapReady={() => setStatus('ready')}
        onCameraMoveStart={({ gesture }) => {
          // Only the user's own moves hide the label: "Recenter" below moves the camera too.
          if (gesture) setLabelShown(false);
        }}
        onCameraIdle={({ gesture }) => setLastMove(gesture ? 'gesture' : 'api')}
      />
      <Card
        floating
        title={labelShown ? 'Label shown' : 'Label hidden'}
        subtitle={
          labelShown ? 'Drag the map to hide the label' : 'It stays hidden until shown again'
        }
        status={`status:${status} markers:${markers.length} label:${labelShown ? 'shown' : 'hidden'} move:${lastMove}`}>
        <View style={styles.row}>
          <Button title="Show label" testID="show-label" onPress={() => setLabelShown(true)} />
          <Button
            title="Recenter"
            testID="recenter"
            onPress={() =>
              mapRef.current
                ?.animateCamera({ center: USER_LOCATION, zoom: ZOOM }, { duration: 300 })
                .catch(() => {})
            }
          />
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
