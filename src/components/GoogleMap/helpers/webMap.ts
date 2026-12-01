/// <reference types="google.maps" />
// Loading Maps JS and the map options that follow props.
import { importLibrary, setOptions } from '@googlemaps/js-api-loader';

import type { MapType } from '../../../types';
import { defaultProps } from '../config';
import type { GoogleMapProps } from '../types';
import { isDev } from './dev';

let configuredKey: string | undefined;

export function loadMapsApi(apiKey: string | undefined, language: string | undefined) {
  if (configuredKey === undefined) {
    // The Maps JS API can only be configured once per page.
    configuredKey = apiKey ?? '';
    setOptions({ key: apiKey, v: 'weekly', language });
  } else if (isDev() && apiKey && apiKey !== configuredKey) {
    console.warn(
      'react-native-google-maps: the Maps JS API is already loaded with another apiKey; ignoring the new one.'
    );
  }
  return Promise.all([importLibrary('maps'), importLibrary('marker'), importLibrary('core')]);
}

const MAP_TYPE_IDS: Record<MapType, string> = {
  normal: 'roadmap',
  satellite: 'satellite',
  hybrid: 'hybrid',
  terrain: 'terrain',
};

// Resolved lazily: google.maps doesn't exist until the API has loaded.
const ZOOM_CONTROL_POSITIONS: Record<
  NonNullable<GoogleMapProps['zoomControlsPosition']>,
  google.maps.ControlPosition
> = {
  get topLeft() {
    return google.maps.ControlPosition.TOP_LEFT;
  },
  get topRight() {
    return google.maps.ControlPosition.TOP_RIGHT;
  },
  get bottomLeft() {
    return google.maps.ControlPosition.LEFT_BOTTOM;
  },
  get bottomRight() {
    return google.maps.ControlPosition.RIGHT_BOTTOM;
  },
};

export function dynamicOptions(p: GoogleMapProps): google.maps.MapOptions {
  const gesturesOff = p.scrollEnabled === false && p.zoomEnabled === false;
  return {
    // JSON styles and cloud styling (mapId) are mutually exclusive in the JS API.
    styles: p.mapId ? undefined : (p.mapStyle as google.maps.MapTypeStyle[] | undefined),
    mapTypeId: MAP_TYPE_IDS[p.mapType ?? defaultProps.mapType],
    minZoom: p.minZoom,
    maxZoom: p.maxZoom,
    gestureHandling: gesturesOff ? 'none' : (p.gestureHandling ?? defaultProps.gestureHandling),
    draggable: p.scrollEnabled !== false,
    scrollwheel: p.zoomEnabled !== false,
    disableDoubleClickZoom: p.zoomEnabled === false,
    zoomControl: p.zoomControlsEnabled ?? defaultProps.zoomControlsEnabled,
    ...(p.zoomControlsPosition && {
      zoomControlOptions: { position: ZOOM_CONTROL_POSITIONS[p.zoomControlsPosition] },
    }),
    rotateControl: false,
    // buildingsEnabled and compassEnabled have no Maps JS equivalent: raster maps have no 3D
    // buildings, and there is no compass.
    // Rotation and tilt only exist on vector maps, which need a mapId.
    ...(p.mapId && {
      headingInteractionEnabled: p.rotateEnabled !== false,
      tiltInteractionEnabled: p.tiltEnabled !== false,
    }),
  };
}
