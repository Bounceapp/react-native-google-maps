import { createElement, useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';

import { dataAttributes } from '../components/GoogleMap/helpers/dataAttributes';
import { flattenStyle } from '../components/GoogleMap/helpers/flattenStyle';
import type { GoogleMapProps, GoogleMapRef } from '../components/GoogleMap/types';
import { useGoogleMap } from './useGoogleMap';

/**
 * React DOM, with no React Native: renders a `div` (`data-testid="google-map"` unless `testID`
 * says otherwise, with `className` and `dataSet` as on the real map) with one `button` per marker, labelled by its `accessibilityLabel` and with its
 * `accessibilityLabel` or `id` as `data-testid`. Clicking one calls `onMarkerPress({ id })`
 * unless the marker has `tappable: false`, which disables it.
 *
 * Fires nothing by itself. A test fires the map's events as DOM events on the `div`, with the
 * event's payload as `detail`: `fireEvent(map, new CustomEvent('cameraIdle', { detail }))` calls
 * `onCameraIdle(detail)`. The names are `mapReady`, `press`, `cameraMoveStart`, `cameraIdle` and
 * `markerHover`.
 */
export function GoogleMap({ ref, ...props }: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  const { testID, className, dataSet, style, initialCamera, markers, onMarkerPress } = props;
  useGoogleMap(ref, initialCamera);
  // A callback ref: the compiler can't tell a ref object from a value in createElement's props.
  const [element, setElement] = useState<HTMLDivElement | null>(null);

  // Read by the DOM listeners, which outlive the render they were added in.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!element) return;
    const removers = Object.entries(MAP_EVENTS).map(([type, prop]) => {
      const listener = (event: Event) => {
        const handler = latest.current[prop] as ((payload: unknown) => void) | undefined;
        handler?.((event as CustomEvent).detail);
      };
      element.addEventListener(type, listener);
      return () => element.removeEventListener(type, listener);
    });
    return () => removers.forEach((remove) => remove());
  }, [element]);

  return createElement(
    'div',
    {
      ...dataAttributes(dataSet),
      ref: setElement,
      className,
      'data-testid': testID ?? 'google-map',
      style: flattenStyle(style),
    },
    markers?.map((marker) => {
      const tappable = marker.tappable !== false;
      return createElement('button', {
        key: marker.id,
        type: 'button',
        'data-testid': marker.accessibilityLabel ?? marker.id,
        'aria-label': marker.accessibilityLabel,
        disabled: !tappable,
        onClick: tappable ? () => onMarkerPress?.({ id: marker.id }) : undefined,
      });
    })
  );
}

// DOM event type → the prop it calls.
const MAP_EVENTS = {
  mapReady: 'onMapReady',
  press: 'onPress',
  cameraMoveStart: 'onCameraMoveStart',
  cameraIdle: 'onCameraIdle',
  markerHover: 'onMarkerHover',
} as const satisfies Record<string, keyof GoogleMapProps>;
