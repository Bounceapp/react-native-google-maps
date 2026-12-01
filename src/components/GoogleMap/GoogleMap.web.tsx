'use client';

import type { Ref } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import { mapElementStyle } from './config';
import type { GoogleMapProps, GoogleMapRef } from './types';
import { useGoogleMap } from './useGoogleMap';

/**
 * react-native-web: the React DOM map inside a `View`, so `style` and `onLayout` work as in RN.
 * The `View` takes `dataSet` (react-native-web renders it as `data-*`) but no `className`.
 */
export function GoogleMap({ ref, ...props }: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  const { container, onSize } = useGoogleMap(props, ref);
  const { style, testID, onLayout, dataSet } = props;
  // React Native's ViewProps type has no dataSet; react-native-web's View reads it.
  const webProps = { dataSet };

  return (
    <View
      {...webProps}
      style={style}
      testID={testID}
      onLayout={(e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        onSize(width, height);
        onLayout?.(e);
      }}>
      <div ref={container} style={mapElementStyle} />
    </View>
  );
}
