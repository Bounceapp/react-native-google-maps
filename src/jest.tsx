import { useImperativeHandle, useRef, type Ref } from 'react';
import { Pressable, View } from 'react-native';

import type { Camera, GoogleMapProps, GoogleMapRef } from './types';

export function GoogleMap({
  ref,
  testID,
  style,
  initialCamera,
  markers,
  onMapReady,
  onPress,
  onMarkerPress,
  onCameraMoveStart,
  onCameraIdle,
  onMarkerHover,
}: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  // Handlers the real map fires natively; here a test fires them on the root view.
  const handlers = { onMapReady, onPress, onCameraMoveStart, onCameraIdle, onMarkerHover };
  const camera = useRef<Required<Camera>>(null);

  useImperativeHandle(ref, () => {
    camera.current ??= { bearing: 0, tilt: 0, ...initialCamera };
    return {
      animateCamera: async (next) => {
        camera.current = { ...camera.current!, ...next };
      },
      fitBounds: async () => {},
      getCamera: async () => ({ ...camera.current!, center: { ...camera.current!.center } }),
      getBounds: async () => ({
        northEast: camera.current!.center,
        southWest: camera.current!.center,
      }),
    };
  }, [initialCamera]);

  return (
    <View testID={testID ?? 'google-map'} style={style} {...handlers}>
      {markers?.map((marker) => (
        <Pressable
          key={marker.id}
          testID={marker.accessibilityLabel ?? marker.id}
          accessibilityLabel={marker.accessibilityLabel}
          disabled={marker.tappable === false}
          onPress={() => onMarkerPress?.({ id: marker.id })}
        />
      ))}
    </View>
  );
}
