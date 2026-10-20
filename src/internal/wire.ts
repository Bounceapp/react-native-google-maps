// Flat shapes sent across the JS/native boundary. Flat records with primitive fields are the
// cheapest thing for Expo Modules to convert on both platforms.
import { processColor, type ImageSourcePropType } from 'react-native';

import type { CircleData, LatLng, MarkerData, PolygonData, PolylineData } from '../types';
import { resolveIcon } from './resolveIcon';

export type WireIcon = {
  uri: string;
  width: number;
  height: number;
  scale: number;
};

export type WireMarker = {
  id: string;
  latitude: number;
  longitude: number;
  icon: WireIcon | null;
  anchorX: number;
  anchorY: number;
  zIndex: number;
  opacity: number;
  rotation: number;
  flat: boolean;
  tappable: boolean;
  accessibilityLabel: string | null;
  /** Web only; the native views ignore it. */
  collisionBehavior: string | null;
};

export type WirePolyline = {
  id: string;
  /** [lat0, lng0, lat1, lng1, …] — one number array converts far faster than an array of records. */
  coordinates: number[];
  /** ARGB integer, as produced by `processColor`. */
  color: number;
  width: number;
  dashPattern: number[];
  geodesic: boolean;
  zIndex: number;
};

export type WirePolygon = {
  id: string;
  /** Flat, like WirePolyline.coordinates. */
  coordinates: number[];
  holes: number[][];
  /** ARGB integers, as produced by `processColor`. */
  fillColor: number;
  strokeColor: number;
  strokeWidth: number;
  geodesic: boolean;
  zIndex: number;
};

export type WireCircle = {
  id: string;
  latitude: number;
  longitude: number;
  radius: number;
  fillColor: number;
  strokeColor: number;
  strokeWidth: number;
  zIndex: number;
};

export type WireDiff<T> = {
  upserts: T[];
  removes: string[];
};

const BLACK = 0xff000000;
const TRANSPARENT = 0;

// Resolving an asset costs more than the rest of a marker's conversion put together, and a few
// icons are shared by hundreds of markers that consumers rebuild on every render, so resolve
// each (source, size) once. require()d assets are numbers; { uri } objects are cached by identity.
const iconsByAssetId = new Map<number, Map<string, WireIcon | null>>();
const iconsBySource = new WeakMap<object, Map<string, WireIcon | null>>();

export function cachedIcon(
  source: ImageSourcePropType | undefined,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  if (source == null) return null;
  if (typeof source !== 'number' && typeof source !== 'object') return resolveIcon(source, size);
  let sizes = typeof source === 'number' ? iconsByAssetId.get(source) : iconsBySource.get(source);
  if (!sizes) {
    sizes = new Map();
    if (typeof source === 'number') iconsByAssetId.set(source, sizes);
    else iconsBySource.set(source, sizes);
  }
  const sizeKey = size ? `${size.width}x${size.height}` : '';
  let icon = sizes.get(sizeKey);
  if (icon === undefined) {
    icon = resolveIcon(source, size);
    sizes.set(sizeKey, icon);
  }
  return icon;
}

export function toWireMarker(marker: MarkerData): WireMarker {
  return {
    id: marker.id,
    latitude: marker.coordinate.latitude,
    longitude: marker.coordinate.longitude,
    icon: cachedIcon(marker.icon, marker.iconSize),
    anchorX: marker.anchor?.x ?? 0.5,
    anchorY: marker.anchor?.y ?? 1,
    zIndex: marker.zIndex ?? 0,
    opacity: marker.opacity ?? 1,
    rotation: marker.rotation ?? 0,
    flat: marker.flat ?? false,
    tappable: marker.tappable ?? true,
    accessibilityLabel: marker.accessibilityLabel ?? null,
    collisionBehavior: marker.collisionBehavior ?? null,
  };
}

export function toWirePolyline(polyline: PolylineData): WirePolyline {
  return {
    id: polyline.id,
    coordinates: flatten(polyline.coordinates),
    color: toArgb(polyline.color, BLACK),
    width: polyline.width ?? 4,
    dashPattern: polyline.dashPattern ?? [],
    geodesic: polyline.geodesic ?? false,
    zIndex: polyline.zIndex ?? 0,
  };
}

export function toWirePolygon(polygon: PolygonData): WirePolygon {
  return {
    id: polygon.id,
    coordinates: flatten(polygon.coordinates),
    holes: (polygon.holes ?? []).map(flatten),
    fillColor: toArgb(polygon.fillColor, TRANSPARENT),
    strokeColor: toArgb(polygon.strokeColor, BLACK),
    strokeWidth: polygon.strokeWidth ?? 1,
    geodesic: polygon.geodesic ?? false,
    zIndex: polygon.zIndex ?? 0,
  };
}

export function toWireCircle(circle: CircleData): WireCircle {
  return {
    id: circle.id,
    latitude: circle.center.latitude,
    longitude: circle.center.longitude,
    radius: circle.radius,
    fillColor: toArgb(circle.fillColor, TRANSPARENT),
    strokeColor: toArgb(circle.strokeColor, BLACK),
    strokeWidth: circle.strokeWidth ?? 1,
    zIndex: circle.zIndex ?? 0,
  };
}

function flatten(coordinates: LatLng[]): number[] {
  const flat = new Array<number>(coordinates.length * 2);
  coordinates.forEach((c, i) => {
    flat[i * 2] = c.latitude;
    flat[i * 2 + 1] = c.longitude;
  });
  return flat;
}

function toArgb(color: string | undefined, fallback: number): number {
  const processed = color == null ? null : processColor(color);
  if (typeof processed === 'number') return processed;
  // An unknown colour name, or a PlatformColor / DynamicColorIOS, which come back as objects.
  if (__DEV__ && color != null) {
    console.warn(
      `react-native-google-maps: can't use the colour ${JSON.stringify(color)} for a shape, so it gets the default. Use a CSS colour string.`
    );
  }
  return fallback;
}
