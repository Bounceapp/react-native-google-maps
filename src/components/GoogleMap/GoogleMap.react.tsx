'use client';

import type { CSSProperties, Ref } from 'react';

import { mapElementStyle } from './config';
import { dataAttributes } from './helpers/dataAttributes';
import { flattenStyle } from './helpers/flattenStyle';
import type { GoogleMapProps, GoogleMapRef } from './types';
import { useGoogleMap } from './useGoogleMap';

/**
 * React DOM (Next.js, Vite…), with no React Native at runtime. `className` and `dataSet` go on a
 * `div`, `style` is flattened onto it, `testID` becomes `data-testid`, and `onLayout` isn't called.
 */
export function GoogleMap({ ref, ...props }: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  const { container } = useGoogleMap(props, ref);
  const { className, dataSet, style, testID } = props;

  return (
    <div
      {...dataAttributes(dataSet)}
      className={className}
      style={{ ...rootStyle, ...flattenStyle(style) }}
      data-testid={testID}>
      <div ref={container} style={mapElementStyle} />
    </div>
  );
}

// The map's element fills this one. Layout containment makes this the box it fills, as
// `position: relative` would, but leaves `position` to the caller's classes, which an inline style
// would override.
const rootStyle: CSSProperties = { contain: 'layout' };
