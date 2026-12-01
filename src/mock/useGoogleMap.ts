import { useImperativeHandle, useRef, type Ref } from 'react';

import type { GoogleMapRef } from '../components/GoogleMap/types';
import type { Camera } from '../types';

/**
 * The mock's ref, shared by its variants: `getCamera` returns `initialCamera` plus what
 * `animateCamera` merged, `getBounds` the camera center as both corners, and `fitBounds` changes
 * nothing.
 */
export function useGoogleMap(ref: Ref<GoogleMapRef> | undefined, initialCamera: Camera) {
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
}
