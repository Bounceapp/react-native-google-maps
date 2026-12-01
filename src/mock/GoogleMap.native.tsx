import type { Ref } from 'react';
import { Pressable, View } from 'react-native';

import type { GoogleMapProps, GoogleMapRef } from '../components/GoogleMap/types';
import { useGoogleMap } from './useGoogleMap';

/**
 * React Native: renders a `View` (`testID="google-map"` unless one is given) with one `Pressable`
 * per marker, labelled by its `accessibilityLabel` and with its `accessibilityLabel` or `id` as
 * `testID`. Pressing one calls `onMarkerPress({ id })` unless the marker has `tappable: false`.
 *
 * Fires nothing by itself: `onMapReady`, `onPress`, `onCameraMoveStart`, `onCameraIdle` and
 * `onMarkerHover` are props of the root view, for a test to fire (`fireEvent(map, 'mapReady')`).
 */
export function GoogleMap({
  ref,
  testID,
  style,
  initialCamera,
  markers,
  onLayout,
  onMapReady,
  onPress,
  onMarkerPress,
  onMarkerHover,
  onCameraMoveStart,
  onCameraIdle,
}: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  useGoogleMap(ref, initialCamera);
  // Not View props: kept on the root view so a test can fire them.
  const events = { onMapReady, onPress, onCameraMoveStart, onCameraIdle, onMarkerHover };

  return (
    <View testID={testID ?? 'google-map'} style={style} onLayout={onLayout} {...events}>
      {markers?.map((marker) => {
        const tappable = marker.tappable !== false;
        return (
          <Pressable
            key={marker.id}
            testID={marker.accessibilityLabel ?? marker.id}
            // `aria-label` rather than `accessibilityLabel`: both React Native and react-native-web
            // read it, and both Testing Libraries find it by label.
            aria-label={marker.accessibilityLabel}
            disabled={!tappable}
            onPress={tappable ? () => onMarkerPress?.({ id: marker.id }) : undefined}
          />
        );
      })}
    </View>
  );
}
