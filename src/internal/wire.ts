// Flat shapes sent across the JS/native boundary. Flat records with primitive fields are the
// cheapest thing for Expo Modules to convert on both platforms.
import { processColor, type ImageSourcePropType } from 'react-native';

import type {
  MarkerTextStyle,
  CircleData,
  LatLng,
  MarkerData,
  MarkerViewNode,
  PolygonData,
  PolylineData,
} from '../types';
import { resolveIcon } from './resolveIcon';

export type WireIcon = {
  uri: string;
  width: number;
  height: number;
  scale: number;
};

/**
 * One node of a marker's `iconView`. The tree goes over as a flat list in pre-order (a node, then
 * its children's subtrees in order), each node saying how many direct children it has. One record
 * type serves all three node types; each reads only its own fields.
 */
export type WireViewNode = {
  type: 'view' | 'text' | 'image';
  childCount: number;
  /** -1: as large as the content. */
  width: number;
  height: number;
  /** view */
  flexDirection: 'row' | 'column';
  gap: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  /** ARGB integers, as produced by `processColor`. */
  backgroundColor: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: number;
  shadowColor: number;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  /** text */
  text: string;
  fontSize: number;
  fontFamily: string | null;
  /** 100 to 900; 0: the font as it is. */
  fontWeight: number;
  letterSpacing: number;
  /** -1: the font's own line height. */
  lineHeight: number;
  /** Text colour, or an image's tint (0: none). ARGB. */
  color: number;
  /** image: null when the source can't be resolved, which native treats as an icon that failed to load. */
  image: WireIcon | null;
};

export type WireMarker = {
  id: string;
  latitude: number;
  longitude: number;
  icon: WireIcon | null;
  /** Empty when the marker has no iconView. */
  iconView: WireViewNode[];
  appearAnimation: 'none' | 'pop' | 'fade';
  disappearAnimation: 'none' | 'fade';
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
    // The SDKs ignore the icon when there is an iconView, so don't resolve or load it.
    icon: marker.iconView ? null : cachedIcon(marker.icon, marker.iconSize),
    iconView: marker.iconView ? toWireViewNodes(marker.iconView) : [],
    appearAnimation: marker.appearAnimation ?? 'none',
    disappearAnimation: marker.disappearAnimation ?? 'none',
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

// Converted trees by identity: a consumer that builds its iconView once (or memoises it) pays for
// the conversion once, however often the marker object around it is rebuilt.
const viewNodesBySource = new WeakMap<MarkerViewNode, WireViewNode[]>();

export function toWireViewNodes(root: MarkerViewNode): WireViewNode[] {
  let nodes = viewNodesBySource.get(root);
  if (!nodes) {
    nodes = [];
    appendViewNode(root, nodes);
    viewNodesBySource.set(root, nodes);
  }
  return nodes;
}

function appendViewNode(node: MarkerViewNode, out: WireViewNode[]) {
  const wire: WireViewNode = {
    type: node.type,
    childCount: 0,
    width: -1,
    height: -1,
    flexDirection: 'column',
    gap: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    backgroundColor: TRANSPARENT,
    borderRadius: 0,
    borderWidth: 0,
    borderColor: BLACK,
    shadowColor: BLACK,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    text: '',
    fontSize: 14,
    fontFamily: null,
    fontWeight: 0,
    letterSpacing: 0,
    lineHeight: -1,
    color: TRANSPARENT,
    image: null,
  };
  out.push(wire);

  switch (node.type) {
    case 'view': {
      const s = node.style ?? {};
      const children = node.children ?? [];
      wire.childCount = children.length;
      wire.width = s.width ?? -1;
      wire.height = s.height ?? -1;
      wire.flexDirection = s.flexDirection ?? 'column';
      wire.gap = s.gap ?? 0;
      wire.paddingTop = s.paddingTop ?? s.paddingVertical ?? s.padding ?? 0;
      wire.paddingBottom = s.paddingBottom ?? s.paddingVertical ?? s.padding ?? 0;
      wire.paddingLeft = s.paddingLeft ?? s.paddingHorizontal ?? s.padding ?? 0;
      wire.paddingRight = s.paddingRight ?? s.paddingHorizontal ?? s.padding ?? 0;
      wire.backgroundColor = toArgb(s.backgroundColor, TRANSPARENT);
      wire.borderRadius = s.borderRadius ?? 0;
      wire.borderWidth = s.borderWidth ?? 0;
      wire.borderColor = toArgb(s.borderColor, BLACK);
      wire.shadowColor = toArgb(s.shadowColor, BLACK);
      wire.shadowOpacity = s.shadowOpacity ?? 0;
      wire.shadowRadius = s.shadowRadius ?? 0;
      wire.shadowOffsetX = s.shadowOffset?.width ?? 0;
      wire.shadowOffsetY = s.shadowOffset?.height ?? 0;
      for (const child of children) appendViewNode(child, out);
      break;
    }
    case 'text': {
      const s = node.style ?? {};
      wire.text = node.text;
      wire.color = toArgb(s.color, BLACK);
      wire.fontSize = s.fontSize ?? 14;
      wire.fontFamily = s.fontFamily ?? null;
      wire.fontWeight = toFontWeight(s.fontWeight);
      wire.letterSpacing = s.letterSpacing ?? 0;
      wire.lineHeight = s.lineHeight ?? -1;
      break;
    }
    case 'image': {
      wire.width = node.style.width;
      wire.height = node.style.height;
      wire.color = toArgb(node.style.tintColor, TRANSPARENT);
      wire.image = cachedIcon(node.source, { width: node.style.width, height: node.style.height });
      break;
    }
  }
}

function toFontWeight(weight: MarkerTextStyle['fontWeight']): number {
  if (weight === undefined) return 0;
  if (weight === 'normal') return 400;
  return weight === 'bold' ? 700 : Number(weight);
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
      `react-native-google-maps: can't use the colour ${JSON.stringify(color)} for a shape or marker view, so it gets the default. Use a CSS colour string.`
    );
  }
  return fallback;
}
