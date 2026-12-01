// A stand-in for the package in a consumer's Jest or Vitest tests, published as
// `@bounceapp/react-native-google-maps/mock`. It imports nothing native and nothing from a test
// runner (no `jest.fn`), so the same file works in both. No JSX: tsc keeps it in the output
// (`"jsx": "react-native"`), and Vitest doesn't parse JSX in a dependency's `.js` files.
import { createElement, useImperativeHandle, useRef, type Ref } from 'react';
import { Pressable, View } from 'react-native';

import type { Camera, GoogleMapProps, GoogleMapRef } from './types';

/**
 * Renders a `View` (`testID="google-map"` unless one is given) with one `Pressable` per marker,
 * labelled by its `accessibilityLabel` and with its `accessibilityLabel` or `id` as `testID`.
 * Pressing one calls `onMarkerPress({ id })` unless the marker has `tappable: false`.
 *
 * Fires nothing by itself: `onMapReady`, `onPress`, `onCameraMoveStart`, `onCameraIdle` and
 * `onMarkerHover` are props of the root view, for a test to fire (`fireEvent(map, 'mapReady')`).
 * The ref works: `getCamera` returns `initialCamera` plus what `animateCamera` merged, `getBounds`
 * the camera center as both corners, and `fitBounds` changes nothing.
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
  // Not View props: kept on the root view so a test can fire them.
  const events = { onMapReady, onPress, onCameraMoveStart, onCameraIdle, onMarkerHover };
  const camera = useRef<Required<Camera>>(null);

  useImperativeHandle(ref, () => {
    // Read once, like the real map's initialCamera. (The React Compiler can't take `??=`.)
    if (camera.current === null) camera.current = { bearing: 0, tilt: 0, ...initialCamera };
    const current = () => camera.current!;
    return {
      animateCamera: async (next) => {
        camera.current = { ...current(), ...next };
      },
      fitBounds: async () => {},
      getCamera: async () => ({ ...current(), center: { ...current().center } }),
      getBounds: async () => ({
        northEast: { ...current().center },
        southWest: { ...current().center },
      }),
    };
  }, [initialCamera]);

  return createElement(
    View,
    {
      testID: testID ?? 'google-map',
      style,
      onLayout,
      ...events,
    },
    markers?.map((marker) => {
      const tappable = marker.tappable !== false;
      return createElement(Pressable, {
        key: marker.id,
        testID: marker.accessibilityLabel ?? marker.id,
        // `aria-label` rather than `accessibilityLabel`: both React Native and react-native-web
        // read it, and both Testing Libraries find it by label.
        'aria-label': marker.accessibilityLabel,
        disabled: !tappable,
        onPress: tappable ? () => onMarkerPress?.({ id: marker.id }) : undefined,
      });
    })
  );
}

export { arcCoordinates } from './utils/arc';
export { decodePolyline } from './utils/polyline';
export { supportsVectorMaps } from './utils/supportsVectorMaps';
